import type {
  Category,
  Classroom,
  Equipment,
  Lab,
  LabLocation,
  LocationKind,
  UUID,
} from '@/lib/types';

export type TeacherWorkspace = {
  userId: UUID;
  userEmail: string;
  lab: Lab;
  classes: Classroom[];
  categories: Category[];
  locations: LabLocation[];
  currentClassId: UUID | null;
};

export type DashboardData = {
  classId: UUID;
  equipment: Equipment[];
  feed: Equipment[];
  equipmentCount: number;
  participantCount: number;
  locationCounts: Record<UUID, number>;
};

export type LayoutLocationInput = {
  id: UUID;
  parent_id: UUID | null;
  kind: LocationKind;
  name: string;
  x: number | null;
  y: number | null;
  sort_order: number;
  active: boolean;
};

export type LayoutSaveInput = {
  labId: UUID;
  floorPlanPath: string | null;
  locations: LayoutLocationInput[];
  deletedIds: UUID[];
};

export type EquipmentEditorData = {
  equipment: Equipment;
  classId: UUID;
  className: string;
  updatedAt: string;
};

export type TeacherEquipmentDraft = {
  id: UUID;
  classId: UUID;
  locationId: UUID | null;
  name: string;
  description: string;
  experimentTopic: string;
  categoryIds: UUID[];
  aliases: string[];
  tags: string[];
  photoPaths: string[];
  representativeIndex: number;
  safetyNote: string;
  expectedUpdatedAt: string;
};

export type SaveTeacherEquipmentResult = {
  equipmentId: UUID;
  updatedAt: string;
};

export type SaveTeacherEquipmentResponse =
  | { ok: true; data: SaveTeacherEquipmentResult }
  | {
      ok: false;
      error: string;
      conflict?: boolean;
      latest?: EquipmentEditorData;
    };

export type LocationUsage = Record<UUID, number>;
export type CategoryUsage = Record<UUID, number>;

export type TeacherClassOption = Pick<Classroom, 'id' | 'name' | 'code' | 'archived'>;
export type TeacherCategoryOption = Pick<
  Category,
  'id' | 'name' | 'active' | 'sort_order'
>;