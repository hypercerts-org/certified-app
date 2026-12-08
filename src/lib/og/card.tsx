import "server-only";

import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import { CERTIFIED_PATHS } from "@/components/wordmark";
import { APPS } from "@/lib/apps";
import { loadHeroAppLogos, loadOgFonts } from "./assets";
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
  night: "#0d1210",
  nightElevated: "#161d1a",
  nightLine: "rgba(255, 255, 255, 0.14)",
  mist: "#b4beb9",
  mineralLight: "#9ad2d4",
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

function CertifiedWordmark({
  tone = "dark",
  height = 28,
}: {
  tone?: "dark" | "light";
  height?: number;
}) {
  const fill = tone === "light" ? "#ffffff" : THEME.ink;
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

/** Root default and `/welcome` landing hero social preview card (1200×630). */
export async function renderBrandHeroCard(): Promise<ImageResponse> {
  const heroApps = await loadHeroAppLogos();
  const pillars = [
    { label: "Projects", color: "#1fb88d" },
    { label: "Funding", color: "#e57654" },
    { label: "Endorsements", color: "#e0a543" },
    { label: "Badges", color: "#808ee8" },
  ];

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
          justifyContent: "space-between",
          backgroundColor: THEME.night,
          backgroundImage:
            "radial-gradient(circle at 78% 42%, rgba(15, 110, 116, 0.56) 0%, rgba(15, 110, 116, 0.16) 40%, rgba(13, 18, 16, 0) 72%), radial-gradient(circle at 14% 92%, rgba(15, 122, 92, 0.24) 0%, rgba(13, 18, 16, 0) 52%)",
          borderRadius: 24,
          border: "1px solid rgba(255, 255, 255, 0.1)",
          padding: "38px 48px 32px 48px",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* Subtle guilloché-inspired concentric seal arcs behind passport */}
        <svg
          width={560}
          height={560}
          viewBox="0 0 560 560"
          fill="none"
          aria-hidden="true"
          style={{ position: "absolute", right: -40, top: 10, opacity: 0.22 }}
        >
          <circle cx="280" cy="280" r="260" stroke="#7ac4c7" strokeWidth="1" />
          <circle
            cx="280"
            cy="280"
            r="220"
            stroke="#7ac4c7"
            strokeWidth="1"
            strokeDasharray="5 7"
          />
          <circle cx="280" cy="280" r="180" stroke="#7ac4c7" strokeWidth="1" />
          <circle
            cx="280"
            cy="280"
            r="140"
            stroke="#7ac4c7"
            strokeWidth="1"
            strokeDasharray="3 6"
          />
          <circle cx="280" cy="280" r="100" stroke="#7ac4c7" strokeWidth="1" />
        </svg>

        {/* Top bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <CertifiedWordmark tone="light" height={28} />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "6px 14px",
              borderRadius: 999,
              border: `1px solid ${THEME.nightLine}`,
              backgroundColor: "rgba(255, 255, 255, 0.06)",
              fontFamily: THEME.mono,
              fontSize: 13,
              letterSpacing: "0.06em",
              color: THEME.mineralLight,
            }}
          >
            <div
              style={{
                width: 7,
                height: 7,
                borderRadius: 999,
                backgroundColor: "#5eead4",
              }}
            />
            BUILT ON AT PROTOCOL
          </div>
        </div>

        {/* Two-column landing hero composition */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 36,
            width: "100%",
            flex: 1,
          }}
        >
          {/* Left: Hero headline + subline */}
          <div style={{ display: "flex", flexDirection: "column", gap: 18, width: 510 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <div
                style={{
                  fontSize: 66,
                  fontWeight: 500,
                  lineHeight: 1.04,
                  letterSpacing: "-0.035em",
                  color: "#ffffff",
                }}
              >
                One account.
              </div>
              <div
                style={{
                  fontSize: 66,
                  fontWeight: 500,
                  lineHeight: 1.04,
                  letterSpacing: "-0.035em",
                  color: THEME.mineralLight,
                }}
              >
                Your data.
              </div>
            </div>
            <div
              style={{
                fontSize: 21,
                fontWeight: 400,
                lineHeight: 1.45,
                color: "#cad2ce",
              }}
            >
              Sign in to apps across the open network. Your projects, funding history, and
              endorsements work across apps, and stay yours.
            </div>
          </div>

          {/* Right: Certified Account Passport + connected app tiles */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              width: 500,
            }}
          >
            {/* Passport card */}
            <div
              style={{
                width: "100%",
                display: "flex",
                flexDirection: "column",
                gap: 14,
                padding: "20px 22px",
                borderRadius: 18,
                backgroundColor: "rgba(18, 27, 25, 0.88)",
                border: "1px solid rgba(255, 255, 255, 0.16)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: "100%",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontFamily: THEME.mono,
                    fontSize: 13,
                    color: "#c7d4d0",
                  }}
                >
                  <div
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 999,
                      backgroundColor: "#5eead4",
                    }}
                  />
                  Your Certified account
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {pillars.map((pillar) => (
                    <div
                      key={pillar.label}
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        backgroundColor: pillar.color,
                      }}
                    />
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    fontFamily: THEME.mono,
                    fontSize: 25,
                    fontWeight: 500,
                    letterSpacing: "-0.02em",
                  }}
                >
                  <span style={{ color: "#ffffff" }}>your-org</span>
                  <span style={{ color: "#7ba9ab" }}>.certified.one</span>
                </div>
                <div style={{ fontSize: 14, color: "#9ba8a3" }}>
                  Portable AT Protocol identity · bring your own domain anytime
                </div>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {pillars.map((pillar) => (
                  <div
                    key={pillar.label}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "5px 11px",
                      borderRadius: 999,
                      backgroundColor: "rgba(255, 255, 255, 0.06)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      fontSize: 13,
                      fontWeight: 500,
                      color: "#e6ebe8",
                    }}
                  >
                    <div
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        backgroundColor: pillar.color,
                      }}
                    />
                    {pillar.label}
                  </div>
                ))}
              </div>
            </div>

            {/* Dashed connector tree */}
            <svg width={500} height={36} viewBox="0 0 500 36" fill="none" aria-hidden="true">
              <path
                d="M250 0 L250 32 M250 16 L80 16 L80 32 M250 16 L420 16 L420 32"
                stroke="rgba(153, 246, 228, 0.55)"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <circle cx="80" cy="32" r="3.5" fill="#5eead4" />
              <circle cx="250" cy="32" r="3.5" fill="#5eead4" />
              <circle cx="420" cy="32" r="3.5" fill="#5eead4" />
            </svg>

            {/* Connected app tiles */}
            <div style={{ display: "flex", gap: 12, width: "100%" }}>
              {heroApps.map((app) => (
                <div
                  key={app.name}
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    padding: "12px 13px",
                    borderRadius: 14,
                    backgroundColor: "rgba(18, 27, 25, 0.82)",
                    border: "1px solid rgba(255, 255, 255, 0.14)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                    <div
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 6,
                        overflow: "hidden",
                        backgroundColor: "#ffffff",
                        display: "flex",
                        flexShrink: 0,
                      }}
                    >
                      {/* biome-ignore lint/performance/noImgElement: Satori ImageResponse requires raw <img> */}
                      <img
                        src={app.logoDataUrl}
                        alt=""
                        width={24}
                        height={24}
                        style={{ width: "100%", height: "100%", objectFit: "cover" }}
                      />
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 500, color: "#ffffff" }}>
                      {app.name}
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                    }}
                  >
                    <div style={{ fontSize: 11, color: "#9ba8a3" }}>{app.category}</div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                        fontFamily: THEME.mono,
                        fontSize: 10,
                        color: "#5eead4",
                      }}
                    >
                      <div
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 999,
                          backgroundColor: "#5eead4",
                        }}
                      />
                      Synced
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: `1px solid ${THEME.nightLine}`,
            paddingTop: 18,
          }}
        >
          <div style={{ fontSize: 15, color: THEME.mist }}>
            {APPS.map((app) => app.name).join(" · ")}
          </div>
          <div style={{ fontFamily: THEME.mono, fontSize: 16, color: THEME.mist }}>
            certified.app
          </div>
        </div>
      </div>
    </div>,
  );
}

