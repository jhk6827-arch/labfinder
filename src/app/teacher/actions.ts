'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getErrorMessage } from '@/components/teacher/error-utils';
import { createClient } from '@/lib/supabase/server';
import type {
  ActionResult,
  Category,
  Classroom,
  Equipment,
  LabLocation,
  UUID,
} from '@/lib/types';
import {
  loadCategoryUsage,
  loadDashboardDataForClass,
  loadEquipmentEditorData,
  loadEquipmentForClass,
  loadEquipmentItemForClass,
  loadLocationUsage,
  mapCategory,
  mapLocation,
  signFloorPlanPath,
  type ServerSupabase,
} from './data';
import type {
  CategoryUsage,
  DashboardData,
  EquipmentEditorData,
  LayoutLocationInput,
  LayoutSaveInput,
  LocationUsage,
  SaveTeacherEquipmentResponse,
  TeacherEquipmentDraft,
} from './types';

type TeacherAuth =
  | { ok: true; supabase: ServerSupabase; user: { id: UUID; email: string } }
  | { ok: false; error: string };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireTeacher(): Promise<TeacherAuth> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user || user.is_anonymous || !user.email) {
      return { ok: false, error: '교사 로그인이 필요합니다. 다시 로그인해주세요.' };
    }

    return {
      ok: true,
      supabase,
      user: { id: user.id, email: user.email },
    };
  } catch {
    return {
      ok: false,
      error: '로그인 상태를 확인하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
    };
  }
}

function cleanList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [
    ...new Set(
      values
        .map((value) => String(value ?? '').trim())
        .filter(Boolean)
        .slice(0, 30),
    ),
  ];
}

function uniqueIds(values: unknown): UUID[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((value) => String(value ?? '')).filter(Boolean))];
}

function toNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// ---------------------------------------------------------------------------
// 인증
// ---------------------------------------------------------------------------

export async function signOutTeacherAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath('/teacher', 'layout');
  redirect('/teacher/login');
}

// ---------------------------------------------------------------------------
// 학급
// ---------------------------------------------------------------------------

type CreateClassRow = {
  id: UUID;
  code: string;
  name: string;
  lab_id: UUID;
};

const CLASS_COOKIE = 'teacher_class_id';

export async function setCurrentClassAction(
  classId: UUID,
): Promise<ActionResult<{ classId: UUID }>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(classId)) {
      return { ok: false, error: '학급 정보가 올바르지 않습니다.' };
    }
    if (!(await assertOwnedClass(auth.supabase, auth.user.id, classId))) {
      return { ok: false, error: '학급을 찾을 수 없습니다. 학급을 다시 선택해주세요.' };
    }

    const cookieStore = await cookies();
    cookieStore.set(CLASS_COOKIE, classId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 180,
    });

    revalidatePath('/teacher', 'layout');
    return { ok: true, data: { classId } };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '학급을 선택하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function createClassAction(
  rawName: string,
): Promise<ActionResult<Classroom>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  const name = String(rawName ?? '').trim();
  if (!name) {
    return { ok: false, error: '학급 이름을 입력해주세요.' };
  }
  if (name.length > 40) {
    return { ok: false, error: '학급 이름은 40자 이내로 입력해주세요.' };
  }

  try {
    const { data, error } = await auth.supabase.rpc('create_class', { p_name: name });
    if (error) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '학급을 만들지 못했습니다. 잠시 후 다시 시도해주세요.',
          { LF422: '학급 이름을 입력해주세요.' },
        ),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as CreateClassRow | null;
    if (!row?.id || !row.code) {
      return { ok: false, error: '학급 생성 결과를 확인하지 못했습니다. 다시 시도해주세요.' };
    }

    const cookieStore = await cookies();
    cookieStore.set(CLASS_COOKIE, String(row.id), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 180,
    });

    revalidatePath('/teacher', 'layout');
    return {
      ok: true,
      data: {
        id: String(row.id),
        code: String(row.code),
        name: String(row.name ?? name),
        lab_id: String(row.lab_id),
        teacher_id: auth.user.id,
        archived: false,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '학급을 만들지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function regenerateClassCodeAction(
  classId: UUID,
): Promise<ActionResult<{ code: string }>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.supabase.rpc('regenerate_class_code', {
      p_class_id: classId,
    });
    if (error || !data) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '학급 코드를 재발급하지 못했습니다. 잠시 후 다시 시도해주세요.',
          { LF403: '이 학급의 코드를 재발급할 권한이 없습니다.' },
        ),
      };
    }

    revalidatePath('/teacher');
    return { ok: true, data: { code: String(data) } };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '학급 코드를 재발급하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

