import { useFixedClock } from "@test/clock";
import { expect, it, vi } from "vitest";
import { createAvatarCache } from "./graph-avatars";

it("paces visible proxy images and gives a failed avatar one retry after the limit resets", async () => {
  const clock = useFixedClock();
  const images: HTMLImageElement[] = [];
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
    url,
  ) {
    this.setAttribute("src", url);
    images.push(this);
  });
  const redraw = vi.fn();
  const cache = createAvatarCache(redraw);
  const urls = Array.from({ length: 130 }, (_, i) => `/api/image?url=${i}`);
  const draw = () => {
    for (const url of urls) cache.get(url);
  };
  draw();
  expect(images.length).toBeLessThan(120);
  const failed = images[0];
  failed.dispatchEvent(new Event("error"));
  for (let i = 0; i < 11; i++) {
    await clock.advance(5000);
    draw();
  }
  expect(images.length).toBeLessThan(120);
  expect(images.filter((image) => image.src === failed.src)).toHaveLength(1);
  await clock.advance(5000);
  draw();
  const attempts = images.filter((image) => image.src === failed.src);
  expect(attempts).toHaveLength(2);
  attempts[1].dispatchEvent(new Event("error"));
  await clock.advance(60_000);
  draw();
  expect(images.filter((image) => image.src === failed.src)).toHaveLength(2);
  cache.clear();
  redraw.mockClear();
  await clock.advance(60_000);
  expect(redraw).not.toHaveBeenCalled();
});
