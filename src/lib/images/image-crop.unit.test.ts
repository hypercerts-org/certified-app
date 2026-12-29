import { describe, expect, it } from "vitest";
import {
  clampPan,
  computeCoverScale,
  computeOutputSize,
  computeSourceRect,
  IMAGE_CROP_PRESETS,
} from "./image-crop";

describe("image-crop geometry", () => {
  it("computes cover scale so the image always fills the crop box", () => {
    // Wide 3000x2000 image in a 600x200 (3:1) banner frame needs scale 0.2 (width-bound).
    expect(computeCoverScale(3000, 2000, 600, 200)).toBeCloseTo(0.2);
    // Tall 1000x2000 image in a 600x200 (3:1) banner frame needs scale 0.6 (width-bound).
    expect(computeCoverScale(1000, 2000, 600, 200)).toBeCloseTo(0.6);
    // Wide 2000x500 image in a 300x300 (1:1) square frame needs scale 0.6 (height-bound).
    expect(computeCoverScale(2000, 500, 300, 300)).toBeCloseTo(0.6);
    // Non-positive dimensions fall back cleanly to 1.
    expect(computeCoverScale(0, 500, 300, 300)).toBe(1);
  });

  it("clamps pan so no empty letterbox margins appear inside the crop box", () => {
    // 1000x1000 image at scale 0.5 -> 500x500 rendered in a 300x300 box -> max pan is +/-100.
    expect(clampPan(250, -300, 1000, 1000, 300, 300, 0.5)).toEqual({ x: 100, y: -100 });
    expect(clampPan(40, -25, 1000, 1000, 300, 300, 0.5)).toEqual({ x: 40, y: -25 });
  });

  it("maps centered and panned crop boxes back to exact source pixel rectangles", () => {
    // 3000x2000 image in 600x200 box at cover scale 0.2 -> source rect is 3000x1000 centered vertically (sy=500).
    const centered = computeSourceRect(3000, 2000, 600, 200, 0.2, 0, 0);
    expect(centered.sx).toBeCloseTo(0);
    expect(centered.sy).toBeCloseTo(500);
    expect(centered.sw).toBeCloseTo(3000);
    expect(centered.sh).toBeCloseTo(1000);

    // Dragging image down by +100px reveals the top of the source image (sy=0).
    const top = computeSourceRect(3000, 2000, 600, 200, 0.2, 0, 100);
    expect(top.sy).toBeCloseTo(0);
    expect(top.sh).toBeCloseTo(1000);
  });

  it("computes output dimensions capped at preset targets without upscaling tiny sources", () => {
    expect(computeOutputSize(3000, 1000, IMAGE_CROP_PRESETS.banner, 3)).toEqual({
      width: 1500,
      height: 500,
    });
    expect(computeOutputSize(900, 300, IMAGE_CROP_PRESETS.banner, 3)).toEqual({
      width: 900,
      height: 300,
    });
    expect(computeOutputSize(2400, 2400, IMAGE_CROP_PRESETS.avatar, 1)).toEqual({
      width: 800,
      height: 800,
    });
    expect(computeOutputSize(1024, 1024, IMAGE_CROP_PRESETS.badge, 1)).toEqual({
      width: 512,
      height: 512,
    });
    // Flexible photo downscales longest edge to 1600 preserving aspect ratio.
    expect(computeOutputSize(3200, 2400, IMAGE_CROP_PRESETS.photo, null)).toEqual({
      width: 1600,
      height: 1200,
    });
    // Portrait flexible photo caps height at maxDimension while preserving aspect ratio.
    expect(computeOutputSize(2400, 3200, IMAGE_CROP_PRESETS.photo, null)).toEqual({
      width: 1200,
      height: 1600,
    });
  });
});
