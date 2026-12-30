"use client";

// Settings: the gallery of visual styles, with live previews.

import { Skeleton, Text } from "@hypercerts-org/ui-react";
import { Check } from "@hypercerts-org/ui-react/icons";
import { useId } from "react";
import { LOOKS } from "@/lib/look/look-data";
import { useIsDarkMode, useLook } from "@/lib/look/looks";

const LOOK_GRID = "grid gap-4 sm:grid-cols-2 xl:grid-cols-3";

/**
 * Full-width gallery of built-in visual styles with live scoped previews.
 * Uses native `<fieldset>` + visually-hidden radio inputs linked to phrasing
 * `<label>` elements stretched across each tile via `::after`, so keyboard
 * arrow navigation works natively without nesting flow content in `<label>` or
 * colliding with the `SegmentedControl` `[role="radiogroup"]` CSS bridge.
 */
export function LookPicker() {
  const [activeLook, setLook] = useLook();
  const isDark = useIsDarkMode();
  const baseId = useId();
  const groupName = `${baseId}-look`;

  return (
    <fieldset className="pt-4">
      <legend className="sr-only">Visual style</legend>
      <div className={LOOK_GRID}>
        {LOOKS.map((preset) => {
          const selected = activeLook === preset.id;
          const inputId = `${baseId}-${preset.id}`;
          const nameId = `${inputId}-name`;
          const descriptionId = `${inputId}-desc`;
          return (
            <div
              key={preset.id}
              className="relative flex flex-col gap-3 rounded-hc-control border border-line bg-panel p-3 transition-colors hover:border-line-strong has-checked:border-focus has-focus-visible:outline-2 has-focus-visible:outline-focus has-focus-visible:outline-offset-2 has-checked:ring-3 has-checked:ring-focus/15 forced-colors:has-checked:border-2 forced-colors:has-checked:border-[Highlight]"
            >
              <input
                id={inputId}
                type="radio"
                className="sr-only"
                name={groupName}
                value={preset.id}
                checked={selected}
                aria-labelledby={nameId}
                aria-describedby={descriptionId}
                onChange={() => setLook(preset.id)}
              />
              {/* Carrying `data-hc-theme="certified"` (and `data-hc-mode`) on
                  the inner thumbnail resets Certified's base tokens before the
                  candidate preset overrides them, while the outer tile border
                  and focus outline still reflect the active page theme. */}
              <div
                className="look-tile-preview"
                data-hc-theme="certified"
                data-hc-mode={isDark ? "dark" : undefined}
                data-hc-look-preview={preset.id}
                aria-hidden="true"
              >
                <div className="look-preview-sheet">
                  <div className="look-preview-card relative isolate grid gap-2 overflow-hidden border border-line p-3">
                    <span className="look-preview-ornament" aria-hidden="true">
                      <span className="guilloche-plate-img" />
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <span className="look-preview-title">Certified</span>
                      <span className="rounded-hc-control bg-fill px-2 py-0.5 font-hc-medium text-hc-micro text-on-fill">
                        Action
                      </span>
                    </div>
                    <Text as="span" size="body-sm">
                      Public work &amp; endorsements
                    </Text>
                    <div className="flex items-center justify-between gap-2 border-line border-t pt-1">
                      <span className="truncate rounded-hc-tag bg-fill-subtle px-1 py-0.5 font-hc-mono text-hc-micro text-muted">
                        did:plc:7x…9k
                      </span>
                      <Text as="span" size="micro" tone="accent">
                        Verified
                      </Text>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={inputId}
                    id={nameId}
                    className="cursor-pointer font-hc-medium text-ink after:absolute after:inset-0"
                  >
                    {preset.name}
                  </label>
                  {selected && (
                    <span className="text-focus" aria-hidden="true">
                      <Check size={14} />
                    </span>
                  )}
                </span>
                <Text id={descriptionId} size="body-sm" tone="muted">
                  {preset.description}
                </Text>
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/** The gallery on its way: one box for each style. */
export function LookPickerSkeleton() {
  return (
    <div className={LOOK_GRID}>
      {LOOKS.map(({ id }) => (
        <Skeleton key={id} variant="box" className="min-h-52" />
      ))}
    </div>
  );
}
