"use client";

// The graph's details panel for a selected account or connection.

import { Avatar, Badge, Button, Eyebrow, Heading, Text } from "@hypercerts-org/ui-react";
import { ArrowRight, ArrowUpRight, Evaluation, Focus, X } from "@hypercerts-org/ui-react/icons";
import { toAvatarProps } from "@/components/accounts/actor";
import { getBadgeHrefFromUri, getHopLabel, KIND_META } from "@/components/network/graph-meta";
import { getActorHref } from "@/lib/navigation/routes";
import type { GraphEdge, GraphFocusDirection, GraphNode } from "@/lib/network/graph-model";
import type { Did } from "@/lib/records/identifiers";

export interface SelectedNodeDetails {
  node: GraphNode;
  metric:
    | {
        outDegree: number;
        inDegree: number;
        mutualCount: number;
        trusted: boolean;
      }
    | undefined;
  fullMetric:
    | {
        outDegree: number;
        inDegree: number;
      }
    | undefined;
  outgoing: readonly GraphEdge[];
  incoming: readonly GraphEdge[];
  mutualDids: ReadonlySet<Did>;
}

function NeighborListGroup({
  label,
  edges,
  direction,
  headingTag = "h3",
  mutualDids,
  nodeByDid,
  onFocusNode,
}: {
  label: string;
  edges: readonly GraphEdge[];
  direction: "outgoing" | "incoming";
  headingTag?: "h3" | "h4";
  mutualDids: ReadonlySet<Did>;
  nodeByDid: ReadonlyMap<string, GraphNode>;
  onFocusNode: (did: Did) => void;
}) {
  if (edges.length === 0) return null;
  const GroupHeading = headingTag;
  return (
    <div className="network-neighbor-group">
      <GroupHeading className="network-heading-eyebrow">
        <Eyebrow as="span">
          {label} ({edges.length})
        </Eyebrow>
      </GroupHeading>
      <ul className="network-neighbor-list">
        {edges.map((edge) => {
          const peer = nodeByDid.get(direction === "outgoing" ? edge.subjectDid : edge.issuerDid);
          if (!peer) return null;
          const suffix =
            direction === "outgoing"
              ? mutualDids.has(peer.did)
                ? " · Mutual"
                : ""
              : edge.dateLabel
                ? ` · ${edge.dateLabel}`
                : "";
          return (
            <li key={edge.uri}>
              <button
                type="button"
                className="network-neighbor-row"
                onClick={() => onFocusNode(peer.did)}
              >
                <Avatar {...toAvatarProps(peer)} size="sm" />
                <span className="network-neighbor-copy">
                  <span className="network-neighbor-name">{peer.displayName}</span>
                  <span className="network-neighbor-meta">
                    {edge.badgeTitle ?? KIND_META[edge.kind].singular}
                    {suffix}
                  </span>
                </span>
                <ArrowRight size={13} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Shared account & connection inspector body. Desktop wraps it inside a panel
 * `<Card>` with its own close button (`inSheet={false}`); mobile fullscreen
 * renders it directly inside a floating sheet (`inSheet={true}`) with `level={3}`
 * headings and no nested scroll container.
 */
export function GraphSelectionInspector({
  selectedDetails,
  activeEdge,
  focusRootDid,
  focusDirection,
  hopByDid,
  nodeByDid,
  inSheet = false,
  onCloseNode,
  onCloseEdge,
  onFocusAccount,
  onFocusNode,
}: {
  selectedDetails: SelectedNodeDetails | null;
  activeEdge: GraphEdge | null;
  focusRootDid: Did | null;
  focusDirection: GraphFocusDirection;
  hopByDid: ReadonlyMap<Did, number> | null;
  nodeByDid: ReadonlyMap<string, GraphNode>;
  inSheet?: boolean;
  onCloseNode: () => void;
  onCloseEdge: () => void;
  onFocusAccount: (did: Did) => void;
  onFocusNode: (did: Did) => void;
}) {
  const headingLevel = inSheet ? 3 : 2;

  if (selectedDetails) {
    const body = (
      <>
        <NeighborListGroup
          label="Given"
          edges={selectedDetails.outgoing}
          direction="outgoing"
          headingTag={inSheet ? "h4" : "h3"}
          mutualDids={selectedDetails.mutualDids}
          nodeByDid={nodeByDid}
          onFocusNode={onFocusNode}
        />
        <NeighborListGroup
          label="Received"
          edges={selectedDetails.incoming}
          direction="incoming"
          headingTag={inSheet ? "h4" : "h3"}
          mutualDids={selectedDetails.mutualDids}
          nodeByDid={nodeByDid}
          onFocusNode={onFocusNode}
        />

        {selectedDetails.outgoing.length === 0 && selectedDetails.incoming.length === 0 && (
          <Text size="body-sm" tone="muted">
            No {focusDirection === "both" ? "" : `${focusDirection} `}connections in this view.
          </Text>
        )}
      </>
    );

    const content = (
      <>
        <div className="network-inspector-head">
          <div className="network-inspector-identity">
            <Avatar {...toAvatarProps(selectedDetails.node)} size="md" />
            <div className="network-inspector-title-wrap">
              <Heading level={headingLevel} size="heading" className="network-inspector-name">
                {selectedDetails.node.displayName}
              </Heading>
              {selectedDetails.node.handle && (
                <Text size="body-sm" tone="muted">
                  @{selectedDetails.node.handle}
                </Text>
              )}
              <div className="network-inspector-badges">
                {hopByDid?.has(selectedDetails.node.did) && (
                  <Badge variant="neutral">
                    {getHopLabel(hopByDid.get(selectedDetails.node.did) ?? 0)}
                  </Badge>
                )}
                {selectedDetails.metric?.trusted && (
                  <Badge variant="success" icon={<Evaluation size={12} aria-hidden />}>
                    Trusted evaluator
                  </Badge>
                )}
              </div>
            </div>
          </div>
          {!inSheet && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              tooltip=""
              className="network-icon-close"
              aria-label="Close inspector"
              onClick={onCloseNode}
            >
              <X size={15} aria-hidden />
            </Button>
          )}
        </div>

        <dl className="network-inspector-metrics">
          <div>
            <dt>Given</dt>
            <dd>
              {selectedDetails.metric?.outDegree ?? 0}
              {selectedDetails.fullMetric &&
                selectedDetails.fullMetric.outDegree > (selectedDetails.metric?.outDegree ?? 0) && (
                  <span className="network-metric-total">
                    /{selectedDetails.fullMetric.outDegree}
                  </span>
                )}
            </dd>
          </div>
          <div>
            <dt>Received</dt>
            <dd>
              {selectedDetails.metric?.inDegree ?? 0}
              {selectedDetails.fullMetric &&
                selectedDetails.fullMetric.inDegree > (selectedDetails.metric?.inDegree ?? 0) && (
                  <span className="network-metric-total">
                    /{selectedDetails.fullMetric.inDegree}
                  </span>
                )}
            </dd>
          </div>
          <div>
            <dt>Mutual</dt>
            <dd>{selectedDetails.metric?.mutualCount ?? 0}</dd>
          </div>
        </dl>

        <div className="network-inspector-actions">
          {focusRootDid !== selectedDetails.node.did && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => onFocusAccount(selectedDetails.node.did)}
            >
              <Focus size={14} aria-hidden />
              {focusRootDid ? "Center graph here" : "Focus connections"}
            </Button>
          )}
          <Button variant="secondary" size="sm" href={getActorHref(selectedDetails.node)}>
            View profile
            <ArrowUpRight size={14} aria-hidden />
          </Button>
        </div>

        {inSheet ? (
          <div className="network-sheet-inspector-list">{body}</div>
        ) : (
          <div className="network-inspector-scroll">{body}</div>
        )}
      </>
    );

    return inSheet ? <div className="network-sheet-inspector">{content}</div> : content;
  }

  if (!activeEdge) return null;

  const issuer = nodeByDid.get(activeEdge.issuerDid);
  const subject = nodeByDid.get(activeEdge.subjectDid);
  const href = activeEdge.badgeUri ? getBadgeHrefFromUri(activeEdge.badgeUri) : null;

  const edgeContent = (
    <>
      <div className="network-inspector-head">
        <div>
          <Eyebrow as="p">{KIND_META[activeEdge.kind].label}</Eyebrow>
          <Heading level={headingLevel} size="heading">
            {activeEdge.badgeTitle ?? KIND_META[activeEdge.kind].singular}
          </Heading>
        </div>
        {!inSheet && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            tooltip=""
            className="network-icon-close"
            aria-label="Close connection details"
            onClick={onCloseEdge}
          >
            <X size={15} aria-hidden />
          </Button>
        )}
      </div>
      <div className="network-edge-parties">
        {issuer && (
          <button
            type="button"
            className="network-neighbor-row"
            onClick={() => onFocusNode(issuer.did)}
          >
            <Avatar {...toAvatarProps(issuer)} size="sm" />
            <span className="network-neighbor-copy">
              <span className="network-neighbor-meta">From</span>
              <span className="network-neighbor-name">{issuer.displayName}</span>
            </span>
          </button>
        )}
        {subject && (
          <button
            type="button"
            className="network-neighbor-row"
            onClick={() => onFocusNode(subject.did)}
          >
            <Avatar {...toAvatarProps(subject)} size="sm" />
            <span className="network-neighbor-copy">
              <span className="network-neighbor-meta">To</span>
              <span className="network-neighbor-name">{subject.displayName}</span>
            </span>
          </button>
        )}
      </div>
      {activeEdge.note && (
        <Text size="body-sm" className="network-edge-note">
          &ldquo;{activeEdge.note}&rdquo;
        </Text>
      )}
      {activeEdge.dateLabel && (
        <Text size="body-sm" tone="muted">
          Issued {activeEdge.dateLabel}
        </Text>
      )}
      {href && (
        <div className="network-inspector-actions">
          <Button variant="secondary" size="sm" href={href}>
            Open badge
            <ArrowUpRight size={14} aria-hidden />
          </Button>
        </div>
      )}
    </>
  );

  return inSheet ? <div className="network-sheet-inspector">{edgeContent}</div> : edgeContent;
}
