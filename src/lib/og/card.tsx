import "server-only";

import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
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
      <path
        d="M33.3864 30.5641L38.6253 36.1521L16.718 56.6896C14.6698 58.6101 11.4507 58.5075 9.52987 56.4598L8.2387 55.084L0 46.2953L5.58916 41.0575L13.3574 49.3404L33.3864 30.5641Z"
        fill={fill}
      />
      <path
        d="M76.7696 57.1777C73.7592 55.2962 71.4316 52.6897 69.7937 49.3546C68.1524 46.023 67.3352 42.2599 67.3352 38.0654C67.3352 33.8709 68.1559 30.1114 69.7937 26.7763C71.4316 23.4447 73.7592 20.8382 76.7696 18.9531C79.7799 17.0716 83.2749 16.1309 87.2545 16.1309C91.2342 16.1309 94.715 17.0716 97.7006 18.9531C100.686 20.8347 102.996 23.4554 104.638 26.8152C106.275 30.1751 107.096 33.9806 107.096 38.2246V40.6437H75.3192C75.6942 44.5128 76.9181 47.6074 78.9875 49.9169C81.0569 52.2299 83.8126 53.3829 87.2545 53.3829C89.8899 53.3829 92.1857 52.7639 94.149 51.5296C96.1123 50.2953 97.5768 48.5447 98.5461 46.2882H106.29C104.945 50.4828 102.593 53.8143 99.2323 56.2865C95.8717 58.7586 91.878 59.9965 87.2545 59.9965C83.2749 59.9965 79.7799 59.0557 76.7696 57.1742V57.1777ZM99.112 34.2776C98.5213 30.7303 97.216 27.9222 95.1996 25.8497C93.1833 23.7807 90.5338 22.7445 87.2545 22.7445C83.9753 22.7445 81.3116 23.7807 79.2705 25.8497C77.2259 27.9187 75.9347 30.7268 75.4006 34.2776H99.112Z"
        fill={fill}
      />
      <path
        d="M112.048 17.1211H119.297V24.3678C120.8 21.5243 122.664 19.5225 124.893 18.3696C127.122 17.2166 129.658 16.6366 132.502 16.6366H135.725V23.8833H132.261C128.342 23.8833 125.254 24.8912 123 26.9036C120.747 28.916 119.619 32.3395 119.619 37.1706V58.992H112.048V17.1211Z"
        fill={fill}
      />
      <path
        d="M153.667 4.23697V17.1211H164.781V23.5615H153.667V48.2794C153.667 49.7825 154.003 50.8718 154.675 51.5402C155.347 52.2122 156.433 52.5482 157.936 52.5482H164.781V58.9885H156.327C152.676 58.9885 150.044 58.2104 148.435 56.6543C146.825 55.0982 146.019 52.6013 146.019 49.1671V23.5615H138.367V17.1211H146.019V4.23697H153.67H153.667Z"
        fill={fill}
      />
      <path
        d="M170.367 1.01505H177.937V9.54909H170.367V1.01505ZM170.367 17.1211H178.018V58.9885H170.367V17.1211Z"
        fill={fill}
      />
      <path
        d="M192.868 3.31036C194.478 1.77897 197.11 1.01505 200.761 1.01505H209.215V7.45536H202.37C200.867 7.45536 199.777 7.79135 199.109 8.46332C198.436 9.13529 198.1 10.1928 198.1 11.6428V17.1176H209.215V23.5579H198.1V58.985H190.449V23.5579H182.797V17.1176H190.449V10.8364C190.449 7.34926 191.255 4.83821 192.865 3.30682L192.868 3.31036Z"
        fill={fill}
      />
      <path
        d="M214.259 1.01505H221.83V9.54909H214.259V1.01505ZM214.259 17.1211H221.911V58.9885H214.259V17.1211Z"
        fill={fill}
      />
      <path
        d="M237.645 57.1388C234.639 55.2608 232.318 52.6578 230.68 49.3298C229.042 46.0018 228.225 42.2458 228.225 38.0584C228.225 33.8709 229.042 30.1149 230.68 26.7869C232.318 23.4589 234.639 20.8559 237.645 18.9779C240.652 17.0999 244.14 16.1591 248.116 16.1591C252.092 16.1591 255.566 17.0999 258.545 18.9779C261.523 20.8559 263.833 23.473 265.471 26.8294C267.109 30.1857 267.926 33.9841 267.926 38.221V40.6366H236.195C236.57 44.5022 237.79 47.5897 239.86 49.8957C241.926 52.2051 244.678 53.3581 248.116 53.3581C250.745 53.3581 253.04 52.7427 255 51.5049C256.96 50.2706 258.424 48.527 259.39 46.2706H267.123C265.779 50.458 263.43 53.786 260.076 56.2546C256.719 58.7233 252.733 59.9576 248.116 59.9576C244.144 59.9576 240.652 59.0168 237.645 57.1388ZM259.953 34.2706C259.362 30.7268 258.06 27.9222 256.047 25.8568C254.034 23.7913 251.388 22.7551 248.116 22.7551C244.844 22.7551 242.184 23.7878 240.143 25.8568C238.102 27.9222 236.814 30.7268 236.276 34.2706H259.953Z"
        fill={fill}
      />
      <path
        d="M305.752 58.9885V52.626C304.248 54.9885 302.317 56.7993 299.954 58.0619C297.591 59.3245 294.853 59.954 291.74 59.954C287.658 59.954 284.17 59.0133 281.269 57.1353C278.368 55.2573 276.168 52.6685 274.665 49.3652C273.161 46.0654 272.411 42.2953 272.411 38.0513C272.411 33.8073 273.161 30.0407 274.665 26.7374C276.168 23.4377 278.368 20.8488 281.269 18.9673C284.17 17.0893 287.658 16.1486 291.74 16.1486C297.701 16.1486 302.264 18.4297 305.43 22.9921V1.01505H313V58.9885H305.752ZM302.289 49.1247C304.436 46.359 305.511 42.6702 305.511 38.0548C305.511 33.4394 304.436 29.7471 302.289 26.985C300.141 24.2193 297.025 22.84 292.946 22.84C288.868 22.84 285.67 24.2228 283.522 26.985C281.375 29.7507 280.3 33.4394 280.3 38.0548C280.3 42.6702 281.372 46.3625 283.522 49.1247C285.67 51.8904 288.811 53.2697 292.946 53.2697C297.081 53.2697 300.141 51.8868 302.289 49.1247Z"
        fill={fill}
      />
      <path
        d="M19.9087 33.8355C19.7672 32.5977 19.6894 31.321 19.6894 29.9982C19.6894 25.7542 20.4004 21.924 21.826 18.5075C23.2516 15.0946 25.4413 12.3926 28.3986 10.405C31.3559 8.41733 34.9853 7.41999 39.2868 7.41999C43.5884 7.41999 47.0303 8.61539 49.9345 11.0097C52.8388 13.4005 54.6641 16.534 55.4176 20.4032H63.5643C62.8639 16.481 61.4524 12.9726 59.33 9.88152C57.204 6.79045 54.4235 4.37136 50.9816 2.62423C47.5397 0.877103 43.6414 0.00354004 39.2868 0.00354004C33.3192 0.00354004 28.2217 1.34748 24.0015 4.03537C19.7814 6.72326 16.6083 10.3378 14.4858 14.8824C12.3598 19.4271 11.2986 24.4668 11.2986 30.0018C11.2986 33.7401 11.7938 37.2485 12.7631 40.534L19.9016 33.8391L19.9087 33.8355Z"
        fill={fill}
      />
      <path
        d="M55.8244 37.7365C55.2336 42.1432 53.4578 45.7188 50.5005 48.4598C47.5432 51.2007 43.8077 52.5729 39.2904 52.5729C36.7187 52.5729 34.3946 52.2051 32.3039 51.4942L26.2195 57.1989C29.9728 59.0592 34.3309 59.9894 39.2904 59.9894C43.9138 59.9894 47.9854 59.0203 51.5087 57.0858C55.0285 55.1512 57.8514 52.5022 59.9774 49.1423C62.0998 45.7825 63.4299 41.9805 63.9711 37.733H55.8244V37.7365Z"
        fill={fill}
      />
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
            Ma Earth · GainForest · Silvi · Simocracy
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
  footerActor?: {
    prefix: string;
    name: string;
    avatarDataUrl?: string | null;
  } | null;
  /** Concise meta items shown in the bottom-left footer when no `footerActor` is set. */
  footerMeta?: string[];
  pathLabel?: string;
};

