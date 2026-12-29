"use client";

// How the rich text editor shows an image.

import { mergeAttributes, Node } from "@tiptap/core";
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { getBlobImageUrl } from "@/lib/images/blob-image";
import type { Did } from "@/lib/records/identifiers";

export interface LeafletImageOptions {
  /** Initial DID of the repository owning blobs referenced by image nodes. */
  did: Did | null;
}

export interface LeafletImageStorage {
  /** DID of the repository owning blobs referenced by image nodes. */
  did: Did | null;
  /** Local object URLs for freshly uploaded blobs not yet referenced by a saved record. */
  pendingBlobs: Map<string, string>;
}

/**
 * TipTap custom block node for `pub.leaflet.blocks.image`.
 */
export const LeafletImage = Node.create<LeafletImageOptions, LeafletImageStorage>({
  name: "leafletImage",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { did: null };
  },

  addStorage() {
    return { did: this.options.did, pendingBlobs: new Map() };
  },

  onDestroy() {
    for (const url of this.storage.pendingBlobs.values()) URL.revokeObjectURL(url);
    this.storage.pendingBlobs.clear();
  },

  addAttributes() {
    return {
      blobCid: { default: null },
      blobMimeType: { default: "image/jpeg" },
      blobSize: { default: 0 },
      alt: { default: "" },
      width: { default: 0 },
      height: { default: 0 },
      fullBleed: { default: false },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-leaflet-image]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-leaflet-image": "" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(LeafletImageNodeView);
  },
});

function LeafletImageNodeView({ node, editor, selected }: NodeViewProps) {
  const { blobCid, alt, width, height, fullBleed } = node.attrs as {
    blobCid: string | null;
    alt: string;
    width: number;
    height: number;
    fullBleed: boolean;
  };
  const storage = (editor.storage as unknown as Record<string, LeafletImageStorage>).leafletImage;
  const did = storage?.did;
  const pendingLocalUrl = blobCid ? storage?.pendingBlobs?.get(blobCid) : undefined;

  if (!blobCid || !did) {
    return (
      <NodeViewWrapper as="div" className="leaflet-doc__image leaflet-doc__image--placeholder">
        <div className="leaflet-doc__image-empty">Image unavailable</div>
      </NodeViewWrapper>
    );
  }

  const src = pendingLocalUrl ?? getBlobImageUrl(did, blobCid, "card");
  const aspect = width > 0 && height > 0 ? `${width} / ${height}` : undefined;
  const className = [
    "leaflet-doc__image",
    fullBleed && "leaflet-doc__image--full-bleed",
    selected && "leaflet-doc__image--selected",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <NodeViewWrapper as="figure" className={className}>
      {/* biome-ignore lint/performance/noImgElement: local object URL or PDS blob preview */}
      <img
        src={src}
        alt={alt ?? ""}
        style={aspect ? { aspectRatio: aspect } : undefined}
        loading="lazy"
        draggable={false}
      />
    </NodeViewWrapper>
  );
}
