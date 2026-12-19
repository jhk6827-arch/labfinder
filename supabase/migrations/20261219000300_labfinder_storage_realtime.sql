-- LabFinder P0 Storage buckets/policies and Realtime publication

-- ---------------------------------------------------------------------------
-- 1. Private buckets
--   equipment-photos: {class_id}/{...}
--   floor-plans:      {lab_id}/{...}
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values
  ('equipment-photos', 'equipment-photos', false),
  ('floor-plans', 'floor-plans', false)
on conflict (id) do update set public = false;

-- ---------------------------------------------------------------------------
-- 2. storage.objects RLS
--    storage.foldername(name)[1] = 첫 번째 폴더
-- ---------------------------------------------------------------------------

-- equipment-photos: 교사는 자기 학급 폴더 전체 관리
drop policy if exists equipment_photos_teacher_all on storage.objects;
create policy equipment_photos_teacher_all on storage.objects
for all to authenticated
using (
  bucket_id = 'equipment-photos'
  and public.is_class_teacher(
    public.try_uuid((storage.foldername(storage.objects.name))[1])
  )
)
with check (
  bucket_id = 'equipment-photos'
  and public.is_class_teacher(
    public.try_uuid((storage.foldername(storage.objects.name))[1])
  )
);

-- equipment-photos: 학생은 자기 학급 폴더 읽기
drop policy if exists equipment_photos_member_select on storage.objects;
create policy equipment_photos_member_select on storage.objects
for select to authenticated
using (
  bucket_id = 'equipment-photos'
  and public.is_class_member(
    public.try_uuid((storage.foldername(storage.objects.name))[1])
  )
);

-- equipment-photos: 학생은 자기 학급 폴더 업로드 (보관 학급 제외)
-- 학생에게 UPDATE/DELETE 정책을 주지 않으므로 기존 객체 덮어쓰기·삭제는 불가.
drop policy if exists equipment_photos_member_insert on storage.objects;
create policy equipment_photos_member_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'equipment-photos'
  and public.is_class_member(
    public.try_uuid((storage.foldername(storage.objects.name))[1])
  )
  and not exists (
    select 1
    from public.classes c
    where c.id = public.try_uuid((storage.foldername(storage.objects.name))[1])
      and c.archived
  )
);

-- floor-plans: 교사는 자기 lab 폴더 전체 관리
drop policy if exists floor_plans_teacher_all on storage.objects;
create policy floor_plans_teacher_all on storage.objects
for all to authenticated
using (
  bucket_id = 'floor-plans'
  and public.is_teacher()
  and exists (
    select 1
    from public.labs l
    where l.id = public.try_uuid((storage.foldername(storage.objects.name))[1])
      and l.teacher_id = auth.uid()
  )
)
with check (
  bucket_id = 'floor-plans'
  and public.is_teacher()
  and exists (
    select 1
    from public.labs l
    where l.id = public.try_uuid((storage.foldername(storage.objects.name))[1])
      and l.teacher_id = auth.uid()
  )
);

-- floor-plans: 학생은 자기 학급 lab의 평면도 읽기만 가능
drop policy if exists floor_plans_member_select on storage.objects;
create policy floor_plans_member_select on storage.objects
for select to authenticated
using (
  bucket_id = 'floor-plans'
  and exists (
    select 1
    from public.classes c
    where c.lab_id = public.try_uuid((storage.foldername(storage.objects.name))[1])
      and public.is_class_member(c.id)
  )
);

-- ---------------------------------------------------------------------------
-- 3. Realtime: RLS가 적용되는 postgres_changes 대상 테이블 등록
-- ---------------------------------------------------------------------------
alter table public.equipment replica identity full;
alter table public.equipment_photos replica identity full;
alter table public.equipment_categories replica identity full;
alter table public.equipment_aliases replica identity full;

do $$
declare
  v_table text;
  v_all_tables boolean;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  select p.puballtables into v_all_tables
  from pg_publication p
  where p.pubname = 'supabase_realtime';

  if not v_all_tables then
    foreach v_table in array array[
      'equipment',
      'equipment_photos',
      'equipment_categories',
      'equipment_aliases'
    ] loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format(
          'alter publication supabase_realtime add table public.%I',
          v_table
        );
      end if;
    end loop;
  end if;
end;
$$;