import "server-only";

import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import { CERTIFIED_PATHS } from "@/components/wordmark";
import { loadOgFonts } from "./assets";
import { initialOf, OG_SIZE, sanitizeOgText, titleFontSize, truncateText } from "./text";

export type OgAccent = "mineral" | "pine" | "indigo" | "ochre";

const THEME = {
  tray: "#f1f0eb",
  plate: "#ffffff",
  tint: "#f5f4ef",
  line: "#e4e2da",
  lineStrong: "#cfcdc4",
  ink: "#121211",
  body: "#4a4944",
  muted: "#686762",
  sans: '"Instrument Sans"',
  mono: '"Geist Mono"',
} as const;

const ACCENTS: Record<OgAccent, { solid: string; soft: string; border: string; text: string }> = {
  mineral: {
    solid: "#0f6e74",
    soft: "#e5f3f4",
    border: "#b8dce0",
    text: "#0b5459",
  },
  pine: {
    solid: "#0f7a5c",
    soft: "#e6f4ef",
    border: "#b9dfd2",
    text: "#0c5e47",
  },
  indigo: {
    solid: "#4f5fc2",
    soft: "#ecedf9",
    border: "#c8ccf0",
    text: "#3a4799",
  },
  ochre: {
    solid: "#b57717",
    soft: "#faf2e4",
    border: "#e8d2ab",
    text: "#8a5a0f",
  },
};

function CertifiedWordmark({ height }: { height: number }) {
  const fill = THEME.ink;
  const width = Math.round((313 / 60) * height);
  return (
    <svg width={width} height={height} viewBox="0 0 313 60" fill="none" aria-hidden="true">
      {CERTIFIED_PATHS.map((d) => (
        <path key={d} d={d} fill={fill} />
      ))}
    </svg>
  );
}

/** Wraps an OG card JSX element in `ImageResponse` with our self-hosted v2 fonts. */
export async function renderOgImage(element: ReactElement): Promise<ImageResponse> {
  const fonts = await loadOgFonts();
  // Pass a fresh array reference per render so Satori's WeakMap-keyed font
  // manager does not accumulate dynamic fallback fonts across requests while
  // still reusing the memoized font Buffers.
  return new ImageResponse(element, {
    ...OG_SIZE,
    fonts: [...fonts],
  });
}

export type EntityCardProps = {
  kind: string;
  accent: OgAccent;
  eyebrowMeta?: string | null;
  title: string;
  subtitle?: string | null;
  description?: string | null;
  /** Top banner strip for profiles. */
  bannerDataUrl?: string | null;
  /** Right-side editorial photo frame for projects and activities. */
  coverDataUrl?: string | null;
  /** Circular avatar (profiles) or rounded-square icon (badges). */
  avatarDataUrl?: string | null;
  avatarShape?: "circle" | "badge";
  /** Attribution shown in the bottom-left footer. */
  footerActor?: FooterActor | null;
  /** Concise meta items shown in the bottom-left footer when no `footerActor` is set. */
  footerMeta?: string[];
};

type Palette = (typeof ACCENTS)[OgAccent];
type FooterActor = { prefix: string; name: string; avatarDataUrl?: string | null };

/** The footer's items when a card has neither an author nor facts of its own. */
const DEFAULT_FOOTER_META = ["Projects", "Badges", "Endorsements"];

/** A picture filling its box (Satori draws only a raw `<img>`). */
function Picture({
  src,
  width,
  height,
  fit = "cover",
}: {
  src: string;
  width: number;
  height: number;
  fit?: "cover" | "contain";
}) {
  return (
    // biome-ignore lint/performance/noImgElement: Satori ImageResponse requires raw <img>
    <img
      src={src}
      alt=""
      width={width}
      height={height}
      style={{ width: "100%", height: "100%", objectFit: fit }}
    />
  );
}

/** The card's kind ("PROJECT") as a dotted pill. */
function KindPill({ kind, palette, small }: { kind: string; palette: Palette; small?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: small ? "5px 12px" : "6px 14px",
        borderRadius: 999,
        backgroundColor: palette.soft,
        border: `1px solid ${palette.border}`,
        fontFamily: THEME.mono,
        fontSize: small ? 14 : 15,
        fontWeight: 500,
        letterSpacing: "0.05em",
        color: palette.text,
      }}
    >
      <div
        style={{
          width: small ? 7 : 8,
          height: small ? 7 : 8,
          borderRadius: 999,
          backgroundColor: palette.solid,
        }}
      />
      {kind}
    </div>
  );
}

