# 랩파인더(LabFinder) P0 Supabase 구현

이 디렉터리는 **Supabase hosted PostgreSQL에서 바로 실행 가능한 SQL**과 로컬 개발 설정을 포함한다. Next.js 앱 소스는 저장소 루트의 `src/`에 있으며, 전체 재현 절차는 루트의 `docs/DEPLOYMENT.md`를 참고한다.

## 파일 구성

| 파일 | 내용 |
|---|---|
| `migrations/20261219000000_labfinder_schema.sql` | 테이블, FK/CHECK/UNIQUE, 무결성 트리거, 사진 1~5장·대표 1장 제약, RLS 헬퍼 함수 |
| `migrations/20261219000100_labfinder_rls.sql` | 전 테이블 RLS 활성화, 교사/학생 정책, 최소 권한 GRANT |
| `migrations/20261219000200_labfinder_rpc.sql` | 앱이 호출하는 RPC 7종 + 오류 코드 |
| `migrations/20261219000300_labfinder_storage_realtime.sql` | private 버킷 2개, `storage.objects` 정책, Realtime publication |
| `config.toml` | Supabase CLI 로컬 설정, 익명 로그인 활성화 |
| `seed.sql` | `auth.users`를 만들지 않는 데모 데이터 함수 |

## 1. 적용 방법

### Hosted Supabase

방법 A — SQL Editor:

1. `migrations/` 파일을 **파일명 순서대로** SQL Editor에서 실행한다.
2. 필요하면 `seed.sql`을 실행해 데모 함수를 만든다. 데모 데이터 자체는 교사 로그인 후 `select * from public.seed_demo_data();`로 생성한다.

방법 B — Supabase CLI:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

`db push`는 마이그레이션만 적용한다. 데모 데이터가 필요하면 SQL Editor에서 `seed.sql`과 `seed_demo_data()`를 별도 실행한다.

### 로컬 개발

```bash
supabase start
supabase db reset   # migrations + seed.sql 적용
supabase status     # API URL, anon key 확인
```

로컬 Studio: `http://127.0.0.1:54323`, 메일 테스트(Inbucket): `http://127.0.0.1:54324`.

## 2. Next.js 환경변수 (`@supabase/ssr`)