/** Dedicated social preview card for `/graph` (1200×630). */
export function renderGraphHeroCard(): Promise<ImageResponse> {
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
          justifyContent: "space-between",
          backgroundColor: THEME.night,
          backgroundImage:
            "radial-gradient(circle at 80% 48%, rgba(79, 95, 194, 0.38) 0%, rgba(15, 110, 116, 0.22) 38%, rgba(13, 18, 16, 0) 72%)",
          borderRadius: 24,
          border: "1px solid rgba(255, 255, 255, 0.1)",
          padding: "46px 56px 38px 56px",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* Top row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "8px 16px",
              borderRadius: 999,
              border: "1px solid rgba(128, 142, 232, 0.35)",
              backgroundColor: "rgba(79, 95, 194, 0.18)",
              fontFamily: THEME.mono,
              fontSize: 15,
              letterSpacing: "0.06em",
              color: "#c5ccff",
            }}
          >
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: 999,
                backgroundColor: "#808ee8",
              }}
            />
            TRUST GRAPH
          </div>
          <CertifiedWordmark tone="light" height={28} />
        </div>

        {/* Main split: copy on left, constellation graphic on right */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 36,
            width: "100%",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 18, width: 610 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <div
                style={{
                  fontSize: 66,
                  fontWeight: 500,
                  lineHeight: 1.06,
                  letterSpacing: "-0.035em",
                  color: "#ffffff",
                }}
              >
                Who vouches
              </div>
              <div
                style={{
                  fontSize: 66,
                  fontWeight: 500,
                  lineHeight: 1.06,
                  letterSpacing: "-0.035em",
                  color: "#b7c0ff",
                }}
              >
                for whom.
              </div>
            </div>
            <div
              style={{
                fontSize: 24,
                fontWeight: 400,
                lineHeight: 1.45,
                color: "#cad2ce",
              }}
            >
              Explore endorsements, trusted evaluators, and badges across the Certified network.
            </div>
          </div>

          <svg width={400} height={340} viewBox="0 0 400 340" fill="none" aria-hidden="true">
            {/* Concentric orbits */}
            <circle cx="205" cy="170" r="148" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <circle
              cx="205"
              cy="170"
              r="98"
              stroke="rgba(255,255,255,0.1)"
              strokeWidth="1"
              strokeDasharray="4 6"
            />
            {/* Edges */}
            <line
              x1="205"
              y1="170"
              x2="96"
              y2="88"
              stroke="#808ee8"
              strokeOpacity="0.65"
              strokeWidth="2"
            />
            <line
              x1="205"
              y1="170"
              x2="322"
              y2="94"
              stroke="#62bcc0"
              strokeOpacity="0.65"
              strokeWidth="2"
            />
            <line
              x1="205"
              y1="170"
              x2="316"
              y2="248"
              stroke="#808ee8"
              strokeOpacity="0.55"
              strokeWidth="2"
            />
            <line
              x1="205"
              y1="170"
              x2="106"
              y2="262"
              stroke="#62bcc0"
              strokeOpacity="0.55"
              strokeWidth="2"
            />
            <line
              x1="96"
              y1="88"
              x2="216"
              y2="42"
              stroke="#808ee8"
              strokeOpacity="0.38"
              strokeWidth="1.5"
            />
            <line
              x1="216"
              y1="42"
              x2="322"
              y2="94"
              stroke="#62bcc0"
              strokeOpacity="0.38"
              strokeWidth="1.5"
            />
            <line
              x1="322"
              y1="94"
              x2="366"
              y2="176"
              stroke="#62bcc0"
              strokeOpacity="0.38"
              strokeWidth="1.5"
            />
            <line
              x1="366"
              y1="176"
              x2="316"
              y2="248"
              stroke="#808ee8"
              strokeOpacity="0.38"
              strokeWidth="1.5"
            />
            <line
              x1="96"
              y1="88"
              x2="48"
              y2="176"
              stroke="#62bcc0"
              strokeOpacity="0.35"
              strokeWidth="1.5"
            />
            <line
              x1="48"
              y1="176"
              x2="106"
              y2="262"
              stroke="#808ee8"
              strokeOpacity="0.35"
              strokeWidth="1.5"
            />
            <line
              x1="106"
              y1="262"
              x2="218"
              y2="302"
              stroke="#62bcc0"
              strokeOpacity="0.35"
              strokeWidth="1.5"
            />
            <line
              x1="218"
              y1="302"
              x2="316"
              y2="248"
              stroke="#808ee8"
              strokeOpacity="0.35"
              strokeWidth="1.5"
            />
            {/* Secondary nodes */}
            <circle cx="216" cy="42" r="10" fill="#161d1a" stroke="#9ad2d4" strokeWidth="2" />
            <circle cx="366" cy="176" r="9" fill="#161d1a" stroke="#808ee8" strokeWidth="2" />
            <circle cx="48" cy="176" r="9" fill="#161d1a" stroke="#9ad2d4" strokeWidth="2" />
            <circle cx="218" cy="302" r="10" fill="#161d1a" stroke="#808ee8" strokeWidth="2" />
            {/* Primary nodes */}
            <circle cx="96" cy="88" r="18" fill="#1e2438" stroke="#808ee8" strokeWidth="2.5" />
            <circle cx="322" cy="94" r="16" fill="#132a2c" stroke="#62bcc0" strokeWidth="2.5" />
            <circle cx="316" cy="248" r="17" fill="#1e2438" stroke="#808ee8" strokeWidth="2.5" />
            <circle cx="106" cy="262" r="15" fill="#132a2c" stroke="#62bcc0" strokeWidth="2.5" />
            {/* Focal hub */}
            <circle cx="205" cy="170" r="34" fill="#4f5fc2" fillOpacity="0.24" />
            <circle cx="205" cy="170" r="24" fill="#0f6e74" stroke="#ffffff" strokeWidth="3" />
          </svg>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: `1px solid ${THEME.nightLine}`,
            paddingTop: 20,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                fontSize: 17,
                color: "#e6ebe8",
              }}
            >
              <div style={{ width: 9, height: 9, borderRadius: 999, backgroundColor: "#808ee8" }} />
              <span>Endorsements</span>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                fontSize: 17,
                color: "#e6ebe8",
              }}
            >
              <div style={{ width: 9, height: 9, borderRadius: 999, backgroundColor: "#62bcc0" }} />
              <span>Badges</span>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                fontSize: 17,
                color: "#e6ebe8",
              }}
            >
              <div style={{ width: 9, height: 9, borderRadius: 999, backgroundColor: "#1fb88d" }} />
              <span>Trusted Evaluators</span>
            </div>
          </div>
          <div style={{ fontFamily: THEME.mono, fontSize: 17, color: THEME.mist }}>
            certified.app/graph
          </div>
        </div>
      </div>
    </div>,
  );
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
              <CertifiedWordmark tone="dark" height={22} />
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
              <CertifiedWordmark tone="dark" height={26} />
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
