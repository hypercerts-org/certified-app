import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AI_PROVIDERS,
  detectProviderFromKey,
  isValidModelId,
  looksLikeApiKey,
} from "@/lib/look/ai-providers";
import { generateLookFromDigest, refineLookSpec } from "@/lib/look/generate-look";
import { LOOK_SPEC_TOOL_SCHEMA } from "@/lib/look/look-prompt";
import type { SiteDesignDigest } from "@/lib/look/site-design";
import { normalizeLookSpec } from "@/lib/look/spec";
import type { VisualSample } from "@/lib/look/visual-sample";

const SAMPLE_DIGEST: SiteDesignDigest = {
  host: "studio.org",
  title: "Studio | Design Systems",
  siteName: "Studio",
  description: "Design studio creating bold systems.",
  sampleHeadings: ["Design Systems"],
  themeColor: "#1d4ed8",
  bodyBg: "#f8fafc",
  bodyColor: "#0f172a",
  cssVars: { "--brand": "#1d4ed8" },
  lightColors: ["#f8fafc", "#ffffff"],
  darkColors: ["#0f172a"],
  accentColors: ["#1d4ed8"],
  buttonColors: ["#1d4ed8"],
  gradients: ["#1d4ed8 -> #0ea5e9"],
  fonts: ["Inter"],
  headingFonts: ["Inter"],
  bodyFonts: ["Inter"],
  radii: ["12px"],
  headingWeight: 700,
  uppercaseHeadings: false,
  hasBackdropBlur: false,
  thickBorders: false,
  hasShadows: true,
  prefersDarkHint: false,
};

const TINY_JPEG_SAMPLE: VisualSample = {
  mediaType: "image/jpeg",
  base64: "/9j/4AAQSkZJRg==",
};

