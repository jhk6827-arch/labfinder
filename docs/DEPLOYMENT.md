# 랩파인더(LabFinder) P0 배포·재현 문서

이 문서는 **GitHub + Supabase + Vercel**로 랩파인더 P0를 처음부터 재현하고, 현재 운영 배포를 유지·재배포하기 위한 절차를 정리한다. 비밀키 값은 문서에 적지 않는다.

## 0. 현재 배포 정보

| 항목 | 값 |
|---|---|
| 운영 URL | <https://labfinder-rho.vercel.app> |
| Vercel 프로젝트 | `labfinder` (팀 `heee11`, 프레임워크 `nextjs`, 리전 `iad1`) |
| 배포 방식 | Vercel CLI 프로덕션 배포 완료. GitHub 자동 배포 연동은 Vercel 대시보드에서 GitHub 연결 후 설정 필요 |
| GitHub 저장소 | <https://github.com/jhk6827-arch/labfinder> (공개, 기본 브랜치 `main`) |
| Supabase 프로젝트 ref | `rqlgehsmhzywmphtutpk` (리전 `ap-northeast-2`, PostgreSQL 17.12) |
| Supabase API URL | `https://rqlgehsmhzywmphtutpk.supabase.co` |
| 교사 테스트 계정 | `teacher1@labfinder.app` / `LabFinder2026!` (시험용) |
| 최종 E2E 학급 A | `E2E 2학년 A CH6W`, 코드 `HWY188` |
| 최종 E2E 학급 B | `E2E 2학년 B CH6W`, 코드 `NJW8HB` |
| Supabase Auth Site URL | `https://labfinder-rho.vercel.app` |
| Supabase Auth Redirect URLs | `http://localhost:3000/**`, `https://labfinder-rho.vercel.app/**`, `https://labfinder-puovcje6g-heee11.vercel.app/**` |

최종 E2E 실행 결과는 [E2E-TEST-REPORT.md](E2E-TEST-REPORT.md), 실행 메타데이터는 [e2e-test-summary.json](e2e-test-summary.json)에 있다.

> 운영 DB에는 최종 E2E 데이터(학급 2개, 기자재 3건, 학생 3명, 안전 수칙)가 의도적으로 남아 있다. 위 테스트 계정·학급 코드를 유지하려면 DB를 초기화하지 않는다.

## 1. 사전 준비

- Node.js 20 이상(권장: 최신 LTS), pnpm 11.x
- Git, GitHub CLI(선택)
- Supabase 계정과 새 프로젝트(또는 기존 프로젝트)
- Vercel 계정과 프로젝트(CLI를 쓸 경우 `npm i -g vercel` 또는 `npx vercel`)
- E2E 실행 시 시스템에 설치된 Google Chrome
- Supabase CLI로 마이그레이션을 적용할 경우 Supabase CLI

저장소 받기:

```bash
git clone https://github.com/jhk6827-arch/labfinder.git
cd labfinder
pnpm install
```

## 2. Supabase 구성

### 2-1. 프로젝트 생성

Supabase 대시보드에서 프로젝트를 만든다. 현재 배포는 `ap-northeast-2` 리전을 사용한다. 프로젝트의 **Settings → API**에서 Project URL과 `anon` (publishable) key를 확인한다. `service_role` key는 P0 앱 런타임에 필요하지 않다.

### 2-2. 스키마·RLS·RPC·Storage/Realtime 적용

`supabase/migrations/`의 SQL을 **파일명 순서대로** 적용한다.

| 순서 | 파일 | 내용 |
|---|---|---|
| 1 | `20261219000000_labfinder_schema.sql` | 테이블, FK/CHECK/UNIQUE, 무결성 트리거, 사진 1~5장·대표 1장 제약, RLS 헬퍼 함수 |
| 2 | `20261219000100_labfinder_rls.sql` | 전 테이블 RLS 활성화, 교사/학생 정책, 최소 권한 GRANT |
| 3 | `20261219000200_labfinder_rpc.sql` | 앱이 호출하는 RPC와 SQLSTATE 오류 코드 |
| 4 | `20261219000300_labfinder_storage_realtime.sql` | 비공개 버킷 2개, `storage.objects` 정책, Realtime publication 및 `replica identity full` |

**방법 A — Supabase SQL Editor:** 새 프로젝트에서 1→4번 파일을 순서대로 실행한다. 이 저장소의 운영 프로젝트에는 동일한 마이그레이션이 이미 적용되어 있다.

