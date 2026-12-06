// Browser-only helpers: images are resized/compressed on the device before upload.

export const RECEIPT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export type ReceiptMimeType = (typeof RECEIPT_MIME_TYPES)[number];
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
export const MAX_RECEIPTS_PER_EXPENSE = 10;

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export function extensionFor(mimeType: string): string {
  return EXTENSIONS[mimeType] ?? 'bin';
}

type ResizeOptions = {
  maxDimension: number;
  /** Centre-crop to a square first (icons). */
  square?: boolean;
  type: 'image/jpeg' | 'image/webp';
  quality: number;
};

async function resizeImage(file: Blob, options: ResizeOptions): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This image could not be read. Try a different file.');
  }
  try {
    let sx = 0;
    let sy = 0;
    let sw = bitmap.width;
    let sh = bitmap.height;
    if (options.square) {
      const side = Math.min(sw, sh);
      sx = Math.floor((sw - side) / 2);
      sy = Math.floor((sh - side) / 2);
      sw = side;
      sh = side;
    }
    const scale = Math.min(1, options.maxDimension / Math.max(sw, sh));
    const width = Math.max(1, Math.round(sw * scale));
    const height = Math.max(1, Math.round(sh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Your browser could not process this image.');
    if (options.type === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Your browser could not process this image.'))),
        options.type,
        options.quality,
      );
    });
  } finally {
    bitmap.close();
  }
}

export type PreparedFile = { blob: Blob; mimeType: string; fileName: string; sizeBytes: number };

function baseName(name: string): string {
  const trimmed = name.trim().replace(/[\\/]/g, '_') || 'receipt';
  const dot = trimmed.lastIndexOf('.');
  return (dot > 0 ? trimmed.slice(0, dot) : trimmed).slice(0, 150);
}

/**
 * Receipts: PDFs pass through; photos larger than ~600 KB or 2400 px are re-encoded as JPEG.
 * The smaller of original/compressed is kept.
 */
export async function prepareReceipt(file: File): Promise<PreparedFile> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_RECEIPT_BYTES) throw new Error('PDF receipts must be 10 MB or smaller.');
    return { blob: file, mimeType: file.type, fileName: file.name.slice(0, 200), sizeBytes: file.size };
  }
  if (!IMAGE_TYPES.has(file.type)) {
    throw new Error('Only JPG, PNG and WebP images or PDF files can be attached.');
  }
  let blob: Blob = file;
  let mimeType = file.type;
  if (file.size > 600 * 1024) {
    const compressed = await resizeImage(file, { maxDimension: 2400, type: 'image/jpeg', quality: 0.82 });
    if (compressed.size < file.size) {
      blob = compressed;
      mimeType = 'image/jpeg';
    }
  }
  if (blob.size > MAX_RECEIPT_BYTES)
    throw new Error('This image is too large even after compression (max 10 MB).');
  const fileName = mimeType === file.type ? file.name.slice(0, 200) : `${baseName(file.name)}.jpg`;
  return { blob, mimeType, fileName, sizeBytes: blob.size };
}

/** Workspace icons and profile photos: centre-cropped 256×256, WebP where supported (PNG fallback). */
export async function prepareWorkspaceIcon(file: File): Promise<{ blob: Blob; mimeType: string }> {
  if (!IMAGE_TYPES.has(file.type)) throw new Error('Choose a JPG, PNG or WebP image.');
  if (file.size > MAX_RECEIPT_BYTES) throw new Error('Choose an image smaller than 10 MB.');
  const blob = await resizeImage(file, { maxDimension: 256, square: true, type: 'image/webp', quality: 0.9 });
  if (!IMAGE_TYPES.has(blob.type)) throw new Error('Your browser could not process this image.');
  return { blob, mimeType: blob.type };
}
