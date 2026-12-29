# Design system

How certified.app looks, and the few values it is built from. Every page
uses these and nothing else: when something new seems to need a size, a gap
or a color outside them, change the system here (and in the theme block of
`src/app/globals.css`), never the one page.

The tokens live in the `[data-hc-theme="certified"]` block at the top of
`src/app/globals.css` (and its dark variant below it). They override the
Hypercerts UI toolkit's Certified theme, which is sized for marketing pages;
the app is an application, and its look is deliberate (decided for PR #299:
it moves into `hypercerts-design` as a theme of its own later). The landing
page (`/welcome`, `src/app/landing.css`) is an editorial page with a system
of its own and is outside this one.

`src/app/design-tokens.unit.test.ts` keeps it that way: outside the theme block,
it fails on a literal color, font size, letter spacing, gap, padding,
margin, radius, shadow, underline offset, numeric weight, font family or
duration in `globals.css` and `network.css`.

Built-in visual styles ("looks", selectable in Settings → Appearance) live in
`src/app/looks.css` and override only the allowlisted `--hc-*` and app tokens
under `:root[data-hc-theme="certified"][data-hc-look="<id>"]` (keeping
provenance accents intact and never touching toolkit component internals).
`src/app/looks.unit.test.ts` enforces token completeness, Certified preview parity,
and WCAG AA contrast in both light and dark modes.

## How to style something

1. **A toolkit component**, if there is one. If it almost fits, it gets a
   variant in the toolkit (`docs/toolkit-gaps.md`), not an override here.
2. **Tailwind classes** in a small component of our own.
3. **A CSS rule** only for what neither can reach: the map and the text
   editor, whose HTML isn't ours, and animations.

The toolkit holds the basic parts nearly every interface uses: a button, a
select, a card, a dialog. If one of those is missing, suggest it in
`docs/toolkit-gaps.md`. What is built from them, such as a settings row, is up
to each app and stays here.

Tailwind reads the same tokens as the toolkit, through its theme:

| For     | Use                                                                         |
| ------- | --------------------------------------------------------------------------- |
| Color   | `text-ink`, `text-copy`, `text-muted`, `bg-page`, `bg-panel`, `border-line` |
| Type    | `text-hc-body`, `text-hc-body-sm`, `text-hc-label`, `font-hc-medium`        |
| Spacing | Tailwind's own scale: `gap-4` is 16px, the same as `--space-4`              |
| Corners | `rounded-hc-control`, `rounded-hc-tag`, `rounded-hc-pill`                   |

Prefer the standard step over an exact old value: 14px of padding becomes
`p-3` or `p-4`, not `p-[14px]`. Tailwind's stock colors (`bg-blue-500`) don't
exist here. A look or dark mode changes the token, never the class.

The rules in `globals.css` win over any Tailwind class, so an element that
moves to Tailwind loses its rules in the same change. The CSS only shrinks:
`guardrails/css.test.ts` fails when a stylesheet grows or a new one is added.

## Review a UI change

Copy these checks into the PR. Track shared component work in [Toolkit gaps](toolkit-gaps.md).

- [ ] Check the installed toolkit and existing patterns before adding a component or CSS override.
- [ ] When replacing CSS or a component, compare [screenshots from before and after](../screens/README.md) and say in the PR what differs.
- [ ] Check light and dark mode, keyboard focus, touch targets and narrow screens with long names.
- [ ] Run `pnpm test src/app/design-tokens.unit.test.ts src/app/looks.unit.test.ts` for token changes.
- [ ] Document any new bridge or tick off the one this change removes.

## Type

One scale, set through the toolkit's tokens, so `Text` and `Heading` sizes
and `var(--hc-type-*)` in CSS all follow it. Nothing else sets a font size.

| Token       | Size   | Line height | Use                                                   |
| ----------- | ------ | ----------- | ----------------------------------------------------- |
| `display-2` | 30px   | 1.12        | Page titles (`PageTitle`, `PageHeader`), one per page |
| `display-3` | 21px   | 1.24        | A profile's name, figures (counts in stat rows)       |
| `heading`   | 17px   | 1.3         | Section and card titles                               |
| `body`      | 14.5px | 1.56        | Text, row titles, navigation, section descriptions    |
| `body-sm`   | 13px   | 1.5         | Secondary text: meta lines, dates, authors            |
| `label`     | 12px   | 1.4         | Form labels, the sidebar's section names, keys        |
| `micro`     | 12px   | 1.35        | Small buttons, counts. 12px is the floor              |