**방법 B — Supabase CLI:**

```bash
supabase login
supabase link --project-ref <PROJECT_REF>
supabase db push
```

선택 사항: 데모 데이터 함수를 설치하려면 `supabase/seed.sql`을 실행한다. 데모 데이터 자체는 함수 설치 후 SQL Editor에서 `select * from public.seed_demo_data();`로 생성한다. 실제 데이터는 교사가 앱에서 등록한다.

적용 후 확인할 것:

- `storage.buckets`에 `equipment-photos`, `floor-plans`가 있고 둘 다 `public = false`이다.
- `storage.objects` 정책의 폴더 판별식이 `storage.foldername(storage.objects.name)`처럼 **`storage.objects.name`을 명시**한다. (아래 문제 해결 참고)
- `supabase_realtime` publication에 `equipment`, `equipment_photos`, `equipment_categories`, `equipment_aliases`가 등록되어 있다.
- 모든 `public` 테이블에 RLS가 활성화되어 있다.

### 2-3. Auth 설정

Supabase 대시보드 **Authentication → Providers / URL Configuration**에서 설정한다.

1. **Email provider:** 활성화(교사 이메일/비밀번호 로그인·가입).
2. **Anonymous sign-ins:** 활성화. 학생은 익명 로그인으로 `authenticated` 세션을 얻은 뒤 `join_class` RPC로 학급에 연결된다.
3. **Site URL:** 배포 도메인(현재 `https://labfinder-rho.vercel.app`).
4. **Redirect URLs:** 로컬과 배포 도메인을 허용한다.
   - `http://localhost:3000/**`
   - `https://labfinder-rho.vercel.app/**`
   - Vercel 미리보기/불변 배포 URL을 쓸 경우 해당 도메인도 추가(현재 `https://labfinder-puovcje6g-heee11.vercel.app/**`)
5. 이메일 확인을 켠 경우, 교사 가입 메일의 링크는 `/auth/callback`으로 돌아와 세션을 교환한다.

### 2-4. 교사 계정 만들기

1. 배포 URL의 `/teacher/login`에서 **교사 가입** 탭을 선택한다.
2. 이메일과 6자 이상 비밀번호를 입력한다. 이메일 확인이 켜져 있으면 메일함의 인증 링크를 누른 뒤 로그인한다.
3. 로그인 후 `/teacher`에 들어가면 `bootstrap_teacher` RPC가 실험실(`우리 학교 과학실`)과 기본 카테고리 6개를 준비한다.

현재 테스트 계정은 `teacher1@labfinder.app` / `LabFinder2026!`이다. 운영 전에는 비밀번호를 변경하고, 가능하면 공개 문서에 실제 운영 계정을 남기지 않는다.

### 2-5. 데이터 모델과 격리 요약

- `labs(teacher_id, name, floor_plan_path)` — 교사의 실험실, 평면도 경로는 `{lab_id}/...`
- `classes(teacher_id, lab_id, name, code, archived)` — 6자리 영문 대문자+숫자 코드
- `locations(lab_id, parent_id, kind, name, x, y, sort_order, active)` — 가구·수납공간. 같은 교사의 학급이 공유
- `categories(teacher_id, name, sort_order, active)` — 같은 교사의 학급이 공유
- `students(class_id, student_number, student_name)` — `unique(class_id, student_number)`
- `class_members(class_id, student_id, user_id)` — 학생과 `auth.users`의 연결
- `equipment`, `equipment_categories`, `equipment_aliases`, `equipment_photos` — 학급별 기자재와 사진·별칭·태그
- 학생은 `class_members`로 연결된 자기 학급만 조회·쓰기 가능하고, 다른 학급의 기자재·학생·사진·Realtime 이벤트는 RLS와 Storage 정책, Realtime 필터(`class_id=eq.<classId>`)로 차단된다.
- 학생은 `equipment` 직접 쓰기 정책이 제한적이며 일반 등록/수정은 `save_equipment` RPC가 안전 수칙·작성자·병합/숨김 등 보호 필드를 강제한다.
- 기자재는 리프 수납공간(`kind='storage'`, 하위 없음)에만 둘 수 있고, 교사 배치도 저장도 이 규칙을 검증한다.

### 2-6. RPC 계약

