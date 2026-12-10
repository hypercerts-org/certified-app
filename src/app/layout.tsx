import type { Metadata } from "next";
import { Geist_Mono, Instrument_Sans } from "next/font/google";
import type { ReactNode } from "react";

import { Providers } from "@/components/providers";
import { ANALYTICS_INIT_SCRIPT, ANALYTICS_SCRIPT_PATH, plausibleConfig } from "@/lib/analytics";
import { metadataBaseUrl, SITE_NAME } from "@/lib/seo";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

import "./globals.css";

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

const DEFAULT_DESCRIPTION =
  "Personal and organization accounts for projects, funding history, badges, and endorsements — synced across Ma Earth, GainForest, Silvi, and Simocracy.";

export const metadata: Metadata = {
  metadataBase: metadataBaseUrl(),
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
  const analyticsEnabled = Boolean(plausibleConfig());

  return (
    <html
      lang="en"
      data-hc-theme="certified"
      suppressHydrationWarning
      className={`${instrument.variable} ${geistMono.variable}`}
    >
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
