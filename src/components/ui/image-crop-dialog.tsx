"use client";

// Interactive pan-and-zoom crop & resize dialog shared by all image upload
// inputs across Certified (profile/org/project banners & avatars, organization
// logos, badge icons, update photos, and rich-text document images).

import {
  Button,
  ErrorMessage,
  ResponsiveDialog,
  SegmentedControl,
  Text,
} from "@hypercerts-org/ui-react";
import { RotateCcw, ZoomIn, ZoomOut } from "@hypercerts-org/ui-react/icons";
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { useObjectUrl } from "@/hooks/use-object-url";
import {
  clampPan,
  exportCroppedImage,
  FLEXIBLE_ASPECT_OPTIONS,
  getCoverScale,
  getOutputSize,
  getSourceRect,
  IMAGE_CROP_PRESETS,
  type ImageCropPresetId,
} from "@/lib/images/image-crop";

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const STAGE_MAX_HEIGHT = 340;
const STAGE_PADDING = 20;

export function ImageCropDialog({
  file,
  preset: presetId,
  confirmLabel = "Apply crop",
  onCancel,
  onConfirm,
}: {
  file: File | null;
  preset: ImageCropPresetId;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (cropped: File) => void | Promise<void>;
}) {
  const preset = IMAGE_CROP_PRESETS[presetId];
  const open = file !== null;
  const imageUrl = useObjectUrl(file);

  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const [stageWidth, setStageWidth] = useState(520);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [aspectId, setAspectId] = useState<string>(() =>
    preset.aspect === 16 / 9
      ? "16:9"
      : preset.aspect === 3
        ? "3:1"
        : preset.aspect === 1
          ? "1:1"
          : "original",
  );
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(
    null,
  );
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset crop state whenever a new file or preset is loaded.
  useEffect(() => {
    if (!file) {
      setNatural(null);
      return;
    }
    setNatural(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);
    setAspectId(
      preset.aspect === 16 / 9
        ? "16:9"
        : preset.aspect === 3
          ? "3:1"
          : preset.aspect === 1
            ? "1:1"
            : "original",
    );
  }, [file, preset.aspect]);

  useEffect(() => {
    if (!open) return;
    const node = stageRef.current;
    if (!node) return;
    const measure = () => {
      const width = node.clientWidth;
      if (width > 0) setStageWidth(width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);

  const activeAspect: number | null = useMemo(() => {
    if (!preset.allowAspectChoice) return preset.aspect;
    const option = FLEXIBLE_ASPECT_OPTIONS.find((item) => item.id === aspectId);
    return option ? option.aspect : preset.aspect;
  }, [preset.allowAspectChoice, preset.aspect, aspectId]);

  const effectiveAspect =
    activeAspect ?? (natural ? natural.width / Math.max(1, natural.height) : 16 / 9);

  // Compute the centered crop box dimensions inside the stage.
  const box = useMemo(() => {
    const availW = Math.max(160, stageWidth - STAGE_PADDING * 2);
    const availH = STAGE_MAX_HEIGHT - STAGE_PADDING * 2;
    let width = availW;
    let height = width / effectiveAspect;
    if (height > availH) {
      height = availH;
      width = height * effectiveAspect;
    }
    return { width: Math.round(width), height: Math.round(height) };
  }, [stageWidth, effectiveAspect]);

  const baseScale = natural
    ? getCoverScale(natural.width, natural.height, box.width, box.height)
    : 1;
  const scale = baseScale * zoom;

  const clampedOffset = natural
    ? clampPan(offset.x, offset.y, natural.width, natural.height, box.width, box.height, scale)
    : { x: 0, y: 0 };

  const sourceRect = natural
    ? getSourceRect(
        natural.width,
        natural.height,
        box.width,
        box.height,
        scale,
        clampedOffset.x,
        clampedOffset.y,
      )
    : null;

  const outputSize = sourceRect
    ? getOutputSize(sourceRect.sw, sourceRect.sh, preset, activeAspect)
    : null;

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!natural || exporting) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    dragStartRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      x: clampedOffset.x,
      y: clampedOffset.y,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start || !natural) return;
    const dx = event.clientX - start.pointerX;
    const dy = event.clientY - start.pointerY;
    setOffset(
      clampPan(
        start.x + dx,
        start.y + dy,
        natural.width,
        natural.height,
        box.width,
        box.height,
        scale,
      ),
    );
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
    setDragging(false);
  };

  const adjustZoom = (next: number) => {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(next.toFixed(2))));
    setZoom(clamped);
    if (natural) {
      const nextScale = baseScale * clamped;
      setOffset((prev) =>
        clampPan(prev.x, prev.y, natural.width, natural.height, box.width, box.height, nextScale),
      );
    }
  };

  // Attach a non-passive wheel listener so preventDefault works without browser warnings.
  const wheelStateRef = useRef({ natural, zoom, adjustZoom });
  wheelStateRef.current = { natural, zoom, adjustZoom };
  useEffect(() => {
    if (!open) return;
    const node = stageRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      const {
        natural: currentNatural,
        zoom: currentZoom,
        adjustZoom: setNextZoom,
      } = wheelStateRef.current;
      if (!currentNatural) return;
      event.preventDefault();
      const step = event.deltaY < 0 ? 0.15 : -0.15;
      setNextZoom(currentZoom + step);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [open]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!natural || exporting) return;
    const step = event.shiftKey ? 32 : 10;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      adjustZoom(zoom + 0.15);
      return;
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      adjustZoom(zoom - 0.15);
      return;
    } else if (event.key === "0") {
      event.preventDefault();
      reset();
      return;
    } else {
      return;
    }
    event.preventDefault();
    setOffset((prev) =>
      clampPan(
        prev.x + dx,
        prev.y + dy,
        natural.width,
        natural.height,
        box.width,
        box.height,
        scale,
      ),
    );
  };

  const reset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const handleConfirm = async () => {
    if (!file || !imageRef.current || !sourceRect || !outputSize || exporting) return;
    setExporting(true);
    setError(null);
    try {
      const cropped = await exportCroppedImage({
        image: imageRef.current,
        sourceFile: file,
        sourceRect,
        outputWidth: outputSize.width,
        outputHeight: outputSize.height,
        maxBytes: preset.maxBytes,
      });
      await onConfirm(cropped);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't process the image. Try another file.",
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onClose={() => {
        if (!exporting) onCancel();
      }}
      title={preset.title}
      description={`Drag to reposition and zoom to frame. Recommended: ${preset.recommendation}.`}
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={exporting} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={exporting}
            disabled={!natural}
            onClick={() => void handleConfirm()}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="image-crop-body">
        {preset.allowAspectChoice && (
          <div className="image-crop-aspect-row">
            <SegmentedControl
              label="Aspect ratio"
              options={FLEXIBLE_ASPECT_OPTIONS.map((opt) => ({
                value: opt.id,
                label: opt.label,
              }))}
              value={aspectId}
              onChange={(next) => {
                setAspectId(next);
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
            />
          </div>
        )}

        <div
          ref={stageRef}
          className="image-crop-stage"
          role="application"
          aria-roledescription="Image cropper"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard-operable pan/zoom canvas (Arrow keys, +/-, 0)
          tabIndex={0}
          aria-label="Crop frame. Use arrow keys to reposition, plus or minus to zoom, 0 to reset."
          data-dragging={dragging ? "true" : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
        >
          <div
            className="image-crop-frame"
            style={{ width: `${box.width}px`, height: `${box.height}px` }}
          >
            {imageUrl && (
              // biome-ignore lint/performance/noImgElement: local object URL drawn to canvas
              <img
                ref={imageRef}
                src={imageUrl}
                alt=""
                draggable={false}
                className="image-crop-image"
                onLoad={(event) => {
                  const element = event.currentTarget;
                  setNatural({ width: element.naturalWidth, height: element.naturalHeight });
                }}
                onError={() => setError("Couldn't read that image file. Try JPEG, PNG, or WebP.")}
                style={
                  natural
                    ? {
                        width: `${natural.width * scale}px`,
                        height: `${natural.height * scale}px`,
                        transform: `translate(-50%, -50%) translate(${clampedOffset.x}px, ${clampedOffset.y}px)`,
                      }
                    : { opacity: 0 }
                }
              />
            )}
            <div className="image-crop-grid" aria-hidden />
            {preset.circleGuide && <div className="image-crop-circle-guide" aria-hidden />}
          </div>
        </div>

        <div className="image-crop-controls">
          <div className="image-crop-zoom">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom out"
              disabled={!natural || zoom <= MIN_ZOOM || exporting}
              onClick={() => adjustZoom(zoom - 0.2)}
            >
              <ZoomOut size={16} aria-hidden />
            </Button>
            <input
              type="range"
              aria-label="Zoom"
              aria-valuetext={`${Math.round(zoom * 100)}%`}
              className="image-crop-slider"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.05}
              value={zoom}
              disabled={!natural || exporting}
              onChange={(event) => adjustZoom(Number(event.currentTarget.value))}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom in"
              disabled={!natural || zoom >= MAX_ZOOM || exporting}
              onClick={() => adjustZoom(zoom + 0.2)}
            >
              <ZoomIn size={16} aria-hidden />
            </Button>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={!natural || (zoom === 1 && offset.x === 0 && offset.y === 0) || exporting}
            onClick={reset}
          >
            <RotateCcw size={14} aria-hidden />
            Reset
          </Button>
        </div>

        <div className="image-crop-meta">
          <Text size="micro" tone="muted">
            {outputSize
              ? `Output: ${outputSize.width} × ${outputSize.height} px`
              : "Loading image…"}
          </Text>
          {natural && (
            <Text size="micro" tone="muted">
              Original: {natural.width} × {natural.height} px
            </Text>
          )}
        </div>

        {error && <ErrorMessage live>{error}</ErrorMessage>}
      </div>
    </ResponsiveDialog>
  );
}
