// The root layout: fonts, theme, analytics and the providers around every page.

import type { Metadata } from "next";
import {
  Geist_Mono,
  IBM_Plex_Mono,
  IBM_Plex_Sans,
  Instrument_Sans,
  Inter,
  JetBrains_Mono,
  Jost,
  Lora,
  Newsreader,
  Plus_Jakarta_Sans,
  Space_Grotesk,
} from "next/font/google";
import type { ReactNode } from "react";

import { Providers } from "@/components/layout/providers";
import { THEME_INIT_SCRIPT } from "@/lib/look/theme";
import { getMetadataBaseUrl, SITE_NAME } from "@/server/seo/metadata";
import {
  ANALYTICS_INIT_SCRIPT,
  ANALYTICS_SCRIPT_PATH,
  getPlausibleConfig,
} from "@/server/telemetry/analytics";

import "./globals.css";
import "./looks.css";

// Shared faces matching hypercerts.org v2: Instrument Sans for all text,
// Geist Mono only for identifiers (DIDs, AT-URIs, codes, wallet addresses).
// next/font self-hosts them at build time so no request goes to Google.
const instrument = Instrument_Sans({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-instrument",
  display: "swap",
});
const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

// Optional faces for built-in styles (src/app/looks.css). Not preloaded: a
// browser downloads them only when a user picks a style or opens Appearance.
const jost = Jost({
  subsets: ["latin"],
  variable: "--font-jost",
  display: "swap",
  preload: false,
});
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
  preload: false,
});
const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
  preload: false,
});
const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
  preload: false,
});
const newsreader = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-newsreader",
  display: "swap",
  preload: false,
});
const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  display: "swap",
  preload: false,
});
const lora = Lora({
  subsets: ["latin"],
  variable: "--font-lora",
  display: "swap",
  preload: false,
});
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
  preload: false,
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
  preload: false,
});

const fontVariables = [
  instrument.variable,
  geistMono.variable,
  jost.variable,
  inter.variable,
  ibmPlexSans.variable,
  ibmPlexMono.variable,
  newsreader.variable,
  plusJakarta.variable,
  lora.variable,
  spaceGrotesk.variable,
  jetbrainsMono.variable,
].join(" ");

const DEFAULT_DESCRIPTION =
  "Personal and organization accounts for projects, funding history, badges, and endorsements — synced across Ma Earth, GainForest, Silvi, and Simocracy.";

export const metadata: Metadata = {
  metadataBase: getMetadataBaseUrl(),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: DEFAULT_DESCRIPTION,
  openGraph: {
    title: `${SITE_NAME} | One account. Your data.`,
    description: DEFAULT_DESCRIPTION,
    siteName: SITE_NAME,
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} | One account. Your data.`,
    description: DEFAULT_DESCRIPTION,
  },
};

// Root layout: theme, design system and providers only. Site chrome lives
// in the (site) route group.
export default function RootLayout({ children }: { children: ReactNode }) {
  const analyticsEnabled = Boolean(getPlausibleConfig());

  return (
    <html lang="en" data-hc-theme="certified" suppressHydrationWarning className={fontVariables}>
      <head>
        <link rel="preconnect" href="https://cdn.bsky.app" />
        <link rel="dns-prefetch" href="https://cdn.bsky.app" />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static theme bootstrap prevents dark-mode flash */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {analyticsEnabled && (
          <>
            <script async src={ANALYTICS_SCRIPT_PATH} />
            {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static Plausible v3 init targeting first-party proxy */}
            <script dangerouslySetInnerHTML={{ __html: ANALYTICS_INIT_SCRIPT }} />
          </>
        )}
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
