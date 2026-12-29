# Before and after screenshots

For a change to how pages are built, such as replacing CSS with a toolkit component or Tailwind. It compares each page in `pages.spec.ts` on a computer and a phone, light and dark, and once in the Bauhaus look. It shows every difference, down to a color that is a single step off, so that each one is a choice: moving to a standard margin is fine, an accident is not. Up to 250 pixels are ignored, as the edges of text and round pictures flicker.

```bash
pnpm screens:before   # on the code from before your change
pnpm screens          # after it
pnpm screens:report   # see what differs, side by side or with a slider
```

Add `-g settings` to take only the pages with that in their name. The dev server starts by itself, or the one you have running is used.

**The first time:** `pnpm exec playwright install chromium`.

**Pages that need an account** are skipped until you sign in: start Valkey (`docker compose up -d`, see the README's "Sign-in"), run `pnpm dev`, then `pnpm screens:sign-in`, sign in and close the window. The session is saved in `screens/.auth.json`, which git ignores. Use a test account.

The pages show live data, so take both sets shortly after each other. They aren't in git, and CI doesn't run this. Maps and the landing page's moving drawings are left out (`hide.css`).

A new page, or a state worth keeping (an open dialog, an error), gets a line in `pages.spec.ts`.