Two more sizes are not part of the scale and say why: `--type-field-touch`
(16px, so iOS Safari doesn't zoom into a field) and `--type-monogram` (a
project cover's initials).

- **Line height falls as size rises**: 1.56 for running text, 1.12 for the
  page title. Large type set at body leading falls apart into lines.
- **Hierarchy comes from size, weight and color together**, not size alone:
  a meta line is smaller _and_ muted. Two adjacent sizes (13, 14.5) never
  carry hierarchy on their own.
- **Weights**: `--hc-weight-body` (400) for text, `--hc-weight-medium` (500)
  for row titles and names, `--hc-weight-strong` (600) for the current item
  and emphasis, `--hc-weight-display` (480) for titles. No other weights.
- **Fonts**: Instrument Sans for all text, numbers included, with
  tabular figures where numbers line up (`font-variant-numeric:
tabular-nums`). Geist Mono only for identifiers: DIDs, AT-URIs, codes,
  wallet addresses, domains. Both are self-hosted with `next/font`
  (`src/app/layout.tsx`).
- **Tracking**: `--tracking-caps` for uppercase labels, `--tracking-tight`
  for tight titles.

## Spacing

A 4px grid, named by multiples of 4px: `--space-1` is 4px, `--space-4` 16px.
Every gap, margin and padding is one of `--space-0-5` (2px, hairline
nudges), 1, 2, 3, 4, 5, 6, 8, 10, 12, 16. The only other values align
something with an icon's size or offset an edge, and say so in a comment.

### Vertical rhythm

What belongs together sits closer than what doesn't. A heading is nearer
its own content than the section above it, so the eye groups it forward.

| Token                | Value  | Between                                  |
| -------------------- | ------ | ---------------------------------------- |
| `--rhythm-caption`   | 4px    | A section heading and its description    |
| `--rhythm-title`     | 8px    | A page title and its intro line          |
| `--rhythm-block`     | 12px   | A section's header and its content       |
| `--rhythm-section`   | 32px   | One section and the next (`.page`'s gap) |
| `--rhythm-paragraph` | 0.75em | Paragraphs of running text               |

Running text is no wider than about 70 characters (`.measure`).

## Color and surface

Only the theme's tokens. Hex values appear only in the theme block, and in
the cover and avatar palettes, which are tokens too.

- **Text**: `--hc-text-ink` (titles, primary text), `--hc-text-body` (long
  passages), `--hc-text-muted` (descriptions, meta, inactive items).
  `--hc-text-on-media` and `--text-on-media-soft` for text over a photo.
- **Surfaces** (warm stone, shared with hypercerts.org v2): `--hc-surface-tray`
  (the stone tray around the app, and switcher tracks), `--hc-surface-page`
  (the white sheet the page sits on), `--hc-surface-panel` (cards),
  `--hc-surface-tint` (placeholders, table headers, image backdrops, mobile
  footer ground), `--hc-fill-subtle` (the current nav item, notices, small
  backgrounds), plus frosted glass chrome surfaces `--surface-header-frosted`
  (sticky phone/tablet top bar), `--surface-dock` (floating phone dock), and
  `--surface-dock-menu` (floating dock popovers), with `--dock-active-bg` and
  `--dock-active-fg` for the active dock slot.
- **Lines**: `--divider` (1px `--hc-line-hairline`) between rows and around
  boxes; `--border-strong` (1px `--hc-line-strong`) for a hovered card and the
  current switcher option.
- **Accents**: the app is ink on paper. Muted accents mark provenance only:
  `--accent-pine` (work, activities, updates), `--accent-terracotta`
  (funding), `--accent-ochre` (evaluations, measurements), `--accent-indigo`
  (badges, endorsements), each with `-bg` and `-border` variants, and
  `--accent-mineral` (`--hc-focus-ring`'s teal) for Certified's own marks.
- **Backdrops**: `--scrim` behind anything modal (fixed dark in both modes,
  like the toolkit dialog's), `--scrim-soft` for lighter overlays,
  `--scrim-fade` under text over a photo.
- **Shadows**: none on cards (`--hc-shadow-card: none`). Only
  `--shadow-float` for a control over a photo, `--shadow-text-media` for
  text over a photo, and `--shadow-dock` for the floating phone dock and its
  popovers.

## Shape

| Token                 | Value | Use                                                                |
| --------------------- | ----- | ------------------------------------------------------------------ |
| `--hc-radius-shell`   | 22px  | The app's white sheet                                              |
| `--hc-radius-card`    | 16px  | Cards, panels, empty states                                        |
| `--hc-radius-control` | 12px  | Buttons, fields, switcher tracks                                   |
| `--radius-nested`     | 9px   | An option inside a switcher track (track minus padding and border) |
| `--hc-radius-tag`     | 6px   | Tags                                                               |
| `--hc-radius-chip`    | full  | Chips and pills standing on their own                              |
| `--radius-hairline`   | 2px   | Swatches and bars a few pixels high                                |

Anything inside a rounded box with padding takes the box's radius minus the
padding, so the two curves run parallel.

## Interaction

One of each, used everywhere:

- **Motion**: `--motion-fast` (120ms) for color and border changes,
  `--motion-base` (180ms) for movement, both with `--hc-motion-ease`.
- **Focus**: `--focus-outline` on `:focus-visible`; `--focus-halo` around
  the rich-text editor.
- **Hover**, one kind per kind of thing: rows and small buttons fill with
  `--fill-hover`, a faint ink tint that darkens any surface by the same
  step (stone sidebar or white menu); links underline at
  `--link-underline-offset`; cards and bordered links strengthen to
  `--border-strong`; a card's picture zooms by `--hover-zoom`.
- **Pending**: a clicked link shows at once that its page is loading
  (`LinkPending`): tabs look current, other links dim.

## Icons

All icons come from `@/components/icons` (`src/components/icons/`), following the
**Pure Aperture** system documented in [`docs/icons.md`](icons.md) (`1.5px` pure
ink, `butt` caps, `miter` joins, signature apertures, and NE checkmark exits on
trust icons). Never import `lucide-react` directly. Automated invariants live in
`src/components/icons/icons.unit.test.ts` and `src/components/icons/icons.component.test.tsx`. The canonical shared data also lives in
`hypercerts-design` (`packages/shared/icons/`, `brand/10-icons.md`).

## Patterns

- **Page header**: `PageHeader` (title, an optional muted intro line,
  actions on the right). Workspace sections align their primary action with
  the section's `WorkspaceTitle` (`.work-page-head`) before any underline
  tab bar. Pages without an intro use `PageTitle`.
- **Byline**: "By …" and "Issued by …" use `.byline`, which centres the label
  on the author link's avatar.
- **Section**: a `.section-heading` (a `heading`-size `Heading` and an
  optional muted description), an action or a "See all" link on the right,
  then the content `--rhythm-block` below.
- **Rows**: a hairline between rows, a picture or avatar, the title in
  `body` medium, a meta line in `body-sm` muted.
- **Empty states**: always `Empty` (`src/components/ui/empty.tsx`), a card with
  a circular icon medallion, the icon of what the list holds, and at most one
  action. Never plain text. The title names the list, after its tab: "No
  {list} yet" ("No endorsements given yet", "No accounts followed yet", "No
  badges accepted yet"), no full stop. On a public profile the title stands
  alone; in your own workspace one line under it says how the list fills.
- **Figures** (`OverviewDossier`, `StatRow`): counts over their labels in
  tabular figures; zero counts are dimmed so active ones stand out.
- **Cover and avatar fallbacks**: image-less projects render
  `ProjectCoverFallback` (5 paper palettes, 4 engraved motifs, and the
  project's initials); photo-less account cards use 5 avatar tints.
- **Tabs and switchers**:
  - **Page tabs** (`.profile-tabs`): left-aligned underline tabs on every
    page, with tabular counts.
  - **Switchers** (`.segmented-links`, `.work-filter-switch`,
    `.feed-kind-bar`, and the toolkit's `SegmentedControl`): a stone track
    (`--divider` border, `--hc-radius-control`, `--space-0-5` padding) with
    the current option on a panel, framed by `--border-strong`, in
    `--hc-weight-strong` ink. Options take `--radius-nested`.
- **Loading**: skeletons shaped like the component they stand in for, inside
  the component's own Suspense boundary.
