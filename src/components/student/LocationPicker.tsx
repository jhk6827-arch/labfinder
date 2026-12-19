'use client';

import { useMemo, useState } from 'react';
import { ArrowRight, List, Map, MapPin, MousePointer2 } from 'lucide-react';
import { locationPath, type Equipment, type Lab, type LabLocation, type UUID } from '@/lib/types';
import { LocationMap } from './LocationMap';
import { LocationTree, findNodeById } from './LocationTree';
import {
  buildLocationTree,
  getRootAncestorId,
} from './location-utils';
import styles from './LocationPicker.module.css';

type LocationPickerProps = {
  lab: Lab;
  locations: LabLocation[];
  equipment: Equipment[];
  selectedLocationId: UUID | null;
  onSelectLocation: (locationId: UUID | null) => void;
  onStart: () => void;
};

export function LocationPicker({
  lab,
  locations,
  equipment,
  selectedLocationId,
  onSelectLocation,
  onStart,
}: LocationPickerProps) {
  const [view, setView] = useState<'map' | 'list'>(lab.floorPlanUrl ? 'map' : 'list');
  const [focusedId, setFocusedId] = useState<UUID | null>(() =>
    getRootAncestorId(selectedLocationId, locations),
  );
  const tree = useMemo(() => buildLocationTree(locations), [locations]);
  const focusedNode = findNodeById(tree, focusedId);
  const selectedPath = selectedLocationId
    ? locationPath(selectedLocationId, locations)
    : '';
  const selectedLocation = locations.find(
    (location) => location.id === selectedLocationId,
  );
  const selectedHasChildren = selectedLocation
    ? locations.some(
        (location) => location.active && location.parent_id === selectedLocation.id,
      )
    : false;

  function handleMapSelect(locationId: UUID) {
    const location = locations.find((item) => item.id === locationId);
    if (!location) return;
    setFocusedId(locationId);
    const hasChildren = locations.some(
      (item) => item.active && item.parent_id === locationId,
    );
    if (hasChildren) {
      onSelectLocation(null);
    } else {
      onSelectLocation(locationId);
    }
  }

  function handleListSelect(locationId: UUID) {
    const rootId = getRootAncestorId(locationId, locations);
    setFocusedId(rootId);
    onSelectLocation(locationId);
  }

  return (
    <section className="card" aria-labelledby="location-picker-title">
      <div className="card-header">
        <div className={styles.headerRow}>
          <div>
            <h2 id="location-picker-title">기자재를 발견한 곳을 선택하세요</h2>
            <p className="small muted">
              가구에 서랍·선반이 있으면 반드시 세부 위치까지 선택해주세요.
            </p>
          </div>
          <div className="tabs" role="group" aria-label="위치 선택 방식">
            <button
              type="button"
              className={`tab ${view === 'map' ? 'tab-active' : ''}`}
              onClick={() => setView('map')}
              aria-pressed={view === 'map'}
            >
              <Map size={17} aria-hidden="true" /> 지도
            </button>
            <button
              type="button"
              className={`tab ${view === 'list' ? 'tab-active' : ''}`}
              onClick={() => setView('list')}
              aria-pressed={view === 'list'}
            >
              <List size={17} aria-hidden="true" /> 위치 목록
            </button>
          </div>
        </div>
      </div>

      <div className="card-pad">
        {view === 'map' ? (
          <div className={styles.mapLayout}>
            <LocationMap
              lab={lab}
              locations={locations}
              equipment={equipment}
              selectedLocationId={selectedLocationId}
              onSelectLocation={handleMapSelect}
              onUseList={() => setView('list')}
              onImageError={() => setView('list')}
            />
            <aside className={styles.selectionPanel} aria-label="세부 위치 선택">
              {focusedNode ? (
                <>
                  <span className="eyebrow">
                    <MousePointer2 size={14} aria-hidden="true" /> 선택한 가구·구역
                  </span>
                  <h3>{focusedNode.name}</h3>
                  <p className="small muted">
                    {focusedNode.childNodes.length
                      ? '기자재를 발견한 세부 수납공간을 선택하세요.'
                      : '이 위치를 최종 보관 위치로 사용할 수 있습니다.'}
                  </p>
                  <LocationTree
                    nodes={[focusedNode]}
                    locations={locations}
                    equipment={equipment}
                    selectedLocationId={selectedLocationId}
                    onSelectLocation={handleListSelect}
                    selectionMode="leaf"
                  />
                </>
              ) : (
                <div className={styles.selectPrompt}>
                  <MapPin size={27} aria-hidden="true" />
                  <h3>가구·구역을 선택하세요</h3>
                  <p>평면도의 이름표를 누르면 서랍·선반을 고를 수 있습니다.</p>
                </div>
              )}
            </aside>
          </div>
        ) : (
          <div className={styles.listLayout}>
            <LocationTree
              nodes={tree}
              locations={locations}
              equipment={equipment}
              selectedLocationId={selectedLocationId}
              onSelectLocation={handleListSelect}
              selectionMode="leaf"
            />
          </div>
        )}

        <div className={styles.confirmBar}>
          <div className={styles.selectedSummary} aria-live="polite">
            <span className="small muted">선택한 위치</span>
            <strong className={selectedHasChildren ? styles.invalidSelection : ''}>
              {selectedPath || '아직 선택하지 않았습니다'}
            </strong>
            {selectedHasChildren ? (
              <span className="tiny required">세부 수납공간을 선택해야 합니다.</span>
            ) : null}
          </div>
          <button
            type="button"
            className="btn btn-primary btn-lg"
            disabled={!selectedLocationId || selectedHasChildren}
            onClick={onStart}
          >
            이 위치에 등록하기 <ArrowRight size={19} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}