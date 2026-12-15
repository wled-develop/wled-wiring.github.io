import type {ComponentAsset} from '../components/catalog/componentSchema';
import {MAX_ASSET_DATA_URL_LENGTH} from './editorHelpers';

export type PreparedImage = {
  dataUrl: string;
  mimeType: ComponentAsset['mimeType'];
  /** Size of the image as stored (pixels; for SVG the size from its viewBox/width/height if known). */
  width?: number;
  height?: number;
  /** True when the picture was scaled down or re-encoded to fit the size limit. */
  resized: boolean;
};

const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

const readAsDataUrl = (file: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(new Error('Failed to read file'));
  reader.readAsDataURL(file);
});

const loadImage = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Image could not be decoded'));
  image.src = src;
});

const mimeOfDataUrl = (dataUrl: string): ComponentAsset['mimeType'] => {
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1];
  return mime === 'image/jpeg' || mime === 'image/webp' || mime === 'image/svg+xml' ? mime : 'image/png';
};

/**
 * Reads an image file for embedding. Pictures that are too big for the 256 kB limit are scaled down
 * (WebP, else PNG/JPEG as the browser can encode) until they fit. SVG files are never changed; if one is
 * too big, `null` is returned.
 */
export const prepareImageForEmbedding = async (file: File): Promise<PreparedImage | null> => {
  if (!ALLOWED_MIME_TYPES.includes(file.type)) throw new Error('Unsupported image type');
  const original = await readAsDataUrl(file);
  const image = await loadImage(original);
  const naturalWidth = image.naturalWidth || undefined;
  const naturalHeight = image.naturalHeight || undefined;
  const originalMime = mimeOfDataUrl(original);

  if (original.length <= MAX_ASSET_DATA_URL_LENGTH) {
    return {dataUrl: original, mimeType: originalMime, width: naturalWidth, height: naturalHeight, resized: false};
  }
  if (originalMime === 'image/svg+xml' || !naturalWidth || !naturalHeight) return null;

  let maxSide = Math.min(1600, Math.max(naturalWidth, naturalHeight));
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const scale = Math.min(1, maxSide / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, width, height);
    // WebP keeps transparency and is small; browsers that cannot encode it answer with PNG.
    let dataUrl = canvas.toDataURL('image/webp', 0.85);
    // Browsers that cannot encode WebP answer with PNG; photos get JPEG then (no transparency, but much smaller).
    if (!dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    if (dataUrl.length <= MAX_ASSET_DATA_URL_LENGTH) {
      return {dataUrl, mimeType: mimeOfDataUrl(dataUrl), width, height, resized: true};
    }
    maxSide = Math.floor(maxSide * 0.8);
  }
  return null;
};
