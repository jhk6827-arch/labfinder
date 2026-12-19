'use client';
/* eslint-disable @next/next/no-img-element */

import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  List,
  LoaderCircle,
  Map,
  MapPin,
  PackageSearch,
  RefreshCw,
  Search,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import type { StudentWorkspace } from '@/app/student/types';
import {
  locationPath,
  representativePhoto,
  type Equipment,
  type UUID,
} from '@/lib/types';
import { EquipmentDetail } from './EquipmentDetail';
import { LocationMap } from './LocationMap';
import { LocationTree, findNodeById } from './LocationTree';
import {
  buildLocationTree,
  getRootAncestorId,
  getSelfAndDescendantIds,
} from './location-utils';
import styles from './FindPanel.module.css';

type FindView = 'results' | 'map' | 'list';

type FindPanelProps = {
  workspace: StudentWorkspace;
  refreshing: boolean;
  offline?: boolean;
  onRefresh: () => Promise<void>;
  onEdit: (equipment: Equipment) => void;
  onDelete: (equipment: Equipment) => Promise<string | null>;
  onGoAdd?: () => void;
};

type EquipmentCardProps = {
  equipment: Equipment;
  compact?: boolean;
  onSelect: (equipment: Equipment) => void;
};

function EquipmentCard({ equipment, compact = false, onSelect }: EquipmentCardProps) {
  const photo = representativePhoto(equipment);
  return (
    <article className={`card equipment-card ${compact ? styles.compactCard : ''}`}>
      {!compact ? (
        <button
          type="button"
          className={styles.photoButton}
          onClick={() => onSelect(equipment)}
          aria-label={`${equipment.name} 사진과 상세 보기`}
        >
          {photo?.url ? (
            <img
              className="equipment-photo"
              src={photo.url}
              alt={`${equipment.name} 대표 사진`}
              loading="lazy"
            />
          ) : (
            <div className="equipment-photo-placeholder">
              <Camera size={29} aria-hidden="true" />
            </div>
          )}
        </button>
      ) : null}

      <div className="equipment-body">
        {compact ? (
          <div className={styles.compactPhoto} aria-hidden="true">
            {photo?.url ? (
              <img src={photo.url} alt="" loading="lazy" />
            ) : (
              <Camera size={22} />
            )}
          </div>
        ) : null}
        <div className={styles.cardText}>
          <h3>{equipment.name}</h3>
          <p className="equipment-location">
            <MapPin size={14} aria-hidden="true" />
            <span>{equipment.locationPath ?? '위치 미지정'}</span>
          </p>
          <div className="equipment-meta">
            {equipment.categories.map((category) => (
              <span className="badge badge-blue" key={category.id}>
                {category.name}
              </span>
            ))}
            {equipment.safety_note?.trim() ? (
              <span className="badge badge-yellow">
                <ShieldAlert size={13} aria-hidden="true" /> 안전 수칙
              </span>
            ) : null}
          </div>
          {!compact && equipment.safety_note?.trim() ? (
            <p className={styles.safetyPreview}>
              <ShieldAlert size={15} aria-hidden="true" />
              <span>{equipment.safety_note}</span>
            </p>
          ) : null}
          <button
            type="button"
            className={`btn btn-secondary btn-sm ${styles.detailButton}`}
            onClick={() => onSelect(equipment)}
          >
            상세·위치 보기
          </button>
        </div>
      </div>
    </article>
  );
}

