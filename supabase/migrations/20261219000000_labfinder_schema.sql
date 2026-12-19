-- LabFinder P0 schema
-- 실행: Supabase hosted SQL Editor 또는 `supabase db push`
-- 모든 객체는 public 스키마에 생성한다. auth 스키마는 Supabase가 제공한다.

-- ---------------------------------------------------------------------------
-- 0. 확장/기본 설정
-- ---------------------------------------------------------------------------
-- gen_random_uuid()는 PostgreSQL 13+ 내장 함수이므로 별도 확장이 필요 없다.

-- ---------------------------------------------------------------------------
-- 2. 테이블
-- ---------------------------------------------------------------------------

create table if not exists public.labs (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  floor_plan_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint labs_floor_plan_path_prefix check (
    floor_plan_path is null
    or (
      split_part(floor_plan_path, '/', 1) = id::text
      and floor_plan_path not like '/%'
    )
  )
);

create index if not exists labs_teacher_id_idx on public.labs(teacher_id);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  lab_id uuid not null references public.labs(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists classes_teacher_id_idx on public.classes(teacher_id);
create index if not exists classes_lab_id_idx on public.classes(lab_id);

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  lab_id uuid not null references public.labs(id) on delete cascade,
  parent_id uuid references public.locations(id) on delete cascade,
  kind text not null default 'custom',
  name text not null check (btrim(name) <> ''),
  x double precision,
  y double precision,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint locations_parent_not_self check (parent_id is null or parent_id <> id)
);

create index if not exists locations_lab_id_idx on public.locations(lab_id);
create index if not exists locations_parent_id_idx on public.locations(parent_id);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_teacher_name_key unique (teacher_id, name)
);

create index if not exists categories_teacher_id_idx on public.categories(teacher_id);

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_number text not null check (btrim(student_number) <> ''),
  student_name text not null check (btrim(student_name) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint students_class_number_key unique (class_id, student_number),
  constraint students_id_class_key unique (id, class_id)
);

create index if not exists students_class_id_idx on public.students(class_id);

create table if not exists public.class_members (
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (class_id, user_id),
  constraint class_members_class_student_key unique (class_id, student_id),
  constraint class_members_student_class_fkey
    foreign key (student_id, class_id)
    references public.students(id, class_id)
    on delete cascade
);

create index if not exists class_members_user_id_idx on public.class_members(user_id);
create index if not exists class_members_student_id_idx on public.class_members(student_id);

create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete restrict,
  name text not null check (btrim(name) <> ''),
  description text,
  experiment_topic text,
  safety_note text,
  author_student_id uuid references public.students(id) on delete set null,
  author_name text not null default '',
  author_number text,
  is_merged boolean not null default false,
  merged_into_id uuid references public.equipment(id) on delete set null,
  is_hidden boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint equipment_id_class_key unique (id, class_id),
  constraint equipment_merged_not_self check (merged_into_id is null or merged_into_id <> id)
);

create index if not exists equipment_class_id_idx on public.equipment(class_id);
create index if not exists equipment_location_id_idx on public.equipment(location_id);
create index if not exists equipment_author_student_id_idx on public.equipment(author_student_id);
create index if not exists equipment_merged_into_id_idx on public.equipment(merged_into_id);
create index if not exists equipment_visible_idx
  on public.equipment(class_id, is_hidden, merged_into_id);

create table if not exists public.equipment_categories (
  equipment_id uuid not null,
  category_id uuid not null references public.categories(id) on delete restrict,
  class_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (equipment_id, category_id),
  constraint equipment_categories_equipment_class_fkey
    foreign key (equipment_id, class_id)
    references public.equipment(id, class_id)
    on delete cascade
);

create index if not exists equipment_categories_class_id_idx
  on public.equipment_categories(class_id);
create index if not exists equipment_categories_category_id_idx
  on public.equipment_categories(category_id);

