import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';

const VIEWPORT_SIZE = 220;
const EXPORT_SIZE = 512;

export function AvatarCropper({
  imageSrc,
  onCancel,
  onApply,
}: {
  imageSrc: string;
  onCancel: () => void;
  onApply: (croppedDataUrl: string) => void;
}) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [imageSrc]);

  // Base scale so the shorter edge fills the 220px circle at zoom = 1
  const baseScale = Math.max(VIEWPORT_SIZE / natural.w, VIEWPORT_SIZE / natural.h);
  const effectiveScale = baseScale * zoom;
  const renderedW = natural.w * effectiveScale;
  const renderedH = natural.h * effectiveScale;

  const clampOffset = (x: number, y: number, scale: number) => {
    const maxX = Math.max(0, (natural.w * scale - VIEWPORT_SIZE) / 2);
    const maxY = Math.max(0, (natural.h * scale - VIEWPORT_SIZE) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  };

  const handleZoomChange = (nextZoom: number) => {
    const clampedZoom = Math.min(3, Math.max(1, nextZoom));
    setZoom(clampedZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, baseScale * clampedZoom));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy, effectiveScale));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleApply = () => {
    const img = imgRef.current;
    if (!img) return;
    const canvas = document.createElement('canvas');
    canvas.width = EXPORT_SIZE;
    canvas.height = EXPORT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ratio = EXPORT_SIZE / VIEWPORT_SIZE;
    const drawW = renderedW * ratio;
    const drawH = renderedH * ratio;
    const drawX = (EXPORT_SIZE - drawW) / 2 + offset.x * ratio;
    const drawY = (EXPORT_SIZE - drawH) / 2 + offset.y * ratio;

    ctx.fillStyle = '#0B0F19';
    ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    onApply(canvas.toDataURL('image/jpeg', 0.92));
  };

  return (
    <div className="space-y-3 rounded-2xl border border-violet-200/80 bg-slate-50/80 p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-bold text-slate-800">Adjust &amp; Crop Profile Photo</p>
          <p className="text-[11px] text-slate-500">Drag to move · Zoom to fit inside the circle</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setOffset({ x: 0, y: 0 });
          }}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-200/70"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      <div className="flex justify-center">
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
          className="relative touch-none overflow-hidden rounded-2xl bg-slate-900 select-none cursor-grab active:cursor-grabbing"
        >
          <img
            ref={imgRef}
            src={imageSrc}
            alt="Crop preview"
            crossOrigin={imageSrc.startsWith('http') ? 'anonymous' : undefined}
            draggable={false}
            onLoad={(e) => {
              const el = e.currentTarget;
              setNatural({
                w: el.naturalWidth || 1,
                h: el.naturalHeight || 1,
              });
            }}
            style={{
              width: renderedW,
              height: renderedH,
              left: '50%',
              top: '50%',
              transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
            }}
            className="pointer-events-none absolute max-w-none"
          />
          {/* Circular mask overlay */}
          <div className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/90 shadow-[0_0_0_9999px_rgba(11,15,25,0.58)]" />
        </div>
      </div>

      <div className="flex items-center gap-2.5 px-2">
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => handleZoomChange(zoom - 0.2)}
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200/70"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <input
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={zoom}
          aria-label="Zoom level"
          onChange={(e) => handleZoomChange(Number.parseFloat(e.target.value))}
          className="h-1.5 flex-1 accent-[#762BFF]"
        />
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => handleZoomChange(zoom + 0.2)}
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200/70"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          <X className="h-3.5 w-3.5" />
          Cancel
        </Button>
        <Button type="button" size="sm" onClick={handleApply}>
          <Check className="h-3.5 w-3.5" />
          Apply Crop
        </Button>
      </div>
    </div>
  );
}
