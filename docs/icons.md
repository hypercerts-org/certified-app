# Certified Icon System ("Pure Aperture")

A bespoke, monochrome icon library built for `certified.app` in `src/components/icons/`.

## For Humans

Certified's interface is **ink on warm paper** — calm `Instrument Sans` typography, `1px` hairlines, and crisp geometric structure. Rather than inventing unfamiliar metaphors, the **Pure Aperture** icon set keeps universally recognized silhouettes and expresses Certified's brand through disciplined construction:

- **Pure ink:** `1.5px` default stroke weight on a `24×24` grid, zero fills and zero partial opacities (`currentColor` only).
- **Crisp architectural terminals:** flat `butt` caps and sharp `miter` joins (`round` only on acute arrowheads, checkmarks, and needles) instead of stock pill-rounded strokes.
- **Signature aperture:** closed shapes carry one deliberate `≥3px` break echoing the sliced `C` in the Certified mark; trust and verification icons (`Recognition`, `Badge`, `Evaluation`, `Activity`, `CheckCircle`, `CheckSquare`, `FileCheck`) share a checkmark exiting cleanly out the top-right (NE) opening.

### Usage

Every icon is drop-in compatible with `lucide-react` (`size`, `strokeWidth`, `absoluteStrokeWidth`, `className`, `title`, and standard SVG props). Decorative icons default to `aria-hidden="true"`; pass `title` to render an accessible `<title>` with `role="img"`.

```tsx
import { Evaluation, Plus, Projects } from "@/components/icons";

<Projects size={18} strokeWidth={active ? 1.9 : 1.5} />
<Evaluation size={14} strokeWidth={1.8} />
<Plus size={16} title="Create project" />
```

The library ships **164 icons** across 8 categories (`navigation`, `domain`, `arrows`, `actions`, `communication`, `status`, `media`, `editor`), exported from `src/components/icons/index.ts` and enumerated in `ICON_REGISTRY` (`src/components/icons/registry.ts`). Automated guardrails live in `src/components/icons/icons.test.ts`.

> **Upstream source of truth:** The same 164 icons and authoring spec also live in `hypercerts-org/hypercerts-design` (`packages/shared/icons/`, `brand/10-icons.md`) and compile into `@hypercerts-org/ui-react/icons` and `@hypercerts-org/ui-svelte/icons`. When adding or editing an icon, keep `hypercerts-design` in sync (and once `@hypercerts-org/ui-react` publishes `./icons`, `certified-app` can import directly from `@hypercerts-org/ui-react/icons` and drop its local copy).

### Asking an AI to add a new icon

Point any coding agent at this file:

> _"Create a `<IconName>` icon for certified.app following the AI Authoring Specification in `docs/icons.md`, add it to `src/components/icons/`, verify it passes `icons.test.ts`, and render a visual preview to check it at 14px, 18px, and 32px."_

---

<!-- ======================================================================= -->
<!-- AI AUTHORING SPECIFICATION — MACHINE-ACTIONABLE RULES FOR CODING AGENTS -->
<!-- ======================================================================= -->

## AI Authoring Specification

Read this entire section before authoring or editing any icon in `src/components/icons/`. Every rule below is either statically enforced by `src/components/icons/icons.test.ts` or required to preserve visual cohesion across `14px`, `18px`, `24px`, and `32px`.

### 1. Canvas, Optical Keylines, and Hard Invariants