// ---------------------------------------------------------------------------
// 대시보드 / 실시간 피드 / 미리보기
// ---------------------------------------------------------------------------

async function assertOwnedClass(
  supabase: ServerSupabase,
  userId: UUID,
  classId: UUID,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('classes')
    .select('id')
    .eq('id', classId)
    .eq('teacher_id', userId)
    .maybeSingle();
  return !error && Boolean(data);
}

export async function loadDashboardAction(
  classId: UUID,
): Promise<ActionResult<DashboardData>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(classId)) {
      return { ok: false, error: '학급 정보가 올바르지 않습니다.' };
    }
    if (!(await assertOwnedClass(auth.supabase, auth.user.id, classId))) {
      return { ok: false, error: '학급을 찾을 수 없습니다. 학급을 다시 선택해주세요.' };
    }
    const data = await loadDashboardDataForClass(classId);
    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '대시보드 자료를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.',
      ),
    };
  }
}

export async function loadFeedItemAction(
  classId: UUID,
  equipmentId: UUID,
): Promise<ActionResult<Equipment>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(classId) || !UUID_PATTERN.test(equipmentId)) {
      return { ok: false, error: '기자재 정보가 올바르지 않습니다.' };
    }
    if (!(await assertOwnedClass(auth.supabase, auth.user.id, classId))) {
      return { ok: false, error: '학급을 찾을 수 없습니다.' };
    }
    const item = await loadEquipmentItemForClass(classId, equipmentId);
    if (!item) {
      return { ok: false, error: '기자재 정보를 찾을 수 없습니다.' };
    }
    return { ok: true, data: item };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(error, '새 기자재 정보를 불러오지 못했습니다.'),
    };
  }
}

export async function loadPreviewEquipmentAction(
  classId: UUID,
): Promise<ActionResult<Equipment[]>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(classId)) {
      return { ok: false, error: '학급 정보가 올바르지 않습니다.' };
    }
    if (!(await assertOwnedClass(auth.supabase, auth.user.id, classId))) {
      return { ok: false, error: '학급을 찾을 수 없습니다.' };
    }
    const { equipment } = await loadEquipmentForClass(auth.supabase, classId);
    return { ok: true, data: equipment };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(error, '미리보기용 기자재를 불러오지 못했습니다.'),
    };
  }
}

export async function loadEquipmentForEditorAction(
  equipmentId: UUID,
): Promise<ActionResult<EquipmentEditorData>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(equipmentId)) {
      return { ok: false, error: '기자재 정보가 올바르지 않습니다.' };
    }
    const data = await loadEquipmentEditorData(equipmentId);
    if (!data) {
      return { ok: false, error: '기자재를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.' };
    }
    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(error, '기자재 정보를 불러오지 못했습니다.'),
    };
  }
}

// ---------------------------------------------------------------------------
// 실험실 배치도 (공통 설정)
// ---------------------------------------------------------------------------

export async function signFloorPlanAction(
  labId: UUID,
  path: string,
): Promise<ActionResult<{ url: string }>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(labId) || !path || !path.startsWith(`${labId}/`)) {
      return { ok: false, error: '평면도 파일 경로가 올바르지 않습니다.' };
    }
    const { data: lab } = await auth.supabase
      .from('labs')
      .select('id')
      .eq('id', labId)
      .eq('teacher_id', auth.user.id)
      .maybeSingle();
    if (!lab) {
      return { ok: false, error: '실험실 정보를 찾을 수 없습니다.' };
    }

    const url = await signFloorPlanPath(auth.supabase, path);
    if (!url) {
      return {
        ok: false,
        error: '평면도 미리보기 주소를 발급하지 못했습니다. 저장 후 다시 확인해주세요.',
      };
    }
    return { ok: true, data: { url } };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(error, '평면도 미리보기 주소를 발급하지 못했습니다.'),
    };
  }
}

export async function saveLayoutAction(
  input: LayoutSaveInput,
): Promise<
  ActionResult<{
    floorPlanUrl: string | null;
    floorPlanPath: string | null;
    locations: LabLocation[];
  }>
> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;
  const { supabase, user } = auth;

  try {
    const labId = String(input?.labId ?? '');
    if (!UUID_PATTERN.test(labId)) {
      return { ok: false, error: '실험실 정보가 올바르지 않습니다.' };
    }

    const { data: lab, error: labError } = await supabase
      .from('labs')
      .select('id,floor_plan_path')
      .eq('id', labId)
      .eq('teacher_id', user.id)
      .maybeSingle();

    if (labError || !lab) {
      return { ok: false, error: '실험실 정보를 찾을 수 없습니다. 다시 로그인해주세요.' };
    }

    const floorPlanPath =
      input.floorPlanPath === null
        ? null
        : typeof input.floorPlanPath === 'string'
          ? input.floorPlanPath.trim()
          : null;

    if (floorPlanPath !== null) {
      if (!floorPlanPath.startsWith(`${labId}/`) || floorPlanPath.includes('..')) {
        return { ok: false, error: '평면도 파일 경로가 올바르지 않습니다.' };
      }
    }

    const rawLocations = Array.isArray(input.locations) ? input.locations : [];
    const cleaned: LayoutLocationInput[] = [];
    const seenIds = new Set<UUID>();

    for (const raw of rawLocations) {
      const id = String(raw?.id ?? '');
      const name = String(raw?.name ?? '').trim();
      const kind = raw?.kind;
      const parentId = raw?.parent_id ? String(raw.parent_id) : null;

      if (!UUID_PATTERN.test(id) || seenIds.has(id)) {
        return { ok: false, error: '위치 식별자가 올바르지 않습니다. 새로고침 후 다시 시도해주세요.' };
      }
      if (!name) {
        return { ok: false, error: '모든 가구·구역과 수납공간에 이름을 입력해주세요.' };
      }
      if (name.length > 60) {
        return { ok: false, error: '위치 이름은 60자 이내로 입력해주세요.' };
      }
      if (kind !== 'furniture' && kind !== 'storage' && kind !== 'zone') {
        return { ok: false, error: '위치 종류가 올바르지 않습니다.' };
      }
      if (parentId !== null && !UUID_PATTERN.test(parentId)) {
        return { ok: false, error: '상위 위치 정보가 올바르지 않습니다.' };
      }
      seenIds.add(id);
      cleaned.push({
        id,
        parent_id: parentId,
        kind,
        name,
        x: toNumberOrNull(raw.x),
        y: toNumberOrNull(raw.y),
        sort_order: Number.isFinite(raw.sort_order) ? Math.trunc(raw.sort_order) : 0,
        active: raw.active !== false,
      });
    }

    // 같은 상위 위치 아래 이름 중복 검사
    const nameKeys = new Set<string>();
    for (const item of cleaned) {
      const key = `${item.parent_id ?? 'root'}::${item.name.toLowerCase()}`;
      if (nameKeys.has(key)) {
        return {
          ok: false,
          error: `같은 단계에 '${item.name}' 위치가 두 번 있습니다. 혼동되지 않도록 이름을 구분해주세요.`,
        };
      }
      nameKeys.add(key);
    }

    // 기존 위치와 삭제 대상 계산
    const { data: existingRows, error: existingError } = await supabase
      .from('locations')
      .select('id,parent_id,kind,name,active')
      .eq('lab_id', labId);

    if (existingError) {
      return { ok: false, error: '기존 배치도를 불러오지 못했습니다. 다시 시도해주세요.' };
    }

    type ExistingLocationRow = {
      id: UUID;
      parent_id: UUID | null;
      kind: string;
      name: string;
      active: boolean;
    };
    const existing = (existingRows ?? []) as ExistingLocationRow[];
    const existingById = new Map(existing.map((row) => [row.id, row]));
    const existingIds = new Set(existing.map((row) => row.id));
    const requestedDeletes = uniqueIds(input.deletedIds).filter((id) =>
      existingIds.has(id),
    );

    // 삭제 대상의 하위 위치까지 함께 삭제 대상으로 계산
    const childrenByParent = new Map<UUID, UUID[]>();
    for (const row of existing) {
      if (!row.parent_id) continue;
      const list = childrenByParent.get(row.parent_id) ?? [];
      list.push(row.id);
      childrenByParent.set(row.parent_id, list);
    }
    const deleteClosure = new Set<UUID>();
    const stack = [...requestedDeletes];
    while (stack.length) {
      const current = stack.pop() as UUID;
      if (deleteClosure.has(current)) continue;
      deleteClosure.add(current);
      for (const childId of childrenByParent.get(current) ?? []) {
        stack.push(childId);
      }
    }

    const kept = cleaned.filter((item) => !deleteClosure.has(item.id));
    const keptIds = new Set(kept.map((item) => item.id));
    for (const item of kept) {
      if (item.parent_id && deleteClosure.has(item.parent_id)) {
        return {
          ok: false,
          error: `'${item.name}' 위치의 상위 위치가 삭제 대상입니다. 하위 위치도 함께 정리해주세요.`,
        };
      }
      if (item.parent_id && !keptIds.has(item.parent_id) && !existingIds.has(item.parent_id)) {
        return {
          ok: false,
          error: `'${item.name}' 위치의 상위 위치를 찾을 수 없습니다. 새로고침 후 다시 시도해주세요.`,
        };
      }
    }

    // 순환 계층 검사
    const keptById = new Map(kept.map((item) => [item.id, item]));
    for (const item of kept) {
      const visited = new Set<UUID>([item.id]);
      let parentId = item.parent_id;
      while (parentId) {
        if (visited.has(parentId)) {
          return { ok: false, error: '위치 계층이 순환합니다. 상위 위치를 다시 확인해주세요.' };
        }
        visited.add(parentId);
        parentId = keptById.get(parentId)?.parent_id ?? null;
      }
    }

    // 공통 위치 계층 규칙(서버 검증):
    //   * 최상위는 가구(furniture) 또는 구역(zone)
    //   * 하위 위치는 수납공간(storage)이며 최대 2단계
    //   * 수납공간(storage)은 자식을 가질 수 없다 (기자재 보관은 리프 storage에만)
    const effectiveLocations = new Map<
      UUID,
      { parent_id: UUID | null; kind: string; name: string; active: boolean }
    >();
    for (const row of existing) {
      effectiveLocations.set(row.id, {
        parent_id: row.parent_id,
        kind: row.kind,
        name: row.name,
        active: row.active,
      });
    }
    for (const item of kept) {
      effectiveLocations.set(item.id, {
        parent_id: item.parent_id,
        kind: item.kind,
        name: item.name,
        active: item.active,
      });
    }
    for (const deletedId of deleteClosure) effectiveLocations.delete(deletedId);

    for (const [locationId, row] of effectiveLocations) {
      if (!row.parent_id) {
        if (row.kind === 'storage') {
          return {
            ok: false,
            error: `'${row.name}' 수납공간은 가구 또는 구역 아래에 추가해주세요. 최상위에는 가구·구역만 둘 수 있습니다.`,
          };
        }
        continue;
      }
      if (row.kind !== 'storage') {
        return {
          ok: false,
          error: `'${row.name}' 위치는 가구·구역 아래의 수납공간이어야 합니다.`,
        };
      }
      const parent = effectiveLocations.get(row.parent_id);
      if (!parent || parent.parent_id) {
        return {
          ok: false,
          error: `'${row.name}' 수납공간의 상위 위치가 올바르지 않습니다. 가구·구역 아래에만 수납공간을 둘 수 있습니다.`,
        };
      }
      if (parent.kind === 'storage') {
        return {
          ok: false,
          error: `'${parent.name}' 수납공간 아래에는 다른 수납공간을 추가할 수 없습니다.`,
        };
      }
      if (locationId === row.parent_id) {
        return { ok: false, error: '위치 계층이 올바르지 않습니다.' };
      }
    }

    // 학급 전체 기자재의 위치별 직접 연결 수를 구한다 (모든 학급 공통 배치도).
    const { data: classRows, error: classError } = await supabase
      .from('classes')
      .select('id')
      .eq('lab_id', labId);
    if (classError) {
      return { ok: false, error: '학급 정보를 확인하지 못했습니다. 다시 시도해주세요.' };
    }
    const classIds = ((classRows ?? []) as { id: UUID }[]).map((row) => row.id);
    const directUsage = new Map<UUID, number>();
    if (classIds.length) {
      const { data: usedRows, error: usedError } = await supabase
        .from('equipment')
        .select('location_id')
        .in('class_id', classIds);
      if (usedError) {
        return {
          ok: false,
          error: '기자재 연결 현황을 확인하지 못해 배치도를 저장할 수 없습니다. 다시 시도해주세요.',
        };
      }
      for (const row of (usedRows ?? []) as { location_id: UUID }[]) {
        if (!row.location_id) continue;
        directUsage.set(row.location_id, (directUsage.get(row.location_id) ?? 0) + 1);
      }
    }

    const effectiveChildren = new Map<UUID, UUID[]>();
    for (const [locationId, row] of effectiveLocations) {
      if (!row.parent_id || !effectiveLocations.has(row.parent_id)) continue;
      const list = effectiveChildren.get(row.parent_id) ?? [];
      list.push(locationId);
      effectiveChildren.set(row.parent_id, list);
    }
    const subtreeUsage = (rootId: UUID): number => {
      let total = 0;
      const stack = [rootId];
      const visited = new Set<UUID>();
      while (stack.length) {
        const current = stack.pop() as UUID;
        if (visited.has(current)) continue;
        visited.add(current);
        total += directUsage.get(current) ?? 0;
        for (const childId of effectiveChildren.get(current) ?? []) stack.push(childId);
      }
      return total;
    };

    // 기자재가 연결된 위치(하위 포함)는 비활성화 차단
    for (const item of kept) {
      const previous = existingById.get(item.id);
      const wasActive = previous ? previous.active : true;
      if (item.active === false && wasActive) {
        const count = subtreeUsage(item.id);
        if (count > 0) {
          return {
            ok: false,
            error:
              `'${item.name}' 위치에 연결된 기자재가 ${count}개 있어 비활성화할 수 없습니다. ` +
              '기자재를 다른 위치로 이동하거나 삭제한 뒤 다시 시도해주세요.',
          };
        }
      }
    }

    // 기자재가 연결된 위치는 삭제 차단 (모든 학급 공통)
    if (deleteClosure.size) {
      const blockedIds = new Set(
        [...deleteClosure].filter((id) => (directUsage.get(id) ?? 0) > 0),
      );
      if (blockedIds.size) {
        const blockedNames = existing
          .filter((row) => blockedIds.has(row.id))
          .map((row) => keptById.get(row.id)?.name ?? existingById.get(row.id)?.name)
          .filter(Boolean);
        return {
          ok: false,
          error:
            `기자재가 연결된 위치${blockedNames.length ? `(${blockedNames.join(', ')})` : ''}는 삭제할 수 없습니다. ` +
            '기자재를 다른 위치로 이동하거나 삭제한 뒤 다시 정리해주세요.',
        };
      }
    }

    // 상위 위치부터 upsert (부모가 먼저 저장되어야 FK가 통과한다)
    const depthCache = new Map<UUID, number>();
    const depthOf = (item: LayoutLocationInput, guard = 0): number => {
      const cached = depthCache.get(item.id);
      if (cached !== undefined) return cached;
      const parent = item.parent_id ? keptById.get(item.parent_id) : undefined;
      const depth = parent && guard < 20 ? depthOf(parent, guard + 1) + 1 : 0;
      depthCache.set(item.id, depth);
      return depth;
    };
    const levels: LayoutLocationInput[][] = [];
    for (const item of kept) {
      const depth = depthOf(item);
      (levels[depth] ??= []).push(item);
    }

    for (const level of levels) {
      if (!level?.length) continue;
      const rows = level.map((item) => ({
        id: item.id,
        lab_id: labId,
        parent_id: item.parent_id,
        kind: item.kind,
        name: item.name,
        x: item.x,
        y: item.y,
        sort_order: item.sort_order,
        active: item.active,
      }));
      const { error: upsertError } = await supabase
        .from('locations')
        .upsert(rows, { onConflict: 'id' });
      if (upsertError) {
        return {
          ok: false,
          error: getErrorMessage(
            upsertError,
            '배치도를 저장하지 못했습니다. 잠시 후 다시 시도해주세요.',
          ),
        };
      }
    }

    const currentFloorPlanPath =
      typeof (lab as { floor_plan_path?: unknown }).floor_plan_path === 'string'
        ? String((lab as { floor_plan_path?: unknown }).floor_plan_path)
        : null;
    if (floorPlanPath !== currentFloorPlanPath) {
      const { error: labUpdateError } = await supabase
        .from('labs')
        .update({ floor_plan_path: floorPlanPath })
        .eq('id', labId)
        .eq('teacher_id', user.id);
      if (labUpdateError) {
        return {
          ok: false,
          error: '평면도 정보를 저장하지 못했습니다. 잠시 후 다시 시도해주세요.',
        };
      }
    }

    if (deleteClosure.size) {
      const { error: deleteError } = await supabase
        .from('locations')
        .delete()
        .eq('lab_id', labId)
        .in('id', [...deleteClosure]);
      if (deleteError) {
        return {
          ok: false,
          error: getErrorMessage(
            deleteError,
            '위치를 삭제하지 못했습니다. 기자재 연결 여부를 확인한 뒤 다시 시도해주세요.',
          ),
        };
      }
    }

    const floorPlanUrl = floorPlanPath
      ? await signFloorPlanPath(supabase, floorPlanPath)
      : null;

    const { data: savedRows, error: savedError } = await supabase
      .from('locations')
      .select('id,lab_id,parent_id,kind,name,x,y,sort_order,active')
      .eq('lab_id', labId)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true });
    if (savedError) {
      return {
        ok: false,
        error: '배치도는 저장되었지만 목록을 다시 불러오지 못했습니다. 화면을 새로고침해주세요.',
      };
    }

    revalidatePath('/teacher');
    revalidatePath('/teacher/layout-editor');
    revalidatePath('/teacher/categories');

    return {
      ok: true,
      data: {
        floorPlanUrl,
        floorPlanPath,
        locations: ((savedRows ?? []) as Record<string, unknown>[]).map(mapLocation),
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '배치도를 저장하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function loadLocationUsageAction(
  labId: UUID,
): Promise<ActionResult<LocationUsage>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(labId)) {
      return { ok: false, error: '실험실 정보가 올바르지 않습니다.' };
    }
    const { data: lab } = await auth.supabase
      .from('labs')
      .select('id')
      .eq('id', labId)
      .eq('teacher_id', auth.user.id)
      .maybeSingle();
    if (!lab) {
      return { ok: false, error: '실험실 정보를 찾을 수 없습니다.' };
    }
    return { ok: true, data: await loadLocationUsage(labId) };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(error, '위치별 기자재 연결 현황을 불러오지 못했습니다.'),
    };
  }
}

