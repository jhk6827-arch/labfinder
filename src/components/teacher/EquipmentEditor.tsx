'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Camera,
  Check,
  Eye,
  EyeOff,
  ImagePlus,
  LoaderCircle,
  MapPin,
  Save,
  ShieldAlert,
  Star,
  Trash2,
  UserRound,
} from 'lucide-react';
import {
  deleteTeacherEquipmentAction,
  saveTeacherEquipmentAction,
  setCurrentClassAction,
  setEquipmentHiddenAction,
} from '@/app/teacher/actions';
import type { EquipmentEditorData, TeacherEquipmentDraft } from '@/app/teacher/types';
import { getErrorMessage } from '@/components/teacher/error-utils';
import {
  locationPath,
  type Category,
  type Equipment,
  type Lab,
  type LabLocation,
  type UUID,
} from '@/lib/types';
import { createClient } from '@/lib/supabase/client';
import ConfirmDialog from './ConfirmDialog';
import { setTeacherDirty } from './dirty-guard';
import styles from './equipment-editor.module.css';

type Props = {
  data: EquipmentEditorData;
  lab: Lab;
  locations: LabLocation[];
  categories: Category[];
};

type EditorPhoto = {
  key: string;
  path: string;
  previewUrl: string | null;
  isNew: boolean;
  isObjectUrl: boolean;
};

type FieldErrors = {
  name?: string;
  location?: string;
  categories?: string;
  photos?: string;
};

function splitList(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,，、\n]/)
        .map((item) => item.trim().replace(/^#+/, ''))
        .filter(Boolean),
    ),
  ].slice(0, 20);
}

function formatSeoulDateTime(iso: string | undefined): string {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('ko-KR', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Seoul',
    }).format(new Date(iso));
  } catch {
    return '-';
  }
}

function makeStorageUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function editorPhotosFromEquipment(equipment: Equipment): EditorPhoto[] {
  return [...equipment.photos]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((photo) => ({
      key: photo.id ? `existing-${photo.id}` : `existing-${photo.storage_path}`,
      path: photo.storage_path,
      previewUrl: photo.url ?? null,
      isNew: false,
      isObjectUrl: false,
    }));
}

function representativeKeyFor(equipment: Equipment, photos: EditorPhoto[]): string {
  const representative = photos.find((photo) => {
    const source = equipment.photos.find((candidate) => candidate.storage_path === photo.path);
    return source?.is_representative;
  });
  return representative?.key ?? photos[0]?.key ?? '';
}

function formatCompareValue(value: string | string[] | null | undefined): string {
  if (Array.isArray(value)) return value.length ? value.join(', ') : '(없음)';
  const text = (value ?? '').trim();
  return text || '(없음)';
}

