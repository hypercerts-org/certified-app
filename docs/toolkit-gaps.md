# Toolkit gaps

This tracks what Certified still builds around [Hypercerts UI](https://github.com/hypercerts-org/hypercerts-design). Reviewed with `@hypercerts-org/ui-react@0.3.5` on 29 December 2026. Check the installed version first.

**Close a row in the adoption PR:** change `[ ]` to `[x]`, link the PR or test and remove the replaced CSS or component. If a toolkit release lands first, add its version and leave the row open. Split partial migrations by caller. Test keyboard operation, narrow screens and both themes using the [design review checklist](design-system.md#review-a-ui-change).

Keep toolkit overrides in the “Toolkit bridges” section of `src/app/globals.css`. Some existing exceptions live near their callers or in `network.css`. Avoid selectors that depend on toolkit internals. A local pattern is a candidate for sharing when another caller needs the same behavior.

## Icons

- [x] Compare the 164 named icons with [design #33](https://github.com/hypercerts-org/hypercerts-design/pull/33). All names match.
- [ ] Verify the installed release exports `@hypercerts-org/ui-react/icons` (`0.3.5` does not). Compare aliases, types, accessible names, stroke behavior and [visual checks](icons.md) before switching.
- [ ] Migrate imports and remove duplicate geometry and registry code in `src/components/icons/`. Update the authoring guide and keep consumer rendering tests.

## Use existing components first

- [x] Use the toolkit `Table` for seven tables in `follow-lists.tsx`, `explore-items.tsx`, `endorsement-controls.tsx` and `workspace-endorsements.tsx`. See `endorsement-controls.component.test.tsx` for keyboard access to the named region and Revoke control.
- [x] Verified keyboard scrolling and responsive columns on all seven rendered tables in both themes at 360 and 1,152 px. Keep `.work-table-scroll` for container queries and the sortable projects table.
- [ ] Review the remaining `.work-table` layouts in `manage-list-items.tsx` and `workspace-badges.tsx`. Preserve list semantics where rows are not tabular.
- [ ] Try `Combobox` for `graph-explorer.tsx` search. Check keyboard navigation, focus return and Escape in fullscreen.
- [x] `site-search.tsx` uses `Combobox` with `inputRef` and a trailing keyboard hint.
- [ ] Check whether a native input `name` and plain form submission can simplify `site-search.tsx` without losing selection or shortcut behavior.

## Shared behavior to prioritize

- [ ] **Settings:** give `SettingRow` separate value and action slots. Replace `SettingsRow` in `settings/settings-frame.tsx` after testing inline editing and narrow layouts.
- [ ] **Async confirmation:** let `ConfirmDialog` show progress and inline errors. Prevent double submission, handle dismissal during a request and restore focus. Replace the corresponding logic in `action-dialogs.tsx`.
- [ ] **Open on mount:** make `ResponsiveDialog` keep its content and focus on first paint across sheet and desktop layouts. Remove `FormDialog`'s mounted flag in `forms/form-parts.tsx`.
- [ ] **Sortable tables:** support a keyboard-operable sort header with direction indicators and `aria-sort`. Migrate `work-projects-view.tsx`; leave data ordering in the app.
- [ ] **Linked tabs:** replace `RouteTabs` with navigation links that support `aria-current`, counts, horizontal scrolling and segmented or underlined styles.
- [ ] **Pending navigation:** let the link adapter surface pending state to tabs and navigation rows. Replace `LinkPending` only when Next.js transitions still give immediate feedback.
- [ ] **Navigation rows:** compare `sidebar-nav.tsx`, `site-destinations.tsx`, `site-nav.tsx` and `help-menu.tsx` for a shared icon, label, current and unavailable state.
- [ ] **Tooltips:** support side placement and viewport collision handling. Replace the collapsed sidebar's `[data-tooltip]::after` and check hidden tips never widen the profile page before revisiting `.site-main` clipping.
- [ ] **Toasts:** agree on action and pause behavior or document the Sonner theme integration. Test the acting-as action in `site-nav.tsx`.

## CSS bridges to remove as support lands

### Forms and controls

- [ ] Apply the input touch font floor to `Textarea` and `Select`; remove the coarse-pointer `textarea, select` override.
- [ ] Support visually hidden `Field` labels for subsequent `.contributor-row` fields without losing their accessible names.
- [ ] Match compact `SearchInput` height to toolbar controls (`.explore-search` and `.network-search-input`, `2.25rem`).
- [ ] Match compact `Combobox` height to the sidebar rail (`.sidebar-search-popover input`, `2.25rem`).
- [ ] Support muted filter checkboxes (`.feed-rail-card input[type="checkbox"]`).
- [ ] Give `SegmentedControl` a visible active border without shadows, inset radii and compact sizing. Replace the radiogroup selector and `.work-filter-switch` where appropriate.
- [ ] Join adjacent icon buttons and counts with shared borders and outer radii (`.record-utility-group`).
- [ ] Preserve a 44px touch target for small icon buttons (`.network-icon-close`, `network.css`).
- [ ] Check compact mobile actions and filter triggers (`.phone-header-action`, `.site-header-actions`, `.work-filter-menu-trigger`) with touch hit areas intact.

### Content and layout

- [ ] Support an `EmptyState` panel with icon medallion and wrapping actions (`Empty`, `.empty`, `.empty-medallion`).
- [ ] Support a fading `ExpandableText` ending with an underlined toggle (`.expandable-fade`).
- [ ] Let `IdentityLink` visually hide a narrow row's name while retaining its accessible name (`.list-item-who`, `.explore-row`).
- [ ] Compare compact app typography with the shared theme before retiring the body and type overrides in `globals.css`.
- [ ] Support stable avatar tints in both themes (`.avatar-tint-0` through `-4`, `.explore-account-card`).
- [ ] Support overlay buttons on image previews (`.record-form-image-actions`).
- [ ] Support compact inline `Banner` actions (`.network-slim-banner`, `network.css`).
- [ ] Allow `Eyebrow` to render real headings (`.network-heading-eyebrow` in graph views).

## Keep local until reuse is clear

Check off a proposal when a second use justifies migration or a decision to keep it local is recorded.

- [ ] Compare workspace overview and group rows for a shared media row (`.overview-row`).
- [ ] Compare `StatRow` links, capped counts and labels across products.
- [ ] Compare label/value pairs in `record-rail.tsx`, workspace identity and new-group confirmation for a description list.
- [ ] Evaluate theme persistence, OS sync and first paint together (`theme-control.tsx`, `lib/look/`, `ThemeSync`).
- [ ] Evaluate accessible image cropping beside `FileDropzone` (`image-crop-dialog.tsx`, `lib/images/image-crop`).
- [ ] Evaluate a separate Leaflet editor and converters (`components/leaflet/`, `lib/leaflet/`). SDK JSON input alone does not replace editing.
- [ ] Check reuse of floating phone dialogs (`.dock-popover`, `.search-dialog`, `.frosted-hud`) with the keyboard open.
- [ ] Keep non-modal graph overlays separate from modal dialogs unless a shared component keeps the dock interactive (`graph-mobile-*.tsx`).

## Already adopted

- [x] `0.3.3`: pressed buttons, compact menus, checkbox alignment, wrapping IDs, invalid input groups and combobox slots ([TECH-968](https://linear.app/hypercerts/issue/TECH-968)).
- [x] `0.3.4`: avatar shapes, identity rows and links, stacks, full-width dates, input touch sizing and search clear-button fixes (TECH-968).
