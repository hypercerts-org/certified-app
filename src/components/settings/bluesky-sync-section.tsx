"use client";

// Settings: compares follows on Certified and Bluesky, and copies them across.

import {
  Avatar,
  Banner,
  Button,
  Checkbox,
  SearchInput,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  compareSocialGraph,
  exportCertifiedFollowsToBluesky,
  importBlueskyFollows,
  revalidateBlueskySync,
} from "@/actions/settings/bluesky-sync";
import type { SocialGraphComparison } from "@/actions/settings/types";
import { ActorName, toAvatarProps } from "@/components/accounts/actor";
import { Users, X } from "@/components/icons";
import { StatRow } from "@/components/ui/stat-row";
import { getActorName, getPluralForm } from "@/lib/format";
import type { ActorCard } from "@/server/hypercerts/views";
import { SettingsAction, SettingsRow } from "./settings-frame";

// Send one follow per call so counts and progress tick live one-by-one and Stop
// halts immediately after the in-flight follow.
const CHUNK_SIZE = 1;

type Direction = "import" | "export";
type SyncResult = { imported: number; failed: number; unknown: number; total: number };

/**
 * Compares an account's Certified follows against its Bluesky follows and
 * lets the user selectively import (Bluesky → Certified) or, for personal
 * accounts, export (Certified → Bluesky).
 */
