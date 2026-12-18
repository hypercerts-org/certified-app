import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSessionAiConfig,
  deleteCustomLook,
  readCustomLooks,
  readSessionAiConfig,
  restoreCustomLook,
  saveCustomLook,
  syncCustomLooksFromStorage,
  writeSessionAiConfig,
} from "@/lib/look/custom-looks";
import { CUSTOM_LOOKS_STORAGE_KEY, MAX_CUSTOM_LOOKS, normalizeLookSpec } from "@/lib/look/spec";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function mustSampleSpec() {
  const spec = normalizeLookSpec({
    name: "Terracotta",
    summary: "Warm clay canvas and serif display.",
    light: {
      tray: "#f4ede6",
      page: "#fcf9f5",
      panel: "#ffffff",
      ink: "#1c1816",
      accent: "#b54a2e",
    },
    fonts: { display: "newsreader", body: "instrument", mono: "geist-mono", displayWeight: 600 },
    radius: { shell: 16, card: 12, control: 8 },
    elevation: "crisp",
    ornament: "filigree",
  });
  if (!spec) throw new Error("Expected valid sample spec");
  return spec;
}

const SAMPLE_SPEC = mustSampleSpec();

let local: ReturnType<typeof makeMemoryStorage>;
let session: ReturnType<typeof makeMemoryStorage>;

beforeEach(() => {
  local = makeMemoryStorage();
  session = makeMemoryStorage();
  vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
  syncCustomLooksFromStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("custom-looks storage", () => {
  it("saves, updates in place, deletes, and restores custom looks up to MAX_CUSTOM_LOOKS", () => {
    const created = saveCustomLook(SAMPLE_SPEC);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(readCustomLooks()).toHaveLength(1);
    expect(created.look.id).toMatch(/^custom-[0-9a-f]{8}$/);

    // Update in place (inline refinement) keeps the same ID and slot count.
    const refined = saveCustomLook({ ...SAMPLE_SPEC, name: "Terracotta II" }, created.look.id);
    expect(refined.ok).toBe(true);
    expect(readCustomLooks()).toHaveLength(1);
    expect(readCustomLooks()[0].spec.name).toBe("Terracotta II");

    // Delete + Undo restore.
    const removed = deleteCustomLook(created.look.id);
    expect(removed?.id).toBe(created.look.id);
    expect(readCustomLooks()).toHaveLength(0);
    if (!removed) return;

    expect(restoreCustomLook(removed)).toBe(true);
    expect(readCustomLooks()).toHaveLength(1);

    // Fill up to MAX_CUSTOM_LOOKS and verify the 9th is rejected cleanly.
    for (let i = 1; i < MAX_CUSTOM_LOOKS; i++) {
      expect(saveCustomLook({ ...SAMPLE_SPEC, name: `Look ${i}` }).ok).toBe(true);
    }
    const overflow = saveCustomLook({ ...SAMPLE_SPEC, name: "Overflow" });
    expect(overflow).toEqual({ ok: false, reason: "limit" });
  });

  it("ignores tampered CSS tokens in localStorage and re-resolves safe tokens from spec", () => {
    local.setItem(
      CUSTOM_LOOKS_STORAGE_KEY,
      JSON.stringify([
        {
          id: "custom-deadbeef",
          spec: SAMPLE_SPEC,
          tokens: {
            light: { "--hc-surface-page": "red; background: url(https://evil.test)" },
            dark: {},
          },
          createdAt: 1700000000000,
        },
        { id: "not-a-valid-id", spec: SAMPLE_SPEC, tokens: {}, createdAt: 1 },
      ]),
    );
    syncCustomLooksFromStorage();

    const loaded = readCustomLooks();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe("custom-deadbeef");
    expect(loaded[0].tokens.light["--hc-surface-page"]).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("stores BYO API keys only in sessionStorage when opted in, never localStorage", () => {
    writeSessionAiConfig({
      provider: "gemini",
      model: "gemini-2.5-flash",
      customModel: "",
      apiKey: "AIza-session-key",
      rememberInSession: true,
    });
    expect(local.map.size).toBe(0);
    expect(readSessionAiConfig()?.apiKey).toBe("AIza-session-key");
    expect(readSessionAiConfig()?.provider).toBe("gemini");

    // Turning off opt-in wipes sessionStorage immediately.
    writeSessionAiConfig({
      provider: "gemini",
      model: "gemini-2.5-flash",
      customModel: "",
      apiKey: "AIza-session-key",
      rememberInSession: false,
    });
    expect(readSessionAiConfig()).toBeNull();

    // Explicit clear also wipes sessionStorage.
    writeSessionAiConfig({
      provider: "anthropic",
      model: "claude-sonnet-4-20250514",
      customModel: "",
      apiKey: "sk-ant-123",
      rememberInSession: true,
    });
    clearSessionAiConfig();
    expect(readSessionAiConfig()).toBeNull();

    // Non-object JSON in sessionStorage must be ignored safely.
    session.setItem("certified-look-ai-session", "[]");
    expect(readSessionAiConfig()).toBeNull();
  });
});
