-- LabFinder P0 demo seed
-- auth.users를 직접 생성하지 않는다.
-- 사용법: 교사 계정으로 로그인한 세션(JWT)에서
--   select * from public.seed_demo_data();
-- 를 호출하면 데모 lab/학급/위치/학생 명단을 만든다.
-- 실제 기자재는 사진 1~5장이 필요하므로 시드에 넣지 않는다.

create or replace function public.seed_demo_data()
returns table (class_id uuid, class_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_lab_id uuid;
  v_class_id uuid;
  v_code text;
  v_parent_id uuid;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = 'LF401';
  end if;
  if not public.is_teacher() then
    raise exception '교사 계정으로 로그인해주세요.' using errcode = 'LF403';
  end if;

  v_lab_id := public.bootstrap_teacher('제1실험실');

  select c.id, c.code into v_class_id, v_code
  from public.classes c
  where c.teacher_id = v_uid
    and c.name = '데모 2학년 3반'
  order by c.created_at, c.id
  limit 1;

  if v_class_id is null then
    select c.id, c.code into v_class_id, v_code
    from public.create_class('데모 2학년 3반') as c;
  end if;

  -- 가구·구역
  insert into public.locations (lab_id, parent_id, kind, name, x, y, sort_order)
  select v_lab_id, null, '서랍장·캐비닛', 'A캐비닛', 0.25, 0.30, 0
  where not exists (
    select 1 from public.locations l
    where l.lab_id = v_lab_id and l.parent_id is null and l.name = 'A캐비닛'
  );

  insert into public.locations (lab_id, parent_id, kind, name, x, y, sort_order)
  select v_lab_id, null, '실험 테이블', '실험 테이블 1', 0.65, 0.30, 1
  where not exists (
    select 1 from public.locations l
    where l.lab_id = v_lab_id and l.parent_id is null and l.name = '실험 테이블 1'
  );

  insert into public.locations (lab_id, parent_id, kind, name, x, y, sort_order)
  select v_lab_id, null, '싱크대·특수 설비', '싱크대', 0.65, 0.75, 2
  where not exists (
    select 1 from public.locations l
    where l.lab_id = v_lab_id and l.parent_id is null and l.name = '싱크대'
  );

  -- A캐비닛 세부 수납공간
  select l.id into v_parent_id
  from public.locations l
  where l.lab_id = v_lab_id
    and l.parent_id is null
    and l.name = 'A캐비닛'
  order by l.created_at, l.id
  limit 1;

  if v_parent_id is not null then
    insert into public.locations (lab_id, parent_id, kind, name, sort_order)
    select v_lab_id, v_parent_id, '서랍', '1번 서랍', 0
    where not exists (
      select 1 from public.locations l
      where l.parent_id = v_parent_id and l.name = '1번 서랍'
    );

    insert into public.locations (lab_id, parent_id, kind, name, sort_order)
    select v_lab_id, v_parent_id, '서랍', '2번 서랍', 1
    where not exists (
      select 1 from public.locations l
      where l.parent_id = v_parent_id and l.name = '2번 서랍'
    );

    insert into public.locations (lab_id, parent_id, kind, name, sort_order)
    select v_lab_id, v_parent_id, '선반', '윗선반', 2
    where not exists (
      select 1 from public.locations l
      where l.parent_id = v_parent_id and l.name = '윗선반'
    );
  end if;

  -- 데모 학생 명단 (실제 접속 시 join_class가 같은 학번/이름을 검증하고 연결)
  insert into public.students (class_id, student_number, student_name)
  values
    (v_class_id, '1', '김과학'),
    (v_class_id, '2', '이과학'),
    (v_class_id, '3', '박과학')
  on conflict (class_id, student_number) do nothing;

  return query select v_class_id, v_code;
end;
$$;

revoke all on function public.seed_demo_data() from public;
revoke all on function public.seed_demo_data() from anon;
grant execute on function public.seed_demo_data() to authenticated;
grant execute on function public.seed_demo_data() to service_role;

comment on function public.seed_demo_data() is
  '교사 로그인 세션에서 호출하는 데모 데이터 생성 함수. auth.users를 만들지 않는다.';