"use client";

// The rich text editor for long descriptions, built on TipTap and saved as a
// Leaflet document.

import {
  Bold as BoldIcon,
  List as BulletIcon,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic as ItalicIcon,
  Link as LinkIcon,
  ListOrdered,
  Video as VideoIcon,
} from "@hypercerts-org/ui-react/icons";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImageCropDialog } from "@/components/ui/image-crop-dialog";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";
import { MAX_RAW_CROP_BYTES } from "@/lib/images/image-crop";
import { toLinearDocument } from "@/lib/leaflet/from-tiptap";
import { parseLinearDocument } from "@/lib/leaflet/guards";
import { toTipTapDocument } from "@/lib/leaflet/to-tiptap";
import type { LeafletBlobRef, LinearDocument } from "@/lib/leaflet/types";
import type { Did } from "@/lib/records/identifiers";
import { toSafeUrl } from "@/lib/safe-url";
import EmbedDialog, { type EmbedDialogResult } from "./embed-dialog";
import LinkDialog, { type LinkDialogResult } from "./link-dialog";
import { LeafletIframe } from "./nodes/leaflet-iframe-node";
import { LeafletImage, type LeafletImageStorage } from "./nodes/leaflet-image-node";

export interface LeafletEditorProps {
  /** Current value: plain text, structured LinearDocument, or null/empty. */
  value: LinearDocument | string | null | undefined;
  /** Fired whenever the document changes. */
  onChange: (next: LinearDocument) => void;
  placeholder?: string;
  className?: string;
  readOnly?: boolean;
  id?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  invalid?: boolean;
  /** DID of the repo that owns embedded image blobs. */
  did?: Did;
  /** Uploads an image blob to `did`'s repo and returns its blob ref. */
  onImageUpload?: (file: File) => Promise<LeafletBlobRef>;
}

function setImageStorageDid(editor: Editor, did: Did | null) {
  const storage = (editor.storage as unknown as Record<string, LeafletImageStorage>).leafletImage;
  if (storage) storage.did = did;
}

