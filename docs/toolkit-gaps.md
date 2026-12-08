# Toolkit gaps

Components and props certified.app needed from `@hypercerts-org/ui-react` and
built itself, or bridged with app CSS. Each is a proposal for
[hypercerts-design](https://github.com/hypercerts-org/hypercerts-design); when
one ships, the app code or CSS named beside it goes.

> **Linear tracking (as of 2026-11-28):** The `0.3.3`–`0.3.4` batch shipped
> under [`TECH-968`](https://linear.app/hypercerts/issue/TECH-968) (Done).
> None of the remaining CSS bridges or app components below currently have
> an open Linear issue.

The rule for app CSS: never select a toolkit component's internal classes
(`.rounded-full`, `.text-hc-*`) or style `*` inside one. The only exceptions
are the rules in the "Toolkit bridges" section at the end of
`src/app/globals.css`, each listed here.

## Bridged in CSS today

| Gap                                 | Proposal                                                                                                                                                                                 | Bridge in the app                                                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Framed archival empty state         | `EmptyState variant="panel"` with circular icon medallion, and `actions` for several buttons that wrap                                                                                   | `.empty`, `.empty-medallion > svg` (`Empty`, `empty.tsx`)                                                                  |
| Fading long text                    | `ExpandableText variant="fade"`: the last lines fade out, and the toggle is a plain underlined link without a chevron                                                                    | `.expandable-fade`                                                                                                         |
| IdentityLink name on narrow screens | `IdentityLink` hides its name from sight below a width (still the link's name), keeping the avatar                                                                                       | `.list-item-who > [dir="auto"]` (`globals.css`)                                                                            |
| Touch font on Textarea and Select   | `Textarea` and `Select` step up to `field-touch` on touch screens, as inputs do since 0.3.4                                                                                              | `@media (pointer: coarse)` `textarea, select` rule in `globals.css`                                                        |
| App density                         | A compact Certified type scale for applications (14px body, 28px page titles), and a body font size in `base.css`, which sets none                                                       | the type tokens and `body` rule in the theme block of `globals.css`                                                        |
| Tooltips at the edge                | Button tooltips stay inside the viewport (align to the edge or flip), and add no width while hidden (today a hidden tooltip near the right edge widens the page)                         | a short `tooltip` on the profile's "More actions" button; `.site-main { overflow-x: clip }`                                |
| Side tooltips                       | `Tooltip side="right"` (and `"left"`), for icon rails such as the collapsed sidebar                                                                                                      | the collapsed sidebar's `[data-tooltip]::after` tips (`globals.css`)                                                       |
| Visually hidden field labels        | `Field hideLabel`: keeps the label in the accessibility tree for repeated rows after the first                                                                                           | `.contributor-row:not(:first-child) > div > label` (`globals.css`)                                                         |
| Shadowless segmented control frame  | `SegmentedControl` outer hairline border, `1px` active option border so active state stays crisp when `--hc-shadow-sm: none`, and option corners of the track's radius minus its padding | `[role="radiogroup"]:has(> button[role="radio"])` (`globals.css`)                                                          |
| Compact toolbar search input        | `SearchInput size="sm"` (`2.25rem`) to align level with compact toolbar view switchers                                                                                                   | `.explore-search`, `.explore-search > input` (`globals.css`), `.network-search-wrap .network-search-input` (`network.css`) |
| Compact combobox height             | `Combobox size="sm"` (`2.25rem`) matching the collapsed sidebar icon rail                                                                                                                | `.sidebar-search-popover input` (`globals.css`)                                                                            |
| Muted filter checkbox accent        | `Checkbox tone="muted"` for secondary filter rails                                                                                                                                       | `.feed-rail-card input[type="checkbox"]` (`globals.css`)                                                                   |
| Joined button-group radii           | `ButtonGroup` for hairline-joined utility icon controls in record headers (also the Like button and its count)                                                                           | `.record-utility-group` rules (`globals.css`)                                                                              |
| Avatar tint                         | `Avatar tint` (or a `seed`) for photo-less avatars: one of a few background and initials colours, light and dark                                                                         | `.explore-account-card [class*="avatar-tint-"]` and the `.avatar-tint-0` to `-4` tokens (`globals.css`)                    |
| Frosted media-overlay button        | `Button variant="overlay"` for Crop / Remove controls placed over uploaded photo previews                                                                                                | `.record-form-image-preview .record-form-image-actions button` (`globals.css`)                                             |
| Compact inline warning banner       | `Banner density="compact"` with vertically centered icon and single-row inline action                                                                                                    | `.network-explorer .network-slim-banner`, `.network-slim-banner > svg` (`network.css`)                                     |
| Touch-sized small icon buttons      | `Button size="icon-sm"` steps up to `2.75rem` (44px) under `@media (pointer: coarse)`                                                                                                    | `.network-icon-close` under `@media (pointer: coarse)` (`network.css`)                                                     |

## Built in the app

| Gap                  | Proposal                                                                                                                                        | Where it lives now                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Tabs that are links  | `NavTabs`: `items: { href, label, count?, current }` as `<nav>` links with `aria-current`, underline and segmented variants, scrolling sideways | `RouteTabs` (`route-tabs.tsx`)                                   |
| Pending-link state   | Let the `UIProvider` link adapter report "pending" (Next's `useLinkStatus`), so tabs and nav items look current while their page loads          | `LinkPending` (`link-pending.tsx`) and its CSS                   |
| Navigation rows      | `NavItem` / `NavList`: icon and label link with current, unavailable (with a reason) and pending states                                         | `.sidebar-item`, `.nav-link`, `.menu-row`                        |
| Compact switcher     | `SegmentedControl` compact hairline variant for filter/view toggles                                                                             | `.work-filter-switch`, `.segmented-links` (`globals.css`)        |
| Sortable table       | `Table` sortable column headers with asc/desc indicators and keyboard focus                                                                     | `.work-table` (`work-projects-view.tsx`, `explore-items.tsx`)    |
| Media rows           | `MediaRow`: square thumbnail (image or icon), title, meta line, trailing slot, optional `href`, hairline list styling                           | `.overview-row` family (`workspace-overview.tsx`, `records.tsx`) |
| Counts               | `Stat` / `StatRow`: a number over its label, optional `href`, tabular figures, "+" when capped                                                  | `StatRow` (`stat-row.tsx`)                                       |
| Search in a GET form | `SearchInput` / `Combobox` with `name`, `inputRef`, a plain-form submit mode without debounce, and a shortcut hint                              | the sidebar's search (`site-search.tsx`)                         |
| Toasts with actions  | `Toast` action buttons, pause on hover and focus, an imperative `toast()`; or a documented theme mapping for Sonner                             | Sonner, themed in `globals.css`                                  |
| Facts                | `DescriptionList`: label and value pairs                                                                                                        | the profile rail's `.facts`, the workspace's identity card       |

## Shipped

In `@hypercerts-org/ui-react`, and in use:

- 0.3.3: `Button pressed` on `secondary` and `ghost`, `MenuButton size="sm"`,
  `Checkbox align`, `CopyableId wrap`, `InputGroupInput invalid`, and
  `Combobox` with `Field`'s props, `size`, `inline`, `listboxClassName` and
  `leading` / `trailing` slots (the site search and `ActorPicker`).
- 0.3.4: `Avatar shape` and an opaque fallback, `IdentityRow avatarShape`,
  `IdentityLink`, `AvatarStack` (the app's `ActorAvatar`, `ActorLink`,
  `ActorRow` and stacks; `actor.tsx` now only maps an account to their
  props), `DatePicker fullWidth`, the touch-screen font floor on inputs, and
  `SearchInput` without the browser's second clear button. `CopyableId wrap`
  replaces `HandleId` and `PermanentId`.
