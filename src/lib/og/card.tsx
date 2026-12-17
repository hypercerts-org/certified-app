import "server-only";

import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import type { CertifiedIcon } from "@/components/icons";
import { CERTIFIED_PATHS } from "@/components/wordmark";
import { loadOgFonts } from "./assets";
import { fitTitle, initialOf, OG_SIZE, truncateText } from "./text";

export type OgAccent = "mineral" | "pine" | "indigo" | "ochre";

const THEME = {
  tray: "#f1f0eb",
  plate: "#ffffff",
  tint: "#f5f4ef",
  line: "#e4e2da",
  ink: "#121211",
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
  title: string;
  /** One short line under the title: a handle, a date or a place. */
  subtitle?: string | null;
  /** A picture shown whole across the top: a profile's or project's banner, or an activity's picture. */
  bannerDataUrl?: string | null;
  /** The banner's width over its height, as its page shows it: 3:1 unless set. */
  bannerAspect?: number;
  /** A profile's avatar (round, or square for an organization), a badge's icon, or a project's picture. */
  avatarDataUrl?: string | null;
  /** Also whether the card has a picture at all: without a shape, only the kind's icon (if any). */
  avatarShape?: AvatarShape;
  /** The kind's icon, as the app shows it: in the picture's place on a card with no picture of its own. */
  kindIcon?: CertifiedIcon;
  /** Who made it, shown in the footer as "By …". */
  footerActor?: FooterActor | null;
};

type Palette = (typeof ACCENTS)[OgAccent];
type AvatarShape = "circle" | "badge" | "square";
type FooterActor = {
  name: string;
  avatarDataUrl?: string | null;
  isOrganization?: boolean;
};

/**
 * The card is a square panel in the middle of the image, so an app that
 * crops a preview to its middle 630×630 square still shows all of it.
 */
const PANEL = 600;
/** Inside the panel, around the banner and the text alike. */
const PANEL_PADDING = 28;
/** The banner's and the text's width. */
const COLUMN = PANEL - 2 * PANEL_PADDING;
/** Rings around the panel, centered on the image, so the sides of a wide preview aren't bare. */
const RINGS = [360, 450, 550];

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
function KindPill({ kind, palette }: { kind: string; palette: Palette }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "7px 18px",
        borderRadius: 999,
        backgroundColor: palette.soft,
        border: `1px solid ${palette.border}`,
        fontFamily: THEME.mono,
        fontSize: 20,
        fontWeight: 500,
        letterSpacing: "0.06em",
        color: palette.text,
      }}
    >
      <div style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: palette.solid }} />
      {kind}
    </div>
  );
}

/** Two lines (`fitTitle` sizes and cuts it for them); the clamp is for letters wider than it reckons. */
function Title({ text, size }: { text: string; size: number }) {
  return (
    <div
      style={{
        display: "block",
        lineClamp: 2,
        fontSize: size,
        fontWeight: 600,
        lineHeight: 1.12,
        letterSpacing: "-0.03em",
        color: THEME.ink,
      }}
    >
      {text}
    </div>
  );
}

/** An avatar or badge icon; without one, the kind's icon or the name's initials. */
function Medallion({
  src,
  name,
  icon: Icon,
  size,
  shape,
  palette,
}: {
  src?: string | null;
  name: string;
  icon?: CertifiedIcon;
  size: number;
  shape: AvatarShape;
  palette: Palette;
}) {
  const large = size > 60;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: shape === "circle" ? 999 : Math.round(size * 0.22),
        overflow: "hidden",
        border: `${large ? 2 : 1}px solid ${src || !large ? THEME.line : palette.border}`,
        backgroundColor: src ? (shape === "badge" ? "#ffffff" : THEME.tint) : palette.soft,
        // An icon's filled parts take `currentColor`.
        color: palette.text,
        padding: src && shape === "badge" ? Math.round(size * 0.08) : 0,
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
      ) : Icon ? (
        <Icon size={Math.round(size * 0.46)} />
      ) : (
        <div
          style={{
            fontSize: Math.round(size * 0.4),
            fontWeight: 600,
            // Satori reads every style value as a string: no `undefined`.
            ...(large ? { letterSpacing: "-0.02em" } : {}),
          }}
        >
          {initialOf(name)}
        </div>
      )}
    </div>
  );
}

/** Who made it ("By …") and the wordmark. */
function Footer({ actor, palette }: { actor?: FooterActor | null; palette: Palette }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: actor ? "space-between" : "center",
        flexShrink: 0,
        height: 76,
        padding: `0 ${PANEL_PADDING}px`,
        borderTop: `1px solid ${THEME.line}`,
      }}
    >
      {actor && (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Medallion
            src={actor.avatarDataUrl}
            name={actor.name}
            size={38}
            shape={actor.isOrganization ? "square" : "circle"}
            palette={palette}
          />
          {/* Cut at a word to about what fits beside the wordmark (some 12.5px a letter);
              the clamp is for wider letters. */}
          <div
            style={{ display: "flex", alignItems: "center", gap: 7, maxWidth: 350, fontSize: 22 }}
          >
            <span style={{ flexShrink: 0, color: THEME.muted }}>By</span>
            <div
              style={{
                display: "block",
                lineClamp: 1,
                wordBreak: "break-word",
                color: THEME.ink,
                fontWeight: 500,
              }}
            >
              {truncateText(actor.name, 25)}
            </div>
          </div>
        </div>
      )}
      <CertifiedWordmark height={22} />
    </div>
  );
}