| 함수 | 파라미터 | 반환 |
|---|---|---|
| `bootstrap_teacher` | `p_lab_name text default '우리 학교 과학실'` | `uuid` (lab_id) |
| `create_class` | `p_name text` | `table(id, code, name, lab_id)` |
| `regenerate_class_code` | `p_class_id uuid` | `text` (새 6자리 코드) |
| `join_class` | `p_code text, p_student_number text, p_student_name text` | `table(class_id, class_name, student_id, lab_id)` |
| `save_equipment` | `p_equipment_id, p_class_id, p_location_id, p_name, p_description, p_experiment_topic, p_category_ids uuid[], p_aliases text[], p_tags text[], p_photo_paths text[], p_representative_index integer, p_safety_note text default null` | `uuid` (equipment_id) |
| `delete_equipment` | `p_equipment_id uuid` | `void` |
| `current_student_id` | `p_class_id uuid` | `uuid` |
| `is_class_member` | `p_class_id uuid` | `boolean` |
| `is_class_teacher` | `p_class_id uuid` | `boolean` |

SQLSTATE 오류 코드: `LF401`(인증 필요), `LF403`(권한/다른 학급/교사 전용), `LF404`(학급 코드·기자재 없음), `LF409`(학번-이름 불일치), `LF410`(보관 학급), `LF422`(입력 검증 실패), `LF500`(학급 코드 발급 실패). 세부 계약은 [supabase/README.md](../supabase/README.md)를 참고한다.

## 3. 환경 변수

### 로컬 (`.env.local`)

`.env.example`을 복사해 값을 채운다.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<PROJECT_REF>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
# 선택: 서버 전용 관리 스크립트용. P0 런타임에서는 사용하지 않음
SUPABASE_SERVICE_ROLE_KEY=
# 선택: 외부 URL 대상 E2E 실행 시
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000
```

- `NEXT_PUBLIC_*` 값은 빌드 시 브라우저에 포함되는 공개 값이다. 그래도 `anon` key 외의 비밀키를 넣지 않는다.
- `SUPABASE_SERVICE_ROLE_KEY`는 절대 커밋·브라우저 노출·채팅 공유하지 않는다.
- `.env.local`, `.env*`(예외 `.env.example`), `.tools/`, `.vercel/`, `supabase/.temp/`는 `.gitignore`에 포함되어 있다.

### Vercel

Vercel 프로젝트 **Settings → Environment Variables** 또는 CLI로 Production/Preview/Development에 아래를 등록한다.

| 이름 | 필수 | 비고 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 예 | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 예 | Supabase anon/publishable key |

CLI 예시:

```bash
vercel link --scope heee11
vercel env add NEXT_PUBLIC_SUPABASE_URL production --scope heee11
vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY production --scope heee11 --type config
```

> `NEXT_PUBLIC_SUPABASE_ANON_KEY`는 CLI가 자격 증명으로 오인해 입력을 거부할 수 있다. 이때는 `--type config`를 붙이거나 Vercel 대시보드에서 직접 추가한다. `NEXT_PUBLIC_*` 값은 빌드 시 주입되므로 **값을 바꾼 뒤 반드시 재배포**한다.

## 4. 로컬 실행과 품질 확인

```bash
pnpm dev          # http://localhost:3000
pnpm typecheck    # tsc --noEmit
pnpm build        # 프로덕션 빌드
pnpm start        # 빌드 결과 실행
```

> TypeScript 7.1.2 환경에서는 `typescript-eslint`가 TS 7을 아직 지원하지 않아 ESLint 10 설정 로딩이 실패한다. P0에서는 `pnpm typecheck`와 `pnpm build`, E2E로 품질을 검증했으며 별도 ESLint 설정은 두지 않았다.

로컬 Supabase CLI를 쓸 경우 `supabase start` 후 `supabase status`의 URL/anon key를 `.env.local`에 넣는다. `supabase/config.toml`에는 익명 로그인이 활성화되어 있다.

## 5. Vercel 배포

### 방법 A — Vercel 대시보드 + GitHub

1. Vercel에서 **Add New → Project**로 `jhk6827-arch/labfinder` 저장소를 가져온다.
2. **Framework Preset을 `Next.js`로 설정**한다. `Other`로 두면 빌드 산출물 오류(`STATIC_BUILD_NO_OUT_DIR: No Output Directory named "public" found`)가 난다.
3. 위 환경 변수 2개를 등록한다.
4. Deploy를 실행한다. 이후 `main` 브랜치 push마다 자동 배포된다.

### 방법 B — Vercel CLI

```bash
vercel link --scope heee11
vercel project update labfinder --scope heee11 --framework nextjs
vercel env add NEXT_PUBLIC_SUPABASE_URL production --scope heee11
vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY production --scope heee11 --type config
vercel --prod --scope heee11
```

현재 운영 배포는 CLI(`vercel --prod`)로 생성·배포되었고, 저장소의 런타임 코드와 동일한 내용을 배포하고 있다. `vercel git connect --scope heee11`로 GitHub 자동 배포 연결을 시도했으나 Vercel 계정의 GitHub 연동 권한 문제로 실패했다. 자동 배포를 켜려면 Vercel 대시보드에 GitHub 계정을 연결한 뒤 **Settings → Git**에서 `jhk6827-arch/labfinder`를 연결하거나, **Add New → Project**에서 저장소를 가져와 Framework를 `Next.js`로 설정한다. 연결 후에는 `main` push가 프로덕션 배포를 트리거한다.

### 배포 후 필수 확인

1. `https://<배포-도메인>/`, `/join`, `/teacher/login`이 200으로 응답하는지 확인한다.
2. Supabase Auth의 **Site URL / Redirect URLs**에 새 도메인을 추가한다.
3. 운영 도메인으로 E2E를 실행하거나 [E2E-TEST-REPORT.md](E2E-TEST-REPORT.md)의 시나리오를 수동 확인한다.
4. Vercel 프로덕션 별칭이 의도한 배포를 가리키는지 확인한다.

