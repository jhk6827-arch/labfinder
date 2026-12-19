-- LabFinder P0 RLS policies and least-privilege grants
-- 원칙:
--   * 모든 public 테이블 RLS 활성화
--   * anon 롤은 테이블/함수 직접 접근 불가 (학생도 Supabase 익명 로그인 후 authenticated 롤 사용)
--   * 교사 = 비익명 email 인증 사용자. 익명 학생은 교사 정책을 통과할 수 없다.
--   * 학생 쓰기는 기본적으로 security definer RPC로만 수행하고,
--     equipment 직접 UPDATE/DELETE만 본인·미병합·미숨김 행에 한해 허용한다.

-- ---------------------------------------------------------------------------
-- 1. RLS 활성화
-- ---------------------------------------------------------------------------
alter table public.labs enable row level security;
alter table public.classes enable row level security;
alter table public.locations enable row level security;
alter table public.categories enable row level security;
alter table public.students enable row level security;
alter table public.class_members enable row level security;
alter table public.equipment enable row level security;
alter table public.equipment_categories enable row level security;
alter table public.equipment_aliases enable row level security;
alter table public.equipment_photos enable row level security;

-- ---------------------------------------------------------------------------
-- 2. labs: 교사는 자기 lab, 학생은 자기 학급이 속한 lab 조회
-- ---------------------------------------------------------------------------
drop policy if exists labs_teacher_all on public.labs;
create policy labs_teacher_all on public.labs
for all to authenticated
using (public.is_teacher() and teacher_id = auth.uid())
with check (public.is_teacher() and teacher_id = auth.uid());

drop policy if exists labs_member_select on public.labs;
create policy labs_member_select on public.labs
for select to authenticated
using (
  exists (
    select 1
    from public.classes c
    where c.lab_id = labs.id
      and public.is_class_member(c.id)
  )
);

-- ---------------------------------------------------------------------------
-- 3. classes: 교사는 자기 학급, 학생은 자신이 속한 학급만 조회
-- ---------------------------------------------------------------------------
drop policy if exists classes_teacher_all on public.classes;
create policy classes_teacher_all on public.classes
for all to authenticated
using (public.is_teacher() and teacher_id = auth.uid())
with check (public.is_teacher() and teacher_id = auth.uid());

drop policy if exists classes_member_select on public.classes;
create policy classes_member_select on public.classes
for select to authenticated
using (public.is_class_member(id));

-- ---------------------------------------------------------------------------
-- 4. locations: 교사는 자기 lab 전체, 학생은 자기 학급 lab의 활성 위치만
-- ---------------------------------------------------------------------------
drop policy if exists locations_teacher_all on public.locations;
create policy locations_teacher_all on public.locations
for all to authenticated
using (
  public.is_teacher()
  and exists (
    select 1 from public.labs l
    where l.id = locations.lab_id
      and l.teacher_id = auth.uid()
  )
)
with check (
  public.is_teacher()
  and exists (
    select 1 from public.labs l
    where l.id = locations.lab_id
      and l.teacher_id = auth.uid()
  )
);

drop policy if exists locations_member_select on public.locations;
create policy locations_member_select on public.locations
for select to authenticated
using (
  active
  and exists (
    select 1
    from public.classes c
    where c.lab_id = locations.lab_id
      and public.is_class_member(c.id)
  )
);

-- ---------------------------------------------------------------------------
-- 5. categories: 교사는 자기 카테고리, 학생은 자기 학급 교사의 카테고리 조회
--    (사용 중지 카테고리도 기존 자료 표시를 위해 조회는 허용한다.
--     신규 등록 선택지는 앱에서 active=true만 노출한다.)
-- ---------------------------------------------------------------------------
drop policy if exists categories_teacher_all on public.categories;
create policy categories_teacher_all on public.categories
for all to authenticated
using (public.is_teacher() and teacher_id = auth.uid())
with check (public.is_teacher() and teacher_id = auth.uid());

drop policy if exists categories_member_select on public.categories;
create policy categories_member_select on public.categories
for select to authenticated
using (
  exists (
    select 1
    from public.classes c
    where c.teacher_id = categories.teacher_id
      and public.is_class_member(c.id)
  )
);

-- ---------------------------------------------------------------------------
-- 6. students: 교사는 자기 학급 전체, 학생은 같은 학급 학생만 조회
--    학생 생성/연결은 join_class RPC로만 수행한다.
-- ---------------------------------------------------------------------------
drop policy if exists students_teacher_all on public.students;
create policy students_teacher_all on public.students
for all to authenticated
using (public.is_class_teacher(class_id))
with check (public.is_class_teacher(class_id));

drop policy if exists students_member_select on public.students;
create policy students_member_select on public.students
for select to authenticated
using (public.is_class_member(class_id));

-- ---------------------------------------------------------------------------
-- 7. class_members: 교사는 자기 학급 전체, 학생은 본인 연결 행만 조회
--    연결 생성/변경은 join_class RPC로만 수행한다.
-- ---------------------------------------------------------------------------
drop policy if exists class_members_teacher_all on public.class_members;
create policy class_members_teacher_all on public.class_members
for all to authenticated
using (public.is_class_teacher(class_id))
with check (public.is_class_teacher(class_id));