export function BlueskySyncSection({
  repoDid,
  allowExport,
  description = "Your follows on Certified and on Bluesky are kept apart. You can sync them here.",
}: {
  repoDid: string;
  allowExport: boolean;
  description?: string;
}) {
  const [data, setData] = useState<SocialGraphComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [direction, setDirection] = useState<Direction | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncedInRun, setSyncedInRun] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<SyncResult | null>(null);
  const cancelRef = useRef(false);
  const refreshedRef = useRef(false);
  const loadSeqRef = useRef(0);
  const repoSeqRef = useRef(0);

  const load = useCallback(async (): Promise<boolean> => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await compareSocialGraph(repoDid).catch(() => ({
        ok: false as const,
        message: "Couldn't compare follows right now. Try again.",
      }));
      if (seq !== loadSeqRef.current) return false;
      if (!res.ok) {
        setError(res.message);
        return false;
      }
      setData(res);
      setSyncedInRun(0);
      return true;
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [repoDid]);

  useEffect(() => {
    cancelRef.current = false;
    refreshedRef.current = false;
    setData(null);
    setDirection(null);
    setSelected(new Set());
    setQuery("");
    setSyncing(false);
    setSyncedInRun(0);
    setProgress({ done: 0, total: 0 });
    setResult(null);
    void load();
    return () => {
      loadSeqRef.current += 1;
      repoSeqRef.current += 1;
      cancelRef.current = true;
    };
  }, [load]);

  const filtered: ActorCard[] = useMemo(() => {
    const candidates =
      !data || !direction ? [] : direction === "import" ? data.onlyBluesky : data.onlyCertified;
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((actor) => {
      const name = getActorName(actor).toLowerCase();
      const handle = actor.handle?.toLowerCase() ?? "";
      return name.includes(q) || handle.includes(q) || actor.did.toLowerCase().includes(q);
    });
  }, [data, direction, query]);

  const openPanel = (dir: Direction) => {
    if (!data || syncing) return;
    if (direction === dir && result === null) {
      setDirection(null);
      return;
    }
    const list = dir === "import" ? data.onlyBluesky : data.onlyCertified;
    setDirection(dir);
    setSelected(new Set(list.map((a) => a.did)));
    setQuery("");
    setResult(null);
    setSyncedInRun(0);
    setProgress({ done: 0, total: 0 });
    cancelRef.current = false;
    refreshedRef.current = false;
  };

  const closePanel = () => {
    if (syncing) {
      cancelRef.current = true;
      return;
    }
    const needsReload = result !== null && !refreshedRef.current;
    setDirection(null);
    setResult(null);
    setSyncedInRun(0);
    if (needsReload) void load();
  };

  const toggleDid = (did: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(did)) next.delete(did);
      else next.add(did);
      return next;
    });
  };

  const runSync = async () => {
    if (!direction || selected.size === 0 || syncing) return;
    const repoSeq = repoSeqRef.current;
    const dids = [...selected];
    setSyncing(true);
    setSyncedInRun(0);
    cancelRef.current = false;
    refreshedRef.current = false;
    setProgress({ done: 0, total: dids.length });
    let imported = 0;
    let failed = 0;
    let unknown = 0;
    const importedDids: string[] = [];
    try {
      for (let i = 0; i < dids.length; i += CHUNK_SIZE) {
        if (cancelRef.current || repoSeq !== repoSeqRef.current) break;
        const batch = dids.slice(i, i + CHUNK_SIZE);
        const res = await (direction === "import"
          ? importBlueskyFollows(repoDid, batch, { skipRevalidate: true })
          : exportCertifiedFollowsToBluesky(batch)
        ).catch(() => ({
          ok: false as const,
          unknown: true as const,
          message: "We couldn't confirm whether this follow synced. Reload to check.",
        }));
        const here = repoSeq === repoSeqRef.current;
        if (!res.ok) {
          if ("unknown" in res && res.unknown) unknown += batch.length;
          else failed += batch.length;
          if (here) toast.error(res.message);
          break;
        }
        imported += res.imported;
        failed += res.failed;
        unknown += res.unknown ?? 0;
        if (res.imported > 0) {
          importedDids.push(
            ...batch.filter((did) => !res.errors.some((e) => e.subjectDid === did)),
          );
          if (here) setSyncedInRun((prev) => prev + res.imported);
        }
        if (here)
          setProgress({ done: Math.min(i + batch.length, dids.length), total: dids.length });
      }
      // Also after leaving the page: these follows are written.
      if (direction === "import" && importedDids.length > 0) {
        await revalidateBlueskySync(repoDid, importedDids).catch(() => {});
      }
      if (repoSeq !== repoSeqRef.current) return;
      setResult({ imported, failed, unknown, total: dids.length });
      if (imported > 0) {
        toast(
          direction === "import"
            ? `Imported ${imported} ${getPluralForm(imported, "follow", "follows")} into Certified`
            : `Added ${imported} ${getPluralForm(imported, "follow", "follows")} on Bluesky`,
        );
        void load().then((ok) => {
          if (ok && repoSeq === repoSeqRef.current) refreshedRef.current = true;
        });
      }
    } finally {
      if (repoSeq === repoSeqRef.current) setSyncing(false);
    }
  };

  if (loading && !data) {
    return (
      <SettingsRow id="social-graph" label="Sync Bluesky follows" description={description}>
        <div className="settings-sync-skeleton" aria-hidden>
          <div className="settings-sync-skeleton-stats">
            <Skeleton variant="box" className="settings-sync-skeleton-stat" />
            <Skeleton variant="box" className="settings-sync-skeleton-stat" />
            <Skeleton variant="box" className="settings-sync-skeleton-stat" />
          </div>
          <div className="settings-sync-actions">
            <Skeleton variant="box" className="skeleton-button" />
            {allowExport && <Skeleton variant="box" className="skeleton-button" />}
          </div>
        </div>
      </SettingsRow>
    );
  }

  const retryAction = <SettingsAction onClick={() => void load()}>Try again</SettingsAction>;

  if (error && !data) {
    return (
      <SettingsRow
        id="social-graph"
        label="Sync Bluesky follows"
        description={description}
        actions={retryAction}
      >
        <Banner tone="danger">{error}</Banner>
      </SettingsRow>
    );
  }

  if (!data) return null;

  const truncatedImport = data.certifiedTruncated || data.blueskyTruncated;
  const truncatedExport = data.blueskyTruncated;
  const liveBoth = data.inBothCount + syncedInRun;
  const liveOnlyCertified = Math.max(
    0,
    data.onlyCertified.length - (direction === "export" ? syncedInRun : 0),
  );
  const liveOnlyBluesky = Math.max(
    0,
    data.onlyBluesky.length - (direction === "import" ? syncedInRun : 0),
  );
  const inSync = liveOnlyBluesky === 0 && (!allowExport || liveOnlyCertified === 0);

  return (
    <SettingsRow
      id="social-graph"
      label="Sync Bluesky follows"
      description={description}
      actions={error ? retryAction : null}
    >
      {error && (
        <Banner tone="danger" role="alert">
          {error}
        </Banner>
      )}
      <StatRow
        label="Follow counts"
        stats={[
          { label: "Followed on both", value: liveBoth },
          { label: "Only on Certified", value: liveOnlyCertified },
          { label: "Only on Bluesky", value: liveOnlyBluesky },
        ]}
      />
      {truncatedImport && (
        <Banner tone="warning">
          One of your follow lists has more than 10,000 accounts, so automatic comparison is paused
          to avoid creating duplicate follows.
        </Banner>
      )}
      {inSync && !truncatedImport && (
        <Text size="body-sm" tone="muted">
          Your Certified and Bluesky follow lists are in sync.
        </Text>
      )}
      <div className="settings-sync-actions">
        <Button
          variant="secondary"
          size="sm"
          pressed={direction === "import"}
          disabled={syncing || truncatedImport || data.onlyBluesky.length === 0}
          onClick={() => openPanel("import")}
        >
          Import from Bluesky
        </Button>
        {allowExport && (
          <Button
            variant="secondary"
            size="sm"
            pressed={direction === "export"}
            disabled={syncing || truncatedExport || data.onlyCertified.length === 0}
            onClick={() => openPanel("export")}
          >
            Sync to Bluesky
          </Button>
        )}
      </div>

      {direction !== null && (
        <div className="settings-inline-panel">
          <div className="settings-inline-panel-head">
            <div className="settings-inline-panel-copy">
              <Text as="p" size="body" tone="ink" className="settings-inline-panel-title">
                {direction === "import" ? "Import follows from Bluesky" : "Sync follows to Bluesky"}
              </Text>
              {!result && (
                <Text as="p" size="body-sm" tone="muted">
                  {direction === "import"
                    ? "Choose which accounts you follow on Bluesky to also follow on Certified."
                    : "Choose which accounts you follow on Certified to also follow on Bluesky."}
                </Text>
              )}
            </div>
            {!syncing && (
              <Button variant="ghost" size="icon" aria-label="Close preview" onClick={closePanel}>
                <X size={16} aria-hidden />
              </Button>
            )}
          </div>

          {result ? (
            <div className="stack">
              <div className="settings-sync-result">
                <Users size={20} aria-hidden />
                <Text tone="ink">
                  {direction === "import" ? "Imported" : "Added"}{" "}
                  <strong>
                    {result.imported} of {result.total}
                  </strong>{" "}
                  {getPluralForm(result.imported, "follow", "follows")}.
                  {result.failed > 0 ? ` ${result.failed} failed.` : ""}
                  {result.unknown > 0
                    ? ` ${result.unknown} couldn't be confirmed — reload to check.`
                    : ""}
                </Text>
              </div>
              <div className="settings-form-actions">
                <Button variant="primary" size="sm" onClick={closePanel}>
                  Done
                </Button>
              </div>
            </div>
          ) : (
            <div className="stack">
              <div className="settings-sync-toolbar">
                <SearchInput
                  label="Filter accounts"
                  placeholder="Filter by name or username"
                  value={query}
                  onChange={setQuery}
                  disabled={syncing}
                />
                <div className="settings-inline-actions">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={syncing}
                    onClick={() => setSelected(new Set(filtered.map((a) => a.did)))}
                  >
                    Select all
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={syncing}
                    onClick={() => setSelected(new Set())}
                  >
                    Clear
                  </Button>
                </div>
              </div>
              <ul className="divided settings-sync-list">
                {filtered.map((actor) => (
                  <li key={actor.did} className="settings-sync-row">
                    <Checkbox
                      checked={selected.has(actor.did)}
                      onChange={() => toggleDid(actor.did)}
                      disabled={syncing}
                      label={
                        <span className="settings-sync-actor">
                          <Avatar {...toAvatarProps(actor)} size="sm" />
                          <span className="settings-sync-actor-text">
                            <ActorName actor={actor} />
                            {actor.handle && (
                              <Text as="span" size="body-sm" tone="muted">
                                @{actor.handle}
                              </Text>
                            )}
                          </span>
                        </span>
                      }
                    />
                  </li>
                ))}
              </ul>
              <div className="settings-form-actions">
                <Button
                  variant="primary"
                  size="sm"
                  loading={syncing}
                  disabled={selected.size === 0 || syncing}
                  onClick={() => void runSync()}
                >
                  {syncing
                    ? `${progress.done} of ${progress.total}…`
                    : direction === "import"
                      ? `Import ${selected.size}`
                      : `Sync ${selected.size}`}
                </Button>
                <Button variant="ghost" size="sm" onClick={closePanel}>
                  {syncing ? "Stop" : "Cancel"}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </SettingsRow>
  );
}
