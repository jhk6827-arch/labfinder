'use client';

import { useEffect, useRef, useState } from 'react';
import Cropper, { type Area } from 'react-easy-crop';
import {
  Check,
  LoaderCircle,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  X,
  ZoomIn,
} from 'lucide-react';
import { cropRotateAndCompress, type PixelCrop } from './image-utils';
import styles from './PhotoCropDialog.module.css';

type PhotoCropDialogProps = {
  file: File;
  position: number;
  total: number;
  onCancel: () => void;
  onConfirm: (photo: Blob) => void;
};

export function PhotoCropDialog({
  file,
  position,
  total,
  onCancel,
  onConfirm,
}: PhotoCropDialogProps) {
  const [sourceUrl, setSourceUrl] = useState('');
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [croppedArea, setCroppedArea] = useState<PixelCrop | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setCroppedArea(null);
    setError('');
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    cancelButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !processing) onCancel();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel, processing]);

  async function handleConfirm() {
    if (!croppedArea || processing) return;
    setProcessing(true);
    setError('');
    try {
      const photo = await cropRotateAndCompress(file, croppedArea, rotation);
      onConfirm(photo);
    } catch {
      setError('사진을 편집하지 못했습니다. 다시 시도하거나 다른 사진을 선택해주세요.');
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !processing) onCancel();
      }}
    >
      <section
        className={`dialog ${styles.cropDialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="photo-crop-title"
        aria-busy={processing}
      >
        <header className="dialog-head">
          <div>
            <h2 id="photo-crop-title">사진 자르기·회전</h2>
            {total > 1 ? (
              <p className="small muted">
                {position}/{total}번째 사진을 편집하고 있습니다.
              </p>
            ) : null}
          </div>
          <button
            ref={cancelButtonRef}
            type="button"
            className="icon-btn"
            onClick={onCancel}
            disabled={processing}
            aria-label="사진 편집 닫기"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="dialog-body">
          <div className="cropper">
            {sourceUrl ? (
              <Cropper
                image={sourceUrl}
                crop={crop}
                zoom={zoom}
                rotation={rotation}
                aspect={4 / 3}
                minZoom={1}
                maxZoom={4}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onRotationChange={setRotation}
                onCropComplete={(_area: Area, pixels: Area) => setCroppedArea(pixels)}
                showGrid
              />
            ) : null}
          </div>

          <div className={styles.controls}>
            <label className={styles.rangeLabel} htmlFor="photo-zoom">
              <ZoomIn size={18} aria-hidden="true" /> 확대·축소
            </label>
            <input
              id="photo-zoom"
              type="range"
              min={1}
              max={4}
              step={0.05}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              disabled={processing}
            />

            <div className={styles.rotationRow}>
              <span className={styles.rangeLabel}>회전</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRotation((value) => (value + 270) % 360)}
                disabled={processing}
              >
                <RotateCcw size={17} aria-hidden="true" /> 왼쪽으로 90°
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRotation((value) => (value + 90) % 360)}
                disabled={processing}
              >
                <RotateCw size={17} aria-hidden="true" /> 오른쪽으로 90°
              </button>
              <span className="small muted" aria-live="polite">
                {rotation}°
              </span>
            </div>
          </div>

          <div className={styles.guidance}>
            <ShieldAlert size={19} aria-hidden="true" />
            <div>
              <strong>촬영 전 확인해주세요</strong>
              <ul>
                <li>기자재 전체가 보이게 촬영하고, 명칭표·눈금은 추가 사진으로 남기세요.</li>
                <li>얼굴·이름표·개인 소지품은 찍지 마세요.</li>
                <li>흔들린 사진은 대표 사진으로 지정하지 않는 것이 좋습니다.</li>
              </ul>
            </div>
          </div>

          {error ? (
            <div className="error-box" role="alert">
              {error}
            </div>
          ) : null}
        </div>

        <footer className="dialog-foot">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={processing}
          >
            취소
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleConfirm}
            disabled={!croppedArea || processing}
            aria-busy={processing}
          >
            {processing ? (
              <>
                <LoaderCircle className={styles.spin} size={18} aria-hidden="true" />
                사진 준비 중…
              </>
            ) : (
              <>
                <Check size={18} aria-hidden="true" /> 이 사진 사용하기
              </>
            )}
          </button>
        </footer>
      </section>
    </div>
  );
}