# 랩파인더(LabFinder) P0

학생들이 실험실 기자재를 **위치 선택 → 사진 촬영/업로드 → 연속 등록**으로 기록하고, 이름·별칭·카테고리·위치로 찾으며, 교사가 학급별 등록 현황과 안전 수칙을 실시간으로 관리하는 반응형 웹앱입니다.

- **운영 URL:** <https://labfinder-rho.vercel.app>
- **GitHub 저장소:** <https://github.com/jhk6827-arch/labfinder>
- **요구사항 원문:** [PRD-랩파인더.md](PRD-랩파인더.md), [화면명세-랩파인더.md](화면명세-랩파인더.md)
- **재현·배포 문서:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **E2E 시험 보고서:** [docs/E2E-TEST-REPORT.md](docs/E2E-TEST-REPORT.md)

## 바로 체험하기

### 교사 테스트 계정

| 항목 | 값 |
|---|---|
| 로그인 URL | <https://labfinder-rho.vercel.app/teacher/login> |
| 이메일 | `teacher1@labfinder.app` |
| 비밀번호 | `LabFinder2026!` |

> 위 계정은 시험·평가용입니다. 실제 운영 전에는 비밀번호를 변경하고, 공개 저장소에 시험 비밀번호를 남기지 마세요.

### 학생 입장 (운영 DB에 남아 있는 최종 E2E 데이터)

| 학급 | 학급 코드 | 학생 |
|---|---|---|
| `E2E 2학년 A CH6W` | `HWY188` | `101` 김학생, `102` 박학생 |
| `E2E 2학년 B CH6W` | `NJW8HB` | `201` 이학생 |

학생 입장 URL: <https://labfinder-rho.vercel.app/join>

- 학급 A에는 `스포이트`, `비커 200mL`, `시험관 10개` 3건이 등록되어 있고 `스포이트`에 안전 수칙이 저장되어 있습니다.
- 학급 B는 빈 학급이며, 학급 A의 자료가 보이지 않는 격리 확인용입니다.
- 학급 코드는 교사 화면에서 재발급할 수 있으며, 재발급 시 새 입장에만 적용됩니다.
- 전체 코드·데이터는 [docs/e2e-test-summary.json](docs/e2e-test-summary.json)에 있습니다.

## 구현 범위 (P0)

| 영역 | 구현 내용 |
|---|---|
| 교사 인증 | 이메일/비밀번호 로그인·교사 가입, 실험실 자동 생성(`bootstrap_teacher`) |
| 학급 관리 | 학급 생성·전환, 6자리 학급 코드 발급·재발급, 학급별 데이터 격리 |
| 실험실 배치도 | 평면도 이미지 업로드(비공개 `floor-plans` 버킷), 가구·수납공간 배치·이름 변경·삭제, 드래그/저장, 새로고침 영속성 |
| 기자재 관리 | 교사 기자재 상세·수정, 안전 수칙 작성, 카테고리 관리, 사진·대표 사진 |
| 학생 입장 | 학급 코드 + 학번 + 이름으로 입장(익명 인증 + `join_class` RPC), 같은 학번의 이름 불일치 차단 |
| 위치 선택 | 평면도 지도 마커와 위치 트리에서 **리프 수납공간**만 선택 가능 |
| 기자재 등록 | 사진 촬영·업로드(최대 5장)·자르기/회전·대표 사진, 이름/설명/사용법/카테고리/별칭/태그, **저장하고 다음 기자재** 연속 등록 |
| 찾기 | 이름·별칭·카테고리·위치 검색, 카테고리 필터, 위치 역조회(위치별 기자재 목록), 상세 화면 |
| 실시간 | 교사 등록 피드·기자재 목록, 같은 학급 다른 학생 화면, 학생 상세 화면의 안전 수칙이 새로고침 없이 갱신 |
| 안전 수칙 | 교사만 작성·수정, 학생 상세 화면에 표시, Realtime으로 전파 |
| 학급 격리 | 전 테이블 RLS + Storage 정책 + Realtime 필터(`class_id=eq.<현재 학급>`)로 학급 간 차단 |

**P0 제외 범위:** P1 기능(병합/숨김 고급 관리, 통계·대시보드 확장, 오프라인 지원 등)은 구현하지 않았습니다. 기자재 병합·숨김 컬럼과 보호 규칙은 스키마에만 P0 안전장치로 존재합니다.

## 화면 구성

| 경로 | 화면 |
|---|---|
| `/` | 랩파인더 소개 및 교사·학생 입구 |
| `/join` | 학생 학급 코드 입장 |
| `/student` | 학생 메인(모바일 우선): `기자재 추가`, `기자재 찾기` |
| `/teacher/login` | 교사 로그인·가입 (`/auth/callback`으로 이메일 인증 콜백) |
| `/teacher` | 교사 수업 현황: 학급 전환, 실시간 등록 현황, 기자재 목록 |
| `/teacher/layout-editor` | 평면도·가구·수납공간 배치 |
| `/teacher/items/[id]` | 기자재 상세·수정 및 안전 수칙 |
| `/teacher/categories` | 카테고리 관리 |

## 기술 스택

- **Next.js 16.5.3** App Router, React 19.3.1, TypeScript 7.1.2, CSS Modules
- **Supabase**: PostgreSQL, Auth(교사 이메일/비밀번호 + 학생 익명 로그인), RLS, Storage(private 버킷), Realtime(`postgres_changes`), RPC(SQLSTATE 기반 오류 코드)
- **Vercel**: 프로젝트 `labfinder`, 프레임워크 `nextjs`, 프로덕션 별칭 `https://labfinder-rho.vercel.app` (현재 CLI 배포 완료. GitHub push 자동 배포는 Vercel 대시보드에서 GitHub 계정 연결 후 활성화)
- **Playwright 1.66.1**: 시스템 Chrome 기반 E2E