drop policy if exists class_members_self_select on public.class_members;
create policy class_members_self_select on public.class_members
for select to authenticated
using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 8. equipment
--    교사: 자기 학급 전체 관리
--    학생: 자기 학급 + 숨김 아님 + 다른 기자재에 병합되지 않은 행만 조회
--          본인 작성 & is_merged=false & 숨김 아님 행만 직접 수정/삭제
--    학생 생성은 save_equipment RPC로만 수행한다.
-- ---------------------------------------------------------------------------
drop policy if exists equipment_teacher_all on public.equipment;
create policy equipment_teacher_all on public.equipment
for all to authenticated
using (public.is_class_teacher(class_id))
with check (public.is_class_teacher(class_id));

drop policy if exists equipment_member_select on public.equipment;
create policy equipment_member_select on public.equipment
for select to authenticated
using (
  public.is_class_member(class_id)
  and is_hidden = false
  and merged_into_id is null
);

drop policy if exists equipment_author_update on public.equipment;
create policy equipment_author_update on public.equipment
for update to authenticated
using (
  public.is_class_member(class_id)
  and author_student_id = public.current_student_id(class_id)
  and is_merged = false
  and is_hidden = false
  and not exists (
    select 1 from public.classes c
    where c.id = class_id and c.archived
  )
)
with check (
  public.is_class_member(class_id)
  and author_student_id = public.current_student_id(class_id)
  and is_merged = false
  and is_hidden = false
  and not exists (
    select 1 from public.classes c
    where c.id = class_id and c.archived
  )
);

drop policy if exists equipment_author_delete on public.equipment;
create policy equipment_author_delete on public.equipment
for delete to authenticated
using (
  public.is_class_member(class_id)
  and author_student_id = public.current_student_id(class_id)
  and is_merged = false
  and is_hidden = false
  and not exists (
    select 1 from public.classes c
    where c.id = class_id and c.archived
  )
);

-- ---------------------------------------------------------------------------
-- 9. equipment_categories / aliases / photos
--    교사: 자기 학급 전체 관리
--    학생: equipment RLS상 보이는 기자재의 하위 행만 조회
--    학생 쓰기는 save_equipment RPC로만 수행한다.
-- ---------------------------------------------------------------------------
drop policy if exists equipment_categories_teacher_all on public.equipment_categories;
create policy equipment_categories_teacher_all on public.equipment_categories
for all to authenticated
using (public.is_class_teacher(class_id))
with check (public.is_class_teacher(class_id));

drop policy if exists equipment_categories_member_select on public.equipment_categories;
create policy equipment_categories_member_select on public.equipment_categories
for select to authenticated
using (
  public.is_class_member(class_id)
  and exists (
    select 1 from public.equipment e
    where e.id = equipment_categories.equipment_id
  )
);

drop policy if exists equipment_aliases_teacher_all on public.equipment_aliases;
create policy equipment_aliases_teacher_all on public.equipment_aliases
for all to authenticated
using (public.is_class_teacher(class_id))
with check (public.is_class_teacher(class_id));

drop policy if exists equipment_aliases_member_select on public.equipment_aliases;
create policy equipment_aliases_member_select on public.equipment_aliases
for select to authenticated
using (
  public.is_class_member(class_id)
  and exists (
    select 1 from public.equipment e
    where e.id = equipment_aliases.equipment_id
  )
);

drop policy if exists equipment_photos_teacher_all on public.equipment_photos;
create policy equipment_photos_teacher_all on public.equipment_photos
for all to authenticated
using (public.is_class_teacher(class_id))
with check (public.is_class_teacher(class_id));

drop policy if exists equipment_photos_member_select on public.equipment_photos;
create policy equipment_photos_member_select on public.equipment_photos
for select to authenticated
using (
  public.is_class_member(class_id)
  and exists (
    select 1 from public.equipment e
    where e.id = equipment_photos.equipment_id
  )
);

-- ---------------------------------------------------------------------------
-- 10. 최소 권한 grants
-- ---------------------------------------------------------------------------
-- anon 롤은 어떤 public 테이블/함수도 직접 호출하지 못한다.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
revoke all on all functions in schema public from public;

-- authenticated는 테이블 접근은 가능하지만 실제 행 접근은 RLS가 결정한다.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;

-- RLS 정책과 스토리지 정책이 호출하는 헬퍼만 명시적으로 EXECUTE 부여.
grant execute on function public.is_teacher() to authenticated;
grant execute on function public.is_class_teacher(uuid) to authenticated;
grant execute on function public.is_class_member(uuid) to authenticated;
grant execute on function public.current_student_id(uuid) to authenticated;
grant execute on function public.try_uuid(text) to authenticated;

-- service_role은 서버 관리 작업용으로 헬퍼 실행을 허용한다 (RLS 자체는 bypass).
grant execute on function public.is_teacher() to service_role;
grant execute on function public.is_class_teacher(uuid) to service_role;
grant execute on function public.is_class_member(uuid) to service_role;
grant execute on function public.current_student_id(uuid) to service_role;
grant execute on function public.try_uuid(text) to service_role;