export default function LeafletEditor({
  value,
  onChange,
  placeholder,
  className,
  readOnly = false,
  id,
  ariaLabel,
  ariaDescribedBy,
  invalid,
  did,
  onImageUpload,
}: LeafletEditorProps) {
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const lastProducedJsonRef = useRef<string | null>(null);
  const initial = toInitialDoc(value);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
      }),
      Placeholder.configure({
        placeholder: placeholder ?? "",
        showOnlyCurrent: false,
      }),
      LeafletImage.configure({ did: did ?? null }),
      LeafletIframe,
    ],
    content: initial,
    editable: !readOnly,
    onUpdate({ editor: currentEditor }) {
      const json = currentEditor.getJSON() as { type: string; content?: unknown[] };
      const next = toLinearDocument(json as Parameters<typeof toLinearDocument>[0]);
      lastProducedJsonRef.current = JSON.stringify(next);
      onChangeRef.current(next);
    },
    editorProps: {
      attributes: {
        class: "leaflet-editor__surface",
        ...(id ? { id } : {}),
        ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
        ...(ariaDescribedBy ? { "aria-describedby": ariaDescribedBy } : {}),
        ...(invalid ? { "aria-invalid": "true" } : {}),
      },
    },
    immediatelyRender: false,
  });

  useEffect(() => {
    if (!editor) return;
    const valueJson = JSON.stringify(value ?? null);
    if (lastProducedJsonRef.current === valueJson) return;
    const next = toInitialDoc(value);
    const current = editor.getJSON();
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      editor.commands.setContent(next, { emitUpdate: false });
    }
  }, [editor, value]);

  useEffect(() => {
    if (editor) setImageStorageDid(editor, did ?? null);
  }, [editor, did]);

  const [linkDialog, setLinkDialog] = useState<{
    open: boolean;
    key: number;
    initialUrl: string;
    initialText: string;
    allowTextEdit: boolean;
  }>({ open: false, key: 0, initialUrl: "", initialText: "", allowTextEdit: false });

  const [embedDialog, setEmbedDialog] = useState<{ open: boolean; key: number }>({
    open: false,
    key: 0,
  });
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectionRef = useRef<{ from: number; to: number; empty: boolean } | null>(null);

  const openLinkDialog = () => {
    if (!editor) return;
    const { from, to, empty } = editor.state.selection;
    const currentUrl = (editor.getAttributes("link").href as string | undefined) ?? "";
    setLinkDialog((prev) => ({
      open: true,
      key: prev.key + 1,
      initialUrl: currentUrl,
      initialText: "",
      allowTextEdit: empty && !editor.isActive("link"),
    }));
    selectionRef.current = { from, to, empty };
  };

  const handleLinkConfirm = (result: LinkDialogResult) => {
    if (!editor) {
      setLinkDialog((prev) => ({ ...prev, open: false }));
      return;
    }
    const stash = selectionRef.current;
    selectionRef.current = null;
    setLinkDialog((prev) => ({ ...prev, open: false }));

    if (stash) {
      editor.commands.setTextSelection({ from: stash.from, to: stash.to });
    }
    editor.commands.focus();

    const url = result.url.trim();
    if (url === "") {
      editor.chain().focus().unsetLink().run();
      return;
    }
    const safe = toSafeUrl(url);
    if (!safe) return;

    if (stash && !stash.empty) {
      editor.chain().focus().extendMarkRange("link").setLink({ href: safe }).run();
      return;
    }

    const label = result.text.trim() || safe;
    editor
      .chain()
      .focus()
      .insertContent([
        {
          type: "text",
          text: label,
          marks: [{ type: "link", attrs: { href: safe } }],
        },
      ])
      .run();
  };

  const canUploadImages = Boolean(did && onImageUpload);

  const handleImageButtonClick = () => {
    if (!canUploadImages) return;
    fileInputRef.current?.click();
  };

  const handleImageFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !editor || !onImageUpload) return;

    if (!file.type.startsWith("image/")) {
      setUploadError("Please choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_RAW_CROP_BYTES) {
      setUploadError("Image is too large to process (max 50 MB).");
      return;
    }
    setUploadError(null);
    setCropFile(file);
  };

  const handleConfirmCroppedImage = async (file: File) => {
    setCropFile(null);
    if (!editor || !onImageUpload) return;

    if (file.size > lexiconLimits["pub.leaflet.blocks.image"].image.maxSize) {
      setUploadError(
        "Embedded images must be 1 MB or smaller. Try cropping tighter or a smaller image.",
      );
      return;
    }
    setUploadError(null);
    setIsUploadingImage(true);
    try {
      const dims = await readImageDimensions(file);
      const blob = await onImageUpload(file);
      const objectUrl = URL.createObjectURL(file);
      const storage = (editor.storage as unknown as Record<string, LeafletImageStorage>)
        .leafletImage;
      if (storage) {
        const previous = storage.pendingBlobs.get(blob.ref.$link);
        if (previous) URL.revokeObjectURL(previous);
        storage.pendingBlobs.set(blob.ref.$link, objectUrl);
      }
      editor
        .chain()
        .focus()
        .insertContent({
          type: "leafletImage",
          attrs: {
            blobCid: blob.ref.$link,
            blobMimeType: blob.mimeType,
            blobSize: blob.size,
            alt: "",
            width: dims.width,
            height: dims.height,
            fullBleed: false,
          },
        })
        .run();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleEmbedConfirm = (result: EmbedDialogResult) => {
    setEmbedDialog((prev) => ({ ...prev, open: false }));
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent({
        type: "leafletIframe",
        attrs: {
          url: result.url,
          aspectWidth: result.aspectRatio.width,
          aspectHeight: result.aspectRatio.height,
        },
      })
      .run();
  };

  return (
    <div className={className ? `leaflet-editor ${className}` : "leaflet-editor"}>
      {!readOnly && (
        <Toolbar
          editor={editor}
          onLinkClick={openLinkDialog}
          onImageClick={canUploadImages ? handleImageButtonClick : undefined}
          onEmbedClick={() => setEmbedDialog((prev) => ({ open: true, key: prev.key + 1 }))}
          isUploadingImage={isUploadingImage}
        />
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="leaflet-editor__image-input"
        onChange={handleImageFileChange}
        hidden
      />
      <ImageCropDialog
        file={cropFile}
        preset="document"
        confirmLabel="Insert image"
        onCancel={() => setCropFile(null)}
        onConfirm={handleConfirmCroppedImage}
      />
      <EditorContent editor={editor} className="leaflet-editor__content" />
      {uploadError && (
        <p role="alert" className="leaflet-editor__error">
          {uploadError}
        </p>
      )}
      {linkDialog.open && typeof document !== "undefined"
        ? createPortal(
            <LinkDialog
              key={linkDialog.key}
              initialUrl={linkDialog.initialUrl}
              initialText={linkDialog.initialText}
              allowTextEdit={linkDialog.allowTextEdit}
              onClose={() => {
                selectionRef.current = null;
                setLinkDialog((prev) => ({ ...prev, open: false }));
              }}
              onConfirm={handleLinkConfirm}
            />,
            document.body,
          )
        : null}
      {embedDialog.open && typeof document !== "undefined"
        ? createPortal(
            <EmbedDialog
              key={embedDialog.key}
              onClose={() => setEmbedDialog((prev) => ({ ...prev, open: false }))}
              onConfirm={handleEmbedConfirm}
            />,
            document.body,
          )
        : null}
    </div>
  );
}

function readImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new window.Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image dimensions."));
    };
    image.src = url;
  });
}

