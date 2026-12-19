import type { ReactNode } from 'react';
import { ChevronDown, MapPin, PackageOpen } from 'lucide-react';
import type { Equipment, LabLocation, UUID } from '@/lib/types';
import {
  countEquipmentAtLocation,
  formatLocationCount,
  type LocationNode,
} from './location-utils';
import styles from './LocationTree.module.css';

type LocationTreeProps = {
  nodes: LocationNode[];
  locations: LabLocation[];
  equipment: Equipment[];
  selectedLocationId?: UUID | null;
  onSelectLocation: (locationId: UUID) => void;
  selectionMode?: 'leaf' | 'any';
  depth?: number;
};

export function LocationTree({
  nodes,
  locations,
  equipment,
  selectedLocationId,
  onSelectLocation,
  selectionMode = 'leaf',
  depth = 0,
}: LocationTreeProps) {
  if (!nodes.length) {
    return (
      <div className="empty">
        <MapPin size={28} aria-hidden="true" />
        <h3>선생님이 실험실 지도를 준비 중입니다</h3>
        <p>등록된 위치가 없습니다. 선생님께 실험실 설정을 확인해주세요.</p>
      </div>
    );
  }

  return (
    <ul className={depth === 0 ? 'location-tree' : styles.nestedList}>
      {nodes.map((node) => {
        const hasChildren = node.childNodes.length > 0;
        const canSelect = selectionMode === 'any' || !hasChildren;
        const selected = selectedLocationId === node.id;
        const count = countEquipmentAtLocation(node.id, equipment, locations);
        const countLabel = formatLocationCount(count);

        let row: ReactNode;
        if (canSelect) {
          row = (
            <button
              type="button"
              className={`location-item ${selected ? 'selected' : ''}`}
              onClick={() => onSelectLocation(node.id)}
              aria-pressed={selected}
              aria-current={selected ? 'true' : undefined}
            >
              <span className={styles.locationName}>
                {hasChildren ? (
                  <PackageOpen size={17} aria-hidden="true" />
                ) : (
                  <MapPin size={17} aria-hidden="true" />
                )}
                <span>{node.name}</span>
              </span>
              <span className="location-count">{countLabel}</span>
            </button>
          );
        } else {
          row = (
            <div className={styles.branchRow}>
              <span className={styles.locationName}>
                <ChevronDown size={16} aria-hidden="true" />
                <PackageOpen size={17} aria-hidden="true" />
                <strong>{node.name}</strong>
              </span>
              <span className="location-count">{countLabel}</span>
            </div>
          );
        }

        return (
          <li key={node.id}>
            {row}
            {hasChildren ? (
              <LocationTree
                nodes={node.childNodes}
                locations={locations}
                equipment={equipment}
                selectedLocationId={selectedLocationId}
                onSelectLocation={onSelectLocation}
                selectionMode={selectionMode}
                depth={depth + 1}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function findNodeById(
  nodes: LocationNode[],
  nodeId: UUID | null,
): LocationNode | null {
  if (!nodeId) return null;
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    const child = findNodeById(node.childNodes, nodeId);
    if (child) return child;
  }
  return null;
}