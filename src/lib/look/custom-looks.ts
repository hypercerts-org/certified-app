"use client";

// Browser-local storage for user-created custom looks (`localStorage`, JSON
// only, re-validated on every read) and opt-in session-scoped AI provider
// settings (`sessionStorage` only — API keys are NEVER written to
// `localStorage`).

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { type AiProviderId, getProviderConfig, isAiProviderId } from "./ai-providers";
import { resolveLookTokens } from "./resolve-tokens";
import {
  CUSTOM_LOOKS_STORAGE_KEY,
  type CustomLookId,
  isCustomLookId,
  isRecord,
  type LookSpec,
  MAX_CUSTOM_LOOKS,
  normalizeLookSpec,
  type ResolvedLookTokens,
} from "./spec";

export type StoredCustomLook = {
  readonly id: CustomLookId;
  readonly spec: LookSpec;
  readonly tokens: ResolvedLookTokens;
  readonly createdAt: number;
};

type SaveCustomLookResult =
  | { ok: true; look: StoredCustomLook }
  | { ok: false; reason: "limit" | "invalid" | "storage" };

const AI_SESSION_STORAGE_KEY = "certified-look-ai-session";

type SessionAiConfig = {
  provider: AiProviderId;
  model: string;
  customModel: string;
  apiKey: string;
  rememberInSession: boolean;
};

const EMPTY_LOOKS: readonly StoredCustomLook[] = [];
const customLookListeners = new Set<() => void>();
const aiConfigListeners = new Set<() => void>();

const DEFAULT_AI_CONFIG: SessionAiConfig = {
  provider: "anthropic",
  model: getProviderConfig("anthropic").models[0].id,
  customModel: "",
  apiKey: "",
  rememberInSession: false,
};

let inMemoryAiConfig: SessionAiConfig = DEFAULT_AI_CONFIG;
let hydratedAiConfig = false;

let cachedRaw: string | null | undefined;
let cachedSnapshot: readonly StoredCustomLook[] = EMPTY_LOOKS;

function notifyCustomLookListeners() {
  for (const listener of customLookListeners) listener();
}

function notifyAiConfigListeners() {
  for (const listener of aiConfigListeners) listener();
}

function parseStoredEntry(raw: unknown): StoredCustomLook | null {
  if (!isRecord(raw)) return null;
  const id = Object.hasOwn(raw, "id") ? raw.id : undefined;
  if (!isCustomLookId(id)) return null;
  const spec = normalizeLookSpec(Object.hasOwn(raw, "spec") ? raw.spec : undefined);
  if (!spec) return null;
  const rawCreated = Object.hasOwn(raw, "createdAt") ? raw.createdAt : undefined;
  const createdAt =
    typeof rawCreated === "number" && Number.isFinite(rawCreated) && rawCreated > 0
      ? Math.floor(rawCreated)
      : Date.now();
  // Always re-resolve tokens from the normalized spec so tampered localStorage
  // payloads cannot smuggle arbitrary CSS values or broken contrast.
  const tokens = resolveLookTokens(spec);
  return { id, spec, tokens, createdAt };
}

function readRawFromStorage(): string | null | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage.getItem(CUSTOM_LOOKS_STORAGE_KEY);
  } catch {
    return undefined;
  }
}

/** Read and validate all saved custom looks from `localStorage`. */
export function readCustomLooks(): readonly StoredCustomLook[] {
  const raw = readRawFromStorage();
  if (raw === undefined) return cachedSnapshot;
  if (raw === cachedRaw) return cachedSnapshot;

  cachedRaw = raw;
  if (!raw) {
    cachedSnapshot = EMPTY_LOOKS;
    return cachedSnapshot;
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedSnapshot = EMPTY_LOOKS;
      return cachedSnapshot;
    }
    const seen = new Set<string>();
    const valid: StoredCustomLook[] = [];
    for (const item of parsed) {
      if (valid.length >= MAX_CUSTOM_LOOKS) break;
      const entry = parseStoredEntry(item);
      if (entry && !seen.has(entry.id)) {
        seen.add(entry.id);
        valid.push(entry);
      }
    }
    cachedSnapshot = valid;
    return cachedSnapshot;
  } catch {
    cachedSnapshot = EMPTY_LOOKS;
    return cachedSnapshot;
  }
}

export function findCustomLook(id: string): StoredCustomLook | null {
  if (!isCustomLookId(id)) return null;
  return readCustomLooks().find((entry) => entry.id === id) ?? null;
}

function writeCustomLooks(entries: readonly StoredCustomLook[]): boolean {
  const serialized = JSON.stringify(entries);
  try {
    window.localStorage.setItem(CUSTOM_LOOKS_STORAGE_KEY, serialized);
  } catch {
    return false;
  }
  cachedRaw = serialized;
  cachedSnapshot = entries;
  notifyCustomLookListeners();
  return true;
}

function generateCustomLookId(existing: ReadonlySet<string>): CustomLookId {
  for (let attempt = 0; attempt < 8; attempt++) {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const id: CustomLookId = `custom-${hex}`;
    if (!existing.has(id)) return id;
  }
  return `custom-${(Date.now() >>> 0).toString(16).padStart(8, "0")}`;
}