export function FindPanel({
  workspace,
  refreshing,
  offline = false,
  onRefresh,
  onEdit,
  onDelete,
  onGoAdd,
}: FindPanelProps) {
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<UUID | 'all'>('all');
  const [view, setView] = useState<FindView>('results');
  const [selectedLocationId, setSelectedLocationId] = useState<UUID | null>(null);
  const [highlightedLocationId, setHighlightedLocationId] = useState<UUID | null>(
    null,
  );
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<UUID | null>(null);
  const deferredQuery = useDeferredValue(query);

  const locationTree = useMemo(
    () => buildLocationTree(workspace.locations),
    [workspace.locations],
  );
  const selectedEquipment =
    workspace.equipment.find((equipment) => equipment.id === selectedEquipmentId) ??
    null;

  useEffect(() => {
    if (
      selectedEquipmentId &&
      !workspace.equipment.some((equipment) => equipment.id === selectedEquipmentId)
    ) {
      setSelectedEquipmentId(null);
    }
  }, [selectedEquipmentId, workspace.equipment]);

  const filteredEquipment = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLocaleLowerCase('ko-KR');
    return workspace.equipment.filter((equipment) => {
      const matchesCategory =
        categoryId === 'all' ||
        equipment.categories.some((category) => category.id === categoryId);
      if (!matchesCategory) return false;
      if (!normalizedQuery) return true;

      return [equipment.name, ...equipment.aliases, ...equipment.tags].some((value) =>
        value.toLocaleLowerCase('ko-KR').includes(normalizedQuery),
      );
    });
  }, [categoryId, deferredQuery, workspace.equipment]);

  const locationEquipment = useMemo(() => {
    if (!selectedLocationId) return [];
    const locationIds = getSelfAndDescendantIds(
      selectedLocationId,
      workspace.locations,
    );
    return filteredEquipment.filter((equipment) =>
      locationIds.has(equipment.location_id),
    );
  }, [filteredEquipment, selectedLocationId, workspace.locations]);

  const selectedLocationPath = selectedLocationId
    ? locationPath(selectedLocationId, workspace.locations)
    : '';
  const selectedRootId = getRootAncestorId(
    selectedLocationId,
    workspace.locations,
  );
  const selectedRootNode = findNodeById(locationTree, selectedRootId);

  function selectLocation(locationId: UUID) {
    setSelectedLocationId(locationId);
    setHighlightedLocationId(locationId);
  }

  function showOnMap(equipment: Equipment) {
    setSelectedEquipmentId(equipment.id);
    setSelectedLocationId(equipment.location_id);
    setHighlightedLocationId(equipment.location_id);
    setView('map');
    window.setTimeout(() => {
      document.getElementById('find-map-view')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 0);
  }

  async function handleDelete(equipment: Equipment): Promise<string | null> {
    const error = await onDelete(equipment);
    if (!error) {
      setSelectedEquipmentId(null);
      await onRefresh();
    }
    return error;
  }

  const detail = selectedEquipment ? (
    <EquipmentDetail
      equipment={selectedEquipment}
      canModify={
        !selectedEquipment.is_merged &&
        !selectedEquipment.is_hidden &&
        selectedEquipment.author_student_id === workspace.identity.studentId
      }
      onClose={() => setSelectedEquipmentId(null)}
      onEdit={onEdit}
      onDelete={handleDelete}
      onShowOnMap={showOnMap}
    />
  ) : null;

  const resultSummary = (
    <p className="small muted" aria-live="polite">
      {filteredEquipment.length
        ? `기자재 ${filteredEquipment.length}개를 찾았습니다.`
        : '조건에 맞는 기자재가 없습니다.'}
      {refreshing ? (
        <span className={styles.refreshing}>
          <LoaderCircle className={styles.spin} size={13} aria-hidden="true" /> 최신
          자료 확인 중
        </span>
      ) : null}
    </p>
  );

  const emptyResult = (
    <div className="card empty">
      <PackageSearch size={32} aria-hidden="true" />
      <h3>
        {query.trim() ? `'${query.trim()}' 검색 결과가 없습니다` : '아직 기자재가 없습니다'}
      </h3>
      <p>
        {query.trim()
          ? '다른 이름이나 별칭으로 검색해보세요. 이름표와 눈금을 촬영해 자료를 추가할 수도 있습니다.'
          : '기자재 추가 탭에서 첫 기자재의 사진과 위치를 기록해보세요.'}
      </p>
      {query.trim() || categoryId !== 'all' ? (
        <div className="btn-row" style={{ justifyContent: 'center' }}>
          {query.trim() ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setQuery('')}
            >
              <X size={17} aria-hidden="true" /> 검색어 지우기
            </button>
          ) : null}
          {categoryId !== 'all' ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setCategoryId('all')}
            >
              카테고리 전체 보기
            </button>
          ) : null}
        </div>
      ) : onGoAdd ? (
        <button type="button" className="btn btn-primary" onClick={onGoAdd}>
          첫 기자재 등록하기
        </button>
      ) : null}
    </div>
  );

  function renderLocationResults() {
    if (!selectedLocationId) {
      return (
        <div className="card empty">
          <MapPin size={30} aria-hidden="true" />
          <h3>위치를 선택해주세요</h3>
          <p>지도나 위치 목록에서 가구·수납공간을 선택하면 기자재를 볼 수 있습니다.</p>
        </div>
      );
    }

    return (
      <section className="card" aria-labelledby="location-equipment-title">
        <header className="card-header">
          <span className="tiny muted">위치별 기자재</span>
          <h2 id="location-equipment-title">{selectedLocationPath}</h2>
          <p className="small muted">
            {locationEquipment.length
              ? `기자재 ${locationEquipment.length}`
              : '등록 없음'}
          </p>
        </header>
        <div className="card-pad">
          {locationEquipment.length ? (
            <div className={styles.compactList}>
              {locationEquipment.map((equipment) => (
                <EquipmentCard
                  key={equipment.id}
                  equipment={equipment}
                  compact
                  onSelect={(item) => setSelectedEquipmentId(item.id)}
                />
              ))}
            </div>
          ) : (
            <p className="muted">
              이 위치에는 등록된 기자재가 없습니다. 검색 조건을 바꾸거나 다른 위치를
              선택해보세요.
            </p>
          )}
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="find-title">
      <div className="section-head">
        <div>
          <h1 id="find-title">기자재 찾기</h1>
          <p>이름·별칭·태그로 찾거나 실험실 위치를 따라 둘러보세요.</p>
        </div>
      </div>

      {offline ? (
        <div className="warning-box" role="status">
          <WifiOff size={19} aria-hidden="true" />
          <span>
            오프라인 상태입니다. 마지막으로 불러온 기자재 자료를 표시하고 있습니다.
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void onRefresh()}
            disabled={refreshing}
          >
            <RefreshCw size={15} aria-hidden="true" /> 새로고침
          </button>
        </div>
      ) : null}

      <div className="card search-panel" role="search">
        <form
          className="search-box"
          onSubmit={(event) => {
            event.preventDefault();
            setView('results');
          }}
        >
          <label className="sr-only" htmlFor="equipment-search">
            기자재 이름, 별칭, 태그 검색
          </label>
          <div className={styles.searchInputWrap}>
            <Search size={20} aria-hidden="true" />
            <input
              id="equipment-search"
              className="input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="예: 스포이트, 스포이드, 액체이동"
              autoComplete="off"
            />
            {query ? (
              <button
                type="button"
                className={styles.clearSearch}
                onClick={() => setQuery('')}
                aria-label="검색어 지우기"
              >
                <X size={17} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <button type="submit" className="btn btn-primary">
            <Search size={18} aria-hidden="true" /> 검색
          </button>
        </form>

        <div className={styles.filterRow}>
          <span className="small strong">카테고리</span>
          <div className="chip-row" aria-label="카테고리 필터">
            <button
              type="button"
              className={`chip ${categoryId === 'all' ? 'active' : ''}`}
              onClick={() => setCategoryId('all')}
              aria-pressed={categoryId === 'all'}
            >
              전체
            </button>
            {workspace.categories.map((category) => (
              <button
                key={category.id}
                type="button"
                className={`chip ${categoryId === category.id ? 'active' : ''}`}
                onClick={() => setCategoryId(category.id)}
                aria-pressed={categoryId === category.id}
              >
                {category.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={styles.viewHeader}>
        {resultSummary}
        <div className="tabs" role="tablist" aria-label="기자재 찾기 보기">
          <button
            type="button"
            role="tab"
            id="find-tab-results"
            aria-controls="find-panel-results"
            aria-selected={view === 'results'}
            className={`tab ${view === 'results' ? 'tab-active' : ''}`}
            onClick={() => setView('results')}
          >
            <Search size={16} aria-hidden="true" /> 검색 결과
          </button>
          <button
            type="button"
            role="tab"
            id="find-tab-map"
            aria-controls="find-panel-map"
            aria-selected={view === 'map'}
            className={`tab ${view === 'map' ? 'tab-active' : ''}`}
            onClick={() => setView('map')}
          >
            <Map size={16} aria-hidden="true" /> 실험실 지도
          </button>
          <button
            type="button"
            role="tab"
            id="find-tab-list"
            aria-controls="find-panel-list"
            aria-selected={view === 'list'}
            className={`tab ${view === 'list' ? 'tab-active' : ''}`}
            onClick={() => setView('list')}
          >
            <List size={16} aria-hidden="true" /> 위치 목록
          </button>
        </div>
      </div>

      {view === 'results' ? (
        <div
          id="find-panel-results"
          role="tabpanel"
          aria-labelledby="find-tab-results"
        >
          {filteredEquipment.length ? (
            selectedEquipment ? (
              <div className="find-layout">
                <div className="equipment-grid">
                  {filteredEquipment.map((equipment) => (
                    <EquipmentCard
                      key={equipment.id}
                      equipment={equipment}
                      onSelect={(item) => setSelectedEquipmentId(item.id)}
                    />
                  ))}
                </div>
                {detail}
              </div>
            ) : (
              <div className="equipment-grid">
                {filteredEquipment.map((equipment) => (
                  <EquipmentCard
                    key={equipment.id}
                    equipment={equipment}
                    onSelect={(item) => setSelectedEquipmentId(item.id)}
                  />
                ))}
              </div>
            )
          ) : (
            emptyResult
          )}
        </div>
      ) : null}

      {view === 'map' ? (
        <div
          id="find-panel-map"
          role="tabpanel"
          aria-labelledby="find-tab-map"
          className="find-layout"
        >
          <div className="stack" id="find-map-view">
            <LocationMap
              lab={workspace.lab}
              locations={workspace.locations}
              equipment={filteredEquipment}
              selectedLocationId={selectedLocationId}
              highlightedLocationId={highlightedLocationId}
              onSelectLocation={selectLocation}
              onUseList={() => setView('list')}
              onImageError={() => setView('list')}
            />
            <section className="card" aria-labelledby="map-location-title">
              <header className="card-header">
                <span className="tiny muted">지도에서 선택한 위치</span>
                <h2 id="map-location-title">
                  {selectedLocationPath || '가구·구역을 선택하세요'}
                </h2>
              </header>
              <div className="card-pad">
                {selectedRootNode ? (
                  <LocationTree
                    nodes={[selectedRootNode]}
                    locations={workspace.locations}
                    equipment={filteredEquipment}
                    selectedLocationId={selectedLocationId}
                    onSelectLocation={selectLocation}
                    selectionMode="any"
                  />
                ) : (
                  <p className="muted">
                    평면도의 이름표를 누르거나 위치 목록에서 장소를 선택하세요.
                  </p>
                )}
              </div>
            </section>
          </div>
          {selectedEquipment ? detail : renderLocationResults()}
        </div>
      ) : null}

      {view === 'list' ? (
        <div
          id="find-panel-list"
          role="tabpanel"
          aria-labelledby="find-tab-list"
          className="find-layout"
        >
          <section className="card" aria-labelledby="all-locations-title">
            <header className="card-header">
              <h2 id="all-locations-title">실험실 위치</h2>
              <p className="small muted">
                가구 이름과 세부 수납공간을 선택해 등록된 기자재를 확인하세요.
              </p>
            </header>
            <div className="card-pad">
              <LocationTree
                nodes={locationTree}
                locations={workspace.locations}
                equipment={filteredEquipment}
                selectedLocationId={selectedLocationId}
                onSelectLocation={(locationId) => {
                  selectLocation(locationId);
                  setSelectedEquipmentId(null);
                }}
                selectionMode="any"
              />
            </div>
          </section>
          {selectedEquipment ? detail : renderLocationResults()}
        </div>
      ) : null}
    </section>
  );
}