현재 운영 배포의 프로덕션 별칭은 `https://labfinder-rho.vercel.app`이다.

## 6. E2E 시험 재현

E2E 명세는 [e2e/labfinder.spec.ts](../e2e/labfinder.spec.ts)에 있고, Playwright는 시스템 Chrome(`channel: 'chrome'`)을 사용한다.

### 전제

- 시험 대상 Supabase 프로젝트에 마이그레이션이 적용되어 있고 교사 계정이 있어야 한다.
- 기본 교사 계정은 `E2E_TEACHER_EMAIL` / `E2E_TEACHER_PASSWORD` 환경 변수로 덮어쓸 수 있다. 기본값은 위 테스트 계정이다.
- 시험은 실제 학급·기자재·사진을 쓰고, `docs/screenshots/`와 `test-results/labfinder-e2e-summary.json`을 덮어쓴다.
- 시험은 실험실에 기존 `실험대 1` 위치 등이 없는 깨끗한 상태를 가정한다. **새 Supabase 프로젝트에 마이그레이션과 교사 계정만 준비한 뒤 1회 실행**하는 것이 가장 재현성이 높다.
- 기존 운영 프로젝트에서 다시 실행하려면 먼저 시험 데이터·위치·평면도를 정리해야 한다. 운영 DB의 최종 E2E 데이터를 보존하려면 재실행하지 않는다.

### 실행

```bash
# 로컬: Playwright가 http://127.0.0.1:3000에 dev 서버를 자동 기동 (reuseExistingServer)
pnpm test:e2e

# 배포 URL 대상: 외부 서버 사용
PLAYWRIGHT_BASE_URL=https://labfinder-rho.vercel.app pnpm test:e2e
```

Windows PowerShell 예시:

```powershell
$env:PLAYWRIGHT_BASE_URL = 'https://labfinder-rho.vercel.app'
pnpm test:e2e
```

### 시험 흐름

1. 교사 로그인 → 고유 접미사가 붙은 학급 A·B 생성(코드 중복 없음 확인)
2. 교사: 평면도 업로드 → `실험대 1`(왼쪽/오른쪽 서랍), `약품장`(아래 선반) 배치 → 저장 → 새로고침 영속성 확인
3. 교사: 수업 현황 Realtime 연결(`실시간 연결됨`) 확인
4. 학생 1(101 김학생): 학급 A 입장 → 위치 선택 → 사진 업로드/자르기 → `스포이트` 등록 → **저장하고 다음 기자재** → 같은 위치에서 `비커 200mL`를 **저장하고 끝내기** → `시험관 10개` 추가 등록
5. 교사: 세 건의 등록을 새로고침 없이 실시간 피드·목록에서 수신
6. 학생 2(102 박학생): 같은 학급 입장 → 기존 2건 확인 → 학생 1의 세 번째 등록이 새로고침 없이 목록에 표시
7. 학생 2: 별칭(`스포이드`) 검색, 카테고리 필터, 명칭(`시험관`) 검색, 위치 역조회(`실험대 1 > 왼쪽 서랍`), 상세 화면에서 별칭(`드로퍼`) 확인
8. 교사: `스포이트` 상세에서 안전 수칙 저장 → 학생 2 상세 화면에 새로고침 없이 실시간 표시
9. 학생 3(201 이학생): 학급 B 입장 → 학급 A 기자재·검색 결과·위치별 목록이 보이지 않음 확인
10. 교사: 학급 B 전환 시 0건, 학급 A 복귀 시 3건 유지 확인 → 요약 JSON과 스크린샷 저장

