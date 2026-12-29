"use client";

// Settings: the gallery of visual styles, with live previews.

import { Text } from "@hypercerts-org/ui-react";
import { useId } from "react";
import { Check } from "@/components/icons";
import { LOOKS } from "@/lib/look/look-data";
import { useIsDarkMode, useLook } from "@/lib/look/looks";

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
    <fieldset className="look-picker-fieldset">
      <legend className="visually-hidden">Visual style</legend>
      <div className="look-picker-grid">
        {LOOKS.map((preset) => {
          const selected = activeLook === preset.id;
          const inputId = `${baseId}-${preset.id}`;
          const nameId = `${inputId}-name`;
          const descriptionId = `${inputId}-desc`;
          return (
            <div
              key={preset.id}
              className="look-tile"
              data-selected={selected ? "true" : undefined}
            >
              <input
                id={inputId}
                type="radio"
                className="visually-hidden look-tile-input"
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
                  <div className="look-preview-card">
                    <span className="look-preview-ornament" aria-hidden="true">
                      <span className="guilloche-plate-img" />
                    </span>
                    <div className="look-preview-row">
                      <span className="look-preview-title">Certified</span>
                      <Text as="span" size="micro" className="look-preview-pill">
                        Action
                      </Text>
                    </div>
                    <Text as="span" size="body-sm">
                      Public work &amp; endorsements
                    </Text>
                    <div className="look-preview-row look-preview-meta-row">
                      <Text as="span" size="micro" tone="muted" className="look-preview-mono">
                        did:plc:7x…9k
                      </Text>
                      <Text as="span" size="micro" tone="accent">
                        Verified
                      </Text>
                    </div>
                  </div>
                </div>
              </div>
              <div className="look-tile-meta">
                <span className="look-preview-row">
                  <label htmlFor={inputId} id={nameId} className="look-tile-name">
                    {preset.name}
                  </label>
                  {selected && (
                    <span className="look-tile-check" aria-hidden="true">
                      <Check size={14} />
                    </span>
                  )}
                </span>
                <Text id={descriptionId} size="body-sm" tone="muted" className="look-tile-desc">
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
