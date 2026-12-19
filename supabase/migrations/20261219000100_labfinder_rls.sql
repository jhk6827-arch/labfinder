-- LabFinder P0 RLS policies and least-privilege grants
-- 원칙:
--   * 모든 public 테이블 RLS 활성화
--   * anon 롤은 테이블/함수 직접 접근 불가 (학생도 Supabase 익명 로그인 후 authenticated 롤 사용)
--   * 교사 = 비익명 email 인증 사용자. 익명 학생은 교사 정책을 통과할 수 없다.
--   * 학생 쓰기는 security definer RPC로만 수행한다 (직접 테이블 쓰기 정책 없음).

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
--    학생 생성·수정·삭제는 save_equipment / delete_equipment RPC로만 수행한다.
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

-- 학생의 equipment 직접 UPDATE/DELETE 정책은 두지 않는다.
-- 학생 쓰기는 save_equipment / delete_equipment RPC(security definer)로만 수행하며,
-- RPC가 작성자·학급·병합·숨김·보관 학급 조건을 검증한다.
-- (과거 버전에서 생성된 정책이 남아 있을 수 있으므로 명시적으로 제거한다.)
drop policy if exists equipment_author_update on public.equipment;
drop policy if exists equipment_author_delete on public.equipment;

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
-- 10. 최소 권한 grants (LabFinder 테이블/함수로만 한정)
--     같은 public 스키마의 다른 앱 테이블·함수 권한은 건드리지 않는다.
-- ---------------------------------------------------------------------------
-- anon 롤은 LabFinder 테이블에 직접 접근하지 못한다.
revoke all on table
  public.labs,
  public.classes,
  public.categories,
  public.locations,
  public.students,
  public.class_members,
  public.equipment,
  public.equipment_categories,
  public.equipment_aliases,
  public.equipment_photos
from anon;

-- authenticated는 테이블 접근은 가능하지만 실제 행 접근은 RLS가 결정한다.
grant select, insert, update, delete on table
  public.labs,
  public.classes,
  public.categories,
  public.locations,
  public.students,
  public.class_members,
  public.equipment,
  public.equipment_categories,
  public.equipment_aliases,
  public.equipment_photos
to authenticated;

-- service_role은 RLS를 우회하지만 테이블 권한은 별도로 필요하다(점검·운영 스크립트용).
grant select, insert, update, delete on table
  public.labs,
  public.classes,
  public.categories,
  public.locations,
  public.students,
  public.class_members,
  public.equipment,
  public.equipment_categories,
  public.equipment_aliases,
  public.equipment_photos
to service_role;

-- LabFinder 함수는 public/anon의 기본 실행 권한을 회수한다.
revoke all on function public.is_teacher() from public, anon;
revoke all on function public.is_class_teacher(uuid) from public, anon;
revoke all on function public.is_class_member(uuid) from public, anon;
revoke all on function public.current_student_id(uuid) from public, anon;
revoke all on function public.try_uuid(text) from public, anon;
revoke all on function public.generate_class_code() from public, anon;
revoke all on function public.set_updated_at() from public, anon;
revoke all on function public.enforce_class_lab_owner() from public, anon;
revoke all on function public.enforce_location_parent() from public, anon;
revoke all on function public.guard_equipment_write() from public, anon;
revoke all on function public.enforce_equipment_category_owner() from public, anon;
revoke all on function public.check_equipment_photo_rules(uuid) from public, anon;
revoke all on function public.enforce_equipment_photo_rules() from public, anon;
revoke all on function public.enforce_equipment_has_photos() from public, anon;
revoke all on function public.bootstrap_teacher(text) from public, anon;
revoke all on function public.create_class(text) from public, anon;
revoke all on function public.regenerate_class_code(uuid) from public, anon;
revoke all on function public.join_class(text, text, text) from public, anon;
revoke all on function public.save_equipment(
  uuid, uuid, uuid, text, text, text, uuid[], text[], text[], text[], integer, text
) from public, anon;
revoke all on function public.delete_equipment(uuid) from public, anon;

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