| Parameter                       | Exact Value                                                        | Notes                                                                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `viewBox`                       | `0 0 24 24`                                                        | Fixed; never change.                                                                                                                                                                                           |
| Safe live area                  | `x, y ∈ [2.5, 21.5]` (hard test bound `[1.5, 22.5]`)               | Leave `~2px` breathing margin around the `24×24` frame so strokes never clip.                                                                                                                                  |
| Circle optical keyline          | `r = 9.25` (diameter `18.5`) centered at `(12, 12)`                | Overshoots squares optically so circles and squares carry equal visual mass.                                                                                                                                   |
| Square optical keyline          | `17.5 × 17.5` (`[3.25, 20.75]`)                                    | Use `rx = 1.25`–`1.5` outer corners; `0` inner corners.                                                                                                                                                        |
| Portrait keyline                | `15.5 × 18.5` (`x ∈ [4.25, 19.75]`, `y ∈ [2.75, 21.25]`)           | Documents, cards, shields, phones.                                                                                                                                                                             |
| Landscape keyline               | `18.5 × 14.0` (`x ∈ [2.75, 21.25]`, `y ∈ [5.0, 19.0]`)             | Folders, envelopes, vouchers, monitors.                                                                                                                                                                        |
| Default `strokeWidth`           | `1.5`                                                              | Rendered at `1.5` (24px/18px inactive), `1.8`–`1.9` (14px chips / 18px active), `1.25` (32px medallions).                                                                                                      |
| `strokeLinecap`                 | `"butt"`                                                           | Inherited from `<svg>`; **never** override on child nodes.                                                                                                                                                     |
| `strokeLinejoin`                | `"miter"` (`strokeMiterlimit={3}`)                                 | Inherited from `<svg>`. Override to `strokeLinejoin: "round"` **only** on acute vertices (`≤ 90°`) such as arrowheads, checkmarks, compass needles, ribbon tips, pens, and gear teeth to prevent miter spikes. |
| Pure ink invariant              | `stroke="currentColor"`, `fill="none"`                             | **Zero** hardcoded hex/rgb/oklch values. **Zero** `opacity`, `strokeOpacity`, or `fillOpacity` attributes anywhere.                                                                                            |
| Micro-dot exception             | `<circle fill="currentColor" stroke="none" r={0.95..1.25} />`      | The **only** permitted fill in the entire system (compass pivot, voucher pins, `i`/`!`/`?` dots, list bullets, ellipsis, drag grips). Test fails if `r > 1.35` or on any tag other than `circle`.              |
| Allowed SVG tags                | `path`, `circle`, `ellipse`, `rect`, `line`, `polyline`, `polygon` | **No** `<g>`, `<defs>`, `<clipPath>`, `<mask>`, `transform`, or inline `style`. Bake all geometry directly into coordinates.                                                                                   |
| Minimum parallel stroke spacing | `≥ 2.75` viewBox units center-to-center                            | Prevents adjacent strokes from merging into a dark smear at `14px` (`1.8px` stroke).                                                                                                                           |
| Coordinate precision            | `0.05`–`0.25` increments (max 2 decimal places)                    | Prefer crisp quarter-pixel coordinates (`2.75`, `3.25`, `12`, `19.25`). Compute trig arcs/rotations with a script — never eyeball circle endpoints.                                                            |

### 2. The Four Construction Archetypes (Decision Tree)

Choose **one** archetype per icon and declare it in `createIcon({ archetype })`:

```text
Does the icon represent verification, approval, attestation, or a checked record?
 ├─ YES → Archetype 1: "trust-ne"
 └─ NO  → Does the icon have a closed primary outer contour (circle, box, card, shield, bell, pin)?
           ├─ YES → Archetype 2: "aperture"
           └─ NO  → Does it join discrete elements (nodes + edges, lens + handle, shaft + head, corner brackets)?
                     ├─ YES → Archetype 3: "floating"
                     └─ NO  → Archetype 4: "stroke"
```

#### Archetype 1 — `trust-ne` (Verification & Certified Trust Icons)

Used for: `Recognition`, `Badge`, `Evaluation`, `Activity`, `CheckCircle`, `CheckSquare`, `FileCheck`, `UserCheck`.

