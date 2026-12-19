-- LabFinder P0 RPC contract
-- 앱은 아래 함수 이름/파라미터를 그대로 사용한다.
--
-- 공통 오류 SQLSTATE (PostgREST error.code):
--   LF401 인증 필요
--   LF403 권한 없음 (교사 전용, 다른 학급, 본인 단독 자료 아님 등)
--   LF404 학급 코드/기자재 없음
--   LF409 학번-이름 불일치
--   LF410 보관된 학급
--   LF422 입력값/카테고리/사진/위치 검증 실패
--   LF500 학급 코드 발급 실패
--
-- 모든 함수는 security definer + search_path='' 이며 auth.uid()를 검증한다.

-- ---------------------------------------------------------------------------
-- 1. bootstrap_teacher
-- ---------------------------------------------------------------------------
create or replace function public.bootstrap_teacher(
  p_lab_name text default '우리 학교 과학실'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_lab_id uuid;
  v_lab_name text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = 'LF401';
  end if;
  if not public.is_teacher() then
    raise exception '교사 계정으로 로그인해주세요.' using errcode = 'LF403';
  end if;

  -- 동일 교사의 동시 bootstrap으로 lab이 중복 생성되지 않도록 직렬화한다.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  select l.id into v_lab_id
  from public.labs l
  where l.teacher_id = v_uid
  order by l.created_at, l.id
  limit 1;

  if found then
    return v_lab_id;
  end if;

  v_lab_name := coalesce(nullif(btrim(p_lab_name), ''), '우리 학교 과학실');

  insert into public.labs (teacher_id, name)
  values (v_uid, v_lab_name)
  returning id into v_lab_id;

  insert into public.categories (teacher_id, name, sort_order)
  select v_uid, v.name, v.sort_order
  from (values
    ('실험 도구', 0),
    ('측정·관찰 도구', 1),
    ('일회용품', 2),
    ('청소·정리 도구', 3),
    ('안전용품', 4),
    ('기타', 5)
  ) as v(name, sort_order)
  on conflict (teacher_id, name) do nothing;

  return v_lab_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. create_class
-- ---------------------------------------------------------------------------
create or replace function public.create_class(p_name text)
returns table (id uuid, code text, name text, lab_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_lab_id uuid;
  v_class_id uuid;
  v_code text;
  v_attempt integer;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = 'LF401';
  end if;
  if not public.is_teacher() then
    raise exception '교사 계정으로 로그인해주세요.' using errcode = 'LF403';
  end if;
  if p_name is null or btrim(p_name) = '' then
    raise exception '학급 이름을 입력해주세요.' using errcode = 'LF422';
  end if;

  select l.id into v_lab_id
  from public.labs l
  where l.teacher_id = v_uid
  order by l.created_at, l.id
  limit 1;

  if not found then
    raise exception '실험실이 없습니다. 먼저 bootstrap_teacher를 호출해주세요.'
      using errcode = 'LF422';
  end if;

  for v_attempt in 1..50 loop
    v_code := public.generate_class_code();
    begin
      insert into public.classes (teacher_id, lab_id, name, code)
      values (v_uid, v_lab_id, btrim(p_name), v_code)
      returning classes.id into v_class_id;
      exit;
    exception
      when unique_violation then
        if v_attempt = 50 then
          raise;
        end if;
    end;
  end loop;

  if v_class_id is null then
    raise exception '학급 코드를 발급하지 못했습니다. 다시 시도해주세요.'
      using errcode = 'LF500';
  end if;

  return query
    select c.id, c.code, c.name, c.lab_id
    from public.classes c
    where c.id = v_class_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. regenerate_class_code
-- ---------------------------------------------------------------------------
create or replace function public.regenerate_class_code(p_class_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_attempt integer;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = 'LF401';
  end if;
  if not public.is_class_teacher(p_class_id) then
    raise exception '이 학급의 코드를 재발급할 권한이 없습니다.'
      using errcode = 'LF403';
  end if;

  for v_attempt in 1..50 loop
    v_code := public.generate_class_code();
    begin
      update public.classes c
      set code = v_code,
          updated_at = now()
      where c.id = p_class_id
        and c.teacher_id = v_uid
      returning c.code into v_code;

      if not found then
        raise exception '학급을 찾을 수 없습니다.' using errcode = 'LF404';
      end if;
      exit;
    exception
      when unique_violation then
        if v_attempt = 50 then
          raise;
        end if;
    end;
  end loop;

  if v_code is null then
    raise exception '학급 코드를 발급하지 못했습니다. 다시 시도해주세요.'
      using errcode = 'LF500';
  end if;

  return v_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. join_class
-- ---------------------------------------------------------------------------
create or replace function public.join_class(
  p_code text,
  p_student_number text,
  p_student_name text
)
returns table (class_id uuid, class_name text, student_id uuid, lab_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_class public.classes%rowtype;
  v_student public.students%rowtype;
  v_number text;
  v_name text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = 'LF401';
  end if;

  v_code := upper(btrim(coalesce(p_code, '')));
  if v_code !~ '^[A-Z0-9]{6}$' then
    raise exception '학급 코드를 다시 확인해주세요.' using errcode = 'LF404';
  end if;

  select * into v_class
  from public.classes c
  where c.code = v_code;

  if not found then
    raise exception '학급 코드를 다시 확인해주세요.' using errcode = 'LF404';
  end if;

  if v_class.archived then
    raise exception '보관된 학급에는 새로 입장할 수 없습니다.'
      using errcode = 'LF410';
  end if;

  v_number := btrim(coalesce(p_student_number, ''));
  v_name := btrim(coalesce(p_student_name, ''));
  if v_number = '' or v_name = '' then
    raise exception '학번과 이름을 입력해주세요.' using errcode = 'LF422';
  end if;

  select * into v_student
  from public.students s
  where s.class_id = v_class.id
    and s.student_number = v_number;

  if found then
    if v_student.student_name <> v_name then
      raise exception '학번과 이름이 일치하지 않습니다. 선생님에게 명단을 확인해달라고 요청해주세요.'
        using errcode = 'LF409';
    end if;
  else
    begin
      insert into public.students (class_id, student_number, student_name)
      values (v_class.id, v_number, v_name)
      returning * into v_student;
    exception
      when unique_violation then
        -- 동시 접속으로 이미 생성된 경우 이름 검증을 다시 수행한다.
        select * into v_student
        from public.students s
        where s.class_id = v_class.id
          and s.student_number = v_number;

        if not found then
          raise;
        end if;
        if v_student.student_name <> v_name then
          raise exception '학번과 이름이 일치하지 않습니다. 선생님에게 명단을 확인해달라고 요청해주세요.'
            using errcode = 'LF409';
        end if;
    end;
  end if;

  -- 한 auth user는 학급당 하나의 학생으로, 한 학생은 최신 접속 user로 연결한다.
  delete from public.class_members m
  where m.class_id = v_class.id
    and (m.user_id = v_uid or m.student_id = v_student.id);

  insert into public.class_members (class_id, student_id, user_id)
  values (v_class.id, v_student.id, v_uid);

  return query
    select v_class.id, v_class.name, v_student.id, v_class.lab_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. save_equipment
-- ---------------------------------------------------------------------------
create or replace function public.save_equipment(
  p_equipment_id uuid,
  p_class_id uuid,
  p_location_id uuid,
  p_name text,
  p_description text,
  p_experiment_topic text,
  p_category_ids uuid[],
  p_aliases text[],
  p_tags text[],
  p_photo_paths text[],
  p_representative_index integer,
  p_safety_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_class public.classes%rowtype;
  v_location public.locations%rowtype;
  v_equipment public.equipment%rowtype;
  v_student public.students%rowtype;
  v_is_teacher boolean;
  v_is_member boolean;
  v_equipment_id uuid;
  v_category_count integer;
  v_valid_category_count integer;
  v_photo_count integer;
  v_index integer;
  v_path text;
  v_safety_note text;
  v_author_student_id uuid;
  v_author_name text;
  v_author_number text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = 'LF401';
  end if;
  if p_class_id is null then
    raise exception '학급을 선택해주세요.' using errcode = 'LF422';
  end if;

  select * into v_class
  from public.classes c
  where c.id = p_class_id;

  if not found then
    raise exception '학급을 찾을 수 없습니다.' using errcode = 'LF404';
  end if;
  if v_class.archived then
    raise exception '보관된 학급의 자료는 수정할 수 없습니다.'
      using errcode = 'LF410';
  end if;

  v_is_teacher := public.is_class_teacher(p_class_id);
  v_is_member := public.is_class_member(p_class_id);

  if not v_is_teacher and not v_is_member then
    raise exception '이 학급의 기자재를 저장할 권한이 없습니다.'
      using errcode = 'LF403';
  end if;

  -- 위치 검증: 학급의 lab에 속한 '세부 수납공간'(storage)이어야 하며,
  -- 하위 위치가 없는 리프(leaf)여야 한다. 학생은 활성 위치만 사용할 수 있다.
  if p_location_id is null then
    raise exception '보관 위치를 선택해주세요.' using errcode = 'LF422';
  end if;

  select * into v_location
  from public.locations l
  where l.id = p_location_id
    and l.lab_id = v_class.lab_id;

  if not found then
    raise exception '보관 위치가 이 학급의 실험실에 속하지 않습니다.'
      using errcode = 'LF422';
  end if;

  if v_location.kind <> 'storage' then
    raise exception '기자재는 세부 수납공간에만 보관할 수 있습니다. 수납공간을 선택해주세요.'
      using errcode = 'LF422';
  end if;

  if exists (
    select 1
    from public.locations child
    where child.parent_id = v_location.id
  ) then
    raise exception '하위 위치가 있는 곳에는 보관할 수 없습니다. 세부 수납공간을 선택해주세요.'
      using errcode = 'LF422';
  end if;

  if not v_location.active then
    if not v_is_teacher then
      raise exception '비활성화된 위치입니다. 다른 위치를 선택해주세요.'
        using errcode = 'LF422';
    end if;
    -- 교사가 기존 자료를 수정하면서 이미 저장된 비활성 위치를 그대로 유지하는 것만 허용한다.
    if p_equipment_id is null or not exists (
      select 1
      from public.equipment e
      where e.id = p_equipment_id
        and e.class_id = p_class_id
        and e.location_id = p_location_id
    ) then
      raise exception '비활성화된 위치로는 이동할 수 없습니다. 다른 위치를 선택해주세요.'
        using errcode = 'LF422';
    end if;
  end if;

  if p_name is null or btrim(p_name) = '' then
    raise exception '기자재 명칭을 입력해주세요.' using errcode = 'LF422';
  end if;

  -- 카테고리: 1개 이상, 모두 해당 교사 소유여야 한다.
  if p_category_ids is null
     or array_length(p_category_ids, 1) is null then
    raise exception '카테고리를 1개 이상 선택해주세요.' using errcode = 'LF422';
  end if;

  if exists (select 1 from unnest(p_category_ids) as x where x is null) then
    raise exception '카테고리 값이 올바르지 않습니다.' using errcode = 'LF422';
  end if;

  select count(*) into v_category_count
  from (select distinct x from unnest(p_category_ids) as x) as d;

  if v_category_count < 1 then
    raise exception '카테고리를 1개 이상 선택해주세요.' using errcode = 'LF422';
  end if;

  select count(*) into v_valid_category_count
  from public.categories c
  where c.teacher_id = v_class.teacher_id
    and c.id in (select distinct x from unnest(p_category_ids) as x);

  if v_valid_category_count <> v_category_count then
    raise exception '이 학급에서 사용할 수 없는 카테고리가 포함되어 있습니다.'
      using errcode = 'LF422';
  end if;

  -- 사진: 1~5장, 대표 index는 0-based, 경로는 {class_id}/... 형태여야 한다.
  if p_photo_paths is null
     or array_length(p_photo_paths, 1) is null then
    raise exception '사진을 1장 이상 등록해주세요.' using errcode = 'LF422';
  end if;

  v_photo_count := array_length(p_photo_paths, 1);
  if v_photo_count < 1 or v_photo_count > 5 then
    raise exception '사진은 대표 사진 포함 1~5장이어야 합니다.'
      using errcode = 'LF422';
  end if;

  if p_representative_index is null
     or p_representative_index < 0
     or p_representative_index >= v_photo_count then
    raise exception '대표 사진을 선택해주세요.' using errcode = 'LF422';
  end if;

  if (select count(distinct x) from unnest(p_photo_paths) as x) <> v_photo_count then
    raise exception '같은 사진을 중복해서 등록할 수 없습니다.'
      using errcode = 'LF422';
  end if;

  for v_index in 1..v_photo_count loop
    v_path := p_photo_paths[v_index];
    if v_path is null or btrim(v_path) = '' then
      raise exception '사진 경로가 올바르지 않습니다.' using errcode = 'LF422';
    end if;
    if v_path !~ ('^' || p_class_id::text || '/[^/]+') then
      raise exception '사진 경로는 해당 학급 폴더({class_id}/...) 아래여야 합니다.'
        using errcode = 'LF422';
    end if;
  end loop;

  if p_equipment_id is not null then
    -- ---------------------------------------------------------------------
    -- 수정: 교사는 학급 내 모든 자료, 학생은 본인의 미병합·미숨김 자료만
    -- ---------------------------------------------------------------------
    select * into v_equipment
    from public.equipment e
    where e.id = p_equipment_id
    for update;

    if not found then
      raise exception '기자재를 찾을 수 없습니다.' using errcode = 'LF404';
    end if;
    if v_equipment.class_id <> p_class_id then
      raise exception '기자재가 해당 학급에 속하지 않습니다.'
        using errcode = 'LF403';
    end if;

    if not v_is_teacher then
      if v_equipment.author_student_id is distinct from public.current_student_id(p_class_id)
         or v_equipment.is_merged
         or v_equipment.is_hidden then
        raise exception '본인이 등록한 단독 자료만 수정할 수 있습니다.'
          using errcode = 'LF403';
      end if;
    end if;

    -- 학생의 safety_note 입력은 무시하고 기존 값을 보존한다.
    v_safety_note := case
      when v_is_teacher then p_safety_note
      else v_equipment.safety_note
    end;

    update public.equipment e
    set location_id = p_location_id,
        name = btrim(p_name),
        description = p_description,
        experiment_topic = p_experiment_topic,
        safety_note = v_safety_note,
        updated_at = now()
    where e.id = p_equipment_id;

    v_equipment_id := p_equipment_id;

    delete from public.equipment_categories ec
    where ec.equipment_id = v_equipment_id;
    delete from public.equipment_aliases ea
    where ea.equipment_id = v_equipment_id;
    delete from public.equipment_photos ep
    where ep.equipment_id = v_equipment_id;
  else
    -- ---------------------------------------------------------------------
    -- 생성: 학생은 익명 세션의 class_members로 작성자를 확정한다.
    --
    -- 멱등성: 응답만 유실된 재시도는 같은 사진 경로 세트를 재사용한다.
    -- 같은 사용자·학급에 동일 사진 세트로 이미 생성된 기자재가 있으면
    -- 새 행을 만들지 않고 기존 id를 반환한다. 동시 재시도는 advisory lock으로
    -- 직렬화해 중복 INSERT를 막는다.
    -- ---------------------------------------------------------------------
    perform pg_advisory_xact_lock(
      hashtextextended(
        v_uid::text || ':' || p_class_id::text || ':' || p_photo_paths::text,
        0
      )
    );

    select e.id into v_equipment_id
    from public.equipment e
    where e.class_id = p_class_id
      and e.created_by = v_uid
      and (
        select count(*)
        from public.equipment_photos ep
        where ep.equipment_id = e.id
      ) = v_photo_count
      and not exists (
        select 1
        from public.equipment_photos ep
        where ep.equipment_id = e.id
          and ep.storage_path <> all (p_photo_paths)
      )
    order by e.created_at desc
    limit 1;

    if v_equipment_id is not null then
      return v_equipment_id;
    end if;

    if v_is_teacher then
      v_author_student_id := null;
      v_author_name := '선생님';
      v_author_number := null;
      v_safety_note := p_safety_note;
    else
      v_author_student_id := public.current_student_id(p_class_id);
      if v_author_student_id is null then
        raise exception '학급에 다시 접속한 뒤 등록해주세요.'
          using errcode = 'LF403';
      end if;

      select * into v_student
      from public.students s
      where s.id = v_author_student_id
        and s.class_id = p_class_id;

      if not found then
        raise exception '학급에 다시 접속한 뒤 등록해주세요.'
          using errcode = 'LF403';
      end if;

      v_author_name := v_student.student_name;
      v_author_number := v_student.student_number;
      -- 학생은 안전 수칙을 작성할 수 없다.
      v_safety_note := null;
    end if;

    insert into public.equipment (
      class_id,
      location_id,
      name,
      description,
      experiment_topic,
      safety_note,
      author_student_id,
      author_name,
      author_number,
      created_by
    ) values (
      p_class_id,
      p_location_id,
      btrim(p_name),
      p_description,
      p_experiment_topic,
      v_safety_note,
      v_author_student_id,
      v_author_name,
      v_author_number,
      v_uid
    )
    returning id into v_equipment_id;
  end if;

  -- 카테고리 교체
  insert into public.equipment_categories (equipment_id, category_id, class_id)
  select v_equipment_id, d.category_id, p_class_id
  from (select distinct x as category_id from unnest(p_category_ids) as x) as d;

  -- 별칭/태그 교체 (빈 문자열 제거, 중복 제거)
  insert into public.equipment_aliases (equipment_id, class_id, kind, value)
  select v_equipment_id, p_class_id, 'alias', d.value
  from (
    select distinct btrim(a) as value
    from unnest(coalesce(p_aliases, '{}'::text[])) as a
    where a is not null and btrim(a) <> ''
  ) as d;

  insert into public.equipment_aliases (equipment_id, class_id, kind, value)
  select v_equipment_id, p_class_id, 'tag', d.value
  from (
    select distinct btrim(t) as value
    from unnest(coalesce(p_tags, '{}'::text[])) as t
    where t is not null and btrim(t) <> ''
  ) as d;

  -- 공개 사진 교체: 대표 1장 + 추가 최대 4장
  for v_index in 1..v_photo_count loop
    insert into public.equipment_photos (
      equipment_id,
      class_id,
      storage_path,
      is_representative,
      sort_order
    ) values (
      v_equipment_id,
      p_class_id,
      p_photo_paths[v_index],
      (v_index - 1) = p_representative_index,
      v_index - 1
    );
  end loop;

  return v_equipment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. delete_equipment
-- ---------------------------------------------------------------------------
create or replace function public.delete_equipment(p_equipment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_equipment public.equipment%rowtype;
  v_is_teacher boolean;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = 'LF401';
  end if;

  select * into v_equipment
  from public.equipment e
  where e.id = p_equipment_id
  for update;

  if not found then
    raise exception '기자재를 찾을 수 없습니다.' using errcode = 'LF404';
  end if;

  if exists (
    select 1 from public.classes c
    where c.id = v_equipment.class_id and c.archived
  ) then
    raise exception '보관된 학급의 자료는 삭제할 수 없습니다.'
      using errcode = 'LF410';
  end if;

  v_is_teacher := public.is_class_teacher(v_equipment.class_id);

  if not v_is_teacher then
    if not public.is_class_member(v_equipment.class_id)
       or v_equipment.author_student_id is distinct from public.current_student_id(v_equipment.class_id)
       or v_equipment.is_merged
       or v_equipment.is_hidden then
      raise exception '본인이 등록한 단독 자료만 삭제할 수 있습니다.'
        using errcode = 'LF403';
    end if;
  end if;

  delete from public.equipment e where e.id = p_equipment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. 함수 실행 권한: public/anon 차단, 필요한 RPC만 authenticated에 부여
-- ---------------------------------------------------------------------------
revoke all on all functions in schema public from public;
revoke all on all functions in schema public from anon;

grant execute on function public.bootstrap_teacher(text) to authenticated;
grant execute on function public.create_class(text) to authenticated;
grant execute on function public.regenerate_class_code(uuid) to authenticated;
grant execute on function public.join_class(text, text, text) to authenticated;
grant execute on function public.save_equipment(
  uuid, uuid, uuid, text, text, text, uuid[], text[], text[], text[], integer, text
) to authenticated;
grant execute on function public.delete_equipment(uuid) to authenticated;

grant execute on function public.bootstrap_teacher(text) to service_role;
grant execute on function public.create_class(text) to service_role;
grant execute on function public.regenerate_class_code(uuid) to service_role;
grant execute on function public.join_class(text, text, text) to service_role;
grant execute on function public.save_equipment(
  uuid, uuid, uuid, text, text, text, uuid[], text[], text[], text[], integer, text
) to service_role;
grant execute on function public.delete_equipment(uuid) to service_role;

-- generate_class_code와 트리거/검사 함수는 직접 실행 권한을 부여하지 않는다.
-- (security definer RPC 내부에서만 호출된다.)