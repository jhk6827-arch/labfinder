'use client';

import { useEffect, useMemo, useState } from 'react';
import { List, MapPin, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { Equipment, Lab, LabLocation, UUID } from '@/lib/types';
import {
  countEquipmentAtLocation,
  formatLocationCount,
  nearestMappedLocationId,
} from './location-utils';
import styles from './LocationMap.module.css';

type LocationMapProps = {
  lab: Lab;
  locations: LabLocation[];
  equipment: Equipment[];
  selectedLocationId?: UUID | null;
  highlightedLocationId?: UUID | null;
  onSelectLocation?: (locationId: UUID) => void;
  onUseList?: () => void;
  onImageError?: () => void;
};

export function LocationMap({
  lab,
  locations,
  equipment,
  selectedLocationId,
  highlightedLocationId,
  onSelectLocation,
  onUseList,
  onImageError,
}: LocationMapProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const zoomPercent = Math.round(zoom * 100);
  const activeLocations = useMemo(
    () => locations.filter((location) => location.active),
    [locations],
  );
  const mappedLocations = activeLocations.filter(
    (location) => location.x !== null && location.y !== null,
  );
  const selectedMarkerId = nearestMappedLocationId(
    selectedLocationId,
    activeLocations,
  );
  const highlightedMarkerId = nearestMappedLocationId(
    highlightedLocationId,
    activeLocations,
  );

  useEffect(() => {
    setImageFailed(false);
    setZoom(1);
  }, [lab.floorPlanUrl]);

  if (!lab.floorPlanUrl || imageFailed) {
    return (
      <div className="map-shell">
        <div className="map-empty">
          <div>
            <MapPin size={30} aria-hidden="true" />
            <h3>{imageFailed ? '평면도를 불러오지 못했습니다' : '평면도가 준비 중입니다'}</h3>
            <p>
              {imageFailed
                ? '위치 목록에서 같은 장소를 선택할 수 있습니다.'
                : '선생님이 실험실 지도를 준비하고 있습니다. 위치 목록을 이용해주세요.'}
            </p>
            {onUseList ? (
              <button type="button" className="btn btn-secondary" onClick={onUseList}>
                <List size={18} aria-hidden="true" /> 위치 목록 열기
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="map-shell">
      <div className={`map-toolbar ${styles.toolbar}`}>
        <span className="small strong">
          <MapPin size={15} aria-hidden="true" /> {lab.name}
        </span>
        <span className={`tiny muted ${styles.toolbarHint}`}>
          이름표를 눌러 위치를 선택하세요
        </span>
        <div className={styles.zoomControls} role="group" aria-label="평면도 확대·축소">
          <button
            type="button"
            className={styles.zoomButton}
            onClick={() => setZoom((value) => Math.max(1, value - 0.25))}
            disabled={zoom <= 1}
            aria-label="평면도 축소"
            title="축소"
          >
            <ZoomOut size={17} aria-hidden="true" />
          </button>
          <span className={styles.zoomValue} aria-live="polite">
            {zoomPercent}%
          </span>
          <button
            type="button"
            className={styles.zoomButton}
            onClick={() => setZoom((value) => Math.min(2, value + 0.25))}
            disabled={zoom >= 2}
            aria-label="평면도 확대"
            title="확대"
          >
            <ZoomIn size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.zoomButton}
            onClick={() => setZoom(1)}
            disabled={zoom === 1}
            aria-label="평면도 원래 크기로 보기"
            title="원래 크기"
          >
            <Maximize2 size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        className="map-canvas"
        style={{ overflow: 'auto', touchAction: 'pan-x pan-y' }}
        role="region"
        tabIndex={0}
        aria-label={`${lab.name} 평면도 탐색 영역. 확대 후 스크롤해 이동할 수 있습니다.`}
      >
        <div className={styles.zoomSurface} style={{ width: `${zoomPercent}%` }}>
          {/* 서명 URL과 태블릿 촬영 이미지를 그대로 표시하기 위해 일반 img를 사용합니다. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="floor-plan"
            src={lab.floorPlanUrl}
            alt={`${lab.name} 평면도`}
            draggable={false}
            onError={() => {
              setImageFailed(true);
              onImageError?.();
            }}
          />
          {mappedLocations.map((location) => {
            const count = countEquipmentAtLocation(
              location.id,
              equipment,
              activeLocations,
            );
            const isSelected = selectedMarkerId === location.id;
            const isHighlighted = highlightedMarkerId === location.id;
            return (
              <button
                key={location.id}
                type="button"
                className={`map-marker ${isSelected ? 'active selected' : ''} ${
                  isHighlighted ? styles.highlighted : ''
                }`}
                style={{
                  left: `${location.x}%`,
                  top: `${location.y}%`,
                }}
                onClick={() => onSelectLocation?.(location.id)}
                aria-label={`${location.name}, ${formatLocationCount(count)}${
                  isHighlighted ? ', 여기 있습니다' : ''
                }`}
                aria-pressed={isSelected}
                disabled={!onSelectLocation}
              >
                <MapPin size={14} aria-hidden="true" />
                <span>{location.name}</span>
                {count > 0 ? <span className="count">{count}</span> : null}
                {isHighlighted ? (
                  <span className={styles.hereLabel}>여기 있습니다</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}