## 저장소 구조

```text
src/                         Next.js 앱 (교사·학생·입장 화면과 Supabase 연동)
supabase/
  migrations/                스키마 → RLS → RPC → Storage/Realtime 순서의 SQL 4개
  config.toml                로컬 Supabase CLI 설정
  seed.sql                   선택 데모 데이터 함수
e2e/                         Playwright E2E 명세와 시험용 이미지
docs/
  DEPLOYMENT.md              Supabase·환경변수·Vercel·E2E 재현 문서
  E2E-TEST-REPORT.md         운영 배포 대상 E2E 결과 보고서
  e2e-test-summary.json      최종 E2E 실행 메타데이터(학급 코드 포함)
  IDEAS.md                   추가 기능 아이디어 메모(명예의 전당, 위치 맞히기 게임)
  screenshots/               최종 E2E가 실제 운영 URL에서 캡처한 12장
playwright.config.ts         E2E 설정 (로컬 서버 자동 기동 또는 외부 URL)
```

## 로컬 실행

```bash
pnpm install
cp .env.example .env.local   # Supabase URL과 anon key 입력
pnpm dev                     # http://localhost:3000
```

품질 확인:

```bash
pnpm typecheck
pnpm build
```

E2E 시험:

```bash
# 로컬 dev 서버 대상 (Playwright가 서버를 자동 기동)
pnpm test:e2e

# 이미 배포된 URL 대상
PLAYWRIGHT_BASE_URL=https://labfinder-rho.vercel.app pnpm test:e2e
```

E2E는 실제 DB에 학급·기자재·사진을 쓰고 `docs/screenshots/`를 갱신하므로, 재현 시에는 깨끗한 Supabase 프로젝트에서 1회 실행하는 것을 권장합니다. 자세한 절차와 주의사항은 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)를 참고하세요.

## 검증 결과

- **운영 URL E2E:** 2026-12-19 15:29 KST 실행, `https://labfinder-rho.vercel.app` 대상 **1 passed (2.0m)**, 종료 코드 0
- **시나리오:** 교사 1명 + 학생 2명(같은 학급) + 격리 확인 학생 1명(다른 학급)
- **검증 항목:** 교사 로그인/학급 생성, 평면도 업로드/배치/영속성, 학생 입장/위치 선택/사진 자르기/연속 등록 3건, 교사 실시간 피드, 학생 2 화면 실시간 갱신, 별칭·카테고리·이름 검색, 위치 역조회, 안전 수칙 실시간 반영, 학급 간 격리
- **타입체크/빌드:** `pnpm typecheck`, `pnpm build` 통과 (Vercel 프로덕션 빌드 성공)

상세 결과와 스크린샷은 [docs/E2E-TEST-REPORT.md](docs/E2E-TEST-REPORT.md)를 참고하세요.

## 스크린샷

| 교사 화면 | 학생 화면 |
|---|---|
| [![교사 수업 현황](docs/screenshots/01-teacher-dashboard.png)](docs/screenshots/01-teacher-dashboard.png) | [![학생 입장](docs/screenshots/05-student-join-mobile.png)](docs/screenshots/05-student-join-mobile.png) |
| [![교사 배치도 편집기](docs/screenshots/02-teacher-layout-editor.png)](docs/screenshots/02-teacher-layout-editor.png) | [![학생 위치 선택](docs/screenshots/06-student-location-picker-mobile.png)](docs/screenshots/06-student-location-picker-mobile.png) |
| [![교사 실시간 등록 피드](docs/screenshots/04-teacher-realtime-feed.png)](docs/screenshots/04-teacher-realtime-feed.png) | [![학생 기자재 찾기](docs/screenshots/08-student-find-results-mobile.png)](docs/screenshots/08-student-find-results-mobile.png) |

전체 12장은 [docs/screenshots/](docs/screenshots/)에 있습니다.

## 보안 및 운영 주의사항

- **노출된 Supabase Personal Access Token은 즉시 폐기하고 재발급하세요.** 배포 과정에서 채팅에 토큰이 붙여넣어졌습니다. 이 저장소에는 토큰이 포함되지 않았지만, 토큰 자체를 폐기해야 합니다.
- `SUPABASE_SERVICE_ROLE_KEY`는 P0 런타임에 필요하지 않습니다. 어떤 경우에도 브라우저 코드·GitHub·스크린샷·채팅에 노출하지 마세요.
- Storage 버킷 2개(`equipment-photos`, `floor-plans`)는 비공개이며 앱은 서명 URL로 표시합니다.
- 교사 테스트 비밀번호는 문서에 공개되어 있으므로 실제 운영 전에 반드시 변경하세요.
- 학급 코드 대입 시도에 대한 애플리케이션/엣지 레벨 rate limit은 P0 범위에 포함되지 않았습니다. 실제 운영에서는 Vercel Edge/미들웨어 또는 Supabase Edge Function 등으로 제한을 추가하세요.
- 교사 가입은 이메일 확인 후 누구나 가능하므로, 실제 학교 운영에서는 허용 이메일 도메인 제한 또는 관리자 초대 방식으로 전환하세요.
- 자세한 재현 절차와 문제 해결은 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)를 참고하세요.
