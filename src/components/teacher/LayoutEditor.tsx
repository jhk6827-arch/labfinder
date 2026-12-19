'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  Archive,
  Armchair,
  Camera,
  ChevronDown,
  ChevronUp,
  Eye,
  ImagePlus,
  LoaderCircle,
  MapPin,
  Plus,
  Save,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  loadLocationUsageAction,
  loadPreviewEquipmentAction,
  saveLayoutAction,
} from '@/app/teacher/actions';
import type { LayoutLocationInput, LocationUsage } from '@/app/teacher/types';
import { getErrorMessage } from '@/components/teacher/error-utils';
import type { Equipment, Lab, LabLocation, UUID } from '@/lib/types';
import { createClient } from '@/lib/supabase/client';
import styles from './layout-editor.module.css';

type EditorLocation = LayoutLocationInput;

type Props = {
  lab: Lab;
  initialLocations: LabLocation[];
  initialUsage: LocationUsage;
  currentClassId: UUID | null;
  usageError: string | null;
};

function compareLocations(a: EditorLocation, b: EditorLocation): number {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ko');
}

function clampPercent(value: number): number {
  return Math.min(97, Math.max(3, Math.round(value * 10) / 10));
}

function toEditorLocation(location: LabLocation): EditorLocation {
  return {
    id: location.id,
    parent_id: location.parent_id,
    kind: location.kind,
    name: location.name,
    x: location.x,
    y: location.y,
    sort_order: location.sort_order,
    active: location.active,
  };
}

function topAncestorId(
  locationId: UUID | null | undefined,
  locations: EditorLocation[],
): UUID | null {
  if (!locationId) return null;
  const byId = new Map(locations.map((location) => [location.id, location]));
  let current = byId.get(locationId);
  const visited = new Set<UUID>();
  while (current && current.parent_id && !visited.has(current.id)) {
    visited.add(current.id);
    const parent = byId.get(current.parent_id);
    if (!parent) break;
    current = parent;
  }
  return current?.id ?? null;
}