// ---------------------------------------------------------------------------
// 카테고리 (모든 학급 공통)
// ---------------------------------------------------------------------------

export async function loadCategoryUsageAction(): Promise<ActionResult<CategoryUsage>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    return { ok: true, data: await loadCategoryUsage() };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(error, '카테고리 사용 현황을 불러오지 못했습니다.'),
    };
  }
}

export async function createCategoryAction(
  rawName: string,
): Promise<ActionResult<Category>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  const name = String(rawName ?? '').trim();
  if (!name) return { ok: false, error: '카테고리 이름을 입력해주세요.' };
  if (name.length > 30) {
    return { ok: false, error: '카테고리 이름은 30자 이내로 입력해주세요.' };
  }

  try {
    const { data: existing, error: existingError } = await auth.supabase
      .from('categories')
      .select('sort_order')
      .eq('teacher_id', auth.user.id);

    if (existingError) {
      return { ok: false, error: '카테고리 목록을 확인하지 못했습니다. 다시 시도해주세요.' };
    }

    const maxOrder = ((existing ?? []) as { sort_order: number }[]).reduce(
      (max, row) => Math.max(max, row.sort_order ?? 0),
      -1,
    );

    const { data, error } = await auth.supabase
      .from('categories')
      .insert({
        teacher_id: auth.user.id,
        name,
        sort_order: maxOrder + 1,
        active: true,
      })
      .select('id,teacher_id,name,sort_order,active')
      .single();

    if (error || !data) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '카테고리를 추가하지 못했습니다. 잠시 후 다시 시도해주세요.',
          { '23505': '이미 같은 이름의 카테고리가 있습니다.' },
        ),
      };
    }

    revalidatePath('/teacher/categories');
    revalidatePath('/teacher');
    return { ok: true, data: mapCategory(data as Record<string, unknown>) };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '카테고리를 추가하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function renameCategoryAction(
  categoryId: UUID,
  rawName: string,
): Promise<ActionResult<Category>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  const name = String(rawName ?? '').trim();
  if (!name) return { ok: false, error: '카테고리 이름을 입력해주세요.' };
  if (name.length > 30) {
    return { ok: false, error: '카테고리 이름은 30자 이내로 입력해주세요.' };
  }

  try {
    const { data, error } = await auth.supabase
      .from('categories')
      .update({ name })
      .eq('id', categoryId)
      .eq('teacher_id', auth.user.id)
      .select('id,teacher_id,name,sort_order,active')
      .maybeSingle();

    if (error || !data) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '카테고리 이름을 바꾸지 못했습니다. 카테고리가 삭제되었을 수 있습니다.',
          { '23505': '이미 같은 이름의 카테고리가 있습니다.' },
        ),
      };
    }

    revalidatePath('/teacher/categories');
    revalidatePath('/teacher');
    return { ok: true, data: mapCategory(data as Record<string, unknown>) };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '카테고리 이름을 바꾸지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function setCategoryActiveAction(
  categoryId: UUID,
  active: boolean,
): Promise<ActionResult<{ id: UUID; active: boolean }>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.supabase
      .from('categories')
      .update({ active: Boolean(active) })
      .eq('id', categoryId)
      .eq('teacher_id', auth.user.id)
      .select('id,active')
      .maybeSingle();

    if (error || !data) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '카테고리 상태를 바꾸지 못했습니다. 다시 시도해주세요.',
        ),
      };
    }

    revalidatePath('/teacher/categories');
    revalidatePath('/teacher');
    return {
      ok: true,
      data: { id: String(data.id), active: data.active !== false },
    };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '카테고리 상태를 바꾸지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function reorderCategoriesAction(
  orderedIds: UUID[],
): Promise<ActionResult<{ ids: UUID[] }>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  const ids = uniqueIds(orderedIds);
  try {
    const { data: existing, error: existingError } = await auth.supabase
      .from('categories')
      .select('id')
      .eq('teacher_id', auth.user.id);

    if (existingError) {
      return { ok: false, error: '카테고리 목록을 확인하지 못했습니다. 다시 시도해주세요.' };
    }

    const existingIds = ((existing ?? []) as { id: UUID }[]).map((row) => row.id);
    if (
      existingIds.length !== ids.length ||
      !ids.every((id) => existingIds.includes(id))
    ) {
      return {
        ok: false,
        error: '카테고리 목록이 바뀌었습니다. 화면을 새로고침한 뒤 다시 시도해주세요.',
      };
    }

    for (let index = 0; index < ids.length; index += 1) {
      const { error } = await auth.supabase
        .from('categories')
        .update({ sort_order: index })
        .eq('id', ids[index])
        .eq('teacher_id', auth.user.id);
      if (error) {
        return {
          ok: false,
          error: '카테고리 순서를 저장하지 못했습니다. 다시 시도해주세요.',
        };
      }
    }

    revalidatePath('/teacher/categories');
    revalidatePath('/teacher');
    return { ok: true, data: { ids } };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '카테고리 순서를 저장하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function deleteCategoryAction(
  categoryId: UUID,
): Promise<ActionResult<{ id: UUID }>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    const { data: category, error: findError } = await auth.supabase
      .from('categories')
      .select('id,name')
      .eq('id', categoryId)
      .eq('teacher_id', auth.user.id)
      .maybeSingle();

    if (findError || !category) {
      return { ok: false, error: '카테고리를 찾을 수 없습니다. 화면을 새로고침해주세요.' };
    }

    const { count, error: countError } = await auth.supabase
      .from('equipment_categories')
      .select('equipment_id', { count: 'exact', head: true })
      .eq('category_id', categoryId);

    if (countError) {
      return { ok: false, error: '카테고리 사용 현황을 확인하지 못했습니다. 다시 시도해주세요.' };
    }

    if ((count ?? 0) > 0) {
      return {
        ok: false,
        error:
          `'${String(category.name)}' 카테고리를 사용하는 기자재가 ${count}개 있어 삭제할 수 없습니다. ` +
          '기존 자료의 분류를 유지해야 하므로 삭제 대신 비활성으로 전환해주세요.',
      };
    }

    const { error: deleteError } = await auth.supabase
      .from('categories')
      .delete()
      .eq('id', categoryId)
      .eq('teacher_id', auth.user.id);

    if (deleteError) {
      return {
        ok: false,
        error: getErrorMessage(
          deleteError,
          '카테고리를 삭제하지 못했습니다. 사용 중인 기자재가 있는지 확인해주세요.',
        ),
      };
    }

    revalidatePath('/teacher/categories');
    revalidatePath('/teacher');
    return { ok: true, data: { id: categoryId } };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '카테고리를 삭제하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

// ---------------------------------------------------------------------------
// 기자재 상세/수정 (교사 전용)
// ---------------------------------------------------------------------------

export async function saveTeacherEquipmentAction(
  draft: TeacherEquipmentDraft,
): Promise<SaveTeacherEquipmentResponse> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    const id = String(draft?.id ?? '');
    const classId = String(draft?.classId ?? '');
    const locationId = String(draft?.locationId ?? '');
    const name = String(draft?.name ?? '').trim();
    const categoryIds = uniqueIds(draft?.categoryIds);
    const aliases = cleanList(draft?.aliases);
    const tags = cleanList(draft?.tags);
    const photoPaths = cleanList(draft?.photoPaths);
    const representativeIndex = Number(draft?.representativeIndex);
    const safetyNote = String(draft?.safetyNote ?? '').trim();

    if (!UUID_PATTERN.test(id) || !UUID_PATTERN.test(classId)) {
      return { ok: false, error: '기자재 정보가 올바르지 않습니다.' };
    }
    if (!name) return { ok: false, error: '기자재 명칭을 입력해주세요.' };
    if (name.length > 80) {
      return { ok: false, error: '기자재 명칭은 80자 이내로 입력해주세요.' };
    }
    if (!UUID_PATTERN.test(locationId)) {
      return { ok: false, error: '보관 위치를 선택해주세요.' };
    }
    if (!categoryIds.length) {
      return { ok: false, error: '카테고리를 하나 이상 선택해주세요.' };
    }
    if (photoPaths.length < 1 || photoPaths.length > 5) {
      return { ok: false, error: '사진은 대표 사진을 포함해 1~5장이어야 합니다.' };
    }
    if (
      !Number.isInteger(representativeIndex) ||
      representativeIndex < 0 ||
      representativeIndex >= photoPaths.length
    ) {
      return { ok: false, error: '대표 사진을 다시 지정해주세요.' };
    }
    if (photoPaths.some((path) => !path.startsWith(`${classId}/`))) {
      return { ok: false, error: '사진 경로가 이 기자재의 학급과 일치하지 않습니다.' };
    }

    const { data: existing, error: existingError } = await auth.supabase
      .from('equipment')
      .select('id,class_id,updated_at')
      .eq('id', id)
      .maybeSingle();

    if (existingError || !existing) {
      return {
        ok: false,
        error: '기자재를 찾을 수 없습니다. 이미 삭제되었거나 권한이 없습니다.',
      };
    }

    const existingRow = existing as { id: UUID; class_id: UUID; updated_at: string };
    if (existingRow.class_id !== classId) {
      return { ok: false, error: '기자재가 현재 학급에 속하지 않습니다.' };
    }

    if (
      draft.expectedUpdatedAt &&
      existingRow.updated_at &&
      draft.expectedUpdatedAt !== existingRow.updated_at
    ) {
      let latest: EquipmentEditorData | undefined;
      try {
        latest = (await loadEquipmentEditorData(id)) ?? undefined;
      } catch {
        latest = undefined;
      }
      return {
        ok: false,
        conflict: true,
        latest,
        error:
          '다른 곳에서 이 기자재를 먼저 수정했습니다. 자동으로 덮어쓰지 않았습니다. 최신 내용과 내 수정 내용을 비교한 뒤 다시 저장해주세요.',
      };
    }

    const { data, error } = await auth.supabase.rpc('save_equipment', {
      p_equipment_id: id,
      p_class_id: classId,
      p_location_id: locationId,
      p_name: name,
      p_description: String(draft.description ?? '').trim() || null,
      p_experiment_topic: String(draft.experimentTopic ?? '').trim() || null,
      p_category_ids: categoryIds,
      p_aliases: aliases,
      p_tags: tags,
      p_photo_paths: photoPaths,
      p_representative_index: representativeIndex,
      p_safety_note: safetyNote || null,
    });

    if (error || !data) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '기자재를 저장하지 못했습니다. 입력한 내용은 화면에 유지됩니다. 다시 시도해주세요.',
          {
            LF403: '이 기자재를 수정할 권한이 없습니다.',
            LF404: '기자재를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.',
            LF410: '보관된 학급의 자료는 수정할 수 없습니다.',
            LF422: '필수 항목과 사진을 확인해주세요. 위치나 카테고리가 바뀌었을 수 있습니다.',
          },
        ),
      };
    }

    const equipmentId = String(data);
    const { data: updated } = await auth.supabase
      .from('equipment')
      .select('updated_at')
      .eq('id', equipmentId)
      .maybeSingle();

    revalidatePath('/teacher');
    revalidatePath(`/teacher/items/${equipmentId}`);

    return {
      ok: true,
      data: {
        equipmentId,
        updatedAt:
          (updated as { updated_at?: string } | null)?.updated_at ??
          new Date().toISOString(),
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '기자재를 저장하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function setEquipmentHiddenAction(
  equipmentId: UUID,
  hidden: boolean,
): Promise<ActionResult<{ id: UUID; isHidden: boolean }>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(equipmentId)) {
      return { ok: false, error: '기자재 정보가 올바르지 않습니다.' };
    }

    const { data, error } = await auth.supabase
      .from('equipment')
      .update({ is_hidden: Boolean(hidden) })
      .eq('id', equipmentId)
      .select('id,is_hidden')
      .maybeSingle();

    if (error || !data) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '숨김 상태를 바꾸지 못했습니다. 기자재가 삭제되었을 수 있습니다.',
        ),
      };
    }

    revalidatePath('/teacher');
    revalidatePath(`/teacher/items/${equipmentId}`);
    return {
      ok: true,
      data: { id: String(data.id), isHidden: data.is_hidden === true },
    };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '숨김 상태를 바꾸지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function deleteTeacherEquipmentAction(
  equipmentId: UUID,
): Promise<ActionResult<{ id: UUID }>> {
  const auth = await requireTeacher();
  if (!auth.ok) return auth;

  try {
    if (!UUID_PATTERN.test(equipmentId)) {
      return { ok: false, error: '기자재 정보가 올바르지 않습니다.' };
    }

    const { error } = await auth.supabase.rpc('delete_equipment', {
      p_equipment_id: equipmentId,
    });

    if (error) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '기자재를 삭제하지 못했습니다. 잠시 후 다시 시도해주세요.',
          {
            LF403: '이 기자재를 삭제할 권한이 없습니다.',
            LF404: '이미 삭제되었거나 찾을 수 없는 기자재입니다.',
            LF410: '보관된 학급의 자료는 삭제할 수 없습니다.',
          },
        ),
      };
    }

    revalidatePath('/teacher');
    revalidatePath(`/teacher/items/${equipmentId}`);
    return { ok: true, data: { id: equipmentId } };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '기자재를 삭제하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}