/**
 * Shared Warm Stone Plate card (1200×630) for profiles, projects, activities,
 * badges, and lists.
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
  pathLabel = "certified.app",
}: EntityCardProps): Promise<ImageResponse> {
  const palette = ACCENTS[accent];
  const hasCover = Boolean(coverDataUrl);
  const hasBanner = Boolean(bannerDataUrl);
  const cleanTitle = truncateText(title, hasCover ? 76 : 92) || "Certified";
  const cleanSubtitle = subtitle ? truncateText(subtitle, 64) : "";
  const cleanDescription = description
    ? truncateText(description, hasCover ? 150 : hasBanner ? 145 : 195)
    : "";
  const cleanMeta = eyebrowMeta ? truncateText(eyebrowMeta, 42) : "";
  const headingSize = titleFontSize(cleanTitle, hasCover || Boolean(avatarShape));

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
        {hasBanner && bannerDataUrl ? (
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
            {/* biome-ignore lint/performance/noImgElement: Satori ImageResponse requires raw <img> */}
            <img
              src={bannerDataUrl}
              alt=""
              width={1160}
              height={148}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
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

        {/* Inner body + footer */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: hasBanner ? "26px 52px 34px 52px" : "38px 52px 34px 52px",
          }}
        >
          {/* Header row (when there's no banner pill) */}
          {!hasBanner && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                width: "100%",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 14px",
                    borderRadius: 999,
                    backgroundColor: palette.soft,
                    border: `1px solid ${palette.border}`,
                    fontFamily: THEME.mono,
                    fontSize: 15,
                    fontWeight: 500,
                    letterSpacing: "0.05em",
                    color: palette.text,
                  }}
                >
                  <div
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      backgroundColor: palette.solid,
                    }}
                  />
                  {kind}
                </div>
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

          {/* Main content area */}
          {hasCover && coverDataUrl ? (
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
                <div
                  style={{
                    fontSize: headingSize,
                    fontWeight: 600,
                    lineHeight: 1.12,
                    letterSpacing: "-0.03em",
                    color: THEME.ink,
                  }}
                >
                  {cleanTitle}
                </div>
                {cleanSubtitle && (
                  <div
                    style={{
                      fontFamily: THEME.mono,
                      fontSize: 18,
                      color: THEME.muted,
                    }}
                  >
                    {cleanSubtitle}
                  </div>
                )}
                {cleanDescription && (
                  <div
                    style={{
                      fontSize: 22,
                      fontWeight: 400,
                      lineHeight: 1.45,
                      color: THEME.body,
                    }}
                  >
                    {cleanDescription}
                  </div>
                )}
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
                {/* biome-ignore lint/performance/noImgElement: Satori ImageResponse requires raw <img> */}
                <img
                  src={coverDataUrl}
                  alt=""
                  width={390}
                  height={316}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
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
                {/* Avatar or Badge icon medallion */}
                <div
                  style={{
                    width: 108,
                    height: 108,
                    borderRadius: avatarShape === "circle" ? 999 : 22,
                    overflow: "hidden",
                    border: `2px solid ${avatarDataUrl ? THEME.line : palette.border}`,
                    backgroundColor: avatarDataUrl
                      ? avatarShape === "badge"
                        ? "#ffffff"
                        : THEME.tint
                      : palette.soft,
                    padding: avatarDataUrl && avatarShape === "badge" ? 8 : 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {avatarDataUrl ? (
                    // biome-ignore lint/performance/noImgElement: Satori ImageResponse requires raw <img>
                    <img
                      src={avatarDataUrl}
                      alt=""
                      width={108}
                      height={108}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: avatarShape === "badge" ? "contain" : "cover",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        fontSize: 38,
                        fontWeight: 600,
                        letterSpacing: "-0.02em",
                        color: palette.text,
                      }}
                    >
                      {initialOf(cleanTitle)}
                    </div>
                  )}
                </div>

                {/* Title + handle/kind */}
                <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
                  {hasBanner && (
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "5px 12px",
                          borderRadius: 999,
                          backgroundColor: palette.soft,
                          border: `1px solid ${palette.border}`,
                          fontFamily: THEME.mono,
                          fontSize: 14,
                          fontWeight: 500,
                          letterSpacing: "0.05em",
                          color: palette.text,
                        }}
                      >
                        <div
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 999,
                            backgroundColor: palette.solid,
                          }}
                        />
                        {kind}
                      </div>
                      {cleanMeta && (
                        <div
                          style={{
                            fontFamily: THEME.mono,
                            fontSize: 14,
                            color: THEME.muted,
                          }}
                        >
                          {cleanMeta}
                        </div>
                      )}
                    </div>
                  )}
                  <div
                    style={{
                      fontSize: headingSize,
                      fontWeight: 600,
                      lineHeight: 1.1,
                      letterSpacing: "-0.03em",
                      color: THEME.ink,
                    }}
                  >
                    {cleanTitle}
                  </div>
                  {cleanSubtitle && (
                    <div
                      style={{
                        fontFamily: THEME.mono,
                        fontSize: 21,
                        color: THEME.muted,
                      }}
                    >
                      {cleanSubtitle}
                    </div>
                  )}
                </div>
              </div>

              {cleanDescription && (
                <div
                  style={{
                    fontSize: 24,
                    fontWeight: 400,
                    lineHeight: 1.45,
                    color: THEME.body,
                    maxWidth: 980,
                  }}
                >
                  {cleanDescription}
                </div>
              )}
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
              <div
                style={{
                  fontSize: headingSize,
                  fontWeight: 600,
                  lineHeight: 1.12,
                  letterSpacing: "-0.03em",
                  color: THEME.ink,
                }}
              >
                {cleanTitle}
              </div>
              {cleanSubtitle && (
                <div style={{ fontFamily: THEME.mono, fontSize: 20, color: THEME.muted }}>
                  {cleanSubtitle}
                </div>
              )}
              {cleanDescription && (
                <div
                  style={{
                    fontSize: 24,
                    fontWeight: 400,
                    lineHeight: 1.45,
                    color: THEME.body,
                  }}
                >
                  {cleanDescription}
                </div>
              )}
            </div>
          )}

          {/* Bottom footer bar */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: `1px solid ${THEME.line}`,
              paddingTop: 20,
            }}
          >
            {footerActor ? (
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 999,
                    overflow: "hidden",
                    border: `1px solid ${THEME.line}`,
                    backgroundColor: palette.soft,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {footerActor.avatarDataUrl ? (
                    // biome-ignore lint/performance/noImgElement: Satori ImageResponse requires raw <img>
                    <img
                      src={footerActor.avatarDataUrl}
                      alt=""
                      width={36}
                      height={36}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : (
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: palette.text,
                      }}
                    >
                      {initialOf(footerActor.name)}
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 19 }}>
                  <span style={{ color: THEME.muted }}>{footerActor.prefix}</span>
                  <span style={{ color: THEME.ink, fontWeight: 500 }}>
                    {truncateText(footerActor.name, 48)}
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
                {(footerMeta && footerMeta.length > 0
                  ? footerMeta
                  : ["Projects", "Badges", "Endorsements"]
                ).map((item, idx) => (
                  <div key={item} style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    {idx > 0 && <span style={{ color: THEME.lineStrong }}>·</span>}
                    <span>{truncateText(item, 36)}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ fontFamily: THEME.mono, fontSize: 17, color: THEME.muted }}>
              {truncateText(pathLabel, 44)}
            </div>
          </div>
        </div>
      </div>
    </div>,
  );
}