create table if not exists public.equipment_aliases (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null,
  class_id uuid not null,
  kind text not null check (kind in ('alias', 'tag')),
  value text not null check (btrim(value) <> ''),
  created_at timestamptz not null default now(),
  constraint equipment_aliases_equipment_class_fkey
    foreign key (equipment_id, class_id)
    references public.equipment(id, class_id)
    on delete cascade,
  constraint equipment_aliases_equipment_kind_value_key
    unique (equipment_id, kind, value)
);

create index if not exists equipment_aliases_class_id_idx
  on public.equipment_aliases(class_id);
create index if not exists equipment_aliases_equipment_id_idx
  on public.equipment_aliases(equipment_id);

create table if not exists public.equipment_photos (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null,
  class_id uuid not null,
  storage_path text not null,
  is_representative boolean not null default false,
  sort_order integer not null default 0 check (sort_order between 0 and 4),
  created_at timestamptz not null default now(),
  constraint equipment_photos_equipment_class_fkey
    foreign key (equipment_id, class_id)
    references public.equipment(id, class_id)
    on delete cascade,
  constraint equipment_photos_equipment_path_key unique (equipment_id, storage_path),
  constraint equipment_photos_path_prefix check (
    split_part(storage_path, '/', 1) = class_id::text
    and storage_path not like '/%'
    and btrim(storage_path) <> ''
  )
);

create index if not exists equipment_photos_class_id_idx
  on public.equipment_photos(class_id);
create index if not exists equipment_photos_equipment_id_idx
  on public.equipment_photos(equipment_id);

-- 대표 사진은 기자재당 최대 1장 (정확히 1장 강제는 deferred 제약 트리거가 담당)
create unique index if not exists equipment_photos_one_representative_idx
  on public.equipment_photos(equipment_id)
  where is_representative;

-- ---------------------------------------------------------------------------
-- 1. 공통 헬퍼 함수 (RLS/RPC보다 먼저 생성)
-- ---------------------------------------------------------------------------

-- 교사 판별: Supabase email/password 등 비익명 인증 + email 클레임이 있는 사용자.
-- 익명 학생 세션은 is_anonymous=true 이므로 교사 권한을 얻을 수 없다.
create or replace function public.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
     and coalesce(auth.jwt() ->> 'role', '') = 'authenticated'
     and nullif(auth.jwt() ->> 'email', '') is not null;
$$;

comment on function public.is_teacher() is
  '현재 JWT가 교사(비익명 email 인증)인지 반환. 학생 익명 세션은 false.';

