import { Geist_Mono, Instrument_Sans } from "next/font/google";
import type { ReactNode } from "react";

// Landing-only faces matching hypercerts.org v2: Instrument Sans at a calm
// single weight (420) for editorial hierarchy, paired with Geist Mono for
// section indices, handles, AT-URIs, and tabular numerals. Scoped to /welcome
// so the authenticated app keeps its own Inter + Noto Serif typography.
const instrument = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export default function WelcomeLayout({ children }: { children: ReactNode }) {
  return <div className={`${instrument.variable} ${geistMono.variable}`}>{children}</div>;
}