function Title({
  text,
  size,
  lineHeight = 1.12,
}: {
  text: string;
  size: number;
  lineHeight?: number;
}) {
  return (
    <div
      style={{
        fontSize: size,
        fontWeight: 600,
        lineHeight,
        letterSpacing: "-0.03em",
        color: THEME.ink,
        textAlign: "center",
        textWrap: "balance",
        // Past the smallest size, a word longer than the column breaks.
        wordBreak: "break-word",
      }}
    >
      {text}
    </div>
  );
}

function Subtitle({ text, size }: { text: string; size: number }) {
  return text ? (
    <div style={{ fontFamily: THEME.mono, fontSize: size, color: THEME.muted }}>{text}</div>
  ) : null;
}

function Description({ text, size }: { text: string; size: number }) {
  return text ? (
    <div
      style={{
        fontSize: size,
        fontWeight: 400,
        lineHeight: 1.4,
        color: THEME.body,
        textAlign: "center",
        textWrap: "balance",
      }}
    >
      {text}
    </div>
  ) : null;
}

/** An avatar or badge icon, or the name's initials without one. */
function Medallion({
  src,
  name,
  size,
  shape,
  palette,
}: {
  src?: string | null;
  name: string;
  size: number;
  shape: "circle" | "badge";
  palette: Palette;
}) {
  const large = size > 60;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: shape === "circle" ? 999 : 22,
        overflow: "hidden",
        border: `${large ? 2 : 1}px solid ${src || !large ? THEME.line : palette.border}`,
        backgroundColor: src ? (shape === "badge" ? "#ffffff" : THEME.tint) : palette.soft,
        padding: src && shape === "badge" ? 8 : 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {src ? (
        <Picture
          src={src}
          width={size}
          height={size}
          fit={shape === "badge" ? "contain" : "cover"}
        />
      ) : (
        <div
          style={{
            fontSize: large ? 38 : 14,
            fontWeight: 600,
            // Satori reads every style value as a string: no `undefined`.
            ...(large ? { letterSpacing: "-0.02em" } : {}),
            color: palette.text,
          }}
        >
          {initialOf(name)}
        </div>
      )}
    </div>
  );
}

/**
 * Shortens the footer's facts to about 46 characters together, the longest
 * first, so the line fits the middle column with the site's address.
 */
function fitFacts(items: string[], budget = 46): string[] {
  const out = items.map((item) => sanitizeOgText(item)).filter(Boolean);
  if (out.length === 0) return [];
  let total = out.reduce((sum, item) => sum + item.length, 0);
  while (total > budget) {
    const longest = out.reduce(
      (best, item, idx) => (item.length > out[best].length ? idx : best),
      0,
    );
    const next = truncateText(out[longest], Math.max(10, out[longest].length - (total - budget)));
    if (next.length >= out[longest].length) break;
    total -= out[longest].length - next.length;
    out[longest] = next;
  }
  return out;
}

/** Who made it ("By …") or the card's facts, and the site, centred in one line. */
function Footer({
  actor,
  meta,
  palette,
}: {
  actor?: FooterActor | null;
  meta?: string[];
  palette: Palette;
}) {
  const items = fitFacts(meta && meta.length > 0 ? meta : DEFAULT_FOOTER_META);
  const dot = <span style={{ color: THEME.lineStrong }}>·</span>;
  return (
    <div
      style={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        borderTop: `1px solid ${THEME.line}`,
        padding: "18px 0 26px 0",
        fontSize: 17,
        color: THEME.muted,
      }}
    >
      {actor ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Medallion
            src={actor.avatarDataUrl}
            name={actor.name}
            size={32}
            shape="circle"
            palette={palette}
          />
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span>{actor.prefix}</span>
            <span style={{ color: THEME.ink, fontWeight: 500 }}>
              {truncateText(actor.name, 26)}
            </span>
          </div>
        </div>
      ) : (
        items.map((item, idx) => (
          <div key={item} style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {idx > 0 && dot}
            <span>{item}</span>
          </div>
        ))
      )}
      {dot}
      <div style={{ fontFamily: THEME.mono, fontSize: 16 }}>certified.app</div>
    </div>
  );
}

