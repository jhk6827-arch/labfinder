export type UUID = string;

export type Lab = {
  id: UUID;
  teacher_id: UUID;
  name: string;
  floor_plan_path: string | null;
  floorPlanUrl?: string | null;
};

export type Classroom = {
  id: UUID;
  teacher_id: UUID;
  lab_id: UUID;
  name: string;
  code: string;
  archived: boolean;
  created_at?: string;
};

export type LocationKind = 'furniture' | 'storage' | 'zone';

export type LabLocation = {
  id: UUID;
  lab_id: UUID;
  parent_id: UUID | null;
  kind: LocationKind;
  name: string;
  x: number | null;
  y: number | null;
  sort_order: number;
  active: boolean;
  children?: LabLocation[];
  equipmentCount?: number;
};

export type Category = {
  id: UUID;
  teacher_id: UUID;
  name: string;
  sort_order: number;
  active: boolean;
};

export type EquipmentPhoto = {
  id?: UUID;
  equipment_id?: UUID;
  class_id?: UUID;
  storage_path: string;
  is_representative: boolean;
  sort_order: number;
  url?: string | null;
};

export type Equipment = {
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
  photos: EquipmentPhoto[];
  categories: Category[];
  aliases: string[];
  tags: string[];
  location?: LabLocation | null;
  locationPath?: string;
};

export type EquipmentDraft = {
  id?: UUID;
  classId: UUID;
  locationId: UUID;
  name: string;
  description: string;
  experimentTopic: string;
  categoryIds: UUID[];
  aliases: string[];
  tags: string[];
  photoPaths: string[];
  representativeIndex: number;
  safetyNote?: string | null;
};

export type StudentIdentity = {
  userId: UUID;
  classId: UUID;
  className: string;
  studentId: UUID;
  studentNumber: string;
  studentName: string;
  labId: UUID;
};

export type FindPayload = {
  lab: Lab;
  locations: LabLocation[];
  categories: Category[];
  equipment: Equipment[];
};

export type TeacherBootstrap = {
  lab: Lab;
  classes: Classroom[];
  categories: Category[];
};

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export const DEFAULT_CATEGORIES = [
  '실험 도구',
  '측정·관찰 도구',
  '일회용품',
  '청소·정리 도구',
  '안전용품',
  '기타',
] as const;

export function locationPath(
  locationId: UUID | null | undefined,
  locations: LabLocation[],
): string {
  if (!locationId) return '위치 미지정';
  const byId = new Map(locations.map((location) => [location.id, location]));
  const names: string[] = [];
  let current = byId.get(locationId);
  const visited = new Set<UUID>();
  while (current && !visited.has(current.id)) {
    names.unshift(current.name);
    visited.add(current.id);
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return names.length ? names.join(' > ') : '위치 미지정';
}

export function representativePhoto(equipment: Equipment): EquipmentPhoto | undefined {
  return equipment.photos.find((photo) => photo.is_representative) ?? equipment.photos[0];
}