function pathForLocation(
  locationId: UUID | null | undefined,
  locations: EditorLocation[],
): string {
  if (!locationId) return '위치 미지정';
  const byId = new Map(locations.map((location) => [location.id, location]));
  const names: string[] = [];
  let current = byId.get(locationId);
  const visited = new Set<UUID>();
  while (current && !visited.has(current.id)) {
    names.unshift(current.name || '(이름 없음)');
    visited.add(current.id);
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return names.length ? names.join(' > ') : '위치 미지정';
}

function floorPlanHeader(locations: EditorLocation[]) {
  return locations.filter((location) => !location.parent_id).sort(compareLocations);
}

export default function LayoutEditor({
  lab,
  initialLocations,
  initialUsage,
  currentClassId,
  usageError,
}: Props) {
  const router = useRouter();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragIdRef = useRef<UUID | null>(null);
  const dragMovedRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [locations, setLocations] = useState<EditorLocation[]>(() =>
    initialLocations.map(toEditorLocation),
  );
  const [deletedIds, setDeletedIds] = useState<UUID[]>([]);
  const [floorPlanPath, setFloorPlanPath] = useState<string | null>(lab.floor_plan_path);
  const [floorPlanUrl, setFloorPlanUrl] = useState<string | null>(lab.floorPlanUrl ?? null);
  const [selectedId, setSelectedId] = useState<UUID | null>(null);
  const [addKind, setAddKind] = useState<'furniture' | 'zone' | null>(null);
  const [usage, setUsage] = useState<LocationUsage>(initialUsage);
  const [dirty, setDirty] = useState(false);

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [newChildName, setNewChildName] = useState('');

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewEquipment, setPreviewEquipment] = useState<Equipment[]>([]);
  const [previewMarkerId, setPreviewMarkerId] = useState<UUID | null>(null);

  const topLocations = useMemo(
    () => locations.filter((location) => !location.parent_id).sort(compareLocations),
    [locations],
  );

  const selected = useMemo(
    () => locations.find((location) => location.id === selectedId) ?? null,
    [locations, selectedId],
  );

  const selectedChildren = useMemo(() => {
    if (!selected) return [];
    return locations.filter((location) => location.parent_id === selected.id).sort(compareLocations);
  }, [locations, selected]);

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!previewOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [previewOpen]);

  function markDirty() {
    setDirty(true);
    setPanelError(null);
  }

  function updateLocation(id: UUID, patch: Partial<EditorLocation>) {
    setLocations((previous) =>
      previous.map((location) => (location.id === id ? { ...location, ...patch } : location)),
    );
    markDirty();
  }

  function subtreeUsage(id: UUID): number {
    let total = 0;
    const stack = [id];
    const seen = new Set<UUID>();
    while (stack.length) {
      const current = stack.pop() as UUID;
      if (seen.has(current)) continue;
      seen.add(current);
      total += usage[current] ?? 0;
      for (const location of locations) {
        if (location.parent_id === current) stack.push(location.id);
      }
    }
    return total;
  }

  function childrenOf(id: UUID): EditorLocation[] {
    return locations.filter((location) => location.parent_id === id).sort(compareLocations);
  }

  function handleCanvasClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (!addKind) {
      setSelectedId(null);
      setPanelError(null);
      return;
    }
    if (!floorPlanUrl) {
      setPageError('평면도를 먼저 등록한 뒤 마커를 배치해주세요.');
      return;
    }
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const x = clampPercent(((event.clientX - rect.left) / rect.width) * 100);
    const y = clampPercent(((event.clientY - rect.top) / rect.height) * 100);
    const sameKind = topLocations.filter((location) => location.kind === addKind);
    const id = crypto.randomUUID();
    const maxOrder = locations.reduce((max, location) => Math.max(max, location.sort_order), -1);
    const newLocation: EditorLocation = {
      id,
      parent_id: null,
      kind: addKind,
      name: `${addKind === 'furniture' ? '가구' : '구역'} ${sameKind.length + 1}`,
      x,
      y,
      sort_order: maxOrder + 1,
      active: true,
    };

    setLocations((previous) => [...previous, newLocation]);
    setSelectedId(id);
    setAddKind(null);
    setDirty(true);
    setPageError(null);
    setPanelError(null);
  }

  function handleMarkerPointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    id: UUID,
  ) {
    if (addKind) return;
    event.stopPropagation();
    dragIdRef.current = id;
    dragMovedRef.current = false;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 포인터 캡처를 지원하지 않는 환경에서도 기본 이동은 동작한다.
    }
    setSelectedId(id);
    setPanelError(null);
  }

  function handleMarkerPointerMove(
    event: ReactPointerEvent<HTMLButtonElement>,
    id: UUID,
  ) {
    if (dragIdRef.current !== id) return;
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const x = clampPercent(((event.clientX - rect.left) / rect.width) * 100);
    const y = clampPercent(((event.clientY - rect.top) / rect.height) * 100);
    dragMovedRef.current = true;
    setLocations((previous) =>
      previous.map((location) => (location.id === id ? { ...location, x, y } : location)),
    );
    setDirty(true);
  }

  function handleMarkerPointerUp(event: ReactPointerEvent<HTMLButtonElement>, id: UUID) {
    if (dragIdRef.current !== id) return;
    dragIdRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // 이미 해제되었거나 지원하지 않는 경우 무시한다.
    }
    if (dragMovedRef.current) {
      setPanelError(null);
    }
  }

  function handleMarkerClick(event: ReactMouseEvent<HTMLButtonElement>, id: UUID) {
    event.stopPropagation();
    setSelectedId(id);
    setPanelError(null);
  }

  function handleToggleActive(location: EditorLocation, nextActive: boolean) {
    if (!nextActive) {
      const count = subtreeUsage(location.id);
      if (count > 0) {
        setPanelError(
          `연결된 기자재가 ${count}개 있어 비활성화할 수 없습니다. 기자재를 다른 위치로 이동하거나 삭제한 뒤 다시 시도해주세요.`,
        );
        return;
      }
    }
    updateLocation(location.id, { active: nextActive });
  }

  function handleDeleteLocation(location: EditorLocation) {
    setPanelError(null);
    const children = childrenOf(location.id);
    if (children.length > 0) {
      setPanelError(
        '하위 수납공간이 있는 위치는 삭제할 수 없습니다. 수납공간을 먼저 삭제하거나 다른 가구로 옮겨주세요.',
      );
      return;
    }
    const count = usage[location.id] ?? 0;
    if (count > 0) {
      setPanelError(
        `기자재가 ${count}개 연결된 위치는 삭제할 수 없습니다. 기자재를 다른 위치로 이동하거나 삭제한 뒤 다시 시도해주세요. 대신 비활성으로 전환할 수 있습니다.`,
      );
      return;
    }
    const confirmed = window.confirm(`'${location.name || '이 위치'}'을(를) 배치도에서 삭제할까요?`);
    if (!confirmed) return;

    setLocations((previous) => previous.filter((item) => item.id !== location.id));
    setDeletedIds((previous) => [...new Set([...previous, location.id])]);
    if (selectedId === location.id) setSelectedId(null);
    setDirty(true);
  }

  function handleAddChild() {
    if (!selected || selected.parent_id) return;
    const name = newChildName.trim();
    if (!name) {
      setPanelError('수납공간 이름을 입력해주세요.');
      return;
    }
    if (name.length > 60) {
      setPanelError('수납공간 이름은 60자 이내로 입력해주세요.');
      return;
    }
    if (
      selectedChildren.some(
        (child) => child.name.trim().toLowerCase() === name.toLowerCase(),
      )
    ) {
      setPanelError(`'${selected.name}' 아래에 같은 이름의 수납공간이 이미 있습니다.`);
      return;
    }
    const maxOrder = selectedChildren.reduce(
      (max, child) => Math.max(max, child.sort_order),
      -1,
    );
    const newChild: EditorLocation = {
      id: crypto.randomUUID(),
      parent_id: selected.id,
      kind: 'storage',
      name,
      x: null,
      y: null,
      sort_order: maxOrder + 1,
      active: true,
    };
    setLocations((previous) => [...previous, newChild]);
    setNewChildName('');
    setPanelError(null);
    setDirty(true);
  }

  function handleMoveChild(child: EditorLocation, direction: -1 | 1) {
    if (!selected) return;
    const list = childrenOf(selected.id);
    const index = list.findIndex((item) => item.id === child.id);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= list.length) return;
    const reordered = [...list];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    const orderById = new Map(reordered.map((item, order) => [item.id, order]));
    setLocations((previous) =>
      previous.map((location) =>
        orderById.has(location.id)
          ? { ...location, sort_order: orderById.get(location.id) as number }
          : location,
      ),
    );
    markDirty();
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setPageError(null);
    if (!file.type.startsWith('image/')) {
      setPageError('평면도는 이미지 파일(JPG, PNG, WebP)만 등록할 수 있습니다.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setPageError('평면도 이미지는 12MB 이하만 등록할 수 있습니다.');
      return;
    }

    setUploading(true);
    try {
      const { default: imageCompression } = await import('browser-image-compression');
      let blob: Blob = file;
      try {
        blob = await imageCompression(file, {
          maxSizeMB: 1.8,
          maxWidthOrHeight: 2200,
          useWebWorker: true,
          fileType: 'image/jpeg',
          initialQuality: 0.85,
        });
      } catch {
        // 압축에 실패하면 원본 이미지를 그대로 업로드한다.
        blob = file;
      }

      const path = `${lab.id}/floor-${crypto.randomUUID()}.jpg`;
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from('floor-plans')
        .upload(path, blob, {
          contentType: blob.type || 'image/jpeg',
          cacheControl: '3600',
          upsert: false,
        });
      if (uploadError) {
        setPageError(
          getErrorMessage(
            uploadError,
            '평면도를 업로드하지 못했습니다. 네트워크와 파일 형식을 확인하고 다시 시도해주세요.',
          ),
        );
        return;
      }

      const { data: signed, error: signError } = await supabase.storage
        .from('floor-plans')
        .createSignedUrl(path, 60 * 60);
      if (signError || !signed?.signedUrl) {
        setPageError(
          '평면도는 업로드되었지만 미리보기를 불러오지 못했습니다. 아래 저장 버튼을 누른 뒤 다시 확인해주세요.',
        );
        setFloorPlanPath(path);
        setFloorPlanUrl(null);
        setDirty(true);
        return;
      }

      setFloorPlanPath(path);
      setFloorPlanUrl(signed.signedUrl);
      setDirty(true);
      showToast('평면도를 업로드했습니다. 아래 저장 버튼을 눌러 반영해주세요.');
    } catch (error) {
      setPageError(
        getErrorMessage(
          error,
          '평면도를 업로드하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setUploading(false);
    }
  }

  function handleRemoveFloorPlan() {
    if (!floorPlanPath && !floorPlanUrl) return;
    const confirmed = window.confirm(
      '등록된 평면도를 제거할까요? 저장하면 학생 화면에서도 평면도가 사라집니다. 기자재 연결은 유지됩니다.',
    );
    if (!confirmed) return;
    setFloorPlanPath(null);
    setFloorPlanUrl(null);
    setDirty(true);
    setPageError(null);
  }

  async function handleSave() {
    if (saving) return;
    setPageError(null);
    setPanelError(null);

    const cleaned = locations.map((location) => ({
      ...location,
      name: location.name.trim(),
      parent_id: location.parent_id ?? null,
      x: location.parent_id ? null : location.x,
      y: location.parent_id ? null : location.y,
    }));

    if (cleaned.some((location) => !location.name)) {
      setPageError('모든 가구·구역과 수납공간에 이름을 입력해주세요.');
      return;
    }

    setSaving(true);
    const previousFloorPlanPath = floorPlanPath;
    try {
      const result = await saveLayoutAction({
        labId: lab.id,
        floorPlanPath,
        locations: cleaned,
        deletedIds,
      });
      if (!result.ok) {
        setPageError(result.error);
        return;
      }

      const savedLocations = result.data.locations.map(toEditorLocation);
      setLocations(savedLocations);
      setDeletedIds([]);
      setFloorPlanPath(result.data.floorPlanPath);
      setFloorPlanUrl(result.data.floorPlanUrl);
      setDirty(false);
      setAddKind(null);
      setSelectedId((current) =>
        current && savedLocations.some((location) => location.id === current) ? current : null,
      );
      showToast('배치도와 위치를 저장했습니다.');

      if (previousFloorPlanPath && previousFloorPlanPath !== result.data.floorPlanPath) {
        try {
          const supabase = createClient();
          await supabase.storage.from('floor-plans').remove([previousFloorPlanPath]);
        } catch {
          // 이전 평면도 정리 실패는 저장 결과에 영향을 주지 않는다.
        }
      }

      try {
        const usageResult = await loadLocationUsageAction(lab.id);
        if (usageResult.ok) setUsage(usageResult.data);
      } catch {
        // 사용 현황 갱신 실패는 다음 새로고침에서 반영된다.
      }

      router.refresh();
    } catch (error) {
      setPageError(
        getErrorMessage(
          error,
          '배치도를 저장하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요. 편집한 내용은 이 화면에 유지됩니다.',
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  async function openPreview() {
    setPreviewOpen(true);
    setPreviewError(null);
    setPreviewMarkerId(null);
    if (!currentClassId) {
      setPreviewEquipment([]);
      return;
    }
    setPreviewLoading(true);
    try {
      const result = await loadPreviewEquipmentAction(currentClassId);
      if (!result.ok) {
        setPreviewError(result.error);
        setPreviewEquipment([]);
        return;
      }
      setPreviewEquipment(result.data);
    } catch (error) {
      setPreviewError(
        getErrorMessage(error, '미리보기용 기자재를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.'),
      );
      setPreviewEquipment([]);
    } finally {
      setPreviewLoading(false);
    }
  }

  const previewTopLocations = useMemo(
    () =>
      topLocations.filter(
        (location) =>
          location.active &&
          typeof location.x === 'number' &&
          typeof location.y === 'number',
      ),
    [topLocations],
  );

  const previewFilteredEquipment = useMemo(() => {
    if (!previewMarkerId) return previewEquipment;
    return previewEquipment.filter(
      (item) => topAncestorId(item.location_id, locations) === previewMarkerId,
    );
  }, [previewEquipment, previewMarkerId, locations]);

  function countForMarker(markerId: UUID): number {
    return previewEquipment.filter(
      (item) => topAncestorId(item.location_id, locations) === markerId,
    ).length;
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="section-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>배치도·위치 관리</h1>
          <p>
            실험실 평면도에 가구·구역을 배치하고, 그 아래에 수납공간을 만들어 기자재 보관
            위치로 사용합니다. 배치도와 위치는 모든 학급이 함께 사용합니다.
          </p>
        </div>
        <div className="row wrap">
          {dirty && (
            <span className="badge badge-yellow" role="status">
              저장되지 않은 변경사항
            </span>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void openPreview()}
            disabled={!floorPlanUrl}
            title={!floorPlanUrl ? '평면도를 먼저 등록해주세요.' : undefined}
          >
            <Eye size={17} aria-hidden /> 학생 화면 미리보기
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleSave()}
            disabled={saving || uploading}
          >
            {saving ? (
              <LoaderCircle size={17} className="spinner" aria-hidden />
            ) : (
              <Save size={17} aria-hidden />
            )}
            {saving ? '저장 중...' : '배치도 저장'}
          </button>
        </div>
      </div>

      {usageError && (
        <div className="warning-box" role="status">
          {usageError}
        </div>
      )}
      {pageError && (
        <div className="error-box" role="alert">
          {pageError}
        </div>
      )}

      <div className="layout-editor">
        <div className="stack" style={{ gap: 14 }}>
          <div className={`card ${styles.mapCard}`}>
            <div className={styles.mapToolbar}>
              <div className={styles.paletteGroup}>
                <span className={`label ${styles.toolbarLabel}`}>배치할 항목</span>
                <button
                  type="button"
                  className={`btn btn-secondary btn-sm ${addKind === 'furniture' ? styles.paletteActive : ''}`}
                  onClick={() => {
                    setAddKind((current) => (current === 'furniture' ? null : 'furniture'));
                    setPageError(null);
                  }}
                  disabled={!floorPlanUrl || saving || uploading}
                  aria-pressed={addKind === 'furniture'}
                >
                  <Armchair size={16} aria-hidden /> 가구 추가
                </button>
                <button
                  type="button"
                  className={`btn btn-secondary btn-sm ${addKind === 'zone' ? styles.paletteActive : ''}`}
                  onClick={() => {
                    setAddKind((current) => (current === 'zone' ? null : 'zone'));
                    setPageError(null);
                  }}
                  disabled={!floorPlanUrl || saving || uploading}
                  aria-pressed={addKind === 'zone'}
                >
                  <Square size={15} aria-hidden /> 구역 추가
                </button>
              </div>

              <div className="row wrap" style={{ gap: 7 }}>
                <input
                  ref={fileInputRef}
                  className="sr-only"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  onChange={(event) => void handleFileChange(event)}
                  aria-label="평면도 이미지 선택"
                  disabled={uploading || saving}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || saving}
                >
                  {uploading ? (
                    <LoaderCircle size={15} className="spinner" aria-hidden />
                  ) : floorPlanPath ? (
                    <ImagePlus size={15} aria-hidden />
                  ) : (
                    <Upload size={15} aria-hidden />
                  )}
                  {uploading ? '업로드 중...' : floorPlanUrl ? '평면도 교체' : '평면도 업로드'}
                </button>
                {floorPlanUrl && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleRemoveFloorPlan}
                    disabled={uploading || saving}
                  >
                    <Trash2 size={15} aria-hidden /> 평면도 제거
                  </button>
                )}
              </div>
            </div>

            {floorPlanUrl ? (
              <div
                ref={wrapperRef}
                className={`${styles.floorCanvas} ${addKind ? styles.floorPlacing : ''}`}
                onClick={handleCanvasClick}
                role="presentation"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={floorPlanUrl}
                  alt={`${lab.name} 평면도`}
                  className={styles.floorImg}
                  draggable={false}
                />
                {topLocations
                  .filter((location) => typeof location.x === 'number' && typeof location.y === 'number')
                  .map((location) => {
                    const isSelected = location.id === selectedId;
                    const count = subtreeUsage(location.id);
                    return (
                      <button
                        key={location.id}
                        type="button"
                        className={`map-marker ${isSelected ? 'selected' : ''} ${
                          !location.active ? 'inactive' : ''
                        }`}
                        style={{
                          left: `${location.x}%`,
                          top: `${location.y}%`,
                          pointerEvents: addKind ? 'none' : 'auto',
                          cursor: addKind ? 'crosshair' : 'grab',
                          touchAction: 'none',
                        }}
                        onPointerDown={(event) => handleMarkerPointerDown(event, location.id)}
                        onPointerMove={(event) => handleMarkerPointerMove(event, location.id)}
                        onPointerUp={(event) => handleMarkerPointerUp(event, location.id)}
                        onPointerCancel={(event) => handleMarkerPointerUp(event, location.id)}
                        onClick={(event) => handleMarkerClick(event, location.id)}
                        aria-label={`${location.name}, 기자재 ${count}개${
                          location.active ? '' : ', 비활성'
                        }`}
                        aria-pressed={isSelected}
                      >
                        {location.kind === 'furniture' ? (
                          <Armchair size={13} aria-hidden />
                        ) : (
                          <Square size={12} aria-hidden />
                        )}
                        {location.name || '이름 없음'}
                        <span className="count">{count}</span>
                      </button>
                    );
                  })}
              </div>
            ) : (
              <div className={styles.mapEmpty}>
                <div className={styles.mapEmptyIcon}>
                  <MapPin size={26} aria-hidden />
                </div>
                <h3>평면도를 등록해주세요</h3>
                <p>
                  실험실 평면도 이미지를 업로드하면 그 위에 가구와 구역 마커를 배치하고,
                  학생 화면에 보여줄 보관 위치를 만들 수 있습니다.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || saving}
                >
                  {uploading ? (
                    <LoaderCircle size={17} className="spinner" aria-hidden />
                  ) : (
                    <Upload size={17} aria-hidden />
                  )}
                  {uploading ? '업로드 중...' : '평면도 업로드'}
                </button>
                <p className="tiny" style={{ margin: 0 }}>
                  JPG·PNG·WebP, 12MB 이하 · 업로드 후 아래 ‘배치도 저장’을 눌러야 반영됩니다.
                </p>
              </div>
            )}

            {floorPlanUrl && (
              <div className={styles.mapHint}>
                {addKind ? (
                  <>
                    <MapPin size={15} aria-hidden />
                    <strong>
                      {addKind === 'furniture' ? '가구' : '구역'} 마커를 놓을 위치를 평면도에서
                      클릭하세요.
                    </strong>
                    <span>배치 후 이름을 바꾸고 수납공간을 추가할 수 있습니다.</span>
                  </>
                ) : (
                  <>
                    <MapPin size={15} aria-hidden />
                    <span>
                      마커를 클릭해 선택하고, 끌어서 위치를 옮길 수 있습니다. 빈 곳을 클릭하면 선택이
                      해제됩니다.
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className={`card ${styles.treeCard}`}>
            <div className="card-header row-between wrap">
              <div>
                <h3>위치 목록</h3>
                <p className="small muted" style={{ margin: '3px 0 0' }}>
                  가구·구역 {topLocations.length}개 · 수납공간{' '}
                  {locations.filter((location) => location.parent_id).length}개
                </p>
              </div>
            </div>
            <div className={styles.treeBody}>
              {topLocations.length === 0 ? (
                <p className="small muted" style={{ margin: 0 }}>
                  {floorPlanUrl
                    ? '아직 배치한 가구·구역이 없습니다. 위에서 ‘가구 추가’ 또는 ‘구역 추가’를 누른 뒤 평면도를 클릭하세요.'
                    : '평면도를 등록하고 가구·구역을 추가하면 여기에 위치 계층이 표시됩니다.'}
                </p>
              ) : (
                topLocations.map((top) => {
                  const children = childrenOf(top.id);
                  return (
                    <div key={top.id} className={styles.treeGroup}>
                      <button
                        type="button"
                        className={`location-item ${selectedId === top.id ? 'selected' : ''}`}
                        onClick={() => {
                          setSelectedId(top.id);
                          setPanelError(null);
                        }}
                      >
                        <span className={styles.treeName}>
                          {top.kind === 'furniture' ? (
                            <Armchair size={15} aria-hidden />
                          ) : (
                            <Square size={14} aria-hidden />
                          )}
                          <span>{top.name || '(이름 없음)'}</span>
                          {!top.active && <span className="badge">비활성</span>}
                        </span>
                        <span className="location-count">기자재 {subtreeUsage(top.id)}</span>
                      </button>
                      {children.map((child) => (
                        <div
                          key={child.id}
                          className={`${styles.treeChild} ${
                            selectedId === child.id ? styles.treeChildSelected : ''
                          }`}
                        >
                          <span className={styles.treeName}>
                            <Archive size={14} aria-hidden />
                            <span>{child.name || '(이름 없음)'}</span>
                            {!child.active && <span className="badge">비활성</span>}
                          </span>
                          <span className="location-count">{usage[child.id] ?? 0}</span>
                        </div>
                      ))}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <aside className="property-panel">
          <div className={`card ${styles.panelCard}`}>
            {selected ? (
              <div className={styles.panelBody}>
                <div className="row-between">
                  <h3>{selected.parent_id ? '수납공간' : selected.kind === 'furniture' ? '가구' : '구역'} 설정</h3>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="선택 해제"
                    onClick={() => {
                      setSelectedId(null);
                      setPanelError(null);
                    }}
                  >
                    <X size={18} aria-hidden />
                  </button>
                </div>

                <div className="field">
                  <label className="label" htmlFor="location-name">
                    이름 <span className="required">*</span>
                  </label>
                  <input
                    id="location-name"
                    className="input"
                    value={selected.name}
                    onChange={(event) => updateLocation(selected.id, { name: event.target.value })}
                    maxLength={60}
                    placeholder="예: 실험대 1, 약품장"
                    disabled={saving}
                  />
                </div>

                <div className={styles.panelMeta}>
                  <span className="badge badge-blue">
                    {selected.parent_id
                      ? '수납공간'
                      : selected.kind === 'furniture'
                        ? '가구'
                        : '구역'}
                  </span>
                  {selected.parent_id && (
                    <span className="tiny muted">
                      상위: {locationParentName(selected.parent_id, locations)}
                    </span>
                  )}
                  {!selected.parent_id && (
                    <span className="tiny muted">
                      평면도 {selected.x?.toFixed(1) ?? '-'}% · {selected.y?.toFixed(1) ?? '-'}%
                    </span>
                  )}
                </div>

                <label className={styles.toggleRow}>
                  <input
                    type="checkbox"
                    checked={selected.active}
                    onChange={(event) => handleToggleActive(selected, event.target.checked)}
                    disabled={saving}
                  />
                  <span>
                    <strong>학생 화면에 표시</strong>
                    <span className="tiny muted">
                      연결된 기자재가 있으면 비활성화할 수 없습니다.
                    </span>
                  </span>
                </label>

                {panelError && (
                  <div className="error-box" role="alert">
                    {panelError}
                  </div>
                )}

                {!selected.parent_id && (
                  <div className={styles.childrenBlock}>
                    <div className="row-between">
                      <h4>수납공간</h4>
                      <span className="badge">{selectedChildren.length}개</span>
                    </div>
                    {selectedChildren.length === 0 ? (
                      <p className="tiny muted" style={{ margin: 0 }}>
                        이 {selected.kind === 'furniture' ? '가구' : '구역'} 아래에 수납공간이
                        없습니다. 학생은 수납공간까지 선택해야 기자재를 등록할 수 있습니다.
                      </p>
                    ) : (
                      <ul className={styles.childList}>
                        {selectedChildren.map((child, index) => (
                          <li key={child.id} className={styles.childItem}>
                            <div className={styles.childInputRow}>
                              <input
                                className="input"
                                value={child.name}
                                onChange={(event) =>
                                  updateLocation(child.id, { name: event.target.value })
                                }
                                maxLength={60}
                                aria-label={`${selected.name} 하위 수납공간 ${index + 1} 이름`}
                                disabled={saving}
                              />
                              <span className={styles.usagePill} title="연결된 기자재 수">
                                {usage[child.id] ?? 0}개
                              </span>
                            </div>
                            <div className={styles.childControls}>
                              <label className={styles.childActive}>
                                <input
                                  type="checkbox"
                                  checked={child.active}
                                  onChange={(event) => handleToggleActive(child, event.target.checked)}
                                  disabled={saving}
                                />
                                <span>학생 화면 표시</span>
                              </label>
                              <div className="row" style={{ gap: 2 }}>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  aria-label={`${child.name} 위로 이동`}
                                  onClick={() => handleMoveChild(child, -1)}
                                  disabled={index === 0 || saving}
                                >
                                  <ChevronUp size={16} aria-hidden />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  aria-label={`${child.name} 아래로 이동`}
                                  onClick={() => handleMoveChild(child, 1)}
                                  disabled={index === selectedChildren.length - 1 || saving}
                                >
                                  <ChevronDown size={16} aria-hidden />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  aria-label={`${child.name} 삭제`}
                                  onClick={() => handleDeleteLocation(child)}
                                  disabled={saving}
                                  style={{
                                    color:
                                      (usage[child.id] ?? 0) > 0 ? 'var(--muted)' : 'var(--danger)',
                                  }}
                                >
                                  <Trash2 size={15} aria-hidden />
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className={styles.addChildRow}>
                      <input
                        className="input"
                        placeholder="새 수납공간 이름"
                        value={newChildName}
                        onChange={(event) => setNewChildName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            handleAddChild();
                          }
                        }}
                        maxLength={60}
                        aria-label="새 수납공간 이름"
                        disabled={saving}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleAddChild}
                        disabled={saving}
                      >
                        <Plus size={15} aria-hidden /> 추가
                      </button>
                    </div>
                  </div>
                )}

                <div className={styles.panelActions}>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDeleteLocation(selected)}
                    disabled={saving}
                  >
                    <Trash2 size={15} aria-hidden />
                    {selected.parent_id ? '수납공간 삭제' : '위치 삭제'}
                  </button>
                </div>
              </div>
            ) : (
              <div className={styles.panelBody}>
                <h3>위치 편집</h3>
                <p className="small muted" style={{ margin: 0 }}>
                  평면도의 마커나 왼쪽 ‘위치 목록’에서 가구·구역을 선택하면 이름과 수납공간을
                  편집할 수 있습니다.
                </p>
                <ol className={styles.helpList}>
                  <li>평면도를 업로드합니다.</li>
                  <li>
                    <strong>가구 추가</strong> 또는 <strong>구역 추가</strong>를 누르고 평면도를
                    클릭해 마커를 놓습니다.
                  </li>
                  <li>마커를 끌어 위치를 조정하고 이름을 정합니다.</li>
                  <li>선택한 가구·구역 아래에 수납공간을 추가합니다.</li>
                  <li>‘배치도 저장’을 누르면 학생 화면에 반영됩니다.</li>
                </ol>
                <div className={styles.legend}>
                  <span>
                    <Archive size={13} aria-hidden /> 수납공간은 기자재가 실제로 보관되는 최하위
                    위치입니다.
                  </span>
                  <span>
                    <MapPin size={13} aria-hidden /> 기자재가 연결된 위치는 삭제할 수 없으며,
                    비활성으로 전환할 수 없습니다.
                  </span>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {previewOpen && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreviewOpen(false);
          }}
        >
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="layout-preview-title"
            style={{ width: 'min(980px, 100%)' }}
          >
            <div className="dialog-head">
              <div>
                <h2 id="layout-preview-title" style={{ fontSize: '1.2rem' }}>
                  학생 화면 미리보기
                </h2>
                <p className="small muted" style={{ margin: '3px 0 0' }}>
                  저장 전 편집 내용이 포함된 배치도입니다. 실제 학생 화면의 위치 선택은 현재 학급
                  기준입니다.
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="미리보기 닫기"
                onClick={() => setPreviewOpen(false)}
              >
                <X size={20} aria-hidden />
              </button>
            </div>
            <div className="dialog-body">
              {previewError && (
                <div className="error-box" role="alert" style={{ marginBottom: 12 }}>
                  {previewError}
                </div>
              )}
              {!currentClassId && (
                <div className="info-box" style={{ marginBottom: 12 }}>
                  현재 선택된 학급이 없어 기자재 수는 표시되지 않습니다.
                </div>
              )}
              <div className={styles.previewGrid}>
                <div className={styles.previewMapWrap}>
                  {previewTopLocations.length > 0 ? (
                    <div className={styles.previewMap}>
                      {floorPlanUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={floorPlanUrl}
                          alt="평면도 미리보기"
                          className={styles.floorImg}
                          draggable={false}
                        />
                      )}
                      {previewTopLocations.map((location) => (
                        <button
                          key={location.id}
                          type="button"
                          className={`map-marker ${
                            previewMarkerId === location.id ? 'active selected' : ''
                          }`}
                          style={{ left: `${location.x}%`, top: `${location.y}%` }}
                          onClick={() =>
                            setPreviewMarkerId((current) =>
                              current === location.id ? null : location.id,
                            )
                          }
                        >
                          {location.kind === 'furniture' ? (
                            <Armchair size={13} aria-hidden />
                          ) : (
                            <Square size={12} aria-hidden />
                          )}
                          {location.name || '(이름 없음)'}
                          <span className="count">{countForMarker(location.id)}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="empty">
                      <MapPin size={28} aria-hidden />
                      <h3>표시할 위치가 없습니다</h3>
                      <p className="small">
                        평면도에 가구·구역 마커를 추가하고 학생 화면 표시를 켜주세요.
                      </p>
                    </div>
                  )}
                  <p className="tiny muted" style={{ margin: '10px 0 0' }}>
                    마커를 누르면 해당 위치의 기자재만 오른쪽에 표시됩니다. 저장 전에는 학생
                    화면에 반영되지 않습니다.
                  </p>
                </div>

                <div className={styles.previewListWrap}>
                  <div className="row-between" style={{ marginBottom: 8 }}>
                    <h3 style={{ margin: 0, fontSize: '0.98rem' }}>
                      {previewMarkerId
                        ? `${locations.find((location) => location.id === previewMarkerId)?.name ?? ''} 기자재`
                        : '현재 학급 기자재'}
                    </h3>
                    <span className="badge">{previewFilteredEquipment.length}개</span>
                  </div>
                  {previewMarkerId && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setPreviewMarkerId(null)}
                      style={{ marginBottom: 6 }}
                    >
                      전체 보기
                    </button>
                  )}
                  {previewLoading ? (
                    <div className="empty" style={{ padding: '26px 10px' }}>
                      <LoaderCircle size={22} className="spinner" aria-hidden />
                      <p className="small">기자재를 불러오는 중...</p>
                    </div>
                  ) : previewFilteredEquipment.length === 0 ? (
                    <div className="empty" style={{ padding: '24px 10px' }}>
                      <Camera size={24} aria-hidden />
                      <p className="small" style={{ margin: 0 }}>
                        {previewMarkerId
                          ? '이 위치에 등록된 기자재가 아직 없습니다.'
                          : '현재 학급에 등록된 기자재가 아직 없습니다.'}
                      </p>
                    </div>
                  ) : (
                    <ul className={styles.previewEqList}>
                      {previewFilteredEquipment.map((item) => {
                        const photo =
                          item.photos.find((candidate) => candidate.is_representative) ??
                          item.photos[0];
                        return (
                          <li key={item.id} className={styles.previewEqItem}>
                            {photo?.url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={photo.url} alt="" className={styles.previewEqThumb} />
                            ) : (
                              <span className={styles.previewEqThumbPlaceholder} aria-hidden>
                                <Camera size={16} />
                              </span>
                            )}
                            <span className={styles.previewEqText}>
                              <strong>{item.name}</strong>
                              <span className="tiny muted">
                                {pathForLocation(item.location_id, locations)}
                              </span>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </div>
            <div className="dialog-foot">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPreviewOpen(false)}
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function locationParentName(parentId: UUID, locations: EditorLocation[]): string {
  return locations.find((location) => location.id === parentId)?.name || '(상위 위치)';
}