const RAW_SPEC = {
  name: "Studio Cobalt",
  summary: "Crisp slate surfaces, Inter typography, and deep cobalt accents.",
  light: {
    tray: "#eef2f7",
    page: "#f8fafc",
    panel: "#ffffff",
    ink: "#0f172a",
    accent: "#1d4ed8",
  },
  dark: {
    tray: "#0b1120",
    page: "#0f172a",
    panel: "#1e293b",
    ink: "#f8fafc",
    accent: "#60a5fa",
  },
  fonts: {
    display: "inter",
    body: "inter",
    mono: "jetbrains-mono",
    displayWeight: 600,
  },
  radius: { shell: 18, card: 12, control: 8 },
  elevation: "crisp",
  ornament: "reticle",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("provider detection and validation", () => {
  it("auto-detects provider without prematurely flipping to OpenAI while typing sk-ant- or sk-or-", () => {
    expect(detectProviderFromKey("sk-")).toBeNull();
    expect(detectProviderFromKey("sk-a")).toBeNull();
    expect(detectProviderFromKey("sk-an")).toBeNull();
    expect(detectProviderFromKey("sk-o")).toBeNull();
    expect(detectProviderFromKey("sk-ant-api03-xxxx")).toBe("anthropic");
    expect(detectProviderFromKey("sk-or-v1-xxxx")).toBe("openrouter");
    expect(detectProviderFromKey("AIzaSyD1234567890")).toBe("gemini");
    expect(detectProviderFromKey("sk-proj-xxxx")).toBe("openai");
    expect(detectProviderFromKey("sk-1234567890ab")).toBe("openai");
    expect(detectProviderFromKey("custom-token")).toBeNull();
  });

  it("keeps LOOK_SPEC_TOOL_SCHEMA compatible with Gemini v1beta (enum only on string properties)", () => {
    const visit = (node: unknown) => {
      if (!node || typeof node !== "object") return;
      const obj = node as Record<string, unknown>;
      if ("enum" in obj) {
        expect(obj.type).toBe("string");
      }
      if (obj.properties && typeof obj.properties === "object") {
        for (const child of Object.values(obj.properties as Record<string, unknown>)) {
          visit(child);
        }
      }
    };
    visit(LOOK_SPEC_TOOL_SCHEMA);
  });

  it("blocks API keys accidentally pasted into the website URL input", () => {
    expect(looksLikeApiKey("sk-ant-api03-secret")).toBe(true);
    expect(looksLikeApiKey("AIzaSyAbCdEfGhIjKlMnOpQrStUv")).toBe(true);
    expect(looksLikeApiKey("https://hypercerts.org")).toBe(false);
    expect(looksLikeApiKey("maearth.org")).toBe(false);
  });

  it("validates every predefined and custom model ID and blocks path traversal on Gemini", () => {
    for (const provider of AI_PROVIDERS) {
      expect(provider.models.length).toBeGreaterThan(0);
      expect(provider.keyUrl).toMatch(/^https:\/\//);
      for (const model of provider.models) {
        expect(isValidModelId(provider.id, model.id), `${provider.id}:${model.id}`).toBe(true);
      }
    }
    expect(isValidModelId("gemini", "../models/other")).toBe(false);
    expect(isValidModelId("gemini", "foo/bar")).toBe(false);
    expect(isValidModelId("openai", "gpt-6.2-sol?evil=1")).toBe(false);
  });
});

describe("generateLookFromDigest across all 4 providers", () => {
  it("calls Anthropic with browser-access header and parses tool_use input", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [{ type: "tool_use", name: "emit_look_spec", input: RAW_SPEC }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await generateLookFromDigest(
      SAMPLE_DIGEST,
      {
        provider: "anthropic",
        model: "claude-sonnet-5-5",
        apiKey: "sk-ant-test-key",
      },
      TINY_JPEG_SAMPLE,
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      // Newly generated styles are always named after the website, never an invented LLM name.
      expect(res.spec.name).toBe("Studio");
      expect(res.spec.sourceHost).toBe("studio.org");
    }
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init.headers["x-api-key"]).toBe("sk-ant-test-key");
    expect(init.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    const sentBody = JSON.parse(init.body as string) as {
      tool_choice: unknown;
      messages: { content: unknown }[];
    };
    expect(sentBody.tool_choice).toEqual({ type: "auto" });
    expect(Array.isArray(sentBody.messages[0].content)).toBe(true);
    expect((sentBody.messages[0].content as { type: string }[])[0].type).toBe("image");
  });

  it("calls OpenAI and OpenRouter with tool_calls and parses JSON arguments", async () => {
    for (const [provider, expectedUrl, model] of [
      ["openai", "https://api.openai.com/v1/chat/completions", "gpt-6.2-sol"],
      [
        "openrouter",
        "https://openrouter.ai/api/v1/chat/completions",
        "deepseek/deepseek-v4.1-flash",
      ],
    ] as const) {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  tool_calls: [
                    { function: { name: "emit_look_spec", arguments: JSON.stringify(RAW_SPEC) } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
      vi.stubGlobal("fetch", fetchMock);

      const res = await generateLookFromDigest(SAMPLE_DIGEST, {
        provider,
        model,
        apiKey: "sk-test-key",
      });
      expect(res.ok, provider).toBe(true);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(expectedUrl);
      expect(init.headers.authorization).toBe("Bearer sk-test-key");
      const sentBody = JSON.parse(init.body as string) as Record<string, unknown>;
      expect(sentBody.tool_choice).toBe("auto");
      if (provider === "openai") {
        expect(sentBody.max_completion_tokens).toBe(4096);
        expect(sentBody.max_tokens).toBeUndefined();
      } else {
        expect(sentBody.max_tokens).toBe(4096);
      }
    }
  });

  it("calls Google Gemini with x-goog-api-key header (never query string) and parses functionCall", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ functionCall: { name: "emit_look_spec", args: RAW_SPEC } }],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await generateLookFromDigest(
      SAMPLE_DIGEST,
      {
        provider: "gemini",
        model: "gemini-4-neon",
        apiKey: "AIza-secret-key",
      },
      TINY_JPEG_SAMPLE,
    );

    expect(res.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent",
    );
    expect(url).not.toContain("AIza");
    expect(init.headers["x-goog-api-key"]).toBe("AIza-secret-key");
    const geminiBody = JSON.parse(init.body as string) as {
      contents: { parts: { inlineData?: { mimeType: string } }[] }[];
    };
    expect(geminiBody.contents[0].parts[0].inlineData?.mimeType).toBe("image/jpeg");
  });

  it("retries cleanly without vision image when a text-only model rejects multimodal input", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Model does not support image_url" } }), {
          status: 400,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  tool_calls: [
                    { function: { name: "emit_look_spec", arguments: JSON.stringify(RAW_SPEC) } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const res = await generateLookFromDigest(
      SAMPLE_DIGEST,
      {
        provider: "openrouter",
        model: "deepseek/deepseek-v4.1-flash",
        apiKey: "sk-or-test-key",
      },
      TINY_JPEG_SAMPLE,
    );
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
      messages: { content: unknown }[];
    };
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body as string) as {
      messages: { content: unknown }[];
    };
    expect(Array.isArray(firstBody.messages[1].content)).toBe(true);
    expect(typeof secondBody.messages[1].content).toBe("string");
  });

  it("maps provider HTTP errors cleanly without ever echoing the API key", async () => {
    const secretKey = "sk-ant-super-secret-value";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("unauthorized", { status: 401 })),
    );

    const res = await generateLookFromDigest(SAMPLE_DIGEST, {
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      apiKey: secretKey,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.message).toContain("rejected your API key");
      expect(res.message).not.toContain(secretKey);
    }

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { message: `Your credit balance is too low for key ${secretKey}` },
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    const badReq = await generateLookFromDigest(SAMPLE_DIGEST, {
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      apiKey: secretKey,
    });
    expect(badReq.ok).toBe(false);
    if (!badReq.ok) {
      expect(badReq.message).toContain("Your credit balance is too low");
      expect(badReq.message).not.toContain(secretKey);
    }
  });

  it("reports TimeoutError from AbortSignal.timeout as a timeout rather than a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError")),
    );

    const res = await generateLookFromDigest(SAMPLE_DIGEST, {
      provider: "openai",
      model: "gpt-6.2-sol",
      apiKey: "sk-proj-timeout-test",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.message).toContain("timed out");
    }
  });

  it("works on browsers without AbortSignal.any when a caller AbortSignal is passed", async () => {
    const originalAny = AbortSignal.any;
    Object.defineProperty(AbortSignal, "any", { value: undefined, configurable: true });
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              content: [{ type: "tool_use", name: "emit_look_spec", input: RAW_SPEC }],
            }),
            { status: 200 },
          ),
        ),
      );

      const controller = new AbortController();
      const res = await generateLookFromDigest(SAMPLE_DIGEST, {
        provider: "anthropic",
        model: "claude-sonnet-5-5",
        apiKey: "sk-ant-fallback-test",
        signal: controller.signal,
      });
      expect(res.ok).toBe(true);
    } finally {
      Object.defineProperty(AbortSignal, "any", { value: originalAny, configurable: true });
    }
  });

  it("refines an existing LookSpec via refineLookSpec", async () => {
    const current = normalizeLookSpec(RAW_SPEC);
    if (!current) throw new Error("Expected valid spec");
    const tweaked = {
      ...RAW_SPEC,
      name: "Studio Sharp",
      radius: { shell: 0, card: 0, control: 0 },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            content: [{ type: "tool_use", name: "emit_look_spec", input: tweaked }],
          }),
          { status: 200 },
        ),
      ),
    );

    const res = await refineLookSpec(current, "make corners sharp", {
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      apiKey: "sk-ant-test",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.spec.name).toBe("Studio Sharp");
      expect(res.spec.radius).toEqual({ shell: 0, card: 0, control: 0 });
    }
  });
});
