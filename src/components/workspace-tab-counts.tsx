"use client";

// Lightweight optimistic delta overlay for Workspace tabbed layouts
// (Followers, Endorsements, Badges). Row actions (unfollow, revoke, hide/show,
// award) adjust a tab's count immediately on click, revert on error, and hand
// back to the server-rendered count as soon as router.refresh() lands.

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type ProfileTab, ProfileTabs } from "@/components/route-tabs";
import { formatCount } from "@/lib/format";

type CountDelta = { main?: number; hidden?: number };

type DeltaEntry = {
  id: number;
  label: string;
  main: number;
  hidden: number;
  settled: boolean;
};

type TabCountsContextValue = {
  entries: readonly DeltaEntry[];
  push: (label: string, delta: CountDelta) => number;
  settle: (id: number) => void;
  cancel: (id: number) => void;
  clearSettled: () => void;
};

const NOOP_CONTEXT: TabCountsContextValue = {
  entries: [],
  push: () => 0,
  settle: () => {},
  cancel: () => {},
  clearSettled: () => {},
};

const TabCountsContext = createContext<TabCountsContextValue>(NOOP_CONTEXT);

export function WorkspaceTabCountsProvider({ children }: { children: ReactNode }) {
  const nextId = useRef(1);
  const [entries, setEntries] = useState<DeltaEntry[]>([]);

  const push = useCallback((label: string, delta: CountDelta) => {
    const id = nextId.current++;
    setEntries((prev) => [
      ...prev,
      { id, label, main: delta.main ?? 0, hidden: delta.hidden ?? 0, settled: false },
    ]);
    return id;
  }, []);

  const settle = useCallback((id: number) => {
    if (!id) return;
    setEntries((prev) =>
      prev.map((entry) => (entry.id === id ? { ...entry, settled: true } : entry)),
    );
  }, []);

  const cancel = useCallback((id: number) => {
    if (!id) return;
    setEntries((prev) => prev.filter((entry) => entry.id !== id));
  }, []);

  const clearSettled = useCallback(() => {
    setEntries((prev) => (prev.some((e) => e.settled) ? prev.filter((e) => !e.settled) : prev));
  }, []);

  const value = useMemo(
    () => ({ entries, push, settle, cancel, clearSettled }),
    [entries, push, settle, cancel, clearSettled],
  );

  return <TabCountsContext value={value}>{children}</TabCountsContext>;
}

/** Adjust a workspace tab's displayed count optimistically (no-op outside WorkspaceTabbedLayout). */
export function useWorkspaceTabCounts() {
  const { push, settle, cancel } = useContext(TabCountsContext);
  return { push, settle, cancel };
}

function parseFormattedNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  const n = Number.parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : 0;
}

function applyCountDelta(
  serverCount: string | undefined,
  mainDelta: number,
  hiddenDelta: number,
): string | undefined {
  if (mainDelta === 0 && hiddenDelta === 0) return serverCount;

  let main = 0;
  let hidden = 0;
  let plus = false;

  if (serverCount) {
    const hiddenMatch = /^([\d,]+)\s*·\s*([\d,]+)\s+hidden$/i.exec(serverCount.trim());
    if (hiddenMatch) {
      main = parseFormattedNumber(hiddenMatch[1]);
      hidden = parseFormattedNumber(hiddenMatch[2]);
    } else {
      const simpleMatch = /^([\d,]+)(\+)?$/.exec(serverCount.trim());
      if (!simpleMatch) return serverCount;
      main = parseFormattedNumber(simpleMatch[1]);
      plus = Boolean(simpleMatch[2]);
    }
  }

  if (plus) return serverCount;

  const nextMain = Math.max(0, main + mainDelta);
  const nextHidden = Math.max(0, hidden + hiddenDelta);
  if (nextMain + nextHidden === 0) return undefined;
  if (nextHidden > 0) return `${formatCount(nextMain)} · ${formatCount(nextHidden)} hidden`;
  return formatCount(nextMain);
}

/** Segmented workspace sub-tabs that reflect optimistic count deltas on top of server counts. */
export function WorkspaceProfileTabs({ label, tabs }: { label: string; tabs: ProfileTab[] }) {
  const { entries, clearSettled } = useContext(TabCountsContext);
  const serverSignature = tabs.map((t) => `${t.label}:${t.count ?? ""}`).join("|");
  const prevSignature = useRef(serverSignature);

  useEffect(() => {
    if (prevSignature.current !== serverSignature) {
      prevSignature.current = serverSignature;
      clearSettled();
    }
  }, [serverSignature, clearSettled]);

  // Fallback cleanup if router.refresh() resolves to an unchanged signature (e.g. capped "100+").
  const hasSettled = entries.some((e) => e.settled);
  useEffect(() => {
    if (!hasSettled) return;
    const timer = setTimeout(clearSettled, 2_000);
    return () => clearTimeout(timer);
  }, [hasSettled, clearSettled]);

  const adjustedTabs = useMemo(() => {
    if (entries.length === 0) return tabs;
    return tabs.map((tab) => {
      let mainDelta = 0;
      let hiddenDelta = 0;
      for (const entry of entries) {
        if (entry.label === tab.label) {
          mainDelta += entry.main;
          hiddenDelta += entry.hidden;
        }
      }
      if (mainDelta === 0 && hiddenDelta === 0) return tab;
      return {
        ...tab,
        count: applyCountDelta(tab.count, mainDelta, hiddenDelta),
      };
    });
  }, [tabs, entries]);

  return <ProfileTabs label={label} variant="segmented" tabs={adjustedTabs} />;
}