### 산출물

- `test-results/labfinder-e2e-summary.json` — 실행 시각, 대상 URL, 학급명/코드, 학생, 기자재, 안전 수칙, 스크린샷 목록
- `docs/e2e-test-summary.json` — 위 파일의 저장소 보관본
- `docs/screenshots/*.png` — 실제 실행 중 캡처한 12장
- `playwright-report/` — HTML 리포트(로컬 생성, Git 무시)
- 실패 시 `test-results/`의 trace/screenshot

## 7. 문제 해결 기록

### Storage 업로드 400: `new row violates row-level security policy`

초기 Storage 정책의 하위 쿼리에서 `name`을 한정하지 않아 `labs.name`/`classes.name`으로 해석되었다. 정책의 모든 Storage 경로 참조를 `storage.objects.name`으로 명시해 해결했다. 수동으로 정책을 편집할 때도 반드시 `storage.foldername(storage.objects.name)`을 사용한다.

### Realtime이 구독되지만 이벤트가 오지 않음

브라우저가 페이지 로드 직후 새 Supabase 클라이언트로 구독하면 세션 토큰이 Realtime 소켓에 전달되기 전에 `anon` key로 구독되어, `subscription_check_filters()` 트리거가 `invalid column for filter class_id` 오류를 낼 수 있다. `TeacherDashboard.tsx`와 `StudentApp.tsx`는 구독 전에 `await supabase.auth.getSession()` 후 필요 시 `supabase.realtime.setAuth()`를 호출하고 채널을 생성한다. 또한 Realtime 테이블은 RLS·publication·`replica identity full`이 적용되어야 하며, 앱은 `filter: class_id=eq.${classId}`를 사용한다.

### Vercel 빌드 실패: `STATIC_BUILD_NO_OUT_DIR`

프로젝트 프레임워크가 `Other`로 생성되면 발생한다. `vercel project update <project> --scope <team> --framework nextjs`로 수정하거나 대시보드에서 Next.js를 선택한다.

### Vercel CLI가 anon key 등록을 거부함

`vercel env add ...`가 값을 자격 증명으로 오인하는 경우 `--type config`를 붙이거나 대시보드에서 등록한다.

### Next.js 미들웨어 deprecation 경고

빌드 시 `middleware` 파일 규약 관련 경고가 나올 수 있지만 P0 빌드·운영에는 영향이 없고 빌드는 성공한다.

## 8. 운영·보안 체크리스트

- [ ] **채팅에 노출된 Supabase Personal Access Token을 폐기하고 새 토큰을 발급**한다. 저장소·`.env.local`·Vercel 환경 변수에는 토큰이 필요 없다.
- [ ] `SUPABASE_SERVICE_ROLE_KEY`가 Git 히스토리·클라이언트 번들·스크린샷에 없는지 확인한다.
- [ ] 교사 테스트 비밀번호 `LabFinder2026!`을 실제 운영 전에 변경한다.
- [ ] Storage 버킷 2개가 비공개인지, `storage.objects` 정책이 `storage.objects.name`을 사용하는지 확인한다.
- [ ] Supabase Auth에서 익명 로그인과 이메일 로그인이 모두 활성화되어 있고, Site URL/Redirect URLs가 운영 도메인과 일치하는지 확인한다.
- [ ] 학급 코드 대입 rate limit은 P0에 없다. 실제 운영 시 Vercel 미들웨어/Edge 또는 Supabase Edge Function 등으로 제한을 추가한다.
- [ ] 교사 가입을 누구나 할 수 없도록 하려면 Supabase Auth의 이메일 도메인 제한·관리자 초대 방식으로 전환한다.
- [ ] 학급 코드 재발급은 새 입장만 차단하며 기존 학생 세션은 유지된다. 필요 시 `class_members` 정리 정책을 별도로 마련한다.
- [ ] 고아 Storage 객체(교체·삭제된 기자재 사진) 정리 정책을 마련한다.
