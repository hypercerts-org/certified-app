import "server-only";

import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import { CERTIFIED_PATHS } from "@/components/wordmark";
import { loadOgFonts } from "./assets";
import { initialOf, OG_SIZE, titleFontSize, truncateText } from "./text";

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
  return new ImageResponse(element, {
    ...OG_SIZE,
    fonts,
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
    <div style={{ fontSize: size, fontWeight: 400, lineHeight: 1.45, color: THEME.body }}>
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

/** Who made it ("By …") or the card's facts, and the site. */
function Footer({
  actor,
  meta,
  palette,
}: {
  actor?: FooterActor | null;
  meta?: string[];
  palette: Palette;
}) {
  const items = meta && meta.length > 0 ? meta : DEFAULT_FOOTER_META;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        borderTop: `1px solid ${THEME.line}`,
        paddingTop: 20,
      }}
    >
      {actor ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Medallion
            src={actor.avatarDataUrl}
            name={actor.name}
            size={36}
            shape="circle"
            palette={palette}
          />
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 19 }}>
            <span style={{ color: THEME.muted }}>{actor.prefix}</span>
            <span style={{ color: THEME.ink, fontWeight: 500 }}>
              {truncateText(actor.name, 48)}
            </span>
          </div>
        </div>
      ) : (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            fontSize: 18,
            color: THEME.muted,
          }}
        >
          {items.map((item, idx) => (
            <div key={item} style={{ display: "flex", alignItems: "center", gap: 14 }}>
              {idx > 0 && <span style={{ color: THEME.lineStrong }}>·</span>}
              <span>{truncateText(item, 36)}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontFamily: THEME.mono, fontSize: 17, color: THEME.muted }}>certified.app</div>
    </div>
  );
}

/**
 * Shared Warm Stone Plate card (1200×630) for profiles, projects, activities,
 * badges, and lists, in one of three layouts: a cover photo beside the text
 * (projects, activities), an avatar or icon beside the title (profiles,
 * badges), or text alone (lists).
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
  const cleanTitle = truncateText(title, coverDataUrl ? 76 : 92) || "Certified";
  const cleanSubtitle = subtitle ? truncateText(subtitle, 64) : "";
  const cleanDescription = description
    ? truncateText(description, coverDataUrl ? 150 : bannerDataUrl ? 145 : 195)
    : "";
  const cleanMeta = eyebrowMeta ? truncateText(eyebrowMeta, 42) : "";
  const headingSize = titleFontSize(cleanTitle, Boolean(coverDataUrl || avatarShape));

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
          backgroundColor: THEME.plate,
          borderRadius: 24,
          border: `1px solid ${THEME.line}`,
          overflow: "hidden",
        }}
      >
        {/* Top banner (profiles with a banner) or semantic accent bar */}
        {bannerDataUrl ? (
          <div
            style={{
              width: "100%",
              height: 148,
              display: "flex",
              position: "relative",
              backgroundColor: THEME.tint,
              borderBottom: `1px solid ${THEME.line}`,
              overflow: "hidden",
            }}
          >
            <Picture src={bannerDataUrl} width={1160} height={148} />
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
            style={{ width: "100%", height: 6, backgroundColor: palette.solid, display: "flex" }}
          />
        )}

        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: bannerDataUrl ? "26px 52px 34px 52px" : "38px 52px 34px 52px",
          }}
        >
          {/* Header row (a banner carries the wordmark instead) */}
          {!bannerDataUrl && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                width: "100%",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <KindPill kind={kind} palette={palette} />
                {cleanMeta && (
                  <div
                    style={{
                      display: "flex",
                      padding: "6px 14px",
                      borderRadius: 999,
                      backgroundColor: THEME.tint,
                      border: `1px solid ${THEME.line}`,
                      fontFamily: THEME.mono,
                      fontSize: 15,
                      color: THEME.muted,
                    }}
                  >
                    {cleanMeta}
                  </div>
                )}
              </div>
              <CertifiedWordmark height={26} />
            </div>
          )}

          {coverDataUrl ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 40,
                width: "100%",
                flex: 1,
                paddingTop: 18,
                paddingBottom: 18,
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1 }}>
                <Title text={cleanTitle} size={headingSize} />
                <Subtitle text={cleanSubtitle} size={18} />
                <Description text={cleanDescription} size={22} />
              </div>
              <div
                style={{
                  width: 390,
                  height: 316,
                  borderRadius: 18,
                  overflow: "hidden",
                  border: `1px solid ${THEME.line}`,
                  backgroundColor: THEME.tint,
                  display: "flex",
                  flexShrink: 0,
                }}
              >
                <Picture src={coverDataUrl} width={390} height={316} />
              </div>
            </div>
          ) : avatarShape ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: 22,
                flex: 1,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
                <Medallion
                  src={avatarDataUrl}
                  name={cleanTitle}
                  size={108}
                  shape={avatarShape}
                  palette={palette}
                />
                <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
                  {bannerDataUrl && (
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <KindPill kind={kind} palette={palette} small />
                      {cleanMeta && (
                        <div style={{ fontFamily: THEME.mono, fontSize: 14, color: THEME.muted }}>
                          {cleanMeta}
                        </div>
                      )}
                    </div>
                  )}
                  <Title text={cleanTitle} size={headingSize} lineHeight={1.1} />
                  <Subtitle text={cleanSubtitle} size={21} />
                </div>
              </div>
              <div style={{ display: "flex", maxWidth: 980 }}>
                <Description text={cleanDescription} size={24} />
              </div>
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: 18,
                flex: 1,
                maxWidth: 980,
              }}
            >
              <Title text={cleanTitle} size={headingSize} />
              <Subtitle text={cleanSubtitle} size={20} />
              <Description text={cleanDescription} size={24} />
            </div>
          )}

          <Footer actor={footerActor} meta={footerMeta} palette={palette} />
        </div>
      </div>
    </div>,
  );
}
