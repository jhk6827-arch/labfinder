'use client';
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Edit3,
  LoaderCircle,
  MapPin,
  ShieldAlert,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type { Equipment } from '@/lib/types';
import styles from './EquipmentDetail.module.css';

type EquipmentDetailProps = {
  equipment: Equipment;
  canModify: boolean;
  onClose: () => void;
  onEdit: (equipment: Equipment) => void;
  onDelete: (equipment: Equipment) => Promise<string | null>;
  onShowOnMap: (equipment: Equipment) => void;
};

export function EquipmentDetail({
  equipment,
  canModify,
  onClose,
  onEdit,
  onDelete,
  onShowOnMap,
}: EquipmentDetailProps) {
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);

  const photos = useMemo(
    () =>
      [...equipment.photos].sort(
        (a, b) =>
          Number(b.is_representative) - Number(a.is_representative) ||
          a.sort_order - b.sort_order,
      ),
    [equipment.photos],
  );
  const activePhoto = photos[activePhotoIndex] ?? photos[0];

  useEffect(() => {
    setActivePhotoIndex(0);
    setConfirmDelete(false);
    setDeleteError('');
  }, [equipment.id]);

  useEffect(() => {
    if (!confirmDelete) return;
    cancelDeleteRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !deleting) setConfirmDelete(false);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmDelete, deleting]);

  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    setDeleteError('');
    const error = await onDelete(equipment);
    if (error) {
      setDeleteError(error);
      setDeleting(false);
      setConfirmDelete(false);
      return;
    }
    setDeleting(false);
    setConfirmDelete(false);
    onClose();
  }

  return (
    <article className="card detail-panel" aria-labelledby="equipment-detail-title">
      <header className="card-header row-between">
        <div>
          <span className="tiny muted">기자재 상세</span>
          <h2 id="equipment-detail-title">{equipment.name}</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="기자재 상세 닫기"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>

      <div className="card-pad">
        {activePhoto?.url ? (
          <img
            className="photo-stage"
            src={activePhoto.url}
            alt={`${equipment.name} 사진 ${activePhotoIndex + 1}`}
          />
        ) : (
          <div className="photo-stage equipment-photo-placeholder">
            <div>
              <Camera size={30} aria-hidden="true" />
              <p className="small">사진을 표시할 수 없습니다</p>
            </div>
          </div>
        )}

        {photos.length > 1 ? (
          <div className="thumb-row" aria-label="전체 공개 사진">
            {photos.map((photo, index) => (
              <button
                key={photo.id ?? `${photo.storage_path}-${index}`}
                type="button"
                className={`thumb ${activePhotoIndex === index ? 'active' : ''}`}
                onClick={() => setActivePhotoIndex(index)}
                aria-label={`${index + 1}번 사진 보기${
                  photo.is_representative ? ' (대표 사진)' : ''
                }`}
                aria-pressed={activePhotoIndex === index}
              >
                {photo.url ? (
                  <img src={photo.url} alt="" />
                ) : (
                  <Camera size={18} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
        ) : null}

        <div className={styles.badgeRow}>
          {equipment.categories.map((category) => (
            <span className="badge badge-blue" key={category.id}>
              {category.name}
            </span>
          ))}
          {equipment.is_merged ? (
            <span className="badge">선생님이 정리한 공동 자료</span>
          ) : null}
        </div>

        <div className={styles.locationBox}>
          <MapPin size={20} aria-hidden="true" />
          <div>
            <span className="small">보관 위치</span>
            <strong>{equipment.locationPath ?? '위치 미지정'}</strong>
          </div>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => onShowOnMap(equipment)}
          >
            지도에서 위치 보기
          </button>
        </div>

        <dl className="info-list">
          <dt>설명·사용법</dt>
          <dd className={styles.multiline}>
            {equipment.description?.trim() || '작성자가 남긴 설명이 없습니다.'}
          </dd>
          <dt>실험 주제</dt>
          <dd>{equipment.experiment_topic?.trim() || '지정하지 않음'}</dd>
          <dt>작성자</dt>
          <dd className={styles.author}>
            <UserRound size={16} aria-hidden="true" />
            {equipment.author_name || '이름 없는 작성자'}
          </dd>
          {equipment.aliases.length ? (
            <>
              <dt>다른 이름</dt>
              <dd>{equipment.aliases.join(', ')}</dd>
            </>
          ) : null}
          {equipment.tags.length ? (
            <>
              <dt>태그</dt>
              <dd>{equipment.tags.map((tag) => `#${tag}`).join(' ')}</dd>
            </>
          ) : null}
        </dl>

        {equipment.safety_note?.trim() ? (
          <section className={styles.safetyBox} aria-label="선생님 안전 주의사항">
            <h3>
              <ShieldAlert size={19} aria-hidden="true" /> 선생님 안전 주의사항
            </h3>
            <p>{equipment.safety_note}</p>
          </section>
        ) : null}

        {deleteError ? (
          <p className="error-box" role="alert">
            {deleteError}
          </p>
        ) : null}

        {canModify ? (
          <div className={styles.ownerActions}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onEdit(equipment)}
            >
              <Edit3 size={17} aria-hidden="true" /> 수정
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 size={17} aria-hidden="true" /> 삭제
            </button>
          </div>
        ) : (
          <p className={styles.readOnlyNote}>
            {equipment.is_merged
              ? '선생님이 여러 학생의 자료를 정리한 공동 자료입니다. 수정이 필요하면 선생님께 알려주세요.'
              : '친구가 등록한 자료입니다. 이름과 위치를 함께 확인하고 실제 위치에 맞는지 살펴보세요.'}
          </p>
        )}
      </div>

      {confirmDelete ? (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) {
              setConfirmDelete(false);
            }
          }}
        >
          <section
            className="dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-equipment-title"
            aria-describedby="delete-equipment-description"
          >
            <header className="dialog-head">
              <h2 id="delete-equipment-title">기자재 자료를 삭제할까요?</h2>
            </header>
            <div className="dialog-body">
              <p id="delete-equipment-description">
                <strong>{equipment.name}</strong> 자료를 삭제하면 학급 친구들도 더
                이상 볼 수 없습니다. 삭제한 뒤에는 되돌릴 수 없습니다.
              </p>
            </div>
            <footer className="dialog-foot">
              <button
                ref={cancelDeleteRef}
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
              >
                취소
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDelete}
                disabled={deleting}
                aria-busy={deleting}
              >
                {deleting ? (
                  <>
                    <LoaderCircle className={styles.spin} size={18} aria-hidden="true" />
                    삭제 중…
                  </>
                ) : (
                  <>
                    <Trash2 size={18} aria-hidden="true" /> 삭제하기
                  </>
                )}
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </article>
  );
}