function toInitialDoc(value: LinearDocument | string | null | undefined) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) return toTipTapDocument(null);
    return {
      type: "doc",
      content: value.split(/\n\s*\n/).map((part) => ({
        type: "paragraph",
        content: [{ type: "text", text: part.trim() }],
      })),
    };
  }
  return toTipTapDocument(parseLinearDocument(value));
}

function Toolbar({
  editor,
  onLinkClick,
  onImageClick,
  onEmbedClick,
  isUploadingImage,
}: {
  editor: Editor | null;
  onLinkClick: () => void;
  onImageClick?: () => void;
  onEmbedClick: () => void;
  isUploadingImage: boolean;
}) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const rovingIndex = useRef(0);
  const toolbarItems = () =>
    Array.from(
      toolbarRef.current?.querySelectorAll<HTMLButtonElement>(
        ".leaflet-editor__btn:not(:disabled)",
      ) ?? [],
    );

  useEffect(() => {
    const items = toolbarItems();
    if (rovingIndex.current >= items.length) rovingIndex.current = 0;
    items.forEach((button, index) => {
      button.tabIndex = index === rovingIndex.current ? 0 : -1;
    });
  });

  const onToolbarKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = toolbarItems();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0 || items.length === 0) return;
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % items.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else return;
    event.preventDefault();
    items[current].tabIndex = -1;
    items[next].tabIndex = 0;
    rovingIndex.current = next;
    items[next].focus();
  };

  const onToolbarFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const items = toolbarItems();
    const index = items.indexOf(event.target as unknown as HTMLButtonElement);
    if (index < 0 || index === rovingIndex.current) return;
    items.forEach((button, i) => {
      button.tabIndex = i === index ? 0 : -1;
    });
    rovingIndex.current = index;
  };

  if (!editor) {
    return <div className="leaflet-editor__toolbar" aria-hidden />;
  }

  const renderButton = (
    key: string,
    label: string,
    Icon: typeof BoldIcon,
    active: boolean | undefined,
    onClick: () => void,
    disabled = false,
    keepFocusOff = false,
  ) => (
    <button
      key={key}
      type="button"
      title={label}
      className={active ? "leaflet-editor__btn leaflet-editor__btn--active" : "leaflet-editor__btn"}
      aria-pressed={active}
      aria-label={label}
      onClick={() => {
        onClick();
        if (!keepFocusOff) editor.commands.focus();
      }}
      disabled={disabled}
    >
      <Icon size={16} strokeWidth={1.75} aria-hidden />
    </button>
  );

  return (
    <div
      ref={toolbarRef}
      className="leaflet-editor__toolbar"
      role="toolbar"
      aria-label="Formatting"
      onKeyDown={onToolbarKeyDown}
      onFocus={onToolbarFocus}
    >
      {renderButton("h1", "Heading 1", Heading1, editor.isActive("heading", { level: 1 }), () =>
        editor.chain().focus().toggleHeading({ level: 1 }).run(),
      )}
      {renderButton("h2", "Heading 2", Heading2, editor.isActive("heading", { level: 2 }), () =>
        editor.chain().focus().toggleHeading({ level: 2 }).run(),
      )}
      {renderButton("h3", "Heading 3", Heading3, editor.isActive("heading", { level: 3 }), () =>
        editor.chain().focus().toggleHeading({ level: 3 }).run(),
      )}
      <span className="leaflet-editor__sep" aria-hidden />
      {renderButton("bold", "Bold", BoldIcon, editor.isActive("bold"), () =>
        editor.chain().focus().toggleBold().run(),
      )}
      {renderButton("italic", "Italic", ItalicIcon, editor.isActive("italic"), () =>
        editor.chain().focus().toggleItalic().run(),
      )}
      <span className="leaflet-editor__sep" aria-hidden />
      {renderButton("ul", "Bullet list", BulletIcon, editor.isActive("bulletList"), () =>
        editor.chain().focus().toggleBulletList().run(),
      )}
      {renderButton("ol", "Numbered list", ListOrdered, editor.isActive("orderedList"), () =>
        editor.chain().focus().toggleOrderedList().run(),
      )}
      <span className="leaflet-editor__sep" aria-hidden />
      {renderButton(
        "link",
        editor.isActive("link") ? "Edit link" : "Add link",
        LinkIcon,
        editor.isActive("link"),
        onLinkClick,
        false,
        true,
      )}
      {onImageClick
        ? renderButton(
            "image",
            isUploadingImage ? "Uploading image..." : "Insert image",
            ImageIcon,
            undefined,
            onImageClick,
            isUploadingImage,
            true,
          )
        : null}
      {renderButton("embed", "Embed video", VideoIcon, undefined, onEmbedClick, false, true)}
    </div>
  );
}
