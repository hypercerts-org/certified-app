// Linear-time HTML metadata & stylesheet link scanner for website-inspired
// custom looks. Zero backtracking regexes.

import { parseColor, rgbToHex } from "./oklch";
import { siteKeyOf, validatePublicSiteUrl } from "./site-url";
import { stripControlAndBidi } from "./spec";

type HtmlMetadata = {
  title: string;
  siteName: string;
  description: string;
  themeColor?: string;
  heroImageUrl?: URL;
  sampleHeadings: string[];
  stylesheetUrls: URL[];
  inlineStyles: string[];
};

const MAX_INLINE_CSS_BYTES = 1_000_000;
const MAX_INLINE_ATTR_BYTES = 32_768;
const MAX_STYLESHEET_CANDIDATES = 32;
const MAX_TITLE_LEN = 80;
const MAX_DESC_LEN = 160;
const MAX_HEADING_SAMPLES = 4;
const MAX_HEADING_LEN = 60;
const MAX_HEADING_SCAN_LEN = 406;
const MAX_SITE_NAME_LEN = 48;
const MAX_DERIVED_NAME_LEN = 32;
const MIN_WORD_TRIM_LEN = 12;

const STRUCTURAL_STYLE_TAGS = ["body", "header", "nav", "main", "section", "footer", "button"];
const TITLE_SEPARATORS = [" | ", " — ", " – ", " · ", " - ", ": "];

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

function trimAtWordBoundary(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const sliced = text.slice(0, maxLen).trim();
  const lastSpace = sliced.lastIndexOf(" ");
  return lastSpace >= MIN_WORD_TRIM_LEN ? sliced.slice(0, lastSpace).trim() : sliced;
}

/**
 * Derive a clean, recognizable website name for a custom style from extracted
 * metadata (`og:site_name` / `application-name` -> concise brand segment of
 * `<title>` -> cleaned hostname without `www.`).
 */
export function deriveWebsiteName(
  siteName: string | undefined,
  title: string | undefined,
  host: string,
): string {
  const cleanSite = sanitizePlainLabel(siteName ?? "", MAX_SITE_NAME_LEN);
  if (cleanSite) return trimAtWordBoundary(cleanSite, MAX_DERIVED_NAME_LEN);

  const cleanTitle = sanitizePlainLabel(title ?? "", MAX_TITLE_LEN);
  if (cleanTitle) {
    for (const sep of TITLE_SEPARATORS) {
      const idx = cleanTitle.indexOf(sep);
      if (idx === -1) continue;
      const head = cleanTitle.slice(0, idx).trim();
      const tail = cleanTitle.slice(idx + sep.length).trim();
      if (head.length >= 2 && head.length <= MAX_DERIVED_NAME_LEN) return head;
      if (tail.length >= 2 && tail.length <= MAX_DERIVED_NAME_LEN && !tail.includes(sep)) {
        return tail;
      }
      if (head.length >= 2) return trimAtWordBoundary(head, MAX_DERIVED_NAME_LEN);
    }
    return trimAtWordBoundary(cleanTitle, MAX_DERIVED_NAME_LEN);
  }

  const cleanHost = sanitizePlainLabel(host.replace(/^www\./i, ""), MAX_DERIVED_NAME_LEN);
  return cleanHost || "Custom style";
}

const LOW_PRIORITY_CSS_HINTS =
  "/wp-content/plugins/,/wp-includes/,wpadminbar,admin-bar,complianz,cookie,gdpr,consent,contact-form,woocommerce,slick,swiper,owl.carousel,lightbox,fancybox,fontawesome,dashicons".split(
    ",",
  );

const HIGH_PRIORITY_CSS_HINTS =
  "/themes/,/_next/static/css/,/assets/css/,/styles/,app.css,main.css,style.css,theme.css,global,brand,tokens".split(
    ",",
  );

function scoreStylesheetUrl(url: URL): number {
  const path = url.pathname.toLowerCase();
  if (LOW_PRIORITY_CSS_HINTS.some((hint) => path.includes(hint))) return -1;
  if (HIGH_PRIORITY_CSS_HINTS.some((hint) => path.includes(hint))) return 1;
  return 0;
}

/**
 * Prioritize theme/app stylesheets ahead of CMS plugin/cookie/vendor CSS while
 * respecting the per-request stylesheet count and external-host budgets.
 */
export function selectStylesheetUrls(
  candidates: readonly URL[],
  pageHost: string,
  maxStylesheets: number,
  maxExternalHosts: number,
): URL[] {
  const pageSite = siteKeyOf(pageHost);
  const prioritized = candidates
    .map((url, index) => ({ url, index, score: scoreStylesheetUrl(url) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.url);

  const externalHosts = new Set<string>();
  const selected: URL[] = [];

  for (const url of prioritized) {
    if (selected.length >= maxStylesheets) break;
    const candidateSite = siteKeyOf(url.hostname);
    if (candidateSite !== pageSite) {
      if (!externalHosts.has(url.hostname) && externalHosts.size >= maxExternalHosts) {
        continue;
      }
      externalHosts.add(url.hostname);
    }
    selected.push(url);
  }
  return selected;
}

function extractPlainTagText(fragment: string, maxLen: number): string {
  let text = "";
  let inTag = false;
  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i];
    if (ch === "<") inTag = true;
    else if (ch === ">") {
      inTag = false;
      text += " ";
    } else if (!inTag) text += ch;
  }
  return decodeHtmlLabel(text, maxLen);
}