/** Save a new custom look or update an existing one in place (for refinement). */
export function saveCustomLook(rawSpec: LookSpec, existingId?: CustomLookId): SaveCustomLookResult {
  const spec = normalizeLookSpec(rawSpec);
  if (!spec) return { ok: false, reason: "invalid" };

  const current = readCustomLooks();
  const tokens = resolveLookTokens(spec);

  if (existingId) {
    const index = current.findIndex((item) => item.id === existingId);
    if (index !== -1) {
      const updated: StoredCustomLook = {
        id: existingId,
        spec,
        tokens,
        createdAt: current[index].createdAt,
      };
      const next = [...current];
      next[index] = updated;
      return writeCustomLooks(next)
        ? { ok: true, look: updated }
        : { ok: false, reason: "storage" };
    }
  }

  if (current.length >= MAX_CUSTOM_LOOKS) {
    return { ok: false, reason: "limit" };
  }

  const id = generateCustomLookId(new Set(current.map((item) => item.id)));
  const created: StoredCustomLook = { id, spec, tokens, createdAt: Date.now() };
  const next = [created, ...current];
  return writeCustomLooks(next) ? { ok: true, look: created } : { ok: false, reason: "storage" };
}

/** Delete a custom look by ID, returning the removed entry for Undo support. */
export function deleteCustomLook(id: CustomLookId): StoredCustomLook | null {
  const current = readCustomLooks();
  const removed = current.find((item) => item.id === id) ?? null;
  if (!removed) return null;
  const next = current.filter((item) => item.id !== id);
  writeCustomLooks(next);
  return removed;
}

/** Restore a previously deleted custom look (used by the Delete Undo toast). */
export function restoreCustomLook(entry: StoredCustomLook): boolean {
  const current = readCustomLooks();
  if (current.some((item) => item.id === entry.id)) return true;
  if (current.length >= MAX_CUSTOM_LOOKS) return false;
  const normalized = parseStoredEntry(entry);
  if (!normalized) return false;
  return writeCustomLooks([normalized, ...current]);
}

/** Sync custom look list after a cross-tab `storage` event. */
export function syncCustomLooksFromStorage() {
  cachedRaw = undefined;
  readCustomLooks();
  notifyCustomLookListeners();
}

function subscribeCustomLooks(listener: () => void) {
  customLookListeners.add(listener);
  return () => {
    customLookListeners.delete(listener);
  };
}

/** Reactive list of saved custom looks synced across tabs. */
export function useCustomLooks(): readonly StoredCustomLook[] {
  return useSyncExternalStore(subscribeCustomLooks, readCustomLooks, () => EMPTY_LOOKS);
}

/** Read opt-in session-only AI provider settings from `sessionStorage` (never `localStorage`). */
export function readSessionAiConfig(): SessionAiConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(AI_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const provider = isAiProviderId(parsed.provider) ? parsed.provider : "anthropic";
    const config = getProviderConfig(provider);
    const model =
      typeof parsed.model === "string" && parsed.model ? parsed.model : config.models[0].id;
    const customModel = typeof parsed.customModel === "string" ? parsed.customModel : "";
    const apiKey = typeof parsed.apiKey === "string" ? parsed.apiKey : "";
    return {
      provider,
      model,
      customModel,
      apiKey,
      rememberInSession: true,
    };
  } catch {
    return null;
  }
}

/** Persist AI key & model choice in `sessionStorage` only when explicitly opted in. */
export function writeSessionAiConfig(config: SessionAiConfig) {
  if (typeof window === "undefined") return;
  try {
    if (!config.rememberInSession || !config.apiKey.trim()) {
      window.sessionStorage.removeItem(AI_SESSION_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      AI_SESSION_STORAGE_KEY,
      JSON.stringify({
        provider: config.provider,
        model: config.model,
        customModel: config.customModel,
        apiKey: config.apiKey,
      }),
    );
  } catch {
    // Session storage blocked; keep in memory only.
  }
}

/** Wipe any in-memory or session-stored BYO AI API key (called on manual Clear or Sign out). */
export function clearSessionAiConfig() {
  inMemoryAiConfig = { ...inMemoryAiConfig, apiKey: "", rememberInSession: false };
  hydratedAiConfig = true;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(AI_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }
  notifyAiConfigListeners();
}

function getAiConfigSnapshot(): SessionAiConfig {
  if (typeof window === "undefined") return DEFAULT_AI_CONFIG;
  if (!hydratedAiConfig) {
    hydratedAiConfig = true;
    const stored = readSessionAiConfig();
    if (stored) inMemoryAiConfig = stored;
  }
  return inMemoryAiConfig;
}

function subscribeAiConfig(listener: () => void) {
  aiConfigListeners.add(listener);
  return () => {
    aiConfigListeners.delete(listener);
  };
}

/** Update shared in-memory AI provider/model/key (and sync to `sessionStorage` only if opted in). */
function updateSessionAiConfig(next: SessionAiConfig) {
  inMemoryAiConfig = next;
  hydratedAiConfig = true;
  writeSessionAiConfig(next);
  notifyAiConfigListeners();
}

/** Shared BYO AI settings across Create and inline Refine controls. */
export function useSessionAiConfig(): [SessionAiConfig, (next: SessionAiConfig) => void] {
  const config = useSyncExternalStore(
    subscribeAiConfig,
    getAiConfigSnapshot,
    () => DEFAULT_AI_CONFIG,
  );
  return [config, updateSessionAiConfig];
}

/** Manages a latest-wins `AbortController` that aborts automatically on unmount. */
export function useLatestAbort(): () => AbortController {
  const ref = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      ref.current?.abort();
    };
  }, []);
  return useCallback(() => {
    ref.current?.abort();
    const next = new AbortController();
    ref.current = next;
    return next;
  }, []);
}
