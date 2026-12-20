"use client";

// Browser-local storage for user-created custom looks (`localStorage`, JSON
// only, re-validated on every read) and strictly in-memory BYO AI provider
// settings (API keys are NEVER written to `localStorage` or `sessionStorage`).

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { type AiProviderId, getProviderConfig } from "./ai-providers";
import { resolveLookTokens } from "./resolve-tokens";
import {
  CUSTOM_LOOKS_STORAGE_KEY,
  type CustomLookId,
  isCustomLookId,
  isRecord,
  type LookSpec,
  MAX_CUSTOM_LOOKS,
  normalizeLookSpec,
} from "./spec";
import type { ResolvedLookTokens } from "./token-guard";

export type StoredCustomLook = {
  readonly id: CustomLookId;
  readonly spec: LookSpec;
  readonly tokens: ResolvedLookTokens;
  readonly createdAt: number;
};

type SaveCustomLookResult =
  | { ok: true; look: StoredCustomLook }
  | { ok: false; reason: "limit" | "invalid" | "storage" };

type SessionAiConfig = {
  provider: AiProviderId;
  model: string;
  customModel: string;
  apiKey: string;
};

const EMPTY_LOOKS: readonly StoredCustomLook[] = [];
const customLookListeners = new Set<() => void>();
const aiConfigListeners = new Set<() => void>();

const DEFAULT_AI_CONFIG: SessionAiConfig = {
  provider: "anthropic",
  model: getProviderConfig("anthropic").models[0].id,
  customModel: "",
  apiKey: "",
};

let inMemoryAiConfig: SessionAiConfig = DEFAULT_AI_CONFIG;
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
  writeCustomLooks(current.filter((item) => item.id !== id));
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

/** Wipe any in-memory BYO AI API key (called on manual Clear or Sign out). */
export function clearSessionAiConfig() {
  inMemoryAiConfig = { ...inMemoryAiConfig, apiKey: "" };
  notifyAiConfigListeners();
}

export function getInMemoryAiConfig(): SessionAiConfig {
  return inMemoryAiConfig;
}

function subscribeAiConfig(listener: () => void) {
  aiConfigListeners.add(listener);
  return () => {
    aiConfigListeners.delete(listener);
  };
}

/** Update shared in-memory AI provider/model/key (never persisted to Web Storage). */
export function setInMemoryAiConfig(next: SessionAiConfig) {
  inMemoryAiConfig = next;
  notifyAiConfigListeners();
}

/** Shared in-memory BYO AI settings across Create and inline Refine controls. */
export function useSessionAiConfig(): [SessionAiConfig, (next: SessionAiConfig) => void] {
  const config = useSyncExternalStore(
    subscribeAiConfig,
    getInMemoryAiConfig,
    () => DEFAULT_AI_CONFIG,
  );
  return [config, setInMemoryAiConfig];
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
