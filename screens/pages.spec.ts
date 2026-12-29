// Compares each page with its screenshot from before a change (README.md).

import { existsSync } from "node:fs";
import { test as base, expect, type Page } from "@playwright/test";

const SIGNED_IN = "screens/.auth.json";

/** Shown while a part of the page is still loading. A map waits until it is scrolled to. */
const PLACEHOLDER = '[class*="animate-pulse"]:not(.location-map *), [class*="--loading"]';

const PROFILE = "/dunbar-spring-neig.certified.one";
const PROJECT = "/did:plc:lcsyy6cbao2mt5aiij4chmrg/project/3mlej4zsugc2u";

const PAGES = {
  welcome: "/welcome",
  "sign-in": "/sign-in",
  help: "/help",
  privacy: "/privacy",
  "explore-projects": "/explore/projects",
  "explore-accounts": "/explore/accounts",
  profile: PROFILE,
  "profile-projects": `${PROFILE}/projects`,
  "profile-badges": `${PROFILE}/badges`,
  "profile-followers": `${PROFILE}/followers`,
  project: PROJECT,
  "project-activities": `${PROJECT}/activities`,
  "project-funding": `${PROJECT}/funding`,
};

const SIGNED_IN_PAGES = {
  settings: "/settings",
  "settings-profile": "/settings/profile",
  "settings-appearance": "/settings/appearance",
  "settings-groups": "/settings/groups",
  workspace: "/workspace",
};

/** Under the signed-in account's own workspace address. */
const WORKSPACE_PAGES = {
  "workspace-projects": "/projects",
  "workspace-new-project": "/projects/new-project",
  "workspace-badges": "/badges",
  "workspace-new-badge": "/badges/new",
  "workspace-endorsements": "/endorsements",
  "workspace-lists": "/lists",
  "workspace-followers": "/followers",
  "workspace-profile": "/profile",
  "workspace-groups": "/groups",
  "workspace-new-group": "/groups/new",
};

const test = base.extend<{ savedSettings: Record<string, string> }>({
  savedSettings: [{}, { option: true }],
  page: async ({ page, savedSettings }, use) => {
    await page.addInitScript((settings) => {
      for (const [key, value] of Object.entries(settings)) localStorage.setItem(key, value);
    }, savedSettings);
    await use(page);
  },
});

async function comparePage(page: Page, name: string, path: string) {
  await page.goto(path, { waitUntil: "networkidle" });
  await expect(page.locator(PLACEHOLDER)).toHaveCount(0);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
}

for (const [name, path] of Object.entries(PAGES)) {
  test(name, ({ page }) => comparePage(page, name, path));
}

test.describe("signed in", () => {
  test.skip(!existsSync(SIGNED_IN), "Sign in first: pnpm screens:sign-in");
  test.use({ storageState: existsSync(SIGNED_IN) ? SIGNED_IN : undefined });

  for (const [name, path] of Object.entries(SIGNED_IN_PAGES)) {
    test(name, ({ page }) => comparePage(page, name, path));
  }
  for (const [name, path] of Object.entries(WORKSPACE_PAGES)) {
    test(name, async ({ page }) => {
      await page.goto("/workspace");
      await page.waitForURL("**/did:*/workspace");
      await comparePage(page, name, page.url() + path);
    });
  }
});
