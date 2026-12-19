import type {
  Category,
  Equipment,
  Lab,
  LabLocation,
  StudentIdentity,
  UUID,
} from '@/lib/types';

export type StudentWorkspace = {
  identity: StudentIdentity;
  lab: Lab;
  locations: LabLocation[];
  categories: Category[];
  equipment: Equipment[];
};

export type SaveEquipmentResult = {
  equipmentId: UUID;
};

export type DeleteEquipmentResult = {
  equipmentId: UUID;
};

export type StudentTab = 'add' | 'find';
export type SaveIntent = 'next' | 'finish';