'use client';
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ImagePlus,
  LoaderCircle,
  MapPin,
  PencilLine,
  RotateCcw,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import { saveEquipmentAction } from '@/app/student/actions';
import type { SaveIntent } from '@/app/student/types';
import {
  locationPath,
  type Category,
  type Equipment,
  type LabLocation,
  type StudentIdentity,
} from '@/lib/types';
import { createClient, hasSupabaseBrowserEnv } from '@/lib/supabase/client';
import { makeStorageUuid } from './image-utils';
import { PhotoCropDialog } from './PhotoCropDialog';
import styles from './EquipmentForm.module.css';

type DraftPhoto = {
  key: string;
  storagePath: string | null;
  previewUrl: string | null;
  blob: Blob | null;
};

type FieldErrors = {
  photos?: string;
  name?: string;
  categories?: string;
  location?: string;
};

type SaveComplete = {
  name: string;
  locationPath: string;
  intent: SaveIntent;
  mode: 'create' | 'edit';
  equipmentId: string;
};

type EquipmentFormProps = {
  identity: StudentIdentity;
  categories: Category[];
  locations: LabLocation[];
  locationId: string;
  editing: Equipment | null;
  onSaveComplete: (result: SaveComplete) => void;
  onCancelEdit: () => void;
  onChangeLocation: () => void;
  onDirtyChange: (dirty: boolean) => void;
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

function initialPhotoList(editing: Equipment | null): DraftPhoto[] {
  if (!editing) return [];
  return [...editing.photos]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((photo, index) => ({
      key: photo.id ?? `${photo.storage_path}-${index}`,
      storagePath: photo.storage_path,
      previewUrl: photo.url ?? null,
      blob: null,
    }));
}

export function EquipmentForm({
  identity,
  categories,
  locations,
  locationId,
  editing,
  onSaveComplete,
  onCancelEdit,
  onChangeLocation,
  onDirtyChange,
}: EquipmentFormProps) {
  const startingPhotos = useMemo(() => initialPhotoList(editing), [editing]);
  const startingRepresentative = Math.max(
    0,
    [...(editing?.photos ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .findIndex((photo) => photo.is_representative),
  );

  const [name, setName] = useState(editing?.name ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [experimentTopic, setExperimentTopic] = useState(
    editing?.experiment_topic ?? '',
  );
  const [aliases, setAliases] = useState((editing?.aliases ?? []).join(', '));
  const [tags, setTags] = useState((editing?.tags ?? []).join(', '));
  const [categoryIds, setCategoryIds] = useState<string[]>(
    editing?.categories.map((category) => category.id) ?? [],
  );
  const [photos, setPhotos] = useState<DraftPhoto[]>(startingPhotos);
  const [representativeIndex, setRepresentativeIndex] = useState(
    startingRepresentative < startingPhotos.length ? startingRepresentative : 0,
  );
  const [cropQueue, setCropQueue] = useState<File[]>([]);
  const [cropPosition, setCropPosition] = useState(1);
  const [cropTotal, setCropTotal] = useState(0);
  const [photoNotice, setPhotoNotice] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [saveStage, setSaveStage] = useState<'idle' | 'uploading' | 'saving'>('idle');
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });
  const [lastIntent, setLastIntent] = useState<SaveIntent>('next');

  const submittingRef = useRef(false);
  const objectUrlsRef = useRef(new Set<string>());
  const uploadedPathsRef = useRef(new Map<string, string>());
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const initialSnapshotRef = useRef({
    name: editing?.name ?? '',
    description: editing?.description ?? '',
    experimentTopic: editing?.experiment_topic ?? '',
    aliases: (editing?.aliases ?? []).join(', '),
    tags: (editing?.tags ?? []).join(', '),
    categoryIds: (editing?.categories.map((category) => category.id) ?? []).join(','),
    photoKeys: startingPhotos.map((photo) => `${photo.key}:${photo.storagePath}`).join('|'),
    representativeIndex:
      startingRepresentative < startingPhotos.length ? startingRepresentative : 0,
    locationId,
  });

  const isDirty =
    name !== initialSnapshotRef.current.name ||
    description !== initialSnapshotRef.current.description ||
    experimentTopic !== initialSnapshotRef.current.experimentTopic ||
    aliases !== initialSnapshotRef.current.aliases ||
    tags !== initialSnapshotRef.current.tags ||
    [...categoryIds].sort().join(',') !== initialSnapshotRef.current.categoryIds ||
    photos.map((photo) => `${photo.key}:${photo.storagePath}`).join('|') !==
      initialSnapshotRef.current.photoKeys ||
    representativeIndex !== initialSnapshotRef.current.representativeIndex ||
    locationId !== initialSnapshotRef.current.locationId;

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    const objectUrls = objectUrlsRef.current;
    return () => {
      for (const url of objectUrls) URL.revokeObjectURL(url);
    };
  }, []);

  const selectedPath = locationPath(locationId, locations);
  const selectedLocation = locations.find((location) => location.id === locationId);
  const selectedLocationHasChildren = selectedLocation
    ? locations.some(
        (location) => location.active && location.parent_id === selectedLocation.id,
      )
    : false;

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function handleFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    const remaining = 5 - photos.length;
    if (remaining <= 0) {
      setPhotoNotice('사진은 대표 사진을 포함해 최대 5장까지 등록할 수 있습니다.');
      return;
    }

    const chosen = Array.from(fileList);
    const images = chosen.filter((file) => file.type.startsWith('image/'));
    if (!images.length) {
      setPhotoNotice('이미지 파일을 선택해주세요.');
      return;
    }

    const accepted = images.slice(0, remaining);
    if (images.length > remaining || chosen.length !== images.length) {
      setPhotoNotice(
        `사진은 최대 5장까지 가능해 앞에서 ${accepted.length}장만 추가합니다. 이미지 파일만 선택할 수 있습니다.`,
      );
    } else {
      setPhotoNotice('');
    }

    setCropQueue(accepted);
    setCropPosition(1);
    setCropTotal(accepted.length);
    clearFieldError('photos');
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  }

  function handleCroppedPhoto(blob: Blob) {
    const key = `new-${makeStorageUuid()}`;
    const previewUrl = URL.createObjectURL(blob);
    objectUrlsRef.current.add(previewUrl);

    if (photos.length === 0) setRepresentativeIndex(0);
    setPhotos((current) => [
      ...current,
      {
        key,
        storagePath: uploadedPathsRef.current.get(key) ?? null,
        previewUrl,
        blob,
      },
    ]);
    setCropQueue((current) => current.slice(1));
    setCropPosition((current) => current + 1);
    clearFieldError('photos');
  }

  function handleCropCancel() {
    setCropQueue([]);
    setCropTotal(0);
    setCropPosition(1);
  }

  function removePhoto(index: number) {
    if (submitting) return;
    const target = photos[index];
    if (target?.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(target.previewUrl);
      objectUrlsRef.current.delete(target.previewUrl);
    }
    if (target) uploadedPathsRef.current.delete(target.key);

    const nextLength = Math.max(0, photos.length - 1);
    setPhotos((current) => current.filter((_, photoIndex) => photoIndex !== index));
    setRepresentativeIndex((current) => {
      if (nextLength === 0) return 0;
      if (index === current) return Math.min(index, nextLength - 1);
      if (index < current) return current - 1;
      return current;
    });
  }

  function toggleCategory(categoryId: string) {
    setCategoryIds((current) =>
      current.includes(categoryId)
        ? current.filter((id) => id !== categoryId)
        : [...current, categoryId],
    );
    clearFieldError('categories');
  }

  function validate(): boolean {
    const errors: FieldErrors = {};
    if (!locationId || selectedLocationHasChildren) {
      errors.location = '기자재를 발견한 최종 위치를 선택해주세요.';
    }
    if (!photos.length) {
      errors.photos = '대표 사진을 포함해 사진을 한 장 이상 추가해주세요.';
    }
    if (!name.trim()) {
      errors.name = '기자재 명칭을 입력해주세요.';
    }
    if (!categoryIds.length) {
      errors.categories = '카테고리를 하나 이상 선택해주세요.';
    }

    setFieldErrors(errors);
    setSaveError('');

    const firstError = Object.keys(errors)[0];
    if (firstError) {
      const targetId =
        firstError === 'name'
          ? 'equipment-name'
          : firstError === 'categories'
            ? 'category-options'
            : firstError === 'photos'
              ? 'add-photo-button'
              : 'location-change-button';
      window.setTimeout(() => document.getElementById(targetId)?.focus(), 0);
      return false;
    }
    return true;
  }

  async function submit(intent: SaveIntent) {
    if (submittingRef.current || !validate()) return;

    if (!hasSupabaseBrowserEnv()) {
      setSaveError('서비스 연결 설정이 완료되지 않았습니다. 선생님께 문의해주세요.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setLastIntent(intent);
    setSaveError('');
    setSaveStage('uploading');

    try {
      const supabase = createClient();
      const photoSnapshot = [...photos];
      const paths: string[] = [];
      setUploadProgress({ done: 0, total: photoSnapshot.length });

      for (let index = 0; index < photoSnapshot.length; index += 1) {
        const photo = photoSnapshot[index];
        let storagePath =
          photo.storagePath ?? uploadedPathsRef.current.get(photo.key) ?? null;

        if (!storagePath && photo.blob) {
          storagePath = `${identity.classId}/${identity.studentId}/${makeStorageUuid()}.jpg`;
          const { error: uploadError } = await supabase.storage
            .from('equipment-photos')
            .upload(storagePath, photo.blob, {
              contentType: 'image/jpeg',
              cacheControl: '3600',
              upsert: false,
            });

          if (uploadError) {
            throw new Error('사진을 업로드하지 못했습니다.');
          }

          uploadedPathsRef.current.set(photo.key, storagePath);
          setPhotos((current) =>
            current.map((item) =>
              item.key === photo.key ? { ...item, storagePath } : item,
            ),
          );
        }

        if (!storagePath) {
          throw new Error('사진 경로를 확인하지 못했습니다.');
        }

        paths.push(storagePath);
        setUploadProgress({ done: index + 1, total: photoSnapshot.length });
      }

      setSaveStage('saving');
      const result = await saveEquipmentAction({
        id: editing?.id,
        classId: identity.classId,
        locationId,
        name: name.trim(),
        description: description.trim(),
        experimentTopic: experimentTopic.trim(),
        categoryIds,
        aliases: splitList(aliases),
        tags: splitList(tags),
        photoPaths: paths,
        representativeIndex,
        safetyNote: editing?.safety_note ?? null,
      });

      if (!result.ok) {
        setSaveError(result.error);
        return;
      }

      onSaveComplete({
        name: name.trim(),
        locationPath: selectedPath,
        intent,
        mode: editing ? 'edit' : 'create',
        equipmentId: result.data.equipmentId,
      });
    } catch {
      setSaveError(
        '아직 등록되지 않았습니다. 입력한 내용과 사진은 현재 화면에 유지됩니다. 네트워크 연결을 확인한 뒤 다시 시도해주세요.',
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setSaveStage('idle');
    }
  }

  const saveLabel = submitting
    ? saveStage === 'uploading'
      ? `사진 업로드 중 (${uploadProgress.done}/${uploadProgress.total})`
      : '기자재 저장 중…'
    : saveError
      ? '다시 시도'
      : editing
        ? '수정 저장'
        : '저장하고 다음 기자재';

  return (
    <section className="card" aria-labelledby="equipment-form-title">
      <div className={styles.locationBar}>
        <div className={styles.locationText}>
          <MapPin size={21} aria-hidden="true" />
          <div>
            <span className="small">현재 위치</span>
            <strong id="equipment-form-title">{selectedPath}</strong>
          </div>
        </div>
        <button
          id="location-change-button"
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onChangeLocation}
          disabled={submitting}
        >
          <MapPin size={16} aria-hidden="true" /> 위치 변경
        </button>
      </div>

      {editing ? (
        <div className={styles.editNotice}>
          <PencilLine size={19} aria-hidden="true" />
          <div>
            <strong>내 기자재 수정</strong>
            <p>
              본인이 등록한 단독 자료만 수정할 수 있습니다. 선생님의 안전 주의사항은
              그대로 유지됩니다.
            </p>
          </div>
        </div>
      ) : null}

      <div className={styles.formLayout}>
        <div className={styles.photoSection}>
          <div className={styles.sectionHeading}>
            <div>
              <h2>
                사진 <span className="required" aria-hidden="true">*</span>
              </h2>
              <p className="small muted">
                대표 사진 1장과 추가 사진 최대 4장을 등록할 수 있습니다.
              </p>
            </div>
            <span className="badge badge-blue">사진 {photos.length}/5</span>
          </div>

          <div className="photo-editor-grid" aria-live="polite">
            {photos.map((photo, index) => (
              <div
                className={`photo-edit-item ${
                  representativeIndex === index ? 'representative' : ''
                }`}
                key={photo.key}
              >
                {photo.previewUrl ? (
                  <img
                    src={photo.previewUrl}
                    alt={`${name.trim() || '기자재'} 사진 ${index + 1}${
                      representativeIndex === index ? ' (대표 사진)' : ''
                    }`}
                  />
                ) : (
                  <div className={styles.photoPlaceholder}>
                    <Camera size={25} aria-hidden="true" />
                    <span>사진을 표시할 수 없음</span>
                  </div>
                )}
                {representativeIndex === index ? (
                  <span className={styles.representativeBadge}>
                    <Star size={12} fill="currentColor" aria-hidden="true" /> 대표
                  </span>
                ) : null}
                <div className={`photo-edit-actions ${styles.photoActions}`}>
                  <button
                    type="button"
                    onClick={() => setRepresentativeIndex(index)}
                    disabled={submitting || representativeIndex === index}
                    aria-label={`${index + 1}번 사진을 대표 사진으로 지정`}
                    title="대표 사진으로 지정"
                  >
                    <Star
                      size={17}
                      fill={representativeIndex === index ? 'currentColor' : 'none'}
                      aria-hidden="true"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => removePhoto(index)}
                    disabled={submitting}
                    aria-label={`${index + 1}번 사진 삭제`}
                    title="사진 삭제"
                  >
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}

            {photos.length < 5 ? (
              <button
                id="add-photo-button"
                type="button"
                className="add-photo"
                onClick={() => galleryInputRef.current?.click()}
                disabled={submitting}
                aria-describedby={fieldErrors.photos ? 'photo-error' : undefined}
              >
                <ImagePlus size={26} aria-hidden="true" />
                <span>사진 추가</span>
                <span>{Math.max(0, photos.length - 1)}/4 추가됨</span>
              </button>
            ) : null}
          </div>

          <input
            ref={cameraInputRef}
            className="sr-only"
            type="file"
            accept="image/*"
            capture="environment"
            tabIndex={-1}
            onChange={(event) => handleFiles(event.target.files)}
          />
          <input
            ref={galleryInputRef}
            className="sr-only"
            type="file"
            accept="image/*"
            multiple
            tabIndex={-1}
            onChange={(event) => handleFiles(event.target.files)}
          />

          <div className={styles.photoButtons}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => cameraInputRef.current?.click()}
              disabled={submitting || photos.length >= 5}
            >
              <Camera size={18} aria-hidden="true" /> 촬영
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => galleryInputRef.current?.click()}
              disabled={submitting || photos.length >= 5}
            >
              <ImagePlus size={18} aria-hidden="true" /> 사진 추가
            </button>
          </div>
          <p className="hint">
            촬영 후 자르기·회전할 수 있습니다. 카메라가 열리지 않으면 브라우저의
            카메라 권한을 확인하거나 사진 추가를 이용해주세요. 얼굴·이름표·개인
            소지품은 찍지 마세요.
          </p>
          {photoNotice ? (
            <p className="warning-box" role="status">
              {photoNotice}
            </p>
          ) : null}
          {fieldErrors.photos ? (
            <p id="photo-error" className={styles.fieldError} role="alert">
              {fieldErrors.photos}
            </p>
          ) : null}
        </div>

        <div className={styles.fieldsSection}>
          <div className="field">
            <label className="label" htmlFor="equipment-name">
              기자재 명칭 <span className="required" aria-hidden="true">*</span>
            </label>
            <input
              id="equipment-name"
              className="input"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clearFieldError('name');
              }}
              placeholder="예: 스포이트, 비커 200mL"
              maxLength={100}
              required
              aria-required="true"
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? 'equipment-name-error' : undefined}
              disabled={submitting}
            />
            {fieldErrors.name ? (
              <span id="equipment-name-error" className={styles.fieldError} role="alert">
                {fieldErrors.name}
              </span>
            ) : null}
          </div>

          <fieldset
            id="category-options"
            className={styles.categoryFieldset}
            aria-describedby={fieldErrors.categories ? 'category-error' : undefined}
            tabIndex={-1}
          >
            <legend className="label">
              카테고리 <span className="required" aria-hidden="true">*</span>
              <span className="hint"> 여러 개 선택할 수 있습니다.</span>
            </legend>
            {categories.length ? (
              <div className={styles.categoryOptions}>
                {categories.map((category) => {
                  const selected = categoryIds.includes(category.id);
                  return (
                    <button
                      key={category.id}
                      type="button"
                      className={`chip ${selected ? 'active' : ''}`}
                      onClick={() => toggleCategory(category.id)}
                      aria-pressed={selected}
                      disabled={submitting}
                    >
                      {selected ? <Check size={15} aria-hidden="true" /> : null}
                      {category.name}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="warning-box">
                선생님이 카테고리를 준비 중입니다. 카테고리를 만든 뒤 저장할 수 있습니다.
              </p>
            )}
            {fieldErrors.categories ? (
              <span id="category-error" className={styles.fieldError} role="alert">
                {fieldErrors.categories}
              </span>
            ) : null}
          </fieldset>

          <div className="field">
            <label className="label" htmlFor="equipment-description">
              간단한 설명 <span className="hint">선택</span>
            </label>
            <textarea
              id="equipment-description"
              className="textarea"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={'무엇에 쓰나요?\n사용할 때 어떻게 하나요?'}
              maxLength={1500}
              disabled={submitting}
            />
          </div>

          <div className={styles.twoFields}>
            <div className="field">
              <label className="label" htmlFor="equipment-aliases">
                별칭 <span className="hint">선택</span>
              </label>
              <input
                id="equipment-aliases"
                className="input"
                value={aliases}
                onChange={(event) => setAliases(event.target.value)}
                placeholder="예: 스포이드, 적정기"
                maxLength={250}
                disabled={submitting}
              />
              <span className="hint">쉼표로 구분하면 다른 이름으로도 찾을 수 있습니다.</span>
            </div>
            <div className="field">
              <label className="label" htmlFor="equipment-tags">
                태그 <span className="hint">선택</span>
              </label>
              <input
                id="equipment-tags"
                className="input"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                placeholder="예: 액체이동, 유리"
                maxLength={250}
                disabled={submitting}
              />
              <span className="hint">쉼표로 구분해 검색용 꼬리표를 붙여주세요.</span>
            </div>
          </div>

          <div className="field">
            <label className="label" htmlFor="experiment-topic">
              실험 주제 <span className="hint">선택</span>
            </label>
            <input
              id="experiment-topic"
              className="input"
              value={experimentTopic}
              onChange={(event) => setExperimentTopic(event.target.value)}
              placeholder="예: 산염기 실험, 물질의 특성 조사"
              maxLength={150}
              disabled={submitting}
            />
          </div>
        </div>
      </div>

      <footer className={styles.saveBar}>
        <div className={styles.saveStatus} aria-live="polite" aria-atomic="true">
          {submitting ? (
            <span className={styles.progressText}>
              <LoaderCircle className={styles.spin} size={18} aria-hidden="true" />
              {saveStage === 'uploading'
                ? `사진을 업로드하고 있습니다. (${uploadProgress.done}/${uploadProgress.total})`
                : '사진과 기자재 정보를 저장하고 있습니다.'}
            </span>
          ) : saveError ? (
            <span className={styles.saveError} role="alert">
              {saveError}
            </span>
          ) : (
            <span className="small muted">
              저장하면 별도 승인 없이 학급 친구들에게 바로 공개됩니다.
            </span>
          )}
        </div>

        <div className={styles.saveActions}>
          {editing ? (
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              onClick={onCancelEdit}
              disabled={submitting}
            >
              <RotateCcw size={18} aria-hidden="true" /> 취소
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              onClick={() => submit('finish')}
              disabled={submitting || !categories.length}
            >
              저장하고 끝내기
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => submit(saveError ? lastIntent : editing ? 'finish' : 'next')}
            disabled={submitting || !categories.length}
            aria-busy={submitting}
          >
            {submitting ? (
              <LoaderCircle className={styles.spin} size={19} aria-hidden="true" />
            ) : saveError ? (
              <RotateCcw size={19} aria-hidden="true" />
            ) : (
              <Save size={19} aria-hidden="true" />
            )}
            {saveLabel}
          </button>
        </div>
      </footer>

      {cropQueue[0] ? (
        <PhotoCropDialog
          file={cropQueue[0]}
          position={cropPosition}
          total={cropTotal}
          onCancel={handleCropCancel}
          onConfirm={handleCroppedPhoto}
        />
      ) : null}
    </section>
  );
}