-- 현재 사용자가 해당 학급의 교사인지 확인 (RLS 정책에서 사용)
create or replace function public.is_class_teacher(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_class_id is not null
     and public.is_teacher()
     and exists (
       select 1
       from public.classes c
       where c.id = p_class_id
         and c.teacher_id = auth.uid()
     );
$$;

-- 현재 사용자가 class_members로 연결된 학급인지 확인 (RLS 정책에서 사용)
create or replace function public.is_class_member(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_class_id is not null
     and auth.uid() is not null
     and exists (
       select 1
       from public.class_members m
       where m.class_id = p_class_id
         and m.user_id = auth.uid()
     );
$$;

-- 현재 사용자의 학급 내 학생 id. 학급 구성원이 아니면 null.
create or replace function public.current_student_id(p_class_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.student_id
  from public.class_members m
  where m.class_id = p_class_id
    and m.user_id = auth.uid()
  limit 1;
$$;

-- 스토리지 경로 첫 폴더 등을 uuid로 안전하게 변환 (잘못된 경로에서 캐스팅 오류 방지)
create or replace function public.try_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p_text::uuid;
exception
  when others then
    return null;
end;
$$;

-- updated_at 자동 갱신 트리거 함수
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. 무결성 트리거
-- ---------------------------------------------------------------------------

-- classes.teacher_id는 반드시 lab 소유자와 같아야 한다.
create or replace function public.enforce_class_lab_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.labs l
    where l.id = new.lab_id
      and l.teacher_id = new.teacher_id
  ) then
    raise exception 'lab does not belong to the class teacher';
  end if;
  return new;
end;
$$;

drop trigger if exists classes_enforce_lab_owner on public.classes;
create trigger classes_enforce_lab_owner
before insert or update of lab_id, teacher_id on public.classes
for each row execute function public.enforce_class_lab_owner();

-- locations.parent_id는 같은 lab의 위치여야 하고 순환 계층을 만들 수 없다.
create or replace function public.enforce_location_parent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is null then
    return new;
  end if;

  if new.parent_id = new.id then
    raise exception 'location cannot be its own parent';
  end if;

  if not exists (
    select 1
    from public.locations p
    where p.id = new.parent_id
      and p.lab_id = new.lab_id
  ) then
    raise exception 'parent location must belong to the same lab';
  end if;

  if new.id is not null and exists (
    with recursive descendants as (
      select l.id
      from public.locations l
      where l.parent_id = new.id
      union all
      select child.id
      from public.locations child
      join descendants d on child.parent_id = d.id
    )
    select 1 from descendants where id = new.parent_id
  ) then
    raise exception 'location hierarchy cannot contain a cycle';
  end if;

  return new;
end;
$$;

drop trigger if exists locations_enforce_parent on public.locations;
create trigger locations_enforce_parent
before insert or update of lab_id, parent_id on public.locations
for each row execute function public.enforce_location_parent();

-- equipment의 학급-lab-위치-작성자 무결성 및 학생 쓰기 보호.
-- 학생은 직접 UPDATE를 하더라도 안전 수칙/작성자/병합/숨김/학급 필드를 바꿀 수 없다.
create or replace function public.guard_equipment_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 학급의 lab과 위치의 lab이 일치해야 한다.
  if not exists (
    select 1
    from public.classes c
    join public.locations l on l.lab_id = c.lab_id
    where c.id = new.class_id
      and l.id = new.location_id
  ) then
    raise exception 'equipment location must belong to the class lab';
  end if;

  -- 작성 학생은 같은 학급의 학생이어야 한다.
  if new.author_student_id is not null and not exists (
    select 1
    from public.students s
    where s.id = new.author_student_id
      and s.class_id = new.class_id
  ) then
    raise exception 'author student must belong to the equipment class';
  end if;

  -- 병합 대상은 같은 학급의 다른 기자재여야 한다.
  if new.merged_into_id is not null and not exists (
    select 1
    from public.equipment e
    where e.id = new.merged_into_id
      and e.class_id = new.class_id
  ) then
    raise exception 'merged_into equipment must belong to the same class';
  end if;

  -- 서비스 롤/마이그레이션(auth.uid() is null)은 관리 작업으로 허용한다.
  -- 교사가 아닌 인증 사용자(학생)는 보호 필드를 변경할 수 없다.
  if auth.uid() is not null and not public.is_class_teacher(new.class_id) then
    if not public.is_class_member(new.class_id) then
      raise exception 'permission denied for class equipment';
    end if;

    if exists (
      select 1 from public.classes c
      where c.id = new.class_id and c.archived
    ) then
      raise exception 'archived class is read-only';
    end if;

    if not exists (
      select 1 from public.locations l
      where l.id = new.location_id and l.active
    ) then
      raise exception 'students cannot use an inactive location';
    end if;

    if tg_op = 'INSERT' then
      -- 학생 직접 INSERT 정책은 없지만, RPC 경로에서도 방어적으로 강제한다.
      new.author_student_id := public.current_student_id(new.class_id);
      select s.student_name, s.student_number
        into new.author_name, new.author_number
      from public.students s
      where s.id = new.author_student_id;
      new.safety_note := null;
      new.is_merged := false;
      new.merged_into_id := null;
      new.is_hidden := false;
    else
      if old.author_student_id is distinct from public.current_student_id(new.class_id)
         or old.is_merged
         or old.is_hidden then
        raise exception 'students can modify only their own unmerged visible equipment';
      end if;

      new.class_id := old.class_id;
      new.author_student_id := old.author_student_id;
      new.author_name := old.author_name;
      new.author_number := old.author_number;
      new.safety_note := old.safety_note;
      new.is_merged := old.is_merged;
      new.merged_into_id := old.merged_into_id;
      new.is_hidden := old.is_hidden;
      new.created_by := old.created_by;
      new.created_at := old.created_at;
    end if;
  end if;

  if new.created_by is null then
    new.created_by := auth.uid();
  end if;

  return new;
end;
$$;

drop trigger if exists equipment_guard_write on public.equipment;
create trigger equipment_guard_write
before insert or update on public.equipment
for each row execute function public.guard_equipment_write();

-- equipment_categories.category_id는 해당 학급 교사 소유여야 한다.
create or replace function public.enforce_equipment_category_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.categories cat
    join public.classes c on c.teacher_id = cat.teacher_id
    where cat.id = new.category_id
      and c.id = new.class_id
  ) then
    raise exception 'category must belong to the class teacher';
  end if;
  return new;
end;
$$;

drop trigger if exists equipment_categories_enforce_owner on public.equipment_categories;
create trigger equipment_categories_enforce_owner
before insert or update of category_id, class_id on public.equipment_categories
for each row execute function public.enforce_equipment_category_owner();

-- 기자재 사진은 1~5장, 대표 사진은 정확히 1장이어야 한다 (트랜잭션 커밋 시 검사).
create or replace function public.check_equipment_photo_rules(p_equipment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_representatives integer;
begin
  -- 같은 트랜잭션에서 기자재가 삭제된 경우는 검사하지 않는다.
  if not exists (select 1 from public.equipment e where e.id = p_equipment_id) then
    return;
  end if;

  select count(*),
         count(*) filter (where p.is_representative)
    into v_count, v_representatives
  from public.equipment_photos p
  where p.equipment_id = p_equipment_id;

  if v_count < 1 or v_count > 5 then
    raise exception 'equipment must have between 1 and 5 public photos';
  end if;

  if v_representatives <> 1 then
    raise exception 'equipment must have exactly one representative photo';
  end if;
end;
$$;

create or replace function public.enforce_equipment_photo_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_equipment_photo_rules(
    coalesce(new.equipment_id, old.equipment_id)
  );
  return null;
end;
$$;

create or replace function public.enforce_equipment_has_photos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_equipment_photo_rules(new.id);
  return null;
end;
$$;

drop trigger if exists equipment_photos_enforce_rules on public.equipment_photos;
create constraint trigger equipment_photos_enforce_rules
after insert or update or delete on public.equipment_photos
deferrable initially deferred
for each row execute function public.enforce_equipment_photo_rules();

drop trigger if exists equipment_enforce_has_photos on public.equipment;
create constraint trigger equipment_enforce_has_photos
after insert on public.equipment
deferrable initially deferred
for each row execute function public.enforce_equipment_has_photos();

-- updated_at 트리거
drop trigger if exists labs_set_updated_at on public.labs;
create trigger labs_set_updated_at before update on public.labs
for each row execute function public.set_updated_at();

drop trigger if exists classes_set_updated_at on public.classes;
create trigger classes_set_updated_at before update on public.classes
for each row execute function public.set_updated_at();

drop trigger if exists locations_set_updated_at on public.locations;
create trigger locations_set_updated_at before update on public.locations
for each row execute function public.set_updated_at();

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at before update on public.categories
for each row execute function public.set_updated_at();

drop trigger if exists students_set_updated_at on public.students;
create trigger students_set_updated_at before update on public.students
for each row execute function public.set_updated_at();

drop trigger if exists equipment_set_updated_at on public.equipment;
create trigger equipment_set_updated_at before update on public.equipment
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. 학급 코드 생성 (RPC 내부 전용)
-- ---------------------------------------------------------------------------
create or replace function public.generate_class_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_bytes bytea;
  v_chars constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  v_code text := '';
  i integer;
begin
  -- gen_random_uuid()는 pg_catalog 내장 함수이며 128비트 난수를 제공한다.
  v_bytes := uuid_send(gen_random_uuid());
  for i in 0..5 loop
    v_code := v_code || substr(v_chars, (get_byte(v_bytes, i) % 36) + 1, 1);
  end loop;
  return v_code;
end;
$$;
