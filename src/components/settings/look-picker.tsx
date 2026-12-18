"use client";

import { Heading, Text } from "@hypercerts-org/ui-react";
import { useId } from "react";
import { Check } from "@/components/icons";
import { LOOKS } from "@/lib/look/look-data";
import { useIsDarkMode, useLook } from "@/lib/look/looks";

/**
 * Full-width gallery of built-in visual styles with live scoped previews.
 * Uses native `<fieldset>` + visually-hidden radio inputs so keyboard arrow
 * navigation works natively and the tile markup never collides with the
 * `SegmentedControl` `[role="radiogroup"]` CSS bridge in `globals.css`.
 */
export function LookPicker() {
  const [activeLook, setLook] = useLook();
  const isDark = useIsDarkMode();
  const groupName = useId();

  return (
    <fieldset className="look-picker-fieldset">
      <legend className="visually-hidden">Visual style</legend>
      <div className="look-picker-grid">
        {LOOKS.map((preset) => {
          const selected = activeLook === preset.id;
          return (
            <label
              key={preset.id}
              className="look-tile"
              data-selected={selected ? "true" : undefined}
            >
              <input
                type="radio"
                className="visually-hidden look-tile-input"
                name={groupName}
                value={preset.id}
                checked={selected}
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
                      <Heading level={4} size="heading">
                        Certified
                      </Heading>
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
                  <Text as="span" size="body" tone="ink" className="look-tile-name">
                    {preset.name}
                  </Text>
                  {selected && (
                    <span className="look-tile-check" aria-hidden="true">
                      <Check size={14} />
                    </span>
                  )}
                </span>
                <Text size="body-sm" tone="muted" className="look-tile-desc">
                  {preset.description}
                </Text>
              </div>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
