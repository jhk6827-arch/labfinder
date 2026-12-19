import { cache } from 'react';
import { cookies } from 'next/headers';
import { createClient, hasSupabaseServerEnv } from '@/lib/supabase/server';
import {
  locationPath,
  type Category,
  type Classroom,
  type Equipment,
  type EquipmentPhoto,
  type Lab,
  type LabLocation,
  type UUID,
} from '@/lib/types';
import type {
  CategoryUsage,
  DashboardData,
  EquipmentEditorData,
  LocationUsage,
  TeacherWorkspace,
} from './types';

export type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

const LAB_COLUMNS = 'id,teacher_id,name,floor_plan_path';
const CLASS_COLUMNS = 'id,teacher_id,lab_id,name,code,archived,created_at';
const LOCATION_COLUMNS = 'id,lab_id,parent_id,kind,name,x,y,sort_order,active';
const CATEGORY_COLUMNS = 'id,teacher_id,name,sort_order,active';
const EQUIPMENT_COLUMNS =
  'id,class_id,location_id,name,description,experiment_topic,safety_note,' +
  'author_student_id,author_name,author_number,is_merged,is_hidden,created_at,updated_at';

type EquipmentRow = {
  id: UUID;
  class_id: UUID;
  location_id: UUID;
  name: string;
  description: string | null;
  experiment_topic: string | null;
  safety_note: string | null;
  author_student_id: UUID | null;
  author_name: string;
  author_number: string | null;
  is_merged: boolean;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
};

type PhotoRow = {
  id: UUID;
  equipment_id: UUID;
  class_id: UUID;
  storage_path: string;
  is_representative: boolean;
  sort_order: number;
};

type AliasRow = {
  equipment_id: UUID;
  kind: 'alias' | 'tag';
  value: string;
};

type EquipmentCategoryRow = {
  equipment_id: UUID;
  category_id: UUID;
};

type ClassRow = {
  id: UUID;
  lab_id: UUID;
  teacher_id: UUID;
  name: string;
};

type HydratedEquipment = {
  classRow: ClassRow;
  locations: LabLocation[];
  categories: Category[];
  equipment: Equipment[];
};

export function mapLocation(row: Record<string, unknown>): LabLocation {
  return {
    id: String(row.id),
    lab_id: String(row.lab_id),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    kind: String(row.kind ?? 'zone') as LabLocation['kind'],
    name: String(row.name ?? ''),
    x: typeof row.x === 'number' ? row.x : null,
    y: typeof row.y === 'number' ? row.y : null,
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    active: row.active !== false,
  };
}

export function mapCategory(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    teacher_id: String(row.teacher_id),
    name: String(row.name ?? ''),
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    active: row.active !== false,
  };
}

function mapClassroom(row: Record<string, unknown>): Classroom {
  return {
    id: String(row.id),
    teacher_id: String(row.teacher_id),
    lab_id: String(row.lab_id),
    name: String(row.name ?? ''),
    code: String(row.code ?? ''),
    archived: row.archived === true,
    created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
  };
}

async function createSignedUrlMap(
  supabase: ServerSupabase,
  bucket: 'equipment-photos' | 'floor-plans',
  paths: string[],
): Promise<Map<string, string>> {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  const result = new Map<string, string>();
  if (!uniquePaths.length) return result;

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrls(uniquePaths, 60 * 60);

  if (error || !data) return result;

  for (const item of data) {
    if (item.path && item.signedUrl && !item.error) {
      result.set(item.path, item.signedUrl);
    }
  }
  return result;
}

export async function signFloorPlanPath(
  supabase: ServerSupabase,
  path: string,
): Promise<string | null> {
  const urls = await createSignedUrlMap(supabase, 'floor-plans', [path]);
  return urls.get(path) ?? null;
}