앱 루트의 `.env.local`에 설정한다. 템플릿은 루트의 `.env.example`에 있다.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
# 새 API key 체계를 쓰면 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY를 사용할 수도 있다.
```

로컬은 `supabase status`가 출력하는 URL/anon key를 사용한다.

- 브라우저/서버 클라이언트는 `@supabase/ssr`의 `createBrowserClient` / `createServerClient`를 사용하고, 미들웨어에서 세션 쿠키를 갱신한다.
- `SUPABASE_SERVICE_ROLE_KEY`는 P0에 필요 없다. 사용하더라도 서버 전용이며 브라우저에 노출하면 안 된다.
- 교사: `supabase.auth.signInWithPassword({ email, password })` (최초 계정은 `signUp`).
- 학생: `supabase.auth.signInAnonymously()` 후 `join_class` 호출. 익명 사용자도 Supabase에서는 `authenticated` 롤이지만 JWT의 `is_anonymous=true`로 교사 권한과 분리된다.

## 3. 앱 연동 RPC 계약

모든 함수는 `supabase.rpc('<name>', { ... })`로 호출한다. 파라미터 이름은 아래와 정확히 같아야 한다.

| 함수 | 파라미터 | 반환 |
|---|---|---|
| `bootstrap_teacher` | `p_lab_name text default '우리 학교 과학실'` | `uuid` (lab_id). 이미 lab이 있으면 첫 lab_id |
| `create_class` | `p_name text` | `table(id uuid, code text, name text, lab_id uuid)` |
| `regenerate_class_code` | `p_class_id uuid` | `text` (새 6자리 코드) |
| `join_class` | `p_code text, p_student_number text, p_student_name text` | `table(class_id uuid, class_name text, student_id uuid, lab_id uuid)` |
| `save_equipment` | 아래 참조 | `uuid` (equipment_id) |
| `delete_equipment` | `p_equipment_id uuid` | `void` |
| `current_student_id` | `p_class_id uuid` | `uuid` |
| `is_class_member` | `p_class_id uuid` | `boolean` |
| `is_class_teacher` | `p_class_id uuid` | `boolean` |

### `save_equipment` 파라미터

```text
p_equipment_id        uuid      -- null이면 생성, 값이 있으면 해당 기자재 전체 교체
p_class_id            uuid
p_location_id         uuid
p_name                text
p_description         text
p_experiment_topic   text
p_category_ids        uuid[]    -- 1개 이상, 모두 해당 교사 소유
p_aliases             text[]    -- equipment_aliases.kind='alias'
p_tags                text[]    -- equipment_aliases.kind='tag'
p_photo_paths         text[]    -- storage path 1~5개, '{class_id}/...' 형식
p_representative_index integer  -- p_photo_paths의 0-based index
p_safety_note         text      -- default null. 학생이 보내면 무시/보존
```

동작 규칙:

- 생성 시 학생 작성자는 `class_members`의 현재 학생으로 서버가 확정한다. 교사 생성은 `author_student_id=null`, `author_name='선생님'`이다.
- 수정 시 교사는 학급 내 모든 기자재, 학생은 **본인 작성 + `is_merged=false` + `is_hidden=false`** 자료만 가능하다.
- 학생이 `p_safety_note`를 보내도 생성 시에는 `null`, 수정 시에는 기존 값이 보존된다. 안전 수칙은 교사만 변경할 수 있다.
- 카테고리·별칭·태그·사진은 전달된 배열로 **전체 교체**된다.
- 사진은 1~5장, 대표 사진 정확히 1장이다. DB의 deferred 제약 트리거가 최종 상태를 검사한다.
- `p_photo_paths`는 Storage 업로드 후 얻은 경로 배열이다. 경로의 첫 폴더는 반드시 `p_class_id`여야 한다.
- **재시도 멱등성:** `p_equipment_id=null`일 때 같은 사용자·학급에 동일한 사진 경로 집합을 가진 기자재가 이미 있으면 새 행을 만들지 않고 기존 id를 반환한다. 업로드 성공 후 경로 배열을 보존했다가 같은 배열로 재시도하면 응답 유실 시에도 중복 생성되지 않는다.
- DB는 Storage 객체를 삭제하지 않는다. 사진 교체·기자재 삭제 후 더 이상 참조하지 않는 객체는 앱/교사가 정리한다. 학생은 Storage 삭제 권한이 없으므로 고아 객체가 남을 수 있다.

### 오류 코드

PostgREST `error.code`(SQLSTATE)로 분기한다.

| 코드 | 의미 |
|---|---|
| `LF401` | 로그인/인증 필요 |
| `LF403` | 권한 없음, 다른 학급, 본인 단독 자료 아님, 교사 전용 동작 |
| `LF404` | 학급 코드 또는 기자재 없음 |
| `LF409` | 학번은 있으나 이름이 기존 명단과 불일치 |
| `LF410` | 보관된 학급 |
| `LF422` | 필수값·카테고리·사진·위치·경로 검증 실패 |
| `LF500` | 학급 코드 발급 실패 |

## 4. 데이터 모델과 격리

- `labs(teacher_id, name, floor_plan_path)` — 교사의 실험실. `floor_plan_path`는 `{lab_id}/...`.
- `classes(teacher_id, lab_id, name, code, archived)` — 6자리 영문 대문자+숫자 코드.
- `locations(lab_id, parent_id, kind, name, x, y, sort_order, active)` — 가구·구역/세부 수납공간. 같은 교사의 학급들이 공유.
- `categories(teacher_id, name, sort_order, active)` — 같은 교사의 학급들이 공유. 학생은 생성 불가.
- `students(class_id, student_number, student_name)` — `unique(class_id, student_number)`. **`user_id` 컬럼은 없다.**
- `class_members(class_id, student_id, user_id, joined_at)` — 학생과 `auth.users`의 연결. PK `(class_id,user_id)`, unique `(class_id,student_id)`.
- `equipment` — 학급별 기자재. `author_student_id`는 nullable, `author_name`/`author_number`는 표시용 비정규화 값. `is_merged=true`는 병합된 공동 자료, `merged_into_id`가 있으면 다른 자료에 흡수된 행이다.
- `equipment_categories(equipment_id, category_id, class_id)`.
- `equipment_aliases(equipment_id, class_id, kind, value)` — `kind`는 `alias` 또는 `tag`.
- `equipment_photos(equipment_id, class_id, storage_path, is_representative, sort_order)`.

격리 원칙:

- 학생은 `class_members`로 연결된 자기 학급만 조회한다. 다른 학급의 기자재·학생·사진·Realtime 이벤트는 RLS로 차단된다.
- 학생에게 `is_hidden=true` 기자재와 `merged_into_id`가 있는 흡수 행은 보이지 않는다.
- `labs`/`locations`/`categories`는 교사 소유 범위에서 여러 학급이 공유한다.
- 교사는 자기 lab/class 전체를 관리한다. 교사 판별은 JWT의 비익명·email 클레임으로 하며, 익명 학생은 교사 정책을 통과할 수 없다.

## 5. Storage

| 버킷 | 공개 | 경로 규칙 | 권한 |
|---|---|---|---|
| `equipment-photos` | private | `{class_id}/<파일>` | 학생: 자기 학급 읽기/업로드. 교사: 자기 학급 관리 |
| `floor-plans` | private | `{lab_id}/<파일>` | 학생: 자기 학급 lab 읽기. 교사: 자기 lab 관리 |

- 버킷이 private이므로 앱은 `createSignedUrl` 또는 인증된 download로 이미지를 표시한다.
- 학생 업로드 예: `supabase.storage.from('equipment-photos').upload(`${classId}/${crypto.randomUUID()}.jpg`, file)`.
- 학생은 객체 UPDATE/DELETE 권한이 없다. 교사만 기존 객체를 교체·삭제할 수 있다.
- `save_equipment`는 경로 첫 폴더가 학급 id인지 다시 검증한다.

## 6. Realtime

`supabase_realtime` publication에 다음을 등록했다.

- `equipment`
- `equipment_photos`
- `equipment_categories`
- `equipment_aliases`

모두 `replica identity full`이며, `postgres_changes`에도 각 테이블의 SELECT RLS가 적용된다. 앱은 `class_id=eq.<현재 학급>` 필터를 함께 사용한다.

```ts
supabase
  .channel(`class:${classId}`)
  .on('postgres_changes',
      { event: '*', schema: 'public', table: 'equipment', filter: `class_id=eq.${classId}` },
      payload => { /* 목록/지도 캐시만 갱신. 작성 중 폼 state는 건드리지 않음 */ })
  .subscribe()