export default function EquipmentEditor({ data, lab, locations, categories }: Props) {
  const router = useRouter();
  const { equipment, classId, className } = data;

  const initialPhotos = useMemo<EditorPhoto[]>(
    () => editorPhotosFromEquipment(equipment),
    [equipment],
  );

  const initialPathsRef = useRef<Set<string>>(
    new Set(initialPhotos.map((photo) => photo.path)),
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photosRef = useRef<EditorPhoto[]>(initialPhotos);

  const [name, setName] = useState(equipment.name);
  const [description, setDescription] = useState(equipment.description ?? '');
  const [experimentTopic, setExperimentTopic] = useState(equipment.experiment_topic ?? '');
  const [locationId, setLocationId] = useState<UUID>(equipment.location_id);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<UUID[]>(
    equipment.categories.map((category) => category.id),
  );
  const [aliasesText, setAliasesText] = useState(equipment.aliases.join(', '));
  const [tagsText, setTagsText] = useState(equipment.tags.join(', '));
  const [safetyNote, setSafetyNote] = useState(equipment.safety_note ?? '');
  const [photos, setPhotos] = useState<EditorPhoto[]>(initialPhotos);
  const [repKey, setRepKey] = useState<string>(() =>
    representativeKeyFor(equipment, initialPhotos),
  );
  const [baseUpdatedAt, setBaseUpdatedAt] = useState(data.updatedAt);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [togglingHidden, setTogglingHidden] = useState(false);
  const [isHidden, setIsHidden] = useState(equipment.is_hidden);
  const [dirty, setDirty] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'hide' | 'delete' | 'leave' | null>(null);
  const [conflictLatest, setConflictLatest] = useState<EquipmentEditorData | null>(null);
  const [applyingLatest, setApplyingLatest] = useState(false);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    setTeacherDirty(dirty);
  }, [dirty]);

  useEffect(() => {
    return () => {
      setTeacherDirty(false);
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
    return () => {
      for (const photo of photosRef.current) {
        if (photo.isObjectUrl && photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
      }
    };
  }, []);

  const sortedLocations = useMemo(() => {
    const pathById = new Map(
      locations.map((location) => [location.id, locationPath(location.id, locations)]),
    );
    return [...locations].sort((a, b) => {
      const pathA = pathById.get(a.id) ?? '';
      const pathB = pathById.get(b.id) ?? '';
      return pathA.localeCompare(pathB, 'ko');
    });
  }, [locations]);

  const sortedCategories = useMemo(
    () =>
      [...categories].sort(
        (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ko'),
      ),
    [categories],
  );

  function markChanged() {
    setDirty(true);
    setNotice(null);
  }

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    const trimmedName = name.trim();
    if (!trimmedName) next.name = '기자재 명칭을 입력해주세요.';
    else if (trimmedName.length > 80) next.name = '기자재 명칭은 80자 이내로 입력해주세요.';

    if (!locationId) next.location = '보관 위치를 선택해주세요.';
    else if (!locations.some((location) => location.id === locationId)) {
      next.location = '보관 위치를 다시 선택해주세요.';
    }

    if (selectedCategoryIds.length === 0) {
      next.categories = '카테고리를 1개 이상 선택해주세요.';
    }

    if (photos.length === 0) {
      next.photos = '사진을 1장 이상 등록해주세요.';
    } else if (photos.length > 5) {
      next.photos = '사진은 대표 사진 포함 최대 5장까지 등록할 수 있습니다.';
    } else if (!photos.some((photo) => photo.key === repKey)) {
      next.photos = '대표 사진을 다시 지정해주세요.';
    }
    return next;
  }

  function toggleCategory(categoryId: UUID) {
    setSelectedCategoryIds((previous) =>
      previous.includes(categoryId)
        ? previous.filter((id) => id !== categoryId)
        : [...previous, categoryId],
    );
    setFieldErrors((previous) => ({ ...previous, categories: undefined }));
    markChanged();
  }

  async function handleAddPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length || uploading) return;

    setError(null);
    setNotice(null);
    setFieldErrors((previous) => ({ ...previous, photos: undefined }));

    const remaining = 5 - photosRef.current.length;
    if (remaining <= 0) {
      setFieldErrors((previous) => ({
        ...previous,
        photos: '사진은 최대 5장까지 등록할 수 있습니다.',
      }));
      return;
    }

    const accepted = files.slice(0, remaining);
    if (files.length > remaining) {
      setFieldErrors((previous) => ({
        ...previous,
        photos: `사진은 최대 5장까지 등록할 수 있으므로 ${remaining}장만 추가했습니다.`,
      }));
    }

    setUploading(true);
    try {
      const supabase = createClient();
      let { default: imageCompression } = await import('browser-image-compression');
      for (const file of accepted) {
        if (!file.type.startsWith('image/')) {
          setError(`'${file.name}'은(는) 이미지 파일이 아닙니다.`);
          continue;
        }
        if (file.size > 12 * 1024 * 1024) {
          setError(`'${file.name}'은(는) 12MB를 넘습니다. 더 작은 이미지를 선택해주세요.`);
          continue;
        }

        let blob: Blob = file;
        try {
          blob = await imageCompression(file, {
            maxSizeMB: 1.2,
            maxWidthOrHeight: 1800,
            useWebWorker: true,
            fileType: 'image/jpeg',
            initialQuality: 0.85,
          });
        } catch {
          blob = file;
        }

        const path = `${classId}/teacher/${makeStorageUuid()}.jpg`;
        const { error: uploadError } = await supabase.storage
          .from('equipment-photos')
          .upload(path, blob, {
            contentType: blob.type || 'image/jpeg',
            cacheControl: '3600',
            upsert: false,
          });
        if (uploadError) {
          setError(
            getErrorMessage(
              uploadError,
              `'${file.name}' 사진을 업로드하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.`,
            ),
          );
          continue;
        }

        const objectUrl = URL.createObjectURL(blob);
        const newPhoto: EditorPhoto = {
          key: `new-${makeStorageUuid()}`,
          path,
          previewUrl: objectUrl,
          isNew: true,
          isObjectUrl: true,
        };
        setPhotos((previous) => {
          const next = [...previous, newPhoto];
          photosRef.current = next;
          return next;
        });
        setRepKey((current) => current || newPhoto.key);
        setDirty(true);
      }
      imageCompression = undefined as never;
    } catch (caught) {
      setError(
        getErrorMessage(
          caught,
          '사진을 추가하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleRemovePhoto(photo: EditorPhoto) {
    if (saving || uploading) return;
    const remaining = photos.filter((item) => item.key !== photo.key);
    setPhotos(remaining);
    photosRef.current = remaining;
    setRepKey((current) => (current === photo.key ? remaining[0]?.key ?? '' : current));
    setFieldErrors((previous) => ({ ...previous, photos: undefined }));
    setDirty(true);

    if (photo.isObjectUrl && photo.previewUrl) {
      URL.revokeObjectURL(photo.previewUrl);
    }

    // 새로 업로드했다가 저장 전에 뺀 사진은 즉시 정리한다. 기존 사진은 저장 성공 후 정리한다.
    if (photo.isNew) {
      try {
        const supabase = createClient();
        await supabase.storage.from('equipment-photos').remove([photo.path]);
      } catch {
        // 정리 실패는 저장을 막지 않는다.
      }
    }
  }

  function buildDraft(expectedUpdatedAt: string): TeacherEquipmentDraft {
    const representativeIndex = Math.max(
      0,
      photos.findIndex((photo) => photo.key === repKey),
    );
    return {
      id: equipment.id,
      classId,
      locationId,
      name: name.trim(),
      description,
      experimentTopic,
      categoryIds: selectedCategoryIds,
      aliases: splitList(aliasesText),
      tags: splitList(tagsText),
      photoPaths: photos.map((photo) => photo.path),
      representativeIndex,
      safetyNote,
      expectedUpdatedAt,
    };
  }

  async function executeSave(draft: TeacherEquipmentDraft) {
    setSaving(true);
    try {
      const result = await saveTeacherEquipmentAction(draft);

      if (!result.ok) {
        if (result.conflict && result.latest) {
          setConflictLatest(result.latest);
          setError(null);
        } else {
          setConflictLatest(null);
          setError(result.error);
        }
        return;
      }

      const keptPaths = new Set(photosRef.current.map((photo) => photo.path));
      const removedPaths = [...initialPathsRef.current].filter((path) => !keptPaths.has(path));
      if (removedPaths.length > 0) {
        try {
          const supabase = createClient();
          await supabase.storage.from('equipment-photos').remove(removedPaths);
        } catch {
          // 사진 정리 실패는 저장 성공을 되돌리지 않는다.
        }
      }

      setDirty(false);
      for (const photo of photosRef.current) {
        if (photo.isObjectUrl && photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
      }

      try {
        await setCurrentClassAction(classId);
      } catch {
        // 학급 선택 저장 실패는 상세 저장 결과에 영향을 주지 않는다.
      }

      router.push('/teacher');
      router.refresh();
    } catch (caught) {
      setError(
        getErrorMessage(
          caught,
          '기자재를 저장하지 못했습니다. 입력한 내용은 이 화면에 유지됩니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || uploading || deleting) return;
    setError(null);
    setNotice(null);

    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError('입력한 내용을 확인해주세요. 오류가 표시된 항목을 수정한 뒤 다시 저장해주세요.');
      return;
    }

    await executeSave(buildDraft(baseUpdatedAt));
  }

  async function handleApplyOverwrite() {
    if (!conflictLatest || saving) return;
    const latestUpdatedAt = conflictLatest.updatedAt;
    setConflictLatest(null);
    setBaseUpdatedAt(latestUpdatedAt);
    setError(null);
    setNotice(null);
    await executeSave(buildDraft(latestUpdatedAt));
  }

  async function handleLoadLatest() {
    if (!conflictLatest || applyingLatest) return;
    setApplyingLatest(true);
    const latest = conflictLatest;
    try {
      const nextPhotos = editorPhotosFromEquipment(latest.equipment);
      const nextPaths = new Set(nextPhotos.map((photo) => photo.path));
      const droppedNewPaths = photosRef.current
        .filter((photo) => photo.isNew && !nextPaths.has(photo.path))
        .map((photo) => photo.path);

      for (const photo of photosRef.current) {
        if (photo.isObjectUrl && photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
      }
      if (droppedNewPaths.length > 0) {
        try {
          const supabase = createClient();
          await supabase.storage.from('equipment-photos').remove(droppedNewPaths);
        } catch {
          // 정리 실패는 최신 내용 불러오기를 막지 않는다.
        }
      }

      initialPathsRef.current = nextPaths;
      photosRef.current = nextPhotos;
      setPhotos(nextPhotos);
      setRepKey(representativeKeyFor(latest.equipment, nextPhotos));
      setName(latest.equipment.name);
      setDescription(latest.equipment.description ?? '');
      setExperimentTopic(latest.equipment.experiment_topic ?? '');
      setLocationId(latest.equipment.location_id);
      setSelectedCategoryIds(latest.equipment.categories.map((category) => category.id));
      setAliasesText(latest.equipment.aliases.join(', '));
      setTagsText(latest.equipment.tags.join(', '));
      setSafetyNote(latest.equipment.safety_note ?? '');
      setIsHidden(latest.equipment.is_hidden);
      setBaseUpdatedAt(latest.updatedAt);
      setFieldErrors({});
      setError(null);
      setDirty(false);
      setConflictLatest(null);
      setNotice('최신 저장 내용을 불러왔습니다. 필요한 내용을 다시 수정한 뒤 저장해주세요.');
    } finally {
      setApplyingLatest(false);
    }
  }

  async function runToggleHidden() {
    if (togglingHidden || saving || deleting) return;
    const nextHidden = !isHidden;
    setConfirmAction(null);
    setError(null);
    setNotice(null);
    setTogglingHidden(true);
    try {
      const result = await setEquipmentHiddenAction(equipment.id, nextHidden);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setIsHidden(result.data.isHidden);
      setNotice(
        result.data.isHidden
          ? '학생 화면에서 숨김 처리했습니다.'
          : '학생 화면에 다시 공개했습니다.',
      );
      router.refresh();
    } catch (caught) {
      setError(
        getErrorMessage(
          caught,
          '숨김 상태를 바꾸지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setTogglingHidden(false);
    }
  }

  async function runDelete() {
    if (deleting || saving) return;
    setConfirmAction(null);
    setError(null);
    setNotice(null);
    setDeleting(true);
    try {
      const result = await deleteTeacherEquipmentAction(equipment.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }

      const paths = new Set<string>([
        ...initialPathsRef.current,
        ...photosRef.current.map((photo) => photo.path),
      ]);
      if (paths.size > 0) {
        try {
          const supabase = createClient();
          await supabase.storage.from('equipment-photos').remove([...paths]);
        } catch {
          // 사진 정리 실패는 삭제 완료를 되돌리지 않는다.
        }
      }

      for (const photo of photosRef.current) {
        if (photo.isObjectUrl && photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
      }
      setDirty(false);
      setTeacherDirty(false);
      try {
        await setCurrentClassAction(classId);
      } catch {
        // 학급 선택 저장 실패는 삭제 결과에 영향을 주지 않는다.
      }
      router.push('/teacher');
      router.refresh();
    } catch (caught) {
      setError(
        getErrorMessage(
          caught,
          '기자재를 삭제하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setDeleting(false);
    }
  }

  const busy = saving || uploading || deleting;
  const currentLocation = locations.find((location) => location.id === locationId);
  const currentLocationPath = currentLocation
    ? locationPath(currentLocation.id, locations)
    : '위치 미선택';
  const locationHasChildren = (location: LabLocation) =>
    locations.some((candidate) => candidate.parent_id === location.id);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className={styles.topRow}>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            if (dirty) setConfirmAction('leave');
            else router.push('/teacher');
          }}
          disabled={busy}
        >
          <ArrowLeft size={16} aria-hidden /> 수업 현황으로
        </button>
        <span className="badge badge-blue">{className}</span>
        {isHidden ? (
          <span className="badge badge-red">
            <EyeOff size={12} aria-hidden /> 숨김
          </span>
        ) : (
          <span className="badge badge-green">
            <Eye size={12} aria-hidden /> 공개
          </span>
        )}
        {dirty && <span className="badge badge-yellow">저장되지 않은 변경사항</span>}
      </div>

      <div className="section-head" style={{ marginBottom: 0, alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ marginBottom: 6 }}>기자재 상세·수정</h1>
          <p>
            <strong>{className}</strong> · {equipment.author_name}
            {equipment.author_number ? ` (${equipment.author_number}번)` : ''} 등록 · 최초 등록{' '}
            {formatSeoulDateTime(equipment.created_at)} · 최근 수정{' '}
            {formatSeoulDateTime(equipment.updated_at)}
          </p>
        </div>
        <div className="row wrap">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setConfirmAction('hide')}
            disabled={busy || togglingHidden}
          >
            {togglingHidden ? (
              <LoaderCircle size={16} className="spinner" aria-hidden />
            ) : isHidden ? (
              <Eye size={16} aria-hidden />
            ) : (
              <EyeOff size={16} aria-hidden />
            )}
            {isHidden ? '학생 화면에 공개' : '학생 화면에서 숨김'}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => setConfirmAction('delete')}
            disabled={busy || deleting}
          >
            {deleting ? (
              <LoaderCircle size={16} className="spinner" aria-hidden />
            ) : (
              <Trash2 size={16} aria-hidden />
            )}
            {deleting ? '삭제 중...' : '삭제'}
          </button>
        </div>
      </div>

      {isHidden && (
        <div className="warning-box" role="status">
          이 기자재는 현재 학생 화면에서 숨김 처리되어 있습니다. 학생의 찾기 화면과 위치별
          목록에 표시되지 않습니다.
        </div>
      )}
      {notice && (
        <div className="success-box" role="status">
          <Check size={15} style={{ verticalAlign: '-2px', marginRight: 5 }} aria-hidden />
          {notice}
        </div>
      )}
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      <form className={styles.formGrid} onSubmit={handleSubmit} noValidate>
        <div className="stack" style={{ gap: 17 }}>
          <section className="card">
            <div className="card-header row-between wrap">
              <div>
                <h2 style={{ fontSize: '1.08rem' }}>사진</h2>
                <p className="small muted" style={{ margin: '3px 0 0' }}>
                  대표 사진 1장을 포함해 최대 5장까지 공개됩니다. 별 아이콘으로 대표 사진을
                  바꿀 수 있습니다.
                </p>
              </div>
              <span className="badge">{photos.length} / 5</span>
            </div>
            <div className={styles.photoBody}>
              <div className="photo-editor-grid">
                {photos.map((photo) => {
                  const isRep = photo.key === repKey;
                  return (
                    <div
                      key={photo.key}
                      className={`photo-edit-item ${isRep ? 'representative' : ''}`}
                    >
                      {photo.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={photo.previewUrl} alt="기자재 사진" />
                      ) : (
                        <span className={styles.photoFallback} aria-label="사진 미리보기 없음">
                          <Camera size={22} aria-hidden />
                        </span>
                      )}
                      {isRep && (
                        <span className={styles.repBadge}>
                          <Star size={11} fill="currentColor" aria-hidden /> 대표
                        </span>
                      )}
                      <div className="photo-edit-actions">
                        <button
                          type="button"
                          onClick={() => {
                            setRepKey(photo.key);
                            setFieldErrors((previous) => ({ ...previous, photos: undefined }));
                            markChanged();
                          }}
                          aria-label={isRep ? '현재 대표 사진' : '대표 사진으로 지정'}
                          title={isRep ? '현재 대표 사진' : '대표 사진으로 지정'}
                          disabled={busy || isRep}
                          style={isRep ? { background: 'var(--primary)' } : undefined}
                        >
                          <Star size={14} fill={isRep ? 'currentColor' : 'none'} aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemovePhoto(photo)}
                          aria-label="사진 삭제"
                          title="사진 삭제"
                          disabled={busy}
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {photos.length < 5 && (
                  <button
                    type="button"
                    className="add-photo"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busy || uploading}
                  >
                    {uploading ? (
                      <LoaderCircle size={20} className="spinner" aria-hidden />
                    ) : (
                      <ImagePlus size={20} aria-hidden />
                    )}
                    <span>{uploading ? '업로드 중...' : '사진 추가'}</span>
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                className="sr-only"
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => void handleAddPhotos(event)}
                aria-label="기자재 사진 파일 선택"
                disabled={busy}
              />
              {fieldErrors.photos && (
                <div className="error-box" role="alert">
                  {fieldErrors.photos}
                </div>
              )}
              <p className="hint" style={{ margin: 0 }}>
                새 사진은 바로 업로드되며, 저장하기 전에 빼면 정리됩니다. 기존 사진 삭제는
                저장에 성공한 뒤 반영됩니다.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 style={{ fontSize: '1.08rem' }}>기본 정보</h2>
            </div>
            <div className={styles.sectionBody}>
              <div className="field">
                <label className="label" htmlFor="equipment-name">
                  기자재 명칭 <span className="required">*</span>
                </label>
                <input
                  id="equipment-name"
                  className="input"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setFieldErrors((previous) => ({ ...previous, name: undefined }));
                    markChanged();
                  }}
                  maxLength={80}
                  placeholder="예: 100mL 비커"
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.name)}
                />
                {fieldErrors.name && (
                  <p className={styles.fieldError} role="alert">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              <div className="field">
                <label className="label" htmlFor="equipment-description">
                  설명
                </label>
                <textarea
                  id="equipment-description"
                  className="textarea"
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value);
                    markChanged();
                  }}
                  maxLength={1000}
                  placeholder="용도, 생김새, 학생이 알아두면 좋은 점을 적어주세요."
                  disabled={busy}
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="equipment-topic">
                  관련 실험 주제
                </label>
                <input
                  id="equipment-topic"
                  className="input"
                  value={experimentTopic}
                  onChange={(event) => {
                    setExperimentTopic(event.target.value);
                    markChanged();
                  }}
                  maxLength={200}
                  placeholder="예: 용액의 농도 비교, 식물세포 관찰"
                  disabled={busy}
                />
              </div>

              <div className={styles.twoCol}>
                <div className="field">
                  <label className="label" htmlFor="equipment-location">
                    보관 위치 <span className="required">*</span>
                  </label>
                  <select
                    id="equipment-location"
                    className="select"
                    value={locationId}
                    onChange={(event) => {
                      setLocationId(event.target.value);
                      setFieldErrors((previous) => ({ ...previous, location: undefined }));
                      markChanged();
                    }}
                    disabled={busy}
                    aria-invalid={Boolean(fieldErrors.location)}
                  >
                    <option value="">위치를 선택하세요</option>
                    {sortedLocations.map((location) => {
                      const disabledOption =
                        !location.parent_id &&
                        locationHasChildren(location) &&
                        location.id !== equipment.location_id;
                      const inactiveOption = !location.active && location.id !== equipment.location_id;
                      return (
                        <option
                          key={location.id}
                          value={location.id}
                          disabled={disabledOption || inactiveOption}
                        >
                          {locationPath(location.id, locations)}
                          {inactiveOption ? ' (비활성)' : ''}
                          {disabledOption ? ' (수납공간을 선택하세요)' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <p className="hint">
                    현재 위치: <strong>{currentLocationPath}</strong>
                    {currentLocation && !currentLocation.active ? ' (비활성 위치)' : ''}
                  </p>
                  {fieldErrors.location && (
                    <p className={styles.fieldError} role="alert">
                      {fieldErrors.location}
                    </p>
                  )}
                </div>

                <div className="field">
                  <span className="label">
                    카테고리 <span className="required">*</span>
                  </span>
                  <div className={styles.categoryGrid} role="group" aria-label="카테고리 선택">
                    {sortedCategories.map((category) => {
                      const checked = selectedCategoryIds.includes(category.id);
                      return (
                        <label
                          key={category.id}
                          className={`${styles.categoryOption} ${checked ? styles.categoryChecked : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCategory(category.id)}
                            disabled={busy}
                          />
                          <span>{category.name}</span>
                          {!category.active && <span className="badge">비활성</span>}
                        </label>
                      );
                    })}
                  </div>
                  {sortedCategories.length === 0 && (
                    <p className={styles.fieldError} role="alert">
                      카테고리가 없습니다. 카테고리 관리에서 먼저 추가해주세요.
                    </p>
                  )}
                  {fieldErrors.categories && (
                    <p className={styles.fieldError} role="alert">
                      {fieldErrors.categories}
                    </p>
                  )}
                </div>
              </div>

              <div className={styles.twoCol}>
                <div className="field">
                  <label className="label" htmlFor="equipment-aliases">
                    별칭
                  </label>
                  <input
                    id="equipment-aliases"
                    className="input"
                    value={aliasesText}
                    onChange={(event) => {
                      setAliasesText(event.target.value);
                      markChanged();
                    }}
                    placeholder="예: 비이커, 비커, beaker (쉼표로 구분)"
                    disabled={busy}
                  />
                  <p className="hint">학생이 다른 이름으로 검색해도 찾을 수 있게 도와줍니다.</p>
                </div>
                <div className="field">
                  <label className="label" htmlFor="equipment-tags">
                    태그
                  </label>
                  <input
                    id="equipment-tags"
                    className="input"
                    value={tagsText}
                    onChange={(event) => {
                      setTagsText(event.target.value);
                      markChanged();
                    }}
                    placeholder="예: 유리, 계량, 용액 (쉼표로 구분)"
                    disabled={busy}
                  />
                  <p className="hint">검색과 분류에 참고하는 키워드입니다.</p>
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 style={{ fontSize: '1.08rem', display: 'flex', alignItems: 'center', gap: 7 }}>
                <ShieldAlert size={18} aria-hidden style={{ color: 'var(--warning)' }} />
                안전 수칙
              </h2>
              <p className="small muted" style={{ margin: '4px 0 0' }}>
                교사만 작성·수정할 수 있으며, 학생이 기자재를 확인할 때 안전 수칙으로 표시됩니다.
              </p>
            </div>
            <div className={styles.sectionBody}>
              <div className="field">
                <label className="label" htmlFor="equipment-safety">
                  안전 수칙 및 주의사항
                </label>
                <textarea
                  id="equipment-safety"
                  className="textarea"
                  value={safetyNote}
                  onChange={(event) => {
                    setSafetyNote(event.target.value);
                    markChanged();
                  }}
                  maxLength={1000}
                  placeholder="예: 깨진 유리기구는 맨손으로 만지지 말고 선생님께 알린다. 가열 중인 비커는 맨손으로 잡지 않는다."
                  disabled={busy}
                  style={{ minHeight: 130 }}
                />
                <p className="hint">비워 두면 학생 화면에 안전 수칙 항목이 표시되지 않습니다.</p>
              </div>
            </div>
          </section>
        </div>

        <aside className={styles.sideColumn}>
          <div className={`card ${styles.sideCard}`}>
            <h2 style={{ fontSize: '1.02rem', marginBottom: 12 }}>등록 정보</h2>
            <dl className="info-list" style={{ gridTemplateColumns: '76px 1fr' }}>
              <dt>학급</dt>
              <dd>{className}</dd>
              <dt>등록자</dt>
              <dd>
                <span className={styles.authorLine}>
                  <UserRound size={14} aria-hidden />
                  {equipment.author_name}
                  {equipment.author_number ? ` · ${equipment.author_number}번` : ''}
                </span>
              </dd>
              <dt>최초 등록</dt>
              <dd>{formatSeoulDateTime(equipment.created_at)}</dd>
              <dt>최근 수정</dt>
              <dd>{formatSeoulDateTime(baseUpdatedAt)}</dd>
              <dt>실험실</dt>
              <dd>{lab.name}</dd>
            </dl>
            <hr className="divider" style={{ margin: '14px 0' }} />
            <div className={styles.sideLocation}>
              <MapPin size={15} aria-hidden style={{ color: 'var(--primary)', flex: '0 0 auto' }} />
              <span>{currentLocationPath}</span>
            </div>
          </div>

          <div className={`card ${styles.saveCard}`}>
            <p className="small muted" style={{ margin: 0 }}>
              저장하면 학생 화면과 교사 실시간 현황에 바로 반영됩니다. 다른 사람이 먼저 수정한
              경우 자동으로 덮어쓰지 않습니다.
            </p>
            <button
              type="submit"
              className="btn btn-primary btn-lg btn-block"
              disabled={busy || uploading}
            >
              {saving ? (
                <LoaderCircle size={18} className="spinner" aria-hidden />
              ) : (
                <Save size={18} aria-hidden />
              )}
              {saving ? '저장 중...' : uploading ? '사진 업로드 중...' : '변경사항 저장'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-block"
              onClick={() => {
                if (dirty) setConfirmAction('leave');
                else router.push('/teacher');
              }}
              disabled={busy}
            >
              취소하고 돌아가기
            </button>
          </div>
        </aside>
      </form>

      <ConfirmDialog
        open={confirmAction === 'hide'}
        title={isHidden ? '이 기자재를 학생 화면에 다시 공개할까요?' : '이 기자재를 학생 화면에서 숨길까요?'}
        description={
          isHidden
            ? '공개하면 학생의 찾기 화면과 위치별 목록에 다시 표시됩니다.'
            : '숨김 처리된 자료는 학생의 찾기 화면과 위치별 목록에서 보이지 않으며, 교사만 이 화면에서 다시 공개할 수 있습니다.'
        }
        confirmLabel={isHidden ? '공개' : '숨김'}
        tone={isHidden ? 'primary' : 'danger'}
        busy={togglingHidden}
        onConfirm={() => void runToggleHidden()}
        onCancel={() => setConfirmAction(null)}
      />

      <ConfirmDialog
        open={confirmAction === 'delete'}
        title={`'${equipment.name}' 기자재를 삭제할까요?`}
        description={
          <>
            <p>
              삭제하면 학급 친구들의 찾기 화면에서 사라집니다. 이 시제품에서는 삭제한 자료를
              복구할 수 없습니다.
            </p>
            <p className="small muted" style={{ margin: 0 }}>
              사진과 연결된 실험 주제·안전 수칙도 함께 삭제됩니다.
            </p>
          </>
        }
        confirmLabel="삭제"
        cancelLabel="취소"
        tone="danger"
        busy={deleting}
        onConfirm={() => void runDelete()}
        onCancel={() => setConfirmAction(null)}
      />

      <ConfirmDialog
        open={confirmAction === 'leave'}
        title="저장하지 않은 변경사항이 있습니다"
        description="이 화면에서 나가면 저장하지 않은 수정 내용이 사라집니다. 나가시겠습니까?"
        confirmLabel="저장하지 않고 나가기"
        cancelLabel="계속 편집"
        tone="danger"
        onConfirm={() => {
          setConfirmAction(null);
          setDirty(false);
          setTeacherDirty(false);
          router.push('/teacher');
        }}
        onCancel={() => setConfirmAction(null)}
      />

      {conflictLatest && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setConflictLatest(null);
          }}
        >
          <div
            className="dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="conflict-title"
            style={{ width: 'min(760px, 100%)' }}
          >
            <div className="dialog-head">
              <h2 id="conflict-title" style={{ fontSize: '1.12rem' }}>
                다른 곳에서 먼저 수정한 내용이 있습니다
              </h2>
            </div>
            <div className="dialog-body">
              <p className="small muted" style={{ marginTop: 0 }}>
                이전 값을 자동으로 덮어쓰지 않았습니다. 최신 저장 내용과 지금 편집 중인 내용을
                비교한 뒤 선택해주세요.
              </p>
              <div className={styles.compareTableWrap}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: 96 }}>
                        항목
                      </th>
                      <th scope="col">최신 저장 내용</th>
                      <th scope="col">내 수정 내용</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      {
                        label: '명칭',
                        latest: conflictLatest.equipment.name,
                        mine: name.trim(),
                      },
                      {
                        label: '보관 위치',
                        latest: locationPath(conflictLatest.equipment.location_id, locations),
                        mine: locationPath(locationId, locations),
                      },
                      {
                        label: '카테고리',
                        latest: conflictLatest.equipment.categories.map((c) => c.name),
                        mine: selectedCategoryIds
                          .map(
                            (id) =>
                              categories.find((category) => category.id === id)?.name ??
                              '알 수 없음',
                          ),
                      },
                      {
                        label: '설명',
                        latest: conflictLatest.equipment.description ?? '',
                        mine: description,
                      },
                      {
                        label: '실험 주제',
                        latest: conflictLatest.equipment.experiment_topic ?? '',
                        mine: experimentTopic,
                      },
                      {
                        label: '안전 수칙',
                        latest: conflictLatest.equipment.safety_note ?? '',
                        mine: safetyNote,
                      },
                      {
                        label: '별칭',
                        latest: conflictLatest.equipment.aliases,
                        mine: splitList(aliasesText),
                      },
                      {
                        label: '태그',
                        latest: conflictLatest.equipment.tags,
                        mine: splitList(tagsText),
                      },
                      {
                        label: '사진',
                        latest: `${conflictLatest.equipment.photos.length}장`,
                        mine: `${photos.length}장`,
                      },
                    ].map((row) => {
                      const latestText = formatCompareValue(row.latest);
                      const mineText = formatCompareValue(row.mine);
                      const differs = latestText !== mineText;
                      return (
                        <tr key={row.label}>
                          <th scope="row" style={{ background: '#fff', color: 'var(--muted)' }}>
                            {row.label}
                          </th>
                          <td>{latestText}</td>
                          <td
                            style={
                              differs
                                ? { background: 'var(--warning-soft)', fontWeight: 600 }
                                : undefined
                            }
                          >
                            {mineText}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="tiny muted" style={{ marginBottom: 0 }}>
                ‘내 수정 내용으로 다시 저장’을 선택하면 최신 저장 내용 중 위 비교표의 항목이 내
                수정 내용으로 덮어써집니다.
              </p>
            </div>
            <div className="dialog-foot" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  if (!saving && !applyingLatest) setConflictLatest(null);
                }}
                disabled={saving || applyingLatest}
              >
                취소
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleLoadLatest()}
                disabled={saving || applyingLatest}
              >
                {applyingLatest && <LoaderCircle size={15} className="spinner" aria-hidden />}
                최신 내용 불러오기
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleApplyOverwrite()}
                disabled={saving || applyingLatest}
              >
                {saving && <LoaderCircle size={15} className="spinner" aria-hidden />}
                내 수정 유지 후 다시 저장
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
