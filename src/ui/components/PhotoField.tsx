import { useEffect, useRef, useState } from 'preact/hooks';
import type { AccountKind } from '../../model/types';
import { clampCrop, drawnSize, MAX_ZOOM, sourceSquare, zoomTo, type Crop } from '../../logic/photo';
import { AvatarImage } from './Avatar';

/** Saved size: sharp at the largest place it's shown (64 px) on a 3× phone screen. */
const SAVED_PX = 192;
/** About 10 KB of picture, so a dozen barely register in a sync. */
const TARGET_CHARS = 14_000;

interface Picked {
  url: string;
  img: HTMLImageElement;
  width: number;
  height: number;
}

function load(file: File): Promise<Picked> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () =>
      img.naturalWidth > 0 ? resolve({ url, img, width: img.naturalWidth, height: img.naturalHeight }) : fail();
    img.onerror = () => fail();
    const fail = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    img.src = url;
  });
}

/** Redrawn small and square, which also drops where and when it was taken. */
function draw(p: Picked, crop: Crop): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SAVED_PX;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff'; // behind a see-through logo
  c.fillRect(0, 0, SAVED_PX, SAVED_PX);
  c.imageSmoothingQuality = 'high';
  const s = sourceSquare(crop, p.width, p.height);
  c.drawImage(p.img, s.x, s.y, s.size, s.size, 0, 0, SAVED_PX, SAVED_PX);
  let type = 'image/webp';
  if (!canvas.toDataURL(type).startsWith('data:image/webp')) type = 'image/jpeg';
  let data = '';
  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    data = canvas.toDataURL(type, quality);
    if (data.length <= TARGET_CHARS) break;
  }
  return data;
}

/**
 * An account's photo on its form: pick one, move and zoom it in the round
 * frame, and use it. Like the other fields, it's saved with the form.
 */
export function PhotoField({
  photo,
  kind,
  note,
  onChange,
  onEditing,
}: {
  photo: string | null;
  kind: AccountKind;
  note?: string;
  onChange: (photo: string | null) => void;
  /** True while a picture is being positioned, so the form can hold off saving. */
  onEditing: (editing: boolean) => void;
}) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const [error, setError] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  useEffect(() => {
    onEditing(!!picked);
    if (!picked) return;
    frame.current?.focus({ preventScroll: true });
    return () => URL.revokeObjectURL(picked.url);
  }, [picked]);

  const choose = async (input: HTMLInputElement) => {
    const chosen = input.files?.[0];
    input.value = ''; // so the same picture can be picked again
    if (!chosen) return;
    setError(false);
    try {
      const next = await load(chosen);
      pointers.current.clear();
      setCrop({ zoom: 1, x: 0, y: 0 });
      setPicked(next);
    } catch {
      setError(true);
    }
  };

  const move = (e: PointerEvent) => {
    const all = pointers.current;
    const was = all.get(e.pointerId);
    if (!was || !picked) return;
    const now = { x: e.clientX, y: e.clientY };
    const width = frame.current!.clientWidth;
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1];
    all.set(e.pointerId, now);
    // Two fingers: each moves the picture half as far, and spreading them zooms.
    const share = other ? 0.5 : 1;
    const spread = other
      ? Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y))
      : 1;
    setCrop((c) => {
      const z = zoomTo(c, c.zoom * spread, picked.width, picked.height);
      return clampCrop(
        { ...z, x: z.x + ((now.x - was.x) / width) * share, y: z.y + ((now.y - was.y) / width) * share },
        picked.width,
        picked.height,
      );
    });
  };

  const nudge = (e: KeyboardEvent) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by || !picked) return;
    e.preventDefault();
    setCrop((c) => clampCrop({ ...c, x: c.x + by[0] * 0.03, y: c.y + by[1] * 0.03 }, picked.width, picked.height));
  };

  const input = (
    <input
      ref={file}
      type="file"
      accept="image/*"
      class="visually-hidden"
      tabIndex={-1}
      aria-label="Photo file"
      onChange={(e) => void choose(e.target as HTMLInputElement)}
    />
  );

  if (picked) {
    const size = drawnSize(picked.width, picked.height, crop.zoom);
    const release = (e: PointerEvent) => pointers.current.delete(e.pointerId);
    return (
      <div class="photo-editor">
        {input}
        <div
          ref={frame}
          class="photo-frame"
          tabIndex={0}
          role="group"
          aria-label="Photo position. Drag it, or use the arrow keys"
          onKeyDown={nudge}
          onPointerDown={(e) => {
            frame.current!.setPointerCapture(e.pointerId);
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          }}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
        >
          <img
            src={picked.url}
            alt=""
            draggable={false}
            style={{
              width: `${size.w * 100}%`,
              height: `${size.h * 100}%`,
              left: `${(0.5 - size.w / 2 + crop.x) * 100}%`,
              top: `${(0.5 - size.h / 2 + crop.y) * 100}%`,
            }}
          />
        </div>
        <label class="photo-zoom">
          <span>Zoom</span>
          <input
            type="range"
            min="1"
            max={MAX_ZOOM}
            step="0.01"
            value={crop.zoom}
            onInput={(e) => {
              const zoom = Number((e.target as HTMLInputElement).value);
              setCrop((c) => zoomTo(c, zoom, picked.width, picked.height));
            }}
          />
        </label>
        <div class="photo-actions">
          <button type="button" class="btn-quiet" onClick={() => setPicked(null)}>
            Cancel photo
          </button>
          <button
            type="button"
            class="btn-primary"
            onClick={() => {
              onChange(draw(picked, crop));
              setPicked(null);
            }}
          >
            Use this photo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div class="photo-field">
      {input}
      <AvatarImage photo={photo} kind={kind} size={64} />
      <div class="photo-field-main">
        <div class="photo-buttons">
          <button type="button" class="btn-sm" onClick={() => file.current?.click()}>
            {photo ? 'Change photo' : 'Add a photo'}
          </button>
          {photo && (
            <button type="button" class="btn-sm btn-quiet" onClick={() => onChange(null)}>
              Remove
            </button>
          )}
        </div>
        {error ? (
          <p class="field-hint photo-error" role="alert">
            That picture couldn’t be opened. Try another, or a screenshot of it.
          </p>
        ) : (
          note && <p class="field-hint">{note}</p>
        )}
      </div>
    </div>
  );
}
