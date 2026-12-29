// Labels, colors and options for the graph's connection types and filters.

import { useSyncExternalStore } from "react";
import { getBadgeHref } from "@/lib/navigation/routes";
import type {
  GraphBadgeKind,
  GraphEdge,
  GraphFocusDepth,
  GraphFocusDirection,
  GraphNode,
} from "@/lib/network/graph-model";
import { getDidFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";

export const DEFAULT_KINDS: readonly GraphBadgeKind[] = ["endorsement", "award"];

export const KIND_META: Record<
  GraphBadgeKind,
  { label: string; singular: string; toneClass: string; dashed?: boolean }
> = {
  endorsement: {
    label: "Endorsements",
    singular: "Endorsement",
    toneClass: "network-swatch-indigo",
  },
  award: { label: "Awards", singular: "Award", toneClass: "network-swatch-ochre" },
  recognition: { label: "Recognitions", singular: "Recognition", toneClass: "network-swatch-pine" },
  participation: {
    label: "Participation",
    singular: "Participation",
    toneClass: "network-swatch-terracotta",
    dashed: true,
  },
};

export const DEGREE_OPTIONS: readonly { value: GraphFocusDepth; label: string }[] = [
  { value: 1, label: "1st degree" },
  { value: 2, label: "2nd degree" },
  { value: 3, label: "3rd degree" },
];

export const DIRECTION_OPTIONS: readonly {
  value: GraphFocusDirection;
  label: string;
  title: string;
}[] = [
  { value: "both", label: "Both", title: "Show both given and received connections" },
  {
    value: "outgoing",
    label: "Given",
    title: "Connections issued by this account and their onward chain",
  },
  {
    value: "incoming",
    label: "Received",
    title: "Connections received by this account and who issued them",
  },
];

export function getHopLabel(hop: number): string {
  if (hop === 0) return "Focused account";
  if (hop === 1) return "1st-degree connection";
  if (hop === 2) return "2nd-degree connection";
  return "3rd-degree connection";
}

export function getDegreeLabel(depth: GraphFocusDepth): string {
  if (depth === 1) return "1st°";
  if (depth === 2) return "2nd°";
  return "3rd°";
}

export function getBadgeHrefFromUri(uri: AtUri): string | null {
  return isAtUri(uri)
    ? getBadgeHref({ ownerDid: getDidFromUri(uri), rkey: getRkeyFromUri(uri) })
    : null;
}

export function buildNodePeek(
  node: GraphNode,
  metric:
    | { outDegree: number; inDegree: number; mutualCount: number; trusted: boolean }
    | undefined,
  hop: number | undefined,
  isFocusedRoot: boolean,
) {
  return {
    node,
    outDegree: metric?.outDegree ?? 0,
    inDegree: metric?.inDegree ?? 0,
    mutualCount: metric?.mutualCount ?? 0,
    trusted: Boolean(metric?.trusted),
    hopLabel: hop !== undefined ? getHopLabel(hop) : null,
    isFocusedRoot,
  };
}

export function buildEdgePeek(
  edge: GraphEdge,
  issuer: GraphNode | undefined,
  subject: GraphNode | undefined,
  fallbackDid: (did: Did) => string,
) {
  const meta = KIND_META[edge.kind];
  return {
    kindLabel: meta.label,
    toneClass: meta.toneClass,
    dashed: meta.dashed,
    title: edge.badgeTitle ?? meta.singular,
    partiesLabel: `${issuer?.displayName ?? fallbackDid(edge.issuerDid)} → ${subject?.displayName ?? fallbackDid(edge.subjectDid)}`,
    note: edge.note ?? null,
  };
}

// Covers portrait phones (< 48rem) and short landscape touch phones (e.g. 852×393)
// so rotating a phone in fullscreen keeps the mobile HUD instead of crushing desktop split view.
const PHONE_MEDIA_QUERY = "(max-width: 47.999rem), (max-height: 31.25rem) and (pointer: coarse)";

function subscribeToPhoneMedia(onChange: () => void): () => void {
  const mql = window.matchMedia(PHONE_MEDIA_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

export function useIsPhoneViewport(): boolean {
  return useSyncExternalStore(
    subscribeToPhoneMedia,
    () => window.matchMedia(PHONE_MEDIA_QUERY).matches,
    () => false,
  );
}
