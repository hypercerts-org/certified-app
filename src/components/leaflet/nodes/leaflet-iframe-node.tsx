"use client";

// How the rich text editor shows an embedded video.

import { mergeAttributes, Node } from "@tiptap/core";
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { isAllowedEmbedHost } from "@/lib/leaflet/embed-url";
import { toSafeUrl } from "@/lib/safe-url";

/**
 * TipTap custom block node for `pub.leaflet.blocks.iframe` (YouTube / Vimeo).
 */
export const LeafletIframe = Node.create({
  name: "leafletIframe",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      url: { default: "" },
      aspectWidth: { default: 16 },
      aspectHeight: { default: 9 },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-leaflet-iframe]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-leaflet-iframe": "" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(LeafletIframeNodeView);
  },
});

function LeafletIframeNodeView({ node, selected }: NodeViewProps) {
  const { url, aspectWidth, aspectHeight } = node.attrs as {
    url: string;
    aspectWidth: number;
    aspectHeight: number;
  };
  if (!url || !isAllowedEmbedHost(url)) {
    const safe = url ? toSafeUrl(url) : null;
    return (
      <NodeViewWrapper as="div" className="leaflet-doc__embed leaflet-doc__embed--unsupported">
        {!url ? (
          <span>Embed URL not set</span>
        ) : safe ? (
          <a href={safe} target="_blank" rel="noopener noreferrer">
            {url}
          </a>
        ) : (
          <span>{url}</span>
        )}
      </NodeViewWrapper>
    );
  }
  const ratio = `${aspectWidth} / ${aspectHeight}`;
  const className = ["leaflet-doc__embed", selected && "leaflet-doc__embed--selected"]
    .filter(Boolean)
    .join(" ");

  return (
    <NodeViewWrapper as="div" className={className} style={{ aspectRatio: ratio }}>
      <iframe
        src={url}
        title="Embedded video"
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
        allowFullScreen
        referrerPolicy="origin"
      />
    </NodeViewWrapper>
  );
}
