# 랩파인더(LabFinder) P0 E2E 시험 보고서

## 1. 실행 요약

| 항목 | 결과 |
|---|---|
| 시험 일시 | 2026-12-19 15:29 KST (`2026-12-19T06:29:46.534Z` 요약 기록) |
| 시험 대상 | 운영 배포 <https://labfinder-rho.vercel.app> |
| 실행 결과 | **1 passed (2.0m)**, 종료 코드 `0` |
| 시나리오 | 교사 1명 + 같은 학급 학생 2명, 추가로 학급 격리 확인 학생 1명(다른 학급) |
| 시험 명세 | [e2e/labfinder.spec.ts](../e2e/labfinder.spec.ts) |
| 실행 메타데이터 | [e2e-test-summary.json](e2e-test-summary.json) |
| 스크린샷 | [screenshots/](screenshots/) 12장 (운영 URL 실행 중 캡처) |
| 브라우저 | Playwright 1.66.1, 시스템 Chrome (`channel: 'chrome'`) |
| 해상도 | 교사 1440×960 데스크톱, 학생 390×844 모바일 에뮬레이션 |
| 로케일/시간대 | `ko-KR` / `Asia/Seoul` |

실행 명령:

```powershell
$env:PLAYWRIGHT_BASE_URL = 'https://labfinder-rho.vercel.app'
pnpm test:e2e
```

Playwright 출력 요약: `1 passed (2.0m)` / `E2E_EXIT=0`

## 2. 최종 시험 데이터

운영 DB에 남아 있는 데이터이며, [e2e-test-summary.json](e2e-test-summary.json)과 동일하다.

| 구분 | 값 |
|---|---|
| 교사 계정 | `teacher1@labfinder.app` |
| 학급 A | `E2E 2학년 A CH6W` / 코드 `HWY188` |
| 학급 B | `E2E 2학년 B CH6W` / 코드 `NJW8HB` |
| 학생 (A) | `101` 김학생, `102` 박학생 |
| 학생 (B) | `201` 이학생 |
| 기자재 | `스포이트`(실험 도구), `비커 200mL`(측정·관찰 도구), `시험관 10개`(실험 도구) |
| 보관 위치 | `실험대 1 > 왼쪽 서랍` |
| 안전 수칙 | `스포이트를 사용할 때는 고무 부분을 꺾지 말고, 사용 후 물로 씻어 제자리에 보관합니다.` |

## 3. 시나리오별 검증 결과

| # | 단계 | 검증한 내용 | 결과 |
|---|---|---|---|
| 1 | 교사 로그인·학급 생성 | 이메일/비밀번호 로그인, 학급 A·B 생성, 6자리 코드 발급 및 서로 다름 확인, 학급 전환 | 통과 |
| 2 | 평면도 업로드·배치 | 평면도 이미지 업로드(비공개 Storage), `실험대 1`과 서랍 2개, `약품장`과 선반 1개 배치·저장, 새로고침 후 이미지·마커 유지 | 통과 |
| 3 | 교사 Realtime 연결 | 수업 현황에서 `실시간 연결됨` 표시 확인 | 통과 |
| 4 | 학생 1 입장 | 학급 코드 + 학번 + 이름으로 입장, 익명 세션 연결, 학생 이름 표시 확인 | 통과 |
| 5 | 학생 1 위치 선택 | 지도 마커 `실험대 1` → 리프 수납공간 `왼쪽 서랍` 선택, `실험대 1 > 왼쪽 서랍` 확정 | 통과 |
| 6 | 학생 1 사진·기자재 등록 | 사진 업로드·자르기 대화상자, 대표 사진 1장, 이름·카테고리·설명·별칭 2개·태그 2개·실험 주제 입력 후 저장 | 통과 |
| 7 | 연속 등록 | **저장하고 다음 기자재** 클릭 후 같은 위치·사진 초기화 상태로 폼이 열리고 `비커 200mL`를 **저장하고 끝내기**로 등록, 찾기 탭 목록에 2건 표시 | 통과 |
| 8 | 교사 실시간 피드 | 학생 1의 등록 2건이 새로고침 없이 `새 등록 1건이 도착했습니다` 피드와 기자재 목록에 반영(작성자 `김학생`, `101번`, 위치, 공개 상태 포함) | 통과 |
| 9 | 학생 2 입장·기존 자료 | 같은 학급 코드로 `102 박학생` 입장, 찾기 탭에서 기존 2건 확인 | 통과 |
| 10 | 학생 2 실시간 갱신 | 학생 1이 세 번째 `시험관 10개`를 등록하자 학생 2 화면 카드가 새로고침 없이 3건으로 갱신(페이지 생존 확인 포함) | 통과 |
| 11 | 교사 세 번째 수신 | 교사 화면에 `시험관 10개` 실시간 피드·목록 반영 | 통과 |
| 12 | 학생 2 검색 | 별칭 `스포이드` 검색 → `스포이트` 1건, 카테고리 `측정·관찰 도구` 필터 → `비커 200mL` 1건, 명칭 `시험관` 검색 → `시험관 10개` 1건 | 통과 |
| 13 | 위치 역조회·상세 | 위치 목록에서 `왼쪽 서랍` 선택 시 해당 위치 기자재 3건 표시, `스포이트` 상세에서 위치와 별칭 `스포이드`, `드로퍼` 확인 | 통과 |
| 14 | 안전 수칙 작성·실시간 반영 | 교사가 `스포이트` 상세에서 안전 수칙 저장, 학생 2 상세 화면에 새로고침 없이 안전 주의사항 표시 | 통과 |
| 15 | 학급 격리(학생) | 학급 B 학생 3(`201 이학생`)은 학급 A 기자재 0건, `스포이트` 검색 결과 없음, `왼쪽 서랍` 위치별 목록도 0건 | 통과 |
| 16 | 학급 격리(교사) | 교사가 학급 B로 전환 시 등록 기자재 0건·빈 상태, 학급 A 복귀 시 3건과 학급 A 코드 유지 | 통과 |

