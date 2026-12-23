"use client";

// Loads the rich text editor only on pages that use it. Always import the
// editor from here.

import dynamic from "next/dynamic";
import type { LeafletEditorProps } from "./leaflet-editor";

/**
 * Dynamic import wrapper around the TipTap-backed `LeafletEditor`. Always
 * import from here so TipTap + ProseMirror only load on form pages.
 */
const LeafletEditor = dynamic<LeafletEditorProps>(() => import("./leaflet-editor"), {
  ssr: false,
  loading: () => <div className="leaflet-editor leaflet-editor--loading" aria-hidden />,
});

export default LeafletEditor;
export type { LeafletEditorProps } from "./leaflet-editor";