- **Rule:** Open the **top-right (NE, 1–2 o'clock)** contour of the enclosing shape by `5–7px` and let a crisp checkmark (`strokeLinejoin: "round"`) sweep diagonally up-right **out through the open gap**.
- **Checkmark proportion:** Short down-right leg `~2.0–2.75px` (`45°`), long up-right leg `~6.5–9.25px` (`45°`), ending cleanly at or slightly proud of the outer keyline (`x ≈ 16.5–20.5`, `y ≈ 3.5–6.8`).
- **Clearance:** Maintain `≥ 1.8px` of air between the checkmark stroke and both broken ends of the enclosing contour so the gap stays unmistakable at `14px`.
- **Important:** Do **not** shift the checkmark to the bottom-left (SW); NE top-right exit is the locked standard for all trust/check icons.

#### Archetype 2 — `aperture` (Closed Containers & Objects)

Used for: `Overview`, `Projects`, `Folder`, `Explore`, `Apps`, `Feed`, `Settings`, `Funding`, `Location`, `Organization`, `Users`, `User`, `Mail`, `Lock`, `Info`, `Calendar`, `Clock`, `Image`, `File`, `Database`, etc.

- **Rule:** Introduce **exactly ONE** deliberate contour break of **`3.0–4.0px`** clear air. Never put breaks on two sides of the same contour, and never make a gap narrower than `2.8px` (narrow gaps blur into antialiasing at `14–18px` and look like rendering bugs).
- **Placement rules by silhouette:**
  - **Full circles (`r = 9.25`):** Always use the canonical **SW C-cut** (`115°–165°` in SVG coordinates, echoing the Certified mark):

    ```
    M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38
    ```

    (Used verbatim by `Explore`, `Globe`, `Info`, `CircleHelp`, `AlertCircle`, `XCircle`, `Clock`, `LifeBuoy`.)
  - **Landscape/portrait boxes & folders:** Break the **left vertical edge** near mid-height (`y = 10.0..13.8`, ~`3.6–3.8px` gap — e.g. `Projects`, `Funding`, `Mail`, `FileText`, `Calendar`, `Lock`), OR the **right edge** when the left edge carries a fold/spine (`Feed`, `PanelLeft`, `Bookmark`), OR the **top-right (NE) corner** (`Overview`, `Apps`, `Organization`, `Image`, `MessageSquare`).
  - **People silhouettes (`User`, `Users`, `UserPlus`):** Leave the lead figure's **right shoulder** cleanly open (`~3.5px` above the `y = 20` baseline) rather than breaking the head circle.
  - **Never place an aperture where another stroke joins** (e.g., never hide a break behind a wing, tab, or divider — it disappears visually).

#### Archetype 3 — `floating` (Disconnected Join Geometry)

Used for: `Graph`, `ArrowUpRight`, `ArrowDownLeft`, `ExternalLink`, `Search`, `SearchX`, `ZoomIn`, `ZoomOut`, `Maximize`, `Minimize`, `SlidersHorizontal`, `Focus`, `Scan`, `Link`, `Link2`, `Unlink`.

- **Rule:** Keep `1.2–1.8px` of clean negative space where a connecting line approaches a node, lens, or apex (e.g. `Graph` edges stop `1.2px` short of each circular node; `ArrowUpRight` shaft stops `2.65px` diagonally short of the `17.25, 6.75` miter apex; `Search` handle starts `1.5px` outside the `r = 7` lens perimeter).

#### Archetype 4 — `stroke` (Pure Minimal Utility & Editor Glyphs)

Used for: `Plus`, `Minus`, `X`, `Check`, `ArrowUp/Down/Left/Right`, `Chevron*`, `Menu`, `Pencil`, `Share`, `Download`, `Upload`, `Send`, `Crop`, `Bold`, `Italic`, `Heading1-3`, `Code`, `Terminal`, `MoreHorizontal`, `Undo`, `Redo`, etc.

- **Rule:** Do **not** force an aperture cut onto minimal 1–3 stroke UI primitives. Their brand cohesion comes from the exact `1.5px` stroke weight, flat `butt` caps, sharp `miter` joins, and `24×24` optical alignment.

### 3. Canonical Domain Metaphors (Do Not Duplicate)

Before creating an icon, check `ICON_REGISTRY` in `src/components/icons/index.ts`. Certified enforces **one canonical icon per domain concept**:

| Certified Concept              | Canonical Icon           | Replaces (Lucide)                          |
| ------------------------------ | ------------------------ | ------------------------------------------ |
| Workspace Overview             | `Overview`               | `LayoutDashboard`                          |
| Project / Work Dossier         | `Projects`               | `FolderGit2`, `FolderKanban`, `FolderOpen` |
| Activity / Work Record         | `Activity`               | `FileBadge`, `SquareCheckBig`              |
| Recognition / Endorsement      | `Recognition`            | `Award`                                    |
| Program Badge                  | `Badge`                  | `BadgeCheck`                               |
| Evaluation / Trusted Evaluator | `Evaluation`             | `ShieldCheck`, `ClipboardCheck`            |
| Measurement / Metrics          | `Measurement`            | `BarChart3`                                |
| Funding / Grant Receipt        | `Funding`                | `HandCoins`, `DollarSign`                  |
| Project Update                 | `Update`                 | `PenLine`, `Megaphone`                     |
| Curated List                   | `ListChecks`             | `ListChecks`, `List`                       |
| Evidence / Attachment          | `Attachment`             | `Paperclip`                                |
| Location / Site                | `Location`               | `MapPin`                                   |
| Organization (Entity)          | `Organization`           | `Building2`                                |
| Members / Team                 | `Users`                  | `Users`                                    |
| Personal Profile               | `User` (alias `Profile`) | `UserRound`, `User`                        |
| Trust Graph                    | `Graph`                  | `Network`                                  |
| Explore Network                | `Explore`                | `Compass`                                  |
| Connected Apps                 | `Apps`                   | `LayoutGrid`                               |

### 4. Worked Reference Recipes

Use these exact patterns as geometric anchors when authoring new icons:

```ts
// 1. Canonical SW C-cut outer circle (r=9.25, centered at 12,12, 50° SW aperture)
const CIRCLE_CUT = [["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }]] as const;

// 2. Canonical trust-ne card (portrait 15.5×18.5, NE opening + checkmark)
const TRUST_NE_CARD = [
  [
    "path",
    {
      d: "M19.75 10.5V19.75A1.5 1.5 0 0 1 18.25 21.25H5.75A1.5 1.5 0 0 1 4.25 19.75V4.25A1.5 1.5 0 0 1 5.75 2.75H15.25",
    },
  ],
  ["path", { d: "M9.25 8.75L11.25 10.75L18.25 3.75", strokeLinejoin: "round" }],
] as const;

// 3. Canonical left-edge aperture landscape container (18.5×14, 3.8px gap)
const LANDSCAPE_BOX = [
  [
    "path",
    {
      d: "M2.75 10.1V6.5A1.5 1.5 0 0 1 4.25 5H19.75A1.5 1.5 0 0 1 21.25 6.5V17.5A1.5 1.5 0 0 1 19.75 19H4.25A1.5 1.5 0 0 1 2.75 17.5V13.9",
    },
  ],
] as const;

// 4. Canonical floating diagonal arrow (2.65px gap before apex)
const FLOATING_ARROW = [
  ["path", { d: "M7.75 6.75H17.25V16.25" }],
  ["path", { d: "M6.75 17.25L14.6 9.4" }],
] as const;
```

### 5. Anti-Patterns (Automatic Rejection)

- **Splitting `Plus` or `X`:** Breaking the vertical arm of `+` makes it read as `÷` (division) at `14–18px`.
- **Using raster generation or PNG-to-SVG tracing:** Traced vectors produce inconsistent stroke weights, bloated cubic Beziers, and blurry sub-pixel edges. Always author clean geometric SVG primitives directly in code.
- **Using partial opacities or duotone fills:** Breaks the Pure Aperture pure-ink spec and fails `icons.test.ts`.
- **Over-detailing for `14px`:** Limit icons to **≤ 6–8 primitives**. If two lines sit closer than `2.75px` apart, simplify the metaphor.
- **Uncomputed trig arcs:** Never guess arc start/end coordinates on circles or polygons — compute them with `cx + r * cos(θ)`, `cy + r * sin(θ)` so arcs stay circular and symmetric.
- **Third-party brand logos:** External brand marks (e.g. YouTube, Bluesky, GitHub) do not belong in the Pure Aperture set; keep them separate if needed.

### 6. Step-by-Step Authoring & Verification Protocol

1. **Audit first:** Check `ICON_REGISTRY` in `src/components/icons/index.ts` to verify no equivalent icon or semantic alias already exists.
2. **Classify:** Choose the target file (`navigation.tsx`, `domain.tsx`, `arrows.tsx`, `actions.tsx`, `communication.tsx`, `status.tsx`, `media.tsx`, or `editor.tsx`), choose the archetype (`trust-ne | aperture | floating | stroke`), and pick a clear PascalCase name matching standard UI vocabulary.
3. **Draft mathematically:** Compute exact `24×24` coordinates within `[2.5, 21.5]`. For any arc or radial symmetry (gears, rosettes, clocks, circles), compute vertices with a short script before writing the path.
4. **Register:** Add `export const MyIcon = createIcon({ name, category, archetype, tags, nodes })` in the category file. `src/components/icons/index.ts` re-exports all category modules and auto-populates `ICON_REGISTRY`.
5. **Run automated checks:**
   - `pnpm test src/components/icons/icons.test.ts` (enforces pure ink, bounds, naming, accessibility)
   - `pnpm lint && pnpm format:check && pnpm typecheck`
6. **Mandatory visual QA (do not skip):**
   - Render the new icon alongside reference anchors (`Projects`, `Recognition`, `Explore`, `Settings`) at **`64px` (with 24×24 grid)**, **`24px`**, **`18px`**, and **`14px`** in **both Light (`#ffffff` / `#121211`) and Dark (`#141918` / `#f3f3ef`) mode**.
   - Inspect the rendered image for: (a) 50ms silhouette recognition at `14px` and `18px`, (b) optical mass parity with neighbors, (c) clean aperture visibility (`≥ 3px` clear air), and (d) zero unintended stroke collisions or miter spikes.
   - Refine coordinates and re-render until spotless.