## 4. 스크린샷

모든 스크린샷은 운영 URL 대상 E2E 실행 중 캡처되었다.

| 파일 | 화면 |
|---|---|
| [01-teacher-dashboard.png](screenshots/01-teacher-dashboard.png) | 교사 수업 현황(학급 A, 기자재 3건, 통계 카드) |
| [02-teacher-layout-editor.png](screenshots/02-teacher-layout-editor.png) | 교사 배치도 편집기(평면도와 위치 마커, 위치 편집 패널) |
| [03-teacher-item-editor.png](screenshots/03-teacher-item-editor.png) | 교사 기자재 상세·수정(안전 수칙 입력) |
| [04-teacher-realtime-feed.png](screenshots/04-teacher-realtime-feed.png) | 교사 실시간 등록 현황 피드 |
| [05-student-join-mobile.png](screenshots/05-student-join-mobile.png) | 학생 입장 화면(모바일) |
| [06-student-location-picker-mobile.png](screenshots/06-student-location-picker-mobile.png) | 학생 위치 선택(지도·수납공간 트리, 모바일) |
| [07-student-equipment-form-mobile.png](screenshots/07-student-equipment-form-mobile.png) | 학생 기자재 등록 폼(사진·이름·카테고리·별칭·태그, 모바일) |
| [08-student-find-results-mobile.png](screenshots/08-student-find-results-mobile.png) | 학생 기자재 찾기 결과(모바일) |
| [09-student-location-lookup-mobile.png](screenshots/09-student-location-lookup-mobile.png) | 학생 위치 역조회(위치별 기자재 3건, 모바일) |
| [10-student-detail-safety-mobile.png](screenshots/10-student-detail-safety-mobile.png) | 학생 기자재 상세의 교사 안전 수칙(모바일) |
| [11-student-isolation-class-b-mobile.png](screenshots/11-student-isolation-class-b-mobile.png) | 학급 B 학생의 빈 위치별 목록(학급 A 격리 확인, 모바일) |
| [12-teacher-class-b-isolation.png](screenshots/12-teacher-class-b-isolation.png) | 교사의 학급 B 전환 화면(등록 기자재 0건) |

## 5. 재현 방법

전체 절차는 [DEPLOYMENT.md](DEPLOYMENT.md)의 2장·6장을 참고한다.

- 요구 환경: 마이그레이션이 적용된 Supabase 프로젝트, 교사 계정, 시스템 Chrome, pnpm
- 시험은 실제 데이터를 쓰므로 **새 프로젝트에서 1회 실행**을 권장한다. 운영 DB의 최종 데이터를 보존하려면 재실행하지 않는다.
- 교사 계정은 `E2E_TEACHER_EMAIL`, `E2E_TEACHER_PASSWORD`로, 대상 URL은 `PLAYWRIGHT_BASE_URL`로 지정한다.

```bash
# 로컬 dev 서버 자동 기동
pnpm test:e2e

# 배포 URL 대상
PLAYWRIGHT_BASE_URL=https://labfinder-rho.vercel.app pnpm test:e2e
```

## 6. 한계와 참고

- P0 범위 기능만 검증했다. P1 기능(병합·숨김 고급 관리 등)은 시험 대상이 아니다.
- Chrome 데스크톱 1개 해상도 + 모바일 에뮬레이션으로 실행했으며, Safari/Firefox와 실제 모바일 기기 카메라 하드웨어 촬영은 자동화하지 않았다.
- 학급 코드 대입 rate limit, 이메일 도메인 제한 등 운영 보안 정책은 P0 범위 밖이며 자동 시험에 포함되지 않았다.
- 시험은 단일 직렬 흐름(`workers: 1`)으로 실행되며, 병렬 사용자 부하·성능 시험은 포함하지 않는다.
