// Linear-time HTML metadata & stylesheet link scanner for website-inspired
// custom looks. Zero backtracking regexes.

import { parseColor, rgbToHex } from "./oklch";
import { validatePublicSiteUrl } from "./site-url";
import { stripControlAndBidi } from "./spec";

type HtmlMetadata = {
  title: string;
  themeColor?: string;
  stylesheetUrls: URL[];
  inlineStyles: string[];
};

const MAX_INLINE_CSS_BYTES = 512_000;
const MAX_STYLESHEET_CANDIDATES = 32;
const MAX_TITLE_LEN = 80;

const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

export function sanitizePlainLabel(raw: string, maxLen: number): string {
  return stripControlAndBidi(raw)
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .trim();
}

function decodeHtmlLabel(raw: string, maxLen: number): string {
  const decoded = raw.replace(
    /&(?:amp|lt|gt|quot|#39);/gi,
    (entity) => HTML_ENTITIES[entity.toLowerCase()] ?? entity,
  );
  return sanitizePlainLabel(decoded, maxLen);
}

function isSpaceOrSlash(ch: string | undefined): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "/";
}

function parseTagAttrs(tagText: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const len = tagText.length;
  let i = 0;
  while (i < len && !isSpaceOrSlash(tagText[i])) i++;

  while (i < len) {
    while (i < len && isSpaceOrSlash(tagText[i])) i++;
    if (i >= len) break;
    const nameStart = i;
    while (i < len && tagText[i] !== "=" && !isSpaceOrSlash(tagText[i])) i++;
    const name = tagText.slice(nameStart, i).toLowerCase();
    if (!name) {
      i++;
      continue;
    }
    while (i < len && (tagText[i] === " " || tagText[i] === "\t")) i++;
    if (tagText[i] !== "=") {
      attrs.set(name, "");
      continue;
    }
    i++;
    while (i < len && (tagText[i] === " " || tagText[i] === "\t")) i++;
    if (i >= len) break;

    const quote = tagText[i];
    let val = "";
    if (quote === '"' || quote === "'") {
      i++;
      const end = tagText.indexOf(quote, i);
      val = end === -1 ? tagText.slice(i) : tagText.slice(i, end);
      i = end === -1 ? len : end + 1;
    } else {
      const valStart = i;
      while (i < len && !isSpaceOrSlash(tagText[i]) && tagText[i] !== ">") i++;
      val = tagText.slice(valStart, i);
    }
    attrs.set(name, val);
  }
  return attrs;
}

function isTagStart(lower: string, lt: number, tag: string): boolean {
  if (!lower.startsWith(tag, lt + 1)) return false;
  const next = lower[lt + 1 + tag.length];
  return next === " " || next === "\t" || next === "\n" || next === "\r" || next === ">";
}

/** Linear-time extractor for `<title>`, `theme-color`, stylesheets, and inline `<style>`. */
export function extractHtmlMetadata(html: string, baseUrl: URL): HtmlMetadata {
  const lower = html.toLowerCase();
  let title = "";
  let themeColor: string | undefined;
  const stylesheetUrls: URL[] = [];
  const seenUrls = new Set<string>();
  const inlineStyles: string[] = [];
  let inlineBytes = 0;

  const titleOpen = lower.indexOf("<title");
  if (titleOpen !== -1) {
    const titleStart = lower.indexOf(">", titleOpen);
    const titleEnd = titleStart !== -1 ? lower.indexOf("</title>", titleStart + 1) : -1;
    if (titleStart !== -1 && titleEnd !== -1) {
      title = decodeHtmlLabel(html.slice(titleStart + 1, titleEnd), MAX_TITLE_LEN);
    }
  }

  let pos = 0;
  const len = html.length;
  while (pos < len) {
    const lt = html.indexOf("<", pos);
    if (lt === -1) break;
    if (html.startsWith("<!--", lt)) {
      const endComment = html.indexOf("-->", lt + 4);
      pos = endComment === -1 ? len : endComment + 3;
      continue;
    }

    if (isTagStart(lower, lt, "meta") || isTagStart(lower, lt, "link")) {
      const gt = html.indexOf(">", lt + 5);
      if (gt === -1) break;
      const isMeta = lower[lt + 1] === "m";
      const attrs = parseTagAttrs(html.slice(lt + 1, gt));
      if (isMeta && !themeColor && attrs.get("name")?.trim().toLowerCase() === "theme-color") {
        const parsed = parseColor(attrs.get("content") ?? "");
        if (parsed) themeColor = rgbToHex(parsed);
      } else if (!isMeta && stylesheetUrls.length < MAX_STYLESHEET_CANDIDATES) {
        const relTokens = (attrs.get("rel") ?? "").toLowerCase().split(/\s+/);
        const href = attrs.get("href")?.trim();
        if (relTokens.includes("stylesheet") && href) {
          try {
            const safe = validatePublicSiteUrl(new URL(href, baseUrl).toString());
            if (safe && !seenUrls.has(safe.toString())) {
              seenUrls.add(safe.toString());
              stylesheetUrls.push(safe);
            }
          } catch {
            // Ignore malformed hrefs.
          }
        }
      }
      pos = gt + 1;
      continue;
    }

    if (isTagStart(lower, lt, "style")) {
      const gt = html.indexOf(">", lt + 6);
      if (gt === -1) break;
      const close = lower.indexOf("</style>", gt + 1);
      if (close === -1) {
        pos = gt + 1;
        continue;
      }
      if (inlineBytes < MAX_INLINE_CSS_BYTES) {
        const chunk = html.slice(gt + 1, close);
        const remaining = MAX_INLINE_CSS_BYTES - inlineBytes;
        inlineStyles.push(chunk.length > remaining ? chunk.slice(0, remaining) : chunk);
        inlineBytes += Math.min(chunk.length, remaining);
      }
      pos = close + 8;
      continue;
    }

    pos = lt + 1;
  }

  return { title, themeColor, stylesheetUrls, inlineStyles };
}
