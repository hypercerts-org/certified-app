import type { Metadata } from "next";
import { Geist_Mono, Instrument_Sans } from "next/font/google";
import type { ReactNode } from "react";

import { Providers } from "@/components/providers";
import { DEFAULT_OG_IMAGE, SITE_NAME, SITE_URL } from "@/lib/seo";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

import "./globals.css";

// Shared faces matching hypercerts.org v2: Instrument Sans for UI & display
// hierarchy, Geist Mono for labels, handles, AT-URIs, and tabular metadata.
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
  "Your profile, your work, and your supporters in one portable AT Protocol account, recognized across the Hypercerts network.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: DEFAULT_DESCRIPTION,
  openGraph: {
    title: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    siteName: SITE_NAME,
    type: "website",
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE.url],
  },
};

// Root layout: theme, design system and providers only. Site chrome lives
// in the (site) route group.
export default function RootLayout({ children }: { children: ReactNode }) {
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
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