/**
 * The middle column. WhatsApp, Telegram, Messenger and Slack's compact view
 * show only the middle 630×630 of the 1200×630 card, so everything that
 * matters sits in this column: the kind, the avatar or icon, the title, the
 * description and the footer with the site's address. A banner or cover
 * photo runs the full width across the top, with the wordmark in its corner;
 * without one, the wordmark sits at the top of the column.
 */
const COLUMN = 580;

/**
 * Shared Warm Stone Plate card (1200×630) for profiles, projects, activities,
 * badges, and lists. A profile's banner, or a project's or activity's cover
 * photo, runs across the top; without one, an accent bar and the wordmark
 * open the card. An avatar or badge icon sits above the title.
 */
export function renderEntityCard({
  kind,
  accent,
  eyebrowMeta,
  title,
  subtitle,
  description,
  bannerDataUrl,
  coverDataUrl,
  avatarDataUrl,
  avatarShape,
  footerActor,
  footerMeta,
}: EntityCardProps): Promise<ImageResponse> {
  const palette = ACCENTS[accent];
  const strip = bannerDataUrl ?? coverDataUrl ?? null;
  const cleanTitle = truncateText(title, 80) || "Certified";
  const cleanSubtitle = subtitle ? truncateText(subtitle, 44) : "";
  /* Up to three lines of description in the column; two with a strip or an
     avatar, one with both. */
  const descriptionChars = strip && avatarShape ? 56 : strip || avatarShape ? 110 : 160;
  const cleanDescription = description ? truncateText(description, descriptionChars) : "";
  const cleanMeta = eyebrowMeta ? truncateText(eyebrowMeta, 40) : "";
  const headingSize = titleFontSize(cleanTitle);

  const kindRow = (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <KindPill kind={kind} palette={palette} small />
      {cleanMeta && (
        <div style={{ fontFamily: THEME.mono, fontSize: 15, color: THEME.muted }}>{cleanMeta}</div>
      )}
    </div>
  );

  return renderOgImage(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        backgroundColor: THEME.tray,
        padding: 20,
        fontFamily: THEME.sans,
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          backgroundColor: THEME.plate,
          borderRadius: 24,
          border: `1px solid ${THEME.line}`,
          overflow: "hidden",
        }}
      >
        {strip ? (
          <div
            style={{
              width: "100%",
              height: 150,
              display: "flex",
              position: "relative",
              flexShrink: 0,
              backgroundColor: THEME.tint,
              borderBottom: `1px solid ${THEME.line}`,
              overflow: "hidden",
            }}
          >
            <Picture src={strip} width={1160} height={150} />
            {/* In the corner, clear of a banner's own centre. In the square
                crop, the footer's address names the site. */}
            <div
              style={{
                position: "absolute",
                top: 22,
                right: 32,
                display: "flex",
                alignItems: "center",
                padding: "8px 16px",
                borderRadius: 999,
                backgroundColor: "rgba(255, 255, 255, 0.94)",
                border: `1px solid ${THEME.line}`,
              }}
            >
              <CertifiedWordmark height={22} />
            </div>
          </div>
        ) : (
          <div
            style={{
              width: "100%",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              flexShrink: 0,
            }}
          >
            <div
              style={{ width: "100%", height: 6, backgroundColor: palette.solid, display: "flex" }}
            />
            <div style={{ display: "flex", marginTop: 34 }}>
              <CertifiedWordmark height={26} />
            </div>
          </div>
        )}

        <div
          style={{
            width: COLUMN,
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
            // An avatar overlaps the strip's lower edge.
            marginTop: strip && avatarShape ? -54 : 0,
            paddingBottom: 18,
          }}
        >
          {avatarShape && (
            <Medallion
              src={avatarDataUrl}
              name={cleanTitle}
              size={strip ? 96 : 104}
              shape={avatarShape}
              palette={palette}
            />
          )}
          {kindRow}
          <Title text={cleanTitle} size={headingSize} lineHeight={1.1} />
          <Subtitle text={cleanSubtitle} size={19} />
          <Description text={cleanDescription} size={21} />
        </div>

        <Footer actor={footerActor} meta={footerMeta} palette={palette} />
      </div>
    </div>,
  );
}
