import { createClient, hasSupabaseServerEnv } from '@/lib/supabase/server';
import {
  locationPath,
  type ActionResult,
  type Category,
  type Equipment,
  type EquipmentPhoto,
  type Lab,
  type LabLocation,
  type StudentIdentity,
  type UUID,
} from '@/lib/types';
import type { StudentWorkspace } from './types';

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

type LabRow = {
  id: UUID;
  teacher_id: UUID;
  name: string;
  floor_plan_path: string | null;
};

type ClassRow = {
  id: UUID;
  name: string;
  lab_id: UUID;
  teacher_id: UUID;
  archived: boolean;
  labs: LabRow | LabRow[] | null;
};

type StudentRow = {
  id: UUID;
  class_id: UUID;
  student_number: string;
  student_name: string;
};

type MembershipRow = {
  class_id: UUID;
  student_id: UUID;
  classes: ClassRow | ClassRow[] | null;
  students: StudentRow | StudentRow[] | null;
};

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

export type StudentServerContext = {
  identity: StudentIdentity;
  teacherId: UUID;
  classArchived: boolean;
  lab: Lab;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function mapLocation(row: Record<string, unknown>): LabLocation {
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

function mapCategory(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    teacher_id: String(row.teacher_id),
    name: String(row.name ?? ''),
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : 0,
    active: row.active !== false,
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

export async function getServerStudentContext(): Promise<StudentServerContext | null> {
  if (!hasSupabaseServerEnv()) return null;

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) return null;

    const { data, error } = await supabase
      .from('class_members')
      .select(
        `class_id,
         student_id,
         classes!inner (
           id,
           name,
           lab_id,
           teacher_id,
           archived,
           labs!inner ( id, teacher_id, name, floor_plan_path )
         ),
         students!inner ( id, class_id, student_number, student_name )`,
      )
      .eq('user_id', user.id)
      .order('joined_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;

    const membership = data as unknown as MembershipRow;
    const classroom = one(membership.classes);
    const student = one(membership.students);
    const labRow = one(classroom?.labs);

    if (!classroom || !student || !labRow) return null;

    return {
      identity: {
        userId: user.id,
        classId: membership.class_id,
        className: classroom.name,
        studentId: membership.student_id,
        studentNumber: student.student_number,
        studentName: student.student_name,
        labId: classroom.lab_id,
      },
      teacherId: classroom.teacher_id,
      classArchived: classroom.archived,
      lab: {
        id: labRow.id,
        teacher_id: labRow.teacher_id,
        name: labRow.name,
        floor_plan_path: labRow.floor_plan_path,
        floorPlanUrl: null,
      },
    };
  } catch {
    return null;
  }
}

export async function loadStudentWorkspace(
  context: StudentServerContext,
): Promise<ActionResult<StudentWorkspace>> {
  if (!hasSupabaseServerEnv()) {
    return {
      ok: false,
      error: '서버 연결 설정이 완료되지 않았습니다. 선생님께 문의해주세요.',
    };
  }

  if (context.classArchived) {
    return {
      ok: false,
      error: '보관된 학급은 읽기 전용입니다. 새 학급 코드를 받아 다시 접속해주세요.',
    };
  }

  try {
    const supabase = await createClient();
    const { identity, teacherId, lab } = context;

    const [locationsResponse, categoriesResponse, equipmentResponse] =
      await Promise.all([
        supabase
          .from('locations')
          .select('id,lab_id,parent_id,kind,name,x,y,sort_order,active')
          .eq('lab_id', lab.id)
          .eq('active', true)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        supabase
          .from('categories')
          .select('id,teacher_id,name,sort_order,active')
          .eq('teacher_id', teacherId)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        supabase
          .from('equipment')
          .select(
            `id,class_id,location_id,name,description,experiment_topic,safety_note,
             author_student_id,author_name,author_number,is_merged,is_hidden,
             created_at,updated_at`,
          )
          .eq('class_id', identity.classId)
          .eq('is_hidden', false)
          .is('merged_into_id', null)
          .order('created_at', { ascending: false }),
      ]);

    if (locationsResponse.error || categoriesResponse.error || equipmentResponse.error) {
      return {
        ok: false,
        error: '실험실 자료를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.',
      };
    }

    const locations = ((locationsResponse.data ?? []) as Record<string, unknown>[]).map(
      mapLocation,
    );
    const allCategories = (
      (categoriesResponse.data ?? []) as Record<string, unknown>[]
    ).map(mapCategory);
    const equipmentRows = (equipmentResponse.data ?? []) as unknown as EquipmentRow[];
    const equipmentIds = equipmentRows.map((row) => row.id);

    let photoRows: PhotoRow[] = [];
    let aliasRows: AliasRow[] = [];
    let equipmentCategoryRows: EquipmentCategoryRow[] = [];

    if (equipmentIds.length) {
      const [photosResponse, aliasesResponse, equipmentCategoriesResponse] =
        await Promise.all([
          supabase
            .from('equipment_photos')
            .select(
              'id,equipment_id,class_id,storage_path,is_representative,sort_order',
            )
            .in('equipment_id', equipmentIds)
            .order('sort_order', { ascending: true }),
          supabase
            .from('equipment_aliases')
            .select('equipment_id,kind,value')
            .in('equipment_id', equipmentIds)
            .order('created_at', { ascending: true }),
          supabase
            .from('equipment_categories')
            .select('equipment_id,category_id')
            .in('equipment_id', equipmentIds),
        ]);

      if (
        photosResponse.error ||
        aliasesResponse.error ||
        equipmentCategoriesResponse.error
      ) {
        return {
          ok: false,
          error: '기자재의 사진과 분류 정보를 불러오지 못했습니다. 다시 시도해주세요.',
        };
      }

      photoRows = (photosResponse.data ?? []) as PhotoRow[];
      aliasRows = (aliasesResponse.data ?? []) as AliasRow[];
      equipmentCategoryRows = (equipmentCategoriesResponse.data ??
        []) as EquipmentCategoryRow[];
    }

    const [photoUrls, floorPlanUrls] = await Promise.all([
      createSignedUrlMap(
        supabase,
        'equipment-photos',
        photoRows.map((photo) => photo.storage_path),
      ),
      lab.floor_plan_path
        ? createSignedUrlMap(supabase, 'floor-plans', [lab.floor_plan_path])
        : Promise.resolve(new Map<string, string>()),
    ]);

    const photosByEquipment = new Map<string, EquipmentPhoto[]>();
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

    const aliasesByEquipment = new Map<string, string[]>();
    const tagsByEquipment = new Map<string, string[]>();
    for (const row of aliasRows) {
      const target =
        row.kind === 'alias' ? aliasesByEquipment : tagsByEquipment;
      const list = target.get(row.equipment_id) ?? [];
      list.push(row.value);
      target.set(row.equipment_id, list);
    }

    const categoryIdsByEquipment = new Map<string, UUID[]>();
    for (const row of equipmentCategoryRows) {
      const list = categoryIdsByEquipment.get(row.equipment_id) ?? [];
      list.push(row.category_id);
      categoryIdsByEquipment.set(row.equipment_id, list);
    }

    const categoryById = new Map(allCategories.map((category) => [category.id, category]));
    const equipment: Equipment[] = equipmentRows.map((row) => {
      const photos = [...(photosByEquipment.get(row.id) ?? [])].sort(
        (a, b) => a.sort_order - b.sort_order,
      );
      const categoryIds = categoryIdsByEquipment.get(row.id) ?? [];
      const categories = categoryIds
        .map((categoryId) => categoryById.get(categoryId))
        .filter((category): category is Category => Boolean(category));

      return {
        ...row,
        photos,
        categories,
        aliases: aliasesByEquipment.get(row.id) ?? [],
        tags: tagsByEquipment.get(row.id) ?? [],
        location: locations.find((location) => location.id === row.location_id) ?? null,
        locationPath: locationPath(row.location_id, locations),
      };
    });

    return {
      ok: true,
      data: {
        identity,
        lab: {
          ...lab,
          floorPlanUrl: lab.floor_plan_path
            ? floorPlanUrls.get(lab.floor_plan_path) ?? null
            : null,
        },
        locations,
        categories: allCategories.filter((category) => category.active),
        equipment,
      },
    };
  } catch {
    return {
      ok: false,
      error: '실험실 자료를 불러오는 중 문제가 발생했습니다. 다시 시도해주세요.',
    };
  }
}