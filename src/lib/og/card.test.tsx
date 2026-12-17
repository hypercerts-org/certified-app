import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  imageResponseCalls: [] as { fonts?: { name: string; data: ArrayBuffer }[] }[],
  fonts: [
    {
      name: "Instrument Sans",
      data: new ArrayBuffer(8),
      weight: 400 as const,
      style: "normal" as const,
    },
  ],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/og", () => ({
  ImageResponse: class FakeImageResponse {
    constructor(_el: unknown, opts: { fonts?: { name: string; data: ArrayBuffer }[] }) {
      mocks.imageResponseCalls.push(opts);
    }
  },
}));
vi.mock("./assets", () => ({
  loadOgFonts: async () => mocks.fonts,
}));

const { renderOgImage } = await import("./card");

describe("renderOgImage", () => {
  it("passes a fresh fonts array per render so Satori does not accumulate dynamic fonts across requests", async () => {
    await renderOgImage(<div />);
    await renderOgImage(<div />);

    expect(mocks.imageResponseCalls).toHaveLength(2);
    const [first, second] = mocks.imageResponseCalls;
    expect(first.fonts).not.toBe(second.fonts);
    expect(first.fonts).not.toBe(mocks.fonts);
    expect(first.fonts?.[0]?.data).toBe(second.fonts?.[0]?.data);
  });
});
