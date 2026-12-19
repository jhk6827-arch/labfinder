import type { Equipment, LabLocation, UUID } from '@/lib/types';

export type LocationNode = LabLocation & {
  childNodes: LocationNode[];
};

export function sortLocations(locations: LabLocation[]): LabLocation[] {
  return [...locations].sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ko'),
  );
}

export function buildLocationTree(locations: LabLocation[]): LocationNode[] {
  const nodeById = new Map<UUID, LocationNode>();
  for (const location of locations) {
    nodeById.set(location.id, { ...location, childNodes: [] });
  }

  const roots: LocationNode[] = [];
  for (const node of nodeById.values()) {
    const parent = node.parent_id ? nodeById.get(node.parent_id) : undefined;
    if (parent && parent.id !== node.id) {
      parent.childNodes.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortNodes = (nodes: LocationNode[]) => {
    nodes.sort(
      (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ko'),
    );
    for (const node of nodes) sortNodes(node.childNodes);
  };
  sortNodes(roots);
  return roots;
}

export function findLocationNode(
  nodes: LocationNode[],
  locationId: UUID | null | undefined,
): LocationNode | null {
  if (!locationId) return null;
  for (const node of nodes) {
    if (node.id === locationId) return node;
    const found = findLocationNode(node.childNodes, locationId);
    if (found) return found;
  }
  return null;
}

export function getRootAncestorId(
  locationId: UUID | null | undefined,
  locations: LabLocation[],
): UUID | null {
  if (!locationId) return null;
  const byId = new Map(locations.map((location) => [location.id, location]));
  let current = byId.get(locationId);
  const visited = new Set<UUID>();
  while (current?.parent_id && !visited.has(current.id)) {
    visited.add(current.id);
    const parent = byId.get(current.parent_id);
    if (!parent) break;
    current = parent;
  }
  return current?.id ?? locationId;
}

export function getSelfAndDescendantIds(
  locationId: UUID,
  locations: LabLocation[],
): Set<UUID> {
  const result = new Set<UUID>([locationId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const location of locations) {
      if (
        location.parent_id &&
        result.has(location.parent_id) &&
        !result.has(location.id)
      ) {
        result.add(location.id);
        changed = true;
      }
    }
  }
  return result;
}

export function countEquipmentAtLocation(
  locationId: UUID,
  equipment: Equipment[],
  locations: LabLocation[],
): number {
  const locationIds = getSelfAndDescendantIds(locationId, locations);
  return equipment.filter((item) => locationIds.has(item.location_id)).length;
}

export function countUsageAtLocation(
  locationId: UUID,
  locations: LabLocation[],
  usage: Record<UUID, number>,
): number {
  const locationIds = getSelfAndDescendantIds(locationId, locations);
  let total = 0;
  for (const id of locationIds) {
    total += usage[id] ?? 0;
  }
  return total;
}

export function formatLocationCount(count: number): string {
  return count > 0 ? `기자재 ${count}` : '등록 없음';
}

export function nearestMappedLocationId(
  locationId: UUID | null | undefined,
  locations: LabLocation[],
): UUID | null {
  if (!locationId) return null;
  const byId = new Map(locations.map((location) => [location.id, location]));
  const visited = new Set<UUID>();
  let current = byId.get(locationId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.x !== null && current.y !== null) return current.id;
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return null;
}

export type LocationOption = {
  id: UUID;
  label: string;
  path: string;
  active: boolean;
  depth: number;
};

function collectLocationOptions(
  nodes: LocationNode[],
  trail: string[],
  depth: number,
  output: LocationOption[],
) {
  for (const node of nodes) {
    const pathParts = [...trail, node.name];
    output.push({
      id: node.id,
      label: `${'— '.repeat(depth)}${node.name}${depth > 0 ? '' : ''}`,
      path: pathParts.join(' > '),
      active: node.active,
      depth,
    });
    if (node.childNodes.length) {
      collectLocationOptions(node.childNodes, pathParts, depth + 1, output);
    }
  }
}

export function buildLocationOptions(locations: LabLocation[]): LocationOption[] {
  const options: LocationOption[] = [];
  collectLocationOptions(buildLocationTree(locations), [], 0, options);
  return options;
}
