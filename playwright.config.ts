// The before/after screenshots of the app's pages (screens/README.md): each
// page on a computer and a phone, light and dark, and once in another look.

import { defineConfig, devices } from "@playwright/test";
import { LOOK_STORAGE_KEY, type LookId } from "@/lib/look/look-data";
import { THEME_STORAGE_KEY, type ThemeMode } from "@/lib/look/theme";

// Local sign-in only works on this address (src/server/auth/config.ts).
const origin = "http://127.0.0.1:3000";

const desktop = devices["Desktop Chrome"];
const phone = devices["Pixel 7"];

const variant = (name: string, device: typeof desktop, mode: ThemeMode, look?: LookId) => ({
  name,
  use: {
    ...device,
    savedSettings: { [THEME_STORAGE_KEY]: mode, ...(look && { [LOOK_STORAGE_KEY]: look }) },
  },
});

export default defineConfig<{ savedSettings: Record<string, string> }>({
  testDir: "screens",
  snapshotPathTemplate: "screens/before/{projectName}/{arg}{ext}",
  outputDir: "test-results",
  reporter: [["list"], ["html", { open: "never" }]],
  fullyParallel: true,
  workers: 4,
  timeout: 90_000,
  use: { baseURL: origin, contextOptions: { reducedMotion: "reduce" } },
  expect: {
    timeout: 40_000,
    // Exact colors: Playwright's default would hide a slightly wrong token. The
    // pixels are for the edges of text and round pictures, which flicker.
    toHaveScreenshot: { threshold: 0, maxDiffPixels: 250, stylePath: "screens/hide.css" },
  },
  projects: [
    variant("desktop-light", desktop, "light"),
    variant("desktop-dark", desktop, "dark"),
    variant("phone-light", phone, "light"),
    variant("phone-dark", phone, "dark"),
    variant("desktop-bauhaus", desktop, "light", "bauhaus"),
  ],
  webServer: { command: "pnpm dev", url: `${origin}/help`, reuseExistingServer: true },
});