/**
 * Shared card (1200×630) for profiles, projects, activities, badges, and
 * lists: a square panel in the middle of the image (see `PANEL`), with few
 * words set large, since apps often show a preview small. A banner shows whole
 * across the panel's top, with the picture beside the kind below it; without
 * one, the picture stands centered above the title.
 */
export function renderEntityCard({
  kind,
  accent,
  title,
  subtitle,
  bannerDataUrl: banner,
  bannerAspect = 3,
  avatarDataUrl,
  avatarShape,
  kindIcon,
  footerActor,
}: EntityCardProps): Promise<ImageResponse> {
  const palette = ACCENTS[accent];
  const bannerHeight = Math.round(COLUMN / bannerAspect);
  const { text: cleanTitle, size: titleSize } = fitTitle(title, COLUMN);
  const cleanSubtitle = subtitle ? truncateText(subtitle, 40) : "";
  // A card with neither a picture nor a banner shows its kind's icon instead.
  const picture = (avatarShape || (!banner && kindIcon)) && (
    <Medallion
      src={avatarDataUrl}
      name={cleanTitle}
      icon={kindIcon}
      // A badge's icon is the badge, often a wordmark: larger, to read in a small preview.
      size={banner ? 80 : avatarShape === "badge" ? 184 : 136}
      shape={avatarShape ?? "square"}
      palette={palette}
    />
  );
  const kindPill = <KindPill kind={kind} palette={palette} />;
  const text = (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: banner ? "flex-start" : "center",
        justifyContent: "center",
        gap: 14,
        textAlign: banner ? "left" : "center",
        // A handle or URL has no spaces to wrap at.
        wordBreak: "break-word",
      }}
    >
      {banner ? (
        // Under a banner the picture sits beside the kind, leaving the title the column's width.
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          {picture}
          {kindPill}
        </div>
      ) : (
        picture
      )}
      {!banner && kindPill}
      <Title text={cleanTitle} size={titleSize} />
      {cleanSubtitle ? (
        <div style={{ display: "block", lineClamp: 1, fontSize: 26, color: THEME.muted }}>
          {cleanSubtitle}
        </div>
      ) : null}
    </div>
  );

  return renderOgImage(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        backgroundColor: THEME.tray,
        fontFamily: THEME.sans,
      }}
    >
      {RINGS.map((radius) => (
        <div
          key={radius}
          style={{
            position: "absolute",
            left: OG_SIZE.width / 2 - radius,
            top: OG_SIZE.height / 2 - radius,
            width: radius * 2,
            height: radius * 2,
            borderRadius: 9999,
            border: `2px solid ${palette.border}`,
          }}
        />
      ))}
      <div
        style={{
          width: PANEL,
          height: PANEL,
          display: "flex",
          flexDirection: "column",
          backgroundColor: THEME.plate,
          borderRadius: 28,
          border: `1px solid ${THEME.line}`,
          overflow: "hidden",
        }}
      >
        {banner ? (
          <div
            style={{
              display: "flex",
              flexShrink: 0,
              width: COLUMN,
              height: bannerHeight,
              margin: `${PANEL_PADDING}px ${PANEL_PADDING}px 0`,
              borderRadius: 16,
              border: `1px solid ${THEME.line}`,
              backgroundColor: THEME.tint,
              overflow: "hidden",
              position: "relative",
            }}
          >
            {/* Whole, whatever its shape, so text in it is never cut; a blurred copy fills the rest. */}
            {/* biome-ignore lint/performance/noImgElement: Satori ImageResponse requires raw <img> */}
            <img
              src={banner}
              alt=""
              width={COLUMN}
              height={bannerHeight}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                filter: "blur(28px)",
                opacity: 0.5,
              }}
            />
            <Picture src={banner} width={COLUMN} height={bannerHeight} fit="contain" />
          </div>
        ) : (
          <div
            style={{ display: "flex", flexShrink: 0, height: 8, backgroundColor: palette.solid }}
          />
        )}

        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            padding: `0 ${PANEL_PADDING}px`,
          }}
        >
          {text}
        </div>

        {/* A bare DID (an author with neither name nor handle) says nothing to a reader. */}
        <Footer
          actor={footerActor?.name.startsWith("did:") ? null : footerActor}
          palette={palette}
        />
      </div>
    </div>,
  );
}