/** Linear-time extractor for metadata, hero image URL, headings, stylesheets, and inline styles. */
export function extractHtmlMetadata(html: string, baseUrl: URL): HtmlMetadata {
  const lower = html.toLowerCase();
  let title = "";
  let ogSiteName = "";
  let appName = "";
  let ogDesc = "";
  let metaDesc = "";
  let themeColor: string | undefined;
  let heroImageUrl: URL | undefined;
  const sampleHeadings: string[] = [];
  const stylesheetUrls: URL[] = [];
  const seenUrls = new Set<string>();
  const inlineStyles: string[] = [];
  let inlineBytes = 0;
  let inlineAttrBytes = 0;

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
      if (isMeta) {
        const metaName = attrs.get("name")?.trim().toLowerCase() ?? "";
        const metaProp = attrs.get("property")?.trim().toLowerCase() ?? "";
        const content = attrs.get("content") ?? "";
        if (!themeColor && metaName === "theme-color") {
          const parsed = parseColor(content);
          if (parsed) themeColor = rgbToHex(parsed);
        } else if (!ogSiteName && metaProp === "og:site_name") {
          ogSiteName = decodeHtmlLabel(content, MAX_SITE_NAME_LEN);
        } else if (!appName && metaName === "application-name") {
          appName = decodeHtmlLabel(content, MAX_SITE_NAME_LEN);
        } else if (!ogDesc && metaProp === "og:description") {
          ogDesc = decodeHtmlLabel(content, MAX_DESC_LEN);
        } else if (!metaDesc && metaName === "description") {
          metaDesc = decodeHtmlLabel(content, MAX_DESC_LEN);
        } else if (
          !heroImageUrl &&
          (metaProp === "og:image" || metaName === "twitter:image") &&
          content.trim()
        ) {
          try {
            const decodedUrl = content.trim().replace(/&amp;/gi, "&");
            heroImageUrl =
              validatePublicSiteUrl(new URL(decodedUrl, baseUrl).toString()) ?? undefined;
          } catch {
            // Ignore malformed meta image URLs.
          }
        }
      } else if (stylesheetUrls.length < MAX_STYLESHEET_CANDIDATES) {
        const relTokens = (attrs.get("rel") ?? "").toLowerCase().split(/\s+/);
        const href = attrs.get("href")?.trim().replace(/&amp;/gi, "&");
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

    if (
      sampleHeadings.length < MAX_HEADING_SAMPLES &&
      (isTagStart(lower, lt, "h1") || isTagStart(lower, lt, "h2"))
    ) {
      const tag = lower.slice(lt + 1, lt + 3);
      const gt = html.indexOf(">", lt + 3);
      if (gt === -1) break;
      const windowEnd = Math.min(len, gt + 1 + MAX_HEADING_SCAN_LEN);
      const relClose = lower.slice(gt + 1, windowEnd).indexOf(`</${tag}>`);
      if (relClose !== -1) {
        const close = gt + 1 + relClose;
        const headingText = extractPlainTagText(html.slice(gt + 1, close), MAX_HEADING_LEN);
        if (headingText && !sampleHeadings.includes(headingText)) {
          sampleHeadings.push(headingText);
        }
        pos = close + 5;
        continue;
      }
      pos = gt + 1;
      continue;
    }

    if (isTagStart(lower, lt, "style")) {
      const gt = html.indexOf(">", lt + 6);
      if (gt === -1) break;
      const close = lower.indexOf("</style>", gt + 1);
      if (inlineBytes < MAX_INLINE_CSS_BYTES) {
        const chunk = close === -1 ? html.slice(gt + 1) : html.slice(gt + 1, close);
        const remaining = MAX_INLINE_CSS_BYTES - inlineBytes;
        inlineStyles.push(chunk.length > remaining ? chunk.slice(0, remaining) : chunk);
        inlineBytes += Math.min(chunk.length, remaining);
      }
      if (close === -1) break;
      pos = close + 8;
      continue;
    }

    if (inlineAttrBytes < MAX_INLINE_ATTR_BYTES) {
      const matchedTag = STRUCTURAL_STYLE_TAGS.find((tag) => isTagStart(lower, lt, tag));
      if (matchedTag) {
        const gt = html.indexOf(">", lt + matchedTag.length + 1);
        if (gt === -1) break;
        const tagSlice = html.slice(lt + 1, gt);
        if (tagSlice.toLowerCase().includes("style")) {
          const rawStyleAttr = parseTagAttrs(tagSlice).get("style")?.trim();
          const styleAttr = rawStyleAttr
            ? rawStyleAttr.replace(
                /&(?:amp|quot|#39);/gi,
                (entity) => HTML_ENTITIES[entity.toLowerCase()] ?? entity,
              )
            : "";
          if (styleAttr) {
            const rule = `${matchedTag}{${styleAttr}}`;
            const remaining = MAX_INLINE_ATTR_BYTES - inlineAttrBytes;
            if (rule.length <= remaining) {
              inlineStyles.push(rule);
              inlineAttrBytes += rule.length;
            }
          }
        }
        pos = gt + 1;
        continue;
      }
    }

    pos = lt + 1;
  }

  return {
    title,
    siteName: ogSiteName || appName,
    description: ogDesc || metaDesc,
    themeColor,
    heroImageUrl,
    sampleHeadings,
    stylesheetUrls,
    inlineStyles,
  };
}
