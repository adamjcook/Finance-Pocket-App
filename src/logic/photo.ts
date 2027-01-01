import type { Photo } from '../model/types';

/**
 * Account photos: the checks and the crop arithmetic, kept free of the DOM so
 * they can be tested. The picking and drawing is in ui/components/PhotoField.tsx.
 */

/** Generous next to what this app saves (about 10 KB), but keeps a huge image out of every sync. */
const MAX_DATA_CHARS = 60_000;

/** A photo record this app could have made. Anything else, from a file or an old store, is ignored. */
export function isPhoto(value: unknown): value is Photo {
  const p = value as Partial<Photo> | null;
  return (
    !!p &&
    typeof p.id === 'string' &&
    typeof p.updatedAt === 'string' &&
    typeof p.updatedBy === 'string' &&
    (p.data === null ||
      (typeof p.data === 'string' &&
        p.data.length <= MAX_DATA_CHARS &&
        /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(p.data)))
  );
}

/** How the picture sits in the round frame: zoom 1 just covers it; x and y are its offset, in frame widths. */
export interface Crop {
  zoom: number;
  x: number;
  y: number;
}

export const MAX_ZOOM = 4;

/** The picture's drawn size, in frame widths. */
export function drawnSize(width: number, height: number, zoom: number): { w: number; h: number } {
  const short = Math.min(width, height);
  return { w: (width / short) * zoom, h: (height / short) * zoom };
}

/** Keep the zoom in range and the frame always filled. */
export function clampCrop(crop: Crop, width: number, height: number): Crop {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, crop.zoom));
  const { w, h } = drawnSize(width, height, zoom);
  const within = (v: number, size: number) => {
    const most = (size - 1) / 2;
    return Math.min(most, Math.max(-most, v));
  };
  return { zoom, x: within(crop.x, w), y: within(crop.y, h) };
}

/** Zoom about the middle of the frame: what's in the centre stays there. */
export function zoomTo(crop: Crop, zoom: number, width: number, height: number): Crop {
  const z = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const k = z / crop.zoom;
  return clampCrop({ zoom: z, x: crop.x * k, y: crop.y * k }, width, height);
}

/** The square of the original picture that shows in the frame, in its own pixels. */
export function sourceSquare(crop: Crop, width: number, height: number): { x: number; y: number; size: number } {
  const size = Math.min(width, height) / crop.zoom;
  return { x: width / 2 - crop.x * size - size / 2, y: height / 2 - crop.y * size - size / 2, size };
}
