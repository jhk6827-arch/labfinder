import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000';
const TEACHER_EMAIL = process.env.E2E_TEACHER_EMAIL ?? 'teacher1@labfinder.app';
const TEACHER_PASSWORD = process.env.E2E_TEACHER_PASSWORD ?? 'LabFinder2026!';

const FIXTURES_DIR = path.resolve(process.cwd(), 'e2e', 'fixtures');
const SHOTS_DIR = path.resolve(process.cwd(), 'docs', 'screenshots');
const FLOOR_PLAN_PATH = path.join(FIXTURES_DIR, 'floorplan.png');
const DROPPER_PATH = path.join(FIXTURES_DIR, 'equipment-dropper.png');
const BEAKER_PATH = path.join(FIXTURES_DIR, 'equipment-beaker.png');

const SAFETY_NOTE =
  '스포이트를 사용할 때는 고무 부분을 꺾지 말고, 사용 후 물로 씻어 제자리에 보관합니다.';

fs.mkdirSync(SHOTS_DIR, { recursive: true });

function shotPath(name: string): string {
  return path.join(SHOTS_DIR, name);
}

type StudentSession = {
  context: BrowserContext;
  page: Page;
};

async function newMobileContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: BASE_URL,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
  });
}

async function joinAs(
  browser: Browser,
  code: string,
  studentNumber: string,
  studentName: string,
  screenshotJoin?: string,
): Promise<StudentSession> {
  const context = await newMobileContext(browser);
  const page = await context.newPage();
  await page.goto('/join');
  await expect(page.locator('#join-title')).toBeVisible();
  if (screenshotJoin) {
    await page.screenshot({ path: shotPath(screenshotJoin) });
  }
  await page.locator('#class-code').fill(code);
  await page.locator('#student-number').fill(studentNumber);
  await page.locator('#student-name').fill(studentName);
  await page.getByRole('button', { name: '학급으로 들어가기' }).click();
  await page.waitForURL('**/student', { timeout: 45_000 });
  await expect(page.getByRole('heading', { name: '기자재 추가' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator('.studentMeta, [class*="studentMeta"]').first()).toContainText(
    studentName,
  );
  return { context, page };
}

async function readCurrentClassCode(page: Page): Promise<string> {
  const codeEl = page.locator('strong[aria-label^="학급 코드 "]');
  await expect(codeEl).toBeVisible({ timeout: 30_000 });
  const label = await codeEl.getAttribute('aria-label');
  if (!label) throw new Error('학급 코드 라벨을 읽지 못했습니다.');
  return label.replace('학급 코드 ', '').trim();
}

async function addPhotoAndCrop(page: Page, filePath: string): Promise<void> {
  await page.locator('input[type="file"][multiple]').setInputFiles(filePath);
  const dialog = page.getByRole('dialog', { name: '사진 자르기·회전' });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  const useButton = dialog.getByRole('button', { name: '이 사진 사용하기' });
  await expect(useButton).toBeEnabled({ timeout: 30_000 });
  await useButton.click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
}

async function setProbe(page: Page): Promise<void> {
  await page.evaluate((value) => {
    (window as unknown as Record<string, unknown>).__labfinderProbe = value;
  }, 'alive');
}

async function readProbe(page: Page): Promise<unknown> {
  return page.evaluate(
    () => (window as unknown as Record<string, unknown>).__labfinderProbe,
  );
}

test('교사 1명 + 학생 2명: 배치·연속 등록·검색·실시간·안전 수칙·학급 격리', async ({
  browser,
}) => {
  test.setTimeout(300_000);

  const suffix = Date.now().toString(36).slice(-4).toUpperCase();
  const classNameA = `E2E 2학년 A ${suffix}`;
  const classNameB = `E2E 2학년 B ${suffix}`;
  console.log(`[E2E] suffix=${suffix} classA="${classNameA}" classB="${classNameB}"`);

  // -------------------------------------------------------------------------
  // 교사 로그인 및 학급 생성
  // -------------------------------------------------------------------------
  const teacherContext = await browser.newContext({
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 960 },
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
  });
  const tpage = await teacherContext.newPage();
  let codeA = '';
  let codeB = '';

  await test.step('교사 로그인 후 학급 A·B 생성', async () => {
    await tpage.goto('/teacher/login');
    await tpage.locator('#teacher-email').fill(TEACHER_EMAIL);
    await tpage.locator('#teacher-password').fill(TEACHER_PASSWORD);
    await tpage.getByRole('button', { name: '로그인', exact: true }).click();
    await tpage.waitForURL(/\/teacher$/, { timeout: 45_000 });
    await expect(tpage.getByRole('heading', { name: '수업 현황' })).toBeVisible({
      timeout: 45_000,
    });

    if (await tpage.locator('#first-class-name').isVisible().catch(() => false)) {
      await tpage.locator('#first-class-name').fill(classNameA);
      await tpage.getByRole('button', { name: '학급 만들기' }).click();
    } else {
      await tpage.locator('#new-class-name').fill(classNameA);
      await tpage.getByRole('button', { name: '학급 추가' }).click();
    }
    await expect(tpage.getByText(`현재 학급 · ${classNameA}`)).toBeVisible({
      timeout: 30_000,
    });
    codeA = await readCurrentClassCode(tpage);
    expect(codeA).toMatch(/^[A-Z0-9]{6}$/);

    await tpage.locator('#new-class-name').fill(classNameB);
    await tpage.getByRole('button', { name: '학급 추가' }).click();
    await expect(tpage.getByText(`현재 학급 · ${classNameB}`)).toBeVisible({
      timeout: 30_000,
    });
    codeB = await readCurrentClassCode(tpage);
    expect(codeB).toMatch(/^[A-Z0-9]{6}$/);
    expect(codeB).not.toBe(codeA);

    console.log(`[E2E] classA="${classNameA}" code=${codeA}; classB="${classNameB}" code=${codeB}`);

    const classSelect = tpage.getByLabel('현재 학급 선택');
    await classSelect.selectOption({ label: classNameA });
    await expect(tpage.getByText(`현재 학급 · ${classNameA}`)).toBeVisible({
      timeout: 30_000,
    });
    await expect(tpage.locator('strong[aria-label^="학급 코드 "]')).toHaveAttribute(
      'aria-label',
      `학급 코드 ${codeA}`,
    );
  });

  // -------------------------------------------------------------------------
  // 교사: 평면도 업로드, 가구·수납공간 배치, 저장
  // -------------------------------------------------------------------------
  await test.step('교사: 평면도 업로드와 가구·수납공간 배치', async () => {
    await tpage.getByRole('link', { name: '배치도', exact: true }).click();
    await tpage.waitForURL('**/teacher/layout-editor', { timeout: 30_000 });
    await expect(tpage.getByRole('heading', { name: '배치도·위치 관리' })).toBeVisible();

    await tpage.locator('input[aria-label="평면도 이미지 선택"]').setInputFiles(FLOOR_PLAN_PATH);
    await expect(
      tpage.getByRole('status').filter({ hasText: '평면도를 업로드했습니다' }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(tpage.getByRole('button', { name: '가구 추가' })).toBeEnabled({
      timeout: 60_000,
    });

    const floorImg = tpage.locator('img[alt$="평면도"]');
    await expect(floorImg).toBeVisible();
    await expect
      .poll(() =>
        floorImg.evaluate((img) => {
          const element = img as HTMLImageElement;
          return element.complete && element.naturalWidth > 0;
        }),
      )
      .toBe(true);

    const canvas = tpage.locator('.layout-editor div[role="presentation"]');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    if (!box) throw new Error('배치도 캔버스 크기를 확인하지 못했습니다.');

    // 실험대 1 + 왼쪽 서랍 / 오른쪽 서랍
    await tpage.getByRole('button', { name: '가구 추가' }).click();
    await canvas.click({ position: { x: box.width * 0.3, y: box.height * 0.45 } });
    await expect(tpage.locator('#location-name')).toBeVisible();
    await tpage.locator('#location-name').fill('실험대 1');
    await tpage.locator('input[aria-label="새 수납공간 이름"]').fill('왼쪽 서랍');
    await tpage.getByRole('button', { name: '추가', exact: true }).click();
    await expect(
      tpage.locator('input[aria-label="실험대 1 하위 수납공간 1 이름"]'),
    ).toHaveValue('왼쪽 서랍');
    await tpage.locator('input[aria-label="새 수납공간 이름"]').fill('오른쪽 서랍');
    await tpage.getByRole('button', { name: '추가', exact: true }).click();
    await expect(
      tpage.locator('input[aria-label="실험대 1 하위 수납공간 2 이름"]'),
    ).toHaveValue('오른쪽 서랍');

    // 약품장 + 아래 선반
    await tpage.getByRole('button', { name: '가구 추가' }).click();
    await canvas.click({ position: { x: box.width * 0.72, y: box.height * 0.36 } });
    await tpage.locator('#location-name').fill('약품장');
    await tpage.locator('input[aria-label="새 수납공간 이름"]').fill('아래 선반');
    await tpage.getByRole('button', { name: '추가', exact: true }).click();
    await expect(
      tpage.locator('input[aria-label="약품장 하위 수납공간 1 이름"]'),
    ).toHaveValue('아래 선반');

    await tpage.getByRole('button', { name: '배치도 저장' }).click();
    await expect(
      tpage.getByRole('status').filter({ hasText: '배치도와 위치를 저장했습니다.' }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(tpage.getByRole('button', { name: '배치도 저장' })).toBeEnabled({
      timeout: 30_000,
    });

    await expect(
      tpage.locator('.layout-editor button.map-marker').filter({ hasText: '실험대 1' }),
    ).toHaveCount(1);
    await expect(
      tpage.locator('.layout-editor button.map-marker').filter({ hasText: '약품장' }),
    ).toHaveCount(1);

    await tpage
      .locator('.layout-editor button.map-marker')
      .filter({ hasText: '실험대 1' })
      .click();
    await expect(tpage.locator('#location-name')).toHaveValue('실험대 1');
    await tpage.screenshot({ path: shotPath('02-teacher-layout-editor.png') });

    // 새로고침 후 영속성 확인
    await tpage.reload();
    await expect(tpage.getByRole('heading', { name: '배치도·위치 관리' })).toBeVisible();
    await expect(tpage.locator('img[alt$="평면도"]')).toBeVisible();
    await expect(
      tpage.locator('.layout-editor button.map-marker').filter({ hasText: '실험대 1' }),
    ).toContainText('실험대 1');
    await expect(
      tpage.locator('.layout-editor button.map-marker').filter({ hasText: '약품장' }),
    ).toContainText('약품장');
  });

  await test.step('교사: 수업 현황에서 실시간 연결 확인', async () => {
    await tpage.getByRole('link', { name: '수업 현황' }).click();
    await tpage.waitForURL(/\/teacher$/, { timeout: 30_000 });
    await expect(tpage.getByRole('heading', { name: '수업 현황' })).toBeVisible();
    await expect(tpage.getByText('실시간 연결됨')).toBeVisible({ timeout: 30_000 });
    await expect(tpage.getByText(`현재 학급 · ${classNameA}`)).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 학생 1: 가입, 위치 선택, 사진 촬영(업로드/자르기), 연속 등록
  // -------------------------------------------------------------------------
  const s1 = await joinAs(browser, codeA, '101', '김학생', '05-student-join-mobile.png');
  const s1page = s1.page;

  await test.step('학생 1: 지도에서 위치 선택 후 첫 기자재 등록(다음 기자재)', async () => {
    await expect(
      s1page.getByRole('heading', { name: '기자재를 발견한 곳을 선택하세요' }),
    ).toBeVisible({ timeout: 30_000 });
    const marker = s1page.getByRole('button', { name: /^실험대 1,/ });
    await expect(marker).toBeVisible({ timeout: 20_000 });
    await marker.click();

    const side = s1page.locator('aside[aria-label="세부 위치 선택"]');
    await expect(side.getByRole('heading', { name: '실험대 1' })).toBeVisible();
    await side.getByRole('button', { name: /^왼쪽 서랍/ }).click();
    await expect(s1page.getByText('실험대 1 > 왼쪽 서랍').first()).toBeVisible();
    const startButton = s1page.getByRole('button', { name: '이 위치에 등록하기' });
    await expect(startButton).toBeEnabled();
    await s1page
      .locator('section[aria-labelledby="location-picker-title"]')
      .screenshot({ path: shotPath('06-student-location-picker-mobile.png') });
    await startButton.click();

    await expect(s1page.locator('#equipment-form-title')).toHaveText(
      '실험대 1 > 왼쪽 서랍',
    );
    await addPhotoAndCrop(s1page, DROPPER_PATH);
    await expect(s1page.getByText('사진 1/5')).toBeVisible({ timeout: 20_000 });

    await s1page.locator('#equipment-name').fill('스포이트');
    await s1page.getByRole('button', { name: '실험 도구', exact: true }).click();
    await s1page
      .locator('#equipment-description')
      .fill('액체를 한 방울씩 옮길 때 사용합니다.');
    await s1page.locator('#equipment-aliases').fill('스포이드, 드로퍼');
    await s1page.locator('#equipment-tags').fill('액체이동, 유리');
    await s1page.locator('#experiment-topic').fill('산염기 실험');

    const formCard = s1page.locator('section[aria-labelledby="equipment-form-title"]');
    await formCard.scrollIntoViewIfNeeded();
    await s1page.screenshot({ path: shotPath('07-student-equipment-form-mobile.png') });

    await s1page.getByRole('button', { name: '저장하고 다음 기자재' }).click();
    await expect(
      s1page.getByRole('status').filter({ hasText: /'스포이트' 기자재를/ }),
    ).toBeVisible({ timeout: 40_000 });
    await expect(s1page.locator('#equipment-name')).toHaveValue('');
    await expect(s1page.locator('#equipment-form-title')).toHaveText(
      '실험대 1 > 왼쪽 서랍',
    );
  });

  await test.step('교사: 첫 등록 실시간 수신과 피드 반영', async () => {
    const feedSection = tpage.locator('section[aria-labelledby="feed-title"]');
    await expect(
      feedSection.getByRole('status').filter({ hasText: /새 등록 1건이 도착했습니다/ }),
    ).toBeVisible({ timeout: 30_000 });
    await feedSection.getByRole('button', { name: '새 등록 1건 보기' }).click();
    await expect(feedSection.getByRole('link', { name: /스포이트/ })).toBeVisible();
    const row = tpage.locator('table.data-table tbody tr').filter({ hasText: '스포이트' });
    await expect(row).toContainText('김학생');
    await expect(row).toContainText('101번');
    await expect(row).toContainText('실험대 1 > 왼쪽 서랍');
    await expect(row).toContainText('공개');
  });

  await test.step('학생 1: 같은 위치에서 두 번째 기자재 등록(끝내기)', async () => {
    await expect(s1page.getByText('사진 0/5')).toBeVisible();
    await addPhotoAndCrop(s1page, BEAKER_PATH);
    await expect(s1page.getByText('사진 1/5')).toBeVisible({ timeout: 20_000 });
    await s1page.locator('#equipment-name').fill('비커 200mL');
    await s1page.getByRole('button', { name: '측정·관찰 도구', exact: true }).click();
    await s1page
      .locator('#equipment-description')
      .fill('액체의 부피를 재거나 섞을 때 사용합니다.');
    await s1page.locator('#equipment-aliases').fill('비커, 유리컵');
    await s1page.locator('#equipment-tags').fill('계량, 유리');

    await s1page.getByRole('button', { name: '저장하고 끝내기' }).click();
    await expect(
      s1page.getByRole('status').filter({ hasText: /'비커 200mL' 기자재를/ }),
    ).toBeVisible({ timeout: 40_000 });
    await expect(s1page.getByRole('tab', { name: '기자재 찾기' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(
      s1page.locator('#find-panel-results article.equipment-card').filter({
        hasText: '비커 200mL',
      }),
    ).toHaveCount(1, { timeout: 25_000 });
    await expect(
      s1page.locator('#find-panel-results article.equipment-card').filter({
        hasText: '스포이트',
      }),
    ).toHaveCount(1);
  });

  await test.step('교사: 두 번째 등록 실시간 수신', async () => {
    const feedSection = tpage.locator('section[aria-labelledby="feed-title"]');
    await expect(
      feedSection.getByRole('status').filter({ hasText: /새 등록 1건이 도착했습니다/ }),
    ).toBeVisible({ timeout: 30_000 });
    await feedSection.getByRole('button', { name: '새 등록 1건 보기' }).click();
    await expect(
      feedSection.getByRole('link', { name: /비커 200mL/ }),
    ).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 학생 2: 같은 학급 입장, 기존 자료 확인 및 실시간 구독 시작
  // -------------------------------------------------------------------------
  const s2 = await joinAs(browser, codeA, '102', '박학생');
  const s2page = s2.page;

  await test.step('학생 2: 같은 학급의 기존 기자재 확인', async () => {
    await s2page.getByRole('tab', { name: '기자재 찾기' }).click();
    await expect(s2page.getByRole('heading', { name: '기자재 찾기' })).toBeVisible();
    const cards = s2page.locator('#find-panel-results article.equipment-card');
    await expect(cards).toHaveCount(2, { timeout: 25_000 });
    await expect(cards.filter({ hasText: '스포이트' })).toHaveCount(1);
    await expect(cards.filter({ hasText: '비커 200mL' })).toHaveCount(1);
    await setProbe(s2page);
  });

  // -------------------------------------------------------------------------
  // 학생 1: 세 번째 기자재 연속 등록 → 학생 2 화면 실시간 반영
  // -------------------------------------------------------------------------
  await test.step('학생 1: 세 번째 기자재 등록 후 학생 2 화면에 새 자료 실시간 표시', async () => {
    await s1page.getByRole('tab', { name: '기자재 추가' }).click();
    await expect(s1page.locator('#equipment-form-title')).toHaveText(
      '실험대 1 > 왼쪽 서랍',
    );
    await expect(s1page.locator('#equipment-name')).toHaveValue('');
    await addPhotoAndCrop(s1page, BEAKER_PATH);
    await expect(s1page.getByText('사진 1/5')).toBeVisible({ timeout: 20_000 });
    await s1page.locator('#equipment-name').fill('시험관 10개');
    await s1page.getByRole('button', { name: '실험 도구', exact: true }).click();
    await s1page
      .locator('#equipment-description')
      .fill('소량의 용액을 반응시키거나 보관할 때 사용합니다.');
    await s1page.locator('#equipment-aliases').fill('시험관, 테스트튜브');
    await s1page.locator('#equipment-tags').fill('반응, 유리');

    await s1page.getByRole('button', { name: '저장하고 끝내기' }).click();
    await expect(
      s1page.getByRole('status').filter({ hasText: /'시험관 10개' 기자재를/ }),
    ).toBeVisible({ timeout: 40_000 });
    await expect(s1page.getByRole('tab', { name: '기자재 찾기' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // 학생 2 화면은 새로고침 없이 실시간으로 갱신되어야 한다.
    const s2cards = s2page.locator('#find-panel-results article.equipment-card');
    await expect(s2cards.filter({ hasText: '시험관 10개' })).toHaveCount(1, {
      timeout: 30_000,
    });
    await expect(s2cards).toHaveCount(3);
    expect(await readProbe(s2page)).toBe('alive');
  });

  await test.step('교사: 세 번째 등록 실시간 수신', async () => {
    const feedSection = tpage.locator('section[aria-labelledby="feed-title"]');
    await expect(
      feedSection.getByRole('status').filter({ hasText: /새 등록 1건이 도착했습니다/ }),
    ).toBeVisible({ timeout: 30_000 });
    await feedSection.getByRole('button', { name: '새 등록 1건 보기' }).click();
    await expect(
      feedSection.getByRole('link', { name: /시험관 10개/ }),
    ).toBeVisible();
    const row = tpage.locator('table.data-table tbody tr').filter({ hasText: '시험관 10개' });
    await expect(row).toContainText('김학생');
    await expect(row).toContainText('101번');
  });

  // -------------------------------------------------------------------------
  // 학생 2: 별칭·카테고리·명칭 검색, 위치 역조회, 상세 열기
  // -------------------------------------------------------------------------
  const detail = s2page.locator('article[aria-labelledby="equipment-detail-title"]');

  await test.step('학생 2: 별칭·카테고리·명칭 검색과 위치 역조회', async () => {
    const cards = s2page.locator('#find-panel-results article.equipment-card');
    await expect(cards).toHaveCount(3);

    // 별칭 검색
    await s2page.locator('#equipment-search').fill('스포이드');
    await s2page.getByRole('button', { name: '검색', exact: true }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('스포이트');
    await expect(s2page.getByText('기자재 1개를 찾았습니다.')).toBeVisible();
    await s2page.getByRole('button', { name: '검색어 지우기' }).click();
    await expect(cards).toHaveCount(3);

    // 카테고리 필터
    const categoryFilter = s2page.locator('[aria-label="카테고리 필터"]');
    await categoryFilter.getByRole('button', { name: '측정·관찰 도구', exact: true }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('비커 200mL');
    await categoryFilter.getByRole('button', { name: '전체', exact: true }).click();
    await expect(cards).toHaveCount(3);

    // 명칭 검색
    await s2page.locator('#equipment-search').fill('시험관');
    await s2page.getByRole('button', { name: '검색', exact: true }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('시험관 10개');
    await s2page.getByRole('button', { name: '검색어 지우기' }).click();
    await expect(cards).toHaveCount(3);

    await s2page.screenshot({
      path: shotPath('08-student-find-results-mobile.png'),
      fullPage: true,
    });

    // 위치 역조회: 위치 목록 → 실험대 1 > 왼쪽 서랍
    await s2page.locator('#find-tab-list').click();
    const panelList = s2page.locator('#find-panel-list');
    await expect(panelList.getByRole('heading', { name: '실험실 위치' })).toBeVisible();
    await panelList.getByRole('button', { name: /^왼쪽 서랍/ }).click();
    await expect(s2page.locator('#location-equipment-title')).toHaveText(
      '실험대 1 > 왼쪽 서랍',
    );
    const locationCards = s2page
      .locator('section[aria-labelledby="location-equipment-title"] article.equipment-card');
    await expect(locationCards).toHaveCount(3);
    await expect(locationCards.filter({ hasText: '스포이트' })).toHaveCount(1);
    await expect(locationCards.filter({ hasText: '비커 200mL' })).toHaveCount(1);
    await expect(locationCards.filter({ hasText: '시험관 10개' })).toHaveCount(1);
    await s2page.screenshot({
      path: shotPath('09-student-location-lookup-mobile.png'),
      fullPage: true,
    });

    // 스포이트 상세 열기
    await locationCards
      .filter({ hasText: '스포이트' })
      .getByRole('button', { name: '상세·위치 보기' })
      .click();
    await expect(detail).toBeVisible();
    await expect(detail.locator('#equipment-detail-title')).toHaveText('스포이트');
    await expect(detail).toContainText('실험대 1 > 왼쪽 서랍');
    await expect(detail).toContainText('스포이드');
    await expect(detail).toContainText('드로퍼');
  });

  // -------------------------------------------------------------------------
  // 교사: 안전 수칙 작성 → 학생 2 상세 화면 실시간 반영
  // -------------------------------------------------------------------------
  await test.step('교사: 안전 수칙 작성·저장', async () => {
    await expect(tpage.getByRole('heading', { name: '수업 현황' })).toBeVisible();
    await tpage
      .locator('table.data-table')
      .getByRole('link', { name: '스포이트', exact: true })
      .click();
    await tpage.waitForURL(/\/teacher\/items\//, { timeout: 30_000 });
    await expect(tpage.getByRole('heading', { name: '기자재 상세·수정' })).toBeVisible();
    await expect(tpage.locator('#equipment-name')).toHaveValue('스포이트');
    await tpage.locator('#equipment-safety').fill(SAFETY_NOTE);
    await tpage.locator('#equipment-safety').scrollIntoViewIfNeeded();
    await tpage.screenshot({ path: shotPath('03-teacher-item-editor.png') });

    await tpage.getByRole('button', { name: '변경사항 저장' }).click();
    await tpage.waitForURL(/\/teacher$/, { timeout: 45_000 });
    await expect(tpage.getByRole('heading', { name: '수업 현황' })).toBeVisible({
      timeout: 45_000,
    });
    const row = tpage.locator('table.data-table tbody tr').filter({ hasText: '스포이트' });
    await expect(row).toContainText('안전', { timeout: 30_000 });
  });

  await test.step('학생 2: 안전 수칙이 새로고침 없이 상세 화면에 실시간 표시', async () => {
    const safetyBox = detail.locator('section[aria-label="선생님 안전 주의사항"]');
    await expect(safetyBox).toBeVisible({ timeout: 30_000 });
    await expect(safetyBox).toContainText(SAFETY_NOTE);
    await expect(detail.locator('#equipment-detail-title')).toHaveText('스포이트');
    expect(await readProbe(s2page)).toBe('alive');

    await detail.scrollIntoViewIfNeeded();
    await detail.screenshot({ path: shotPath('10-student-detail-safety-mobile.png') });
  });

  await test.step('교사: 최종 수업 현황·실시간 등록 현황 화면 캡처', async () => {
    await expect(tpage.getByText('실시간 연결됨')).toBeVisible({ timeout: 30_000 });
    await expect(tpage.locator('table.data-table tbody tr')).toHaveCount(3, {
      timeout: 30_000,
    });
    await tpage.evaluate(() => window.scrollTo(0, 0));
    await tpage.screenshot({ path: shotPath('01-teacher-dashboard.png'), fullPage: true });
    const feedSection = tpage.locator('section[aria-labelledby="feed-title"]');
    await feedSection.scrollIntoViewIfNeeded();
    await feedSection.screenshot({ path: shotPath('04-teacher-realtime-feed.png') });
  });

  // -------------------------------------------------------------------------
  // 학급 격리: 학생 3(학급 B)은 학급 A 자료를 볼 수 없다
  // -------------------------------------------------------------------------
  const s3 = await joinAs(browser, codeB, '201', '이학생');
  const s3page = s3.page;

  await test.step('학생 3(학급 B): 학급 A 기자재가 보이지 않고 빈 상태 표시', async () => {
    await s3page.getByRole('tab', { name: '기자재 찾기' }).click();
    await expect(s3page.getByRole('heading', { name: '기자재 찾기' })).toBeVisible();
    await expect(
      s3page.getByRole('heading', { name: '아직 기자재가 없습니다' }),
    ).toBeVisible({ timeout: 25_000 });
    await expect(s3page.locator('#find-panel-results article.equipment-card')).toHaveCount(0);

    await s3page.locator('#equipment-search').fill('스포이트');
    await s3page.getByRole('button', { name: '검색', exact: true }).click();
    await expect(
      s3page.getByRole('heading', { name: "'스포이트' 검색 결과가 없습니다" }),
    ).toBeVisible();
    await expect(s3page.locator('#find-panel-results article.equipment-card')).toHaveCount(0);
    await s3page.getByRole('button', { name: '검색어 지우기' }).first().click();

    await s3page.locator('#find-tab-list').click();
    const panelList = s3page.locator('#find-panel-list');
    await expect(panelList.getByRole('button', { name: /^왼쪽 서랍/ })).toBeVisible();
    await panelList.getByRole('button', { name: /^왼쪽 서랍/ }).click();
    await expect(s3page.locator('#location-equipment-title')).toHaveText(
      '실험대 1 > 왼쪽 서랍',
    );
    await expect(
      s3page.getByText(/이 위치에는 등록된 기자재가 없습니다/),
    ).toBeVisible();
    await expect(
      s3page.locator('section[aria-labelledby="location-equipment-title"] article.equipment-card'),
    ).toHaveCount(0);
    await s3page.screenshot({
      path: shotPath('11-student-isolation-class-b-mobile.png'),
      fullPage: true,
    });
  });

  await test.step('교사: 학급 B 전환 시 빈 학급, 학급 A 복귀 시 3건 유지', async () => {
    const classSelect = tpage.getByLabel('현재 학급 선택');
    await classSelect.selectOption({ label: classNameB });
    await expect(tpage.getByText(`현재 학급 · ${classNameB}`)).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      tpage.getByRole('heading', { name: '아직 등록된 기자재가 없습니다' }),
    ).toBeVisible({ timeout: 30_000 });
    const statCard = tpage.locator('.stat-card').filter({ hasText: '등록 기자재' });
    await expect(statCard.locator('.stat-value')).toHaveText('0');
    await expect(
      tpage.locator('table.data-table').getByRole('link', { name: '스포이트' }),
    ).toHaveCount(0);
    await tpage.evaluate(() => window.scrollTo(0, 0));
    await tpage.screenshot({
      path: shotPath('12-teacher-class-b-isolation.png'),
      fullPage: true,
    });

    await classSelect.selectOption({ label: classNameA });
    await expect(tpage.getByText(`현재 학급 · ${classNameA}`)).toBeVisible({
      timeout: 30_000,
    });
    await expect(tpage.locator('table.data-table tbody tr')).toHaveCount(3, {
      timeout: 30_000,
    });
    await expect(tpage.locator('strong[aria-label^="학급 코드 "]')).toHaveAttribute(
      'aria-label',
      `학급 코드 ${codeA}`,
    );
  });

  const summary = {
    runAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    classA: { name: classNameA, code: codeA },
    classB: { name: classNameB, code: codeB },
    teacherEmail: TEACHER_EMAIL,
    students: [
      { class: 'A', number: '101', name: '김학생' },
      { class: 'A', number: '102', name: '박학생' },
      { class: 'B', number: '201', name: '이학생' },
    ],
    equipment: [
      { name: '스포이트', category: '실험 도구', location: '실험대 1 > 왼쪽 서랍' },
      { name: '비커 200mL', category: '측정·관찰 도구', location: '실험대 1 > 왼쪽 서랍' },
      { name: '시험관 10개', category: '실험 도구', location: '실험대 1 > 왼쪽 서랍' },
    ],
    safetyNote: SAFETY_NOTE,
    screenshots: fs
      .readdirSync(SHOTS_DIR)
      .filter((file) => file.toLowerCase().endsWith('.png'))
      .sort(),
  };
  const summaryPath = path.resolve(process.cwd(), 'test-results', 'labfinder-e2e-summary.json');
  fs.mkdirSync(path.dirname(summaryPath), { recursive: true });
  fs.writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(`[E2E] summary saved to ${summaryPath}`);

  await teacherContext.close();
  await s1.context.close();
  await s2.context.close();
  await s3.context.close();
});
