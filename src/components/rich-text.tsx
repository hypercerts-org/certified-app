// A long text (lib/rich-text): paragraphs, headings, lists, quotes and
// dividers, in the page's type. Its headings sit below the page's own (the
// title is h1, sections h2), so a text's top level is h3. An embed is a link
// to what it shows, named by its domain.

import type { ReactNode } from "react";
import { ExternalLink } from "@/components/icons";
import { isAllowedEmbedHost } from "@/lib/leaflet/embed-url";
import type { Block, ListItem, RichText as RichTextModel, Span } from "@/lib/rich-text";

function Spans({ spans }: { spans: Span[] }) {
  return spans.map((span, i) => {
    let node: ReactNode = span.text;
    if (span.bold) node = <strong>{node}</strong>;
    if (span.italic) node = <em>{node}</em>;
    if (span.underline) node = <u>{node}</u>;
    if (span.href) {
      node = (
        <a href={span.href} target="_blank" rel="ugc nofollow noopener noreferrer">
          {node}
        </a>
      );
    }
    // Runs have no identity of their own; their order never changes.
    // biome-ignore lint/suspicious/noArrayIndexKey: a static list of runs
    return <span key={i}>{node}</span>;
  });
}

function Items({
  items,
  ordered = false,
  start,
}: {
  items: ListItem[];
  ordered?: boolean;
  start?: number;
}) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag start={ordered && start && start > 1 ? start : undefined}>
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a static list
        <li key={i}>
          <Spans spans={item.spans} />
          {item.children.length > 0 && <Items items={item.children} />}
          {item.orderedChildren && item.orderedChildren.length > 0 && (
            <Items items={item.orderedChildren} ordered />
          )}
        </li>
      ))}
    </Tag>
  );
}

const domainOf = (href: string) => new URL(href).hostname.replace(/^www\./, "");

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p>
          <Spans spans={block.spans} />
        </p>
      );
    case "heading": {
      const Tag = (["h3", "h4", "h5"] as const)[block.level - 1];
      return (
        <Tag>
          <Spans spans={block.spans} />
        </Tag>
      );
    }
    case "list":
      return <Items items={block.items} />;
    case "orderedList":
      return <Items items={block.items} ordered start={block.start} />;
    case "quote":
      return (
        <blockquote>
          <Spans spans={block.spans} />
        </blockquote>
      );
    case "rule":
      return <hr />;
    case "image":
      return (
        <figure className="leaflet-doc__image">
          {/* biome-ignore lint/performance/noImgElement: remote PDS blob image with aspect ratio from record */}
          <img
            src={block.src}
            alt={block.alt ?? ""}
            style={
              block.aspectRatio
                ? { aspectRatio: `${block.aspectRatio.width} / ${block.aspectRatio.height}` }
                : undefined
            }
            loading="lazy"
          />
          {block.alt && <figcaption className="leaflet-doc__image-caption">{block.alt}</figcaption>}
        </figure>
      );
    case "embed":
      if (isAllowedEmbedHost(block.href)) {
        const ratio = block.aspectRatio
          ? `${block.aspectRatio.width} / ${block.aspectRatio.height}`
          : "16 / 9";
        return (
          <div className="leaflet-doc__embed" style={{ aspectRatio: ratio }}>
            <iframe
              src={block.href}
              title={`Embedded video from ${domainOf(block.href)}`}
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              referrerPolicy="origin"
            />
          </div>
        );
      }
      return (
        <p className="rich-text-embed">
          <a href={block.href} target="_blank" rel="ugc nofollow noopener noreferrer">
            <ExternalLink size={16} aria-hidden />
            Embedded content on {domainOf(block.href)}
          </a>
        </p>
      );
  }
}

export function RichText({ text, className }: { text: RichTextModel; className?: string }) {
  return (
    <div className={["rich-text", className].filter(Boolean).join(" ")} dir="auto">
      {text.map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a static list of blocks
        <BlockView key={i} block={block} />
      ))}
    </div>
  );
}