```

## 7. 보안 점검 요약

- 모든 `public` 테이블에 RLS를 활성화했다. `anon` 롤의 테이블/함수 권한은 회수했다.
- `security definer` 함수는 모두 `set search_path = ''`로 고정하고 테이블을 `public.`으로 정규화했다. 가능한 함수는 `auth.uid()`를 검증한다.
- 함수 EXECUTE는 `public`/`anon`에서 회수하고 앱에 필요한 RPC와 RLS 헬퍼만 `authenticated`에 명시적으로 부여했다. 트리거 전용 함수와 `generate_class_code()`는 직접 실행 권한이 없다.
- 교사 전용 RLS/RPC는 `is_teacher()`를 사용한다. 익명 학생이 `labs`/`classes`/`categories`를 직접 INSERT해 교사가 되는 경로를 막는다.
- 학생의 `equipment` 직접 UPDATE/DELETE는 RLS로 본인·미병합·미숨김 행만 허용하고, 트리거가 `safety_note`, 작성자, 병합/숨김, `class_id` 등 보호 필드를 강제로 보존한다. 일반 등록/수정은 `save_equipment` 사용을 권장한다.
- `equipment`와 하위 테이블의 `(equipment_id, class_id)` 복합 FK, 카테고리 소유 트리거, 위치-lab 트리거로 교차 학급/교차 교사 참조를 막는다.
- 학급 코드는 36^6 조합이지만 DB만으로 무제한 대입을 막을 수는 없다. 운영 시 앱/엣지에서 `join_class` 호출 rate limit을 적용하고, 코드는 교사가 관리한다. 코드 재발급은 새 접속만 막으며 기존 `class_members`는 유지된다.
- `join_class`의 학번+이름은 강한 본인 인증이 아니라 수업용 식별 절차다. 같은 학번은 같은 이름만 허용해 다른 이름으로 기존 학번을 가로채는 것을 막는다.

## 8. 운영 메모

- `archived=true` 학급은 학생 신규 입장과 `save_equipment`/`delete_equipment`가 차단된다. 기존 자료는 읽기 전용으로 남는다.
- 사용 중지한 카테고리도 기존 기자재 표시를 위해 학생 조회는 허용된다. 신규 등록 화면에서는 앱이 `active=true`만 선택지로 보여준다.
- `save_equipment`와 `delete_equipment`는 Storage 객체를 삭제하지 않는다.
- 직접 SQL로 `equipment`를 INSERT할 때는 같은 트랜잭션에 사진 1~5장과 대표 사진 1장을 넣어야 한다. deferred 제약은 커밋 시 검사된다.
- 데모 함수 `seed_demo_data()`는 lab·기본 카테고리·데모 학급·위치·학생 명단만 만든다. 기자재는 실제 사진 업로드 후 앱에서 등록한다.