export async function loadEquipmentForClass(
  supabase: ServerSupabase,
  classId: UUID,
  equipmentIds?: UUID[],
): Promise<HydratedEquipment> {
  const { data: classData, error: classError } = await supabase
    .from('classes')
    .select('id,lab_id,teacher_id,name')
    .eq('id', classId)
    .maybeSingle();

  if (classError || !classData) {
    throw new Error('학급 정보를 찾을 수 없습니다. 학급을 다시 선택해주세요.');
  }

  const classRow = classData as unknown as ClassRow;
  const equipmentQuery = supabase
    .from('equipment')
    .select(EQUIPMENT_COLUMNS)
    .eq('class_id', classId)
    .order('created_at', { ascending: false });

  const [locationsResponse, categoriesResponse, equipmentResponse] = await Promise.all([
    supabase
      .from('locations')
      .select(LOCATION_COLUMNS)
      .eq('lab_id', classRow.lab_id)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
    supabase
      .from('categories')
      .select(CATEGORY_COLUMNS)
      .eq('teacher_id', classRow.teacher_id)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
    equipmentIds?.length
      ? equipmentQuery.in('id', equipmentIds)
      : equipmentQuery,
  ]);

  if (locationsResponse.error || categoriesResponse.error || equipmentResponse.error) {
    throw new Error('기자재 자료를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
  }

  const locations = ((locationsResponse.data ?? []) as Record<string, unknown>[]).map(
    mapLocation,
  );
  const categories = ((categoriesResponse.data ?? []) as Record<string, unknown>[]).map(
    mapCategory,
  );
  const equipmentRows = (equipmentResponse.data ?? []) as unknown as EquipmentRow[];
  const ids = equipmentRows.map((row) => row.id);

  let photoRows: PhotoRow[] = [];
  let aliasRows: AliasRow[] = [];
  let equipmentCategoryRows: EquipmentCategoryRow[] = [];

  if (ids.length) {
    const [photosResponse, aliasesResponse, equipmentCategoriesResponse] =
      await Promise.all([
        supabase
          .from('equipment_photos')
          .select('id,equipment_id,class_id,storage_path,is_representative,sort_order')
          .in('equipment_id', ids)
          .order('sort_order', { ascending: true }),
        supabase
          .from('equipment_aliases')
          .select('equipment_id,kind,value')
          .in('equipment_id', ids)
          .order('created_at', { ascending: true }),
        supabase
          .from('equipment_categories')
          .select('equipment_id,category_id')
          .in('equipment_id', ids),
      ]);

    if (
      photosResponse.error ||
      aliasesResponse.error ||
      equipmentCategoriesResponse.error
    ) {
      throw new Error('기자재의 사진과 분류 정보를 불러오지 못했습니다. 다시 시도해주세요.');
    }

    photoRows = (photosResponse.data ?? []) as PhotoRow[];
    aliasRows = (aliasesResponse.data ?? []) as AliasRow[];
    equipmentCategoryRows = (equipmentCategoriesResponse.data ?? []) as EquipmentCategoryRow[];
  }

  const photoUrls = await createSignedUrlMap(
    supabase,
    'equipment-photos',
    photoRows.map((photo) => photo.storage_path),
  );

  const photosByEquipment = new Map<UUID, EquipmentPhoto[]>();
  for (const row of photoRows) {
    const photo: EquipmentPhoto = {
      id: row.id,
      equipment_id: row.equipment_id,
      class_id: row.class_id,
      storage_path: row.storage_path,
      is_representative: row.is_representative,
      sort_order: row.sort_order,
      url: photoUrls.get(row.storage_path) ?? null,
    };
    const list = photosByEquipment.get(row.equipment_id) ?? [];
    list.push(photo);
    photosByEquipment.set(row.equipment_id, list);
  }

  const aliasesByEquipment = new Map<UUID, string[]>();
  const tagsByEquipment = new Map<UUID, string[]>();
  for (const row of aliasRows) {
    const target = row.kind === 'alias' ? aliasesByEquipment : tagsByEquipment;
    const list = target.get(row.equipment_id) ?? [];
    list.push(row.value);
    target.set(row.equipment_id, list);
  }

  const categoryIdsByEquipment = new Map<UUID, UUID[]>();
  for (const row of equipmentCategoryRows) {
    const list = categoryIdsByEquipment.get(row.equipment_id) ?? [];
    list.push(row.category_id);
    categoryIdsByEquipment.set(row.equipment_id, list);
  }

  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const equipment: Equipment[] = equipmentRows.map((row) => {
    const photos = [...(photosByEquipment.get(row.id) ?? [])].sort(
      (a, b) => a.sort_order - b.sort_order,
    );
    const categoryIds = categoryIdsByEquipment.get(row.id) ?? [];
    const equipmentCategories = categoryIds
      .map((categoryId) => categoryById.get(categoryId))
      .filter((category): category is Category => Boolean(category));

    return {
      ...row,
      photos,
      categories: equipmentCategories,
      aliases: aliasesByEquipment.get(row.id) ?? [],
      tags: tagsByEquipment.get(row.id) ?? [],
      location: locations.find((location) => location.id === row.location_id) ?? null,
      locationPath: locationPath(row.location_id, locations),
    };
  });

  return { classRow, locations, categories, equipment };
}

export async function loadDashboardDataForClass(
  classId: UUID,
): Promise<DashboardData> {
  const supabase = await createClient();
  const { equipment } = await loadEquipmentForClass(supabase, classId);

  const { count, error: memberError } = await supabase
    .from('class_members')
    .select('user_id', { count: 'exact', head: true })
    .eq('class_id', classId);

  if (memberError) {
    throw new Error('참여 학생 수를 불러오지 못했습니다. 다시 시도해주세요.');
  }

  const locationCounts: Record<UUID, number> = {};
  for (const item of equipment) {
    locationCounts[item.location_id] = (locationCounts[item.location_id] ?? 0) + 1;
  }

  return {
    classId,
    equipment,
    feed: equipment.slice(0, 10),
    equipmentCount: equipment.length,
    participantCount: count ?? 0,
    locationCounts,
  };
}

export async function loadEquipmentItemForClass(
  classId: UUID,
  equipmentId: UUID,
): Promise<Equipment | null> {
  const supabase = await createClient();
  const { equipment } = await loadEquipmentForClass(supabase, classId, [equipmentId]);
  return equipment[0] ?? null;
}

export async function loadEquipmentEditorData(
  equipmentId: UUID,
): Promise<EquipmentEditorData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('equipment')
    .select('id,class_id,updated_at')
    .eq('id', equipmentId)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as { id: UUID; class_id: UUID; updated_at: string };

  const { classRow, equipment } = await loadEquipmentForClass(supabase, row.class_id, [
    equipmentId,
  ]);
  const item = equipment[0];
  if (!item) return null;

  return {
    equipment: item,
    classId: row.class_id,
    className: classRow.name,
    updatedAt: row.updated_at,
  };
}

export async function loadCategoryUsage(): Promise<CategoryUsage> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('equipment_categories')
    .select('category_id');

  if (error) {
    throw new Error('카테고리 사용 현황을 불러오지 못했습니다. 다시 시도해주세요.');
  }

  const usage: CategoryUsage = {};
  for (const row of (data ?? []) as { category_id: UUID }[]) {
    usage[row.category_id] = (usage[row.category_id] ?? 0) + 1;
  }
  return usage;
}

export async function loadLocationUsage(labId: UUID): Promise<LocationUsage> {
  const supabase = await createClient();
  const { data: classRows, error: classError } = await supabase
    .from('classes')
    .select('id')
    .eq('lab_id', labId);

  if (classError) {
    throw new Error('학급 정보를 불러오지 못했습니다. 다시 시도해주세요.');
  }

  const classIds = ((classRows ?? []) as { id: UUID }[]).map((row) => row.id);
  if (!classIds.length) return {};

  const { data, error } = await supabase
    .from('equipment')
    .select('location_id')
    .in('class_id', classIds);

  if (error) {
    throw new Error('위치별 기자재 연결 현황을 불러오지 못했습니다. 다시 시도해주세요.');
  }

  const usage: LocationUsage = {};
  for (const row of (data ?? []) as { location_id: UUID }[]) {
    usage[row.location_id] = (usage[row.location_id] ?? 0) + 1;
  }
  return usage;
}

export const getTeacherWorkspace = cache(async (): Promise<TeacherWorkspace | null> => {
  if (!hasSupabaseServerEnv()) return null;

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user || user.is_anonymous || !user.email) return null;

    const { data: existingLab } = await supabase
      .from('labs')
      .select('id')
      .eq('teacher_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    let labId = existingLab ? String((existingLab as { id: UUID }).id) : null;
    if (!labId) {
      // 최초 진입 시에만 실험실과 기본 카테고리를 생성한다.
      const { data: bootstrapped, error: bootstrapError } = await supabase.rpc(
        'bootstrap_teacher',
        { p_lab_name: '우리 학교 과학실' },
      );
      if (bootstrapError || !bootstrapped) return null;
      labId = String(bootstrapped);
    }

    const [labResponse, classesResponse, categoriesResponse, locationsResponse] =
      await Promise.all([
        supabase.from('labs').select(LAB_COLUMNS).eq('id', labId).maybeSingle(),
        supabase
          .from('classes')
          .select(CLASS_COLUMNS)
          .eq('teacher_id', user.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('categories')
          .select(CATEGORY_COLUMNS)
          .eq('teacher_id', user.id)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        supabase
          .from('locations')
          .select(LOCATION_COLUMNS)
          .eq('lab_id', String(labId))
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
      ]);

    if (
      labResponse.error ||
      !labResponse.data ||
      classesResponse.error ||
      categoriesResponse.error ||
      locationsResponse.error
    ) {
      return null;
    }

    const labRow = labResponse.data as Record<string, unknown>;
    const floorPlanPath =
      typeof labRow.floor_plan_path === 'string' ? labRow.floor_plan_path : null;
    const floorPlanUrl = floorPlanPath
      ? await signFloorPlanPath(supabase, floorPlanPath)
      : null;

    const lab: Lab = {
      id: String(labRow.id),
      teacher_id: String(labRow.teacher_id),
      name: String(labRow.name ?? ''),
      floor_plan_path: floorPlanPath,
      floorPlanUrl,
    };

    const classes = ((classesResponse.data ?? []) as Record<string, unknown>[]).map(
      mapClassroom,
    );
    const categories = ((categoriesResponse.data ?? []) as Record<string, unknown>[]).map(
      mapCategory,
    );
    const locations = ((locationsResponse.data ?? []) as Record<string, unknown>[]).map(
      mapLocation,
    );

    const cookieStore = await cookies();
    const cookieClassId = cookieStore.get('teacher_class_id')?.value;
    const currentClassId =
      classes.find((classroom) => classroom.id === cookieClassId)?.id ??
      classes[0]?.id ??
      null;

    return {
      userId: user.id,
      userEmail: user.email,
      lab,
      classes,
      categories,
      locations,
      currentClassId,
    };
  } catch {
    return null;
  }
});