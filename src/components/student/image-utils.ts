import imageCompression from 'browser-image-compression';

export type PixelCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
    image.src = source;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('편집한 사진을 만들지 못했습니다.'));
      },
      'image/jpeg',
      0.92,
    );
  });
}

export async function cropRotateAndCompress(
  file: File,
  crop: PixelCrop,
  rotation: number,
): Promise<Blob> {
  const sourceUrl = URL.createObjectURL(file);

  try {
    const image = await loadImage(sourceUrl);
    const normalizedRotation = ((rotation % 360) + 360) % 360;
    const radians = (normalizedRotation * Math.PI) / 180;
    const sourceWidth = image.naturalWidth;
    const sourceHeight = image.naturalHeight;

    const rotatedWidth = Math.max(
      1,
      Math.round(
        Math.abs(Math.cos(radians) * sourceWidth) +
          Math.abs(Math.sin(radians) * sourceHeight),
      ),
    );
    const rotatedHeight = Math.max(
      1,
      Math.round(
        Math.abs(Math.sin(radians) * sourceWidth) +
          Math.abs(Math.cos(radians) * sourceHeight),
      ),
    );

    const rotatedCanvas = document.createElement('canvas');
    rotatedCanvas.width = rotatedWidth;
    rotatedCanvas.height = rotatedHeight;
    const rotatedContext = rotatedCanvas.getContext('2d');
    if (!rotatedContext) throw new Error('사진 편집을 시작하지 못했습니다.');

    rotatedContext.translate(rotatedWidth / 2, rotatedHeight / 2);
    rotatedContext.rotate(radians);
    rotatedContext.drawImage(
      image,
      -sourceWidth / 2,
      -sourceHeight / 2,
      sourceWidth,
      sourceHeight,
    );

    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = Math.max(1, Math.round(crop.width));
    outputCanvas.height = Math.max(1, Math.round(crop.height));
    const outputContext = outputCanvas.getContext('2d');
    if (!outputContext) throw new Error('사진 편집을 완료하지 못했습니다.');

    outputContext.drawImage(
      rotatedCanvas,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      0,
      0,
      outputCanvas.width,
      outputCanvas.height,
    );

    const croppedBlob = await canvasToBlob(outputCanvas);
    const croppedFile = new File([croppedBlob], 'equipment.jpg', {
      type: 'image/jpeg',
    });

    return imageCompression(croppedFile, {
      maxSizeMB: 0.8,
      maxWidthOrHeight: 1600,
      useWebWorker: true,
      initialQuality: 0.84,
      fileType: 'image/jpeg',
    });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

export function makeStorageUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
    16,
    20,
  )}-${hex.slice(20)}`;
}