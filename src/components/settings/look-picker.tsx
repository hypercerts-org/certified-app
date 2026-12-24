"use client";

import { Badge, Banner, Button, Field, Input, Text } from "@hypercerts-org/ui-react";
import { type CSSProperties, type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { Check, SlidersHorizontal, Trash } from "@/components/icons";
import {
  CUSTOM_MODEL_SENTINEL,
  isValidModelId,
  MAX_REFINE_INSTRUCTION_LEN,
} from "@/lib/look/ai-providers";
import {
  deleteCustomLook,
  restoreCustomLook,
  type StoredCustomLook,
  saveCustomLook,
  useCustomLooks,
  useLatestAbort,
  useSessionAiConfig,
} from "@/lib/look/custom-looks";
import { refineLookSpec } from "@/lib/look/generate-look";
import { DEFAULT_LOOK, LOOKS, type LookId } from "@/lib/look/look-data";
import { reapplyActiveCustomLook, useIsDarkMode, useLook } from "@/lib/look/looks";

function tokensToStyle(tokens: Record<string, string>): CSSProperties {
  const style: Record<string, string> = {};
  for (const [key, value] of Object.entries(tokens)) {
    style[key] = value;
  }
  return style;
}

type LookTileItem = {
  id: LookId;
  name: string;
  description: string;
  previewAttr: string;
  previewStyle?: CSSProperties;
  isCustom: boolean;
};

/**
 * Full-width gallery of custom and built-in visual styles with live scoped
 * previews. Uses native `<fieldset>` + visually-hidden radio inputs linked to
 * phrasing `<label>` elements stretched across each tile via `::after`, so
 * keyboard arrow navigation works natively without nesting flow content in
 * `<label>` or colliding with `SegmentedControl`.
 */
export function LookPicker() {
  const [activeLook, setLook] = useLook();
  const customLooks = useCustomLooks();
  const isDark = useIsDarkMode();
  const baseId = useId();
  const groupName = `${baseId}-look`;

  const selectedCustom = customLooks.find((item) => item.id === activeLook) ?? null;

  const items: LookTileItem[] = [
    ...customLooks.map((custom) => ({
      id: custom.id,
      name: custom.spec.name,
      description: custom.spec.summary,
      previewAttr: "custom",
      previewStyle: tokensToStyle(custom.tokens[isDark ? "dark" : "light"]),
      isCustom: true,
    })),
    ...LOOKS.map((preset) => ({
      id: preset.id,
      name: preset.name,
      description: preset.description,
      previewAttr: preset.id,
      isCustom: false,
    })),
  ];

  const handleDelete = (target: StoredCustomLook) => {
    const removed = deleteCustomLook(target.id);
    if (!removed) return;
    if (activeLook === target.id) {
      setLook(DEFAULT_LOOK);
      document.getElementById(`${baseId}-${DEFAULT_LOOK}`)?.focus();
    }
    toast(`Removed "${removed.spec.name}"`, {
      action: {
        label: "Undo",
        onClick: () => {
          if (restoreCustomLook(removed)) setLook(removed.id);
        },
      },
    });
  };

  return (
    <div className="look-picker-wrap">
      {selectedCustom && (
        <SelectedCustomLookBar
          key={selectedCustom.id}
          look={selectedCustom}
          onDelete={() => handleDelete(selectedCustom)}
        />
      )}

      <fieldset className="look-picker-fieldset">
        <legend className="visually-hidden">Visual style</legend>
        <div className="look-picker-grid">
          {items.map((item) => {
            const selected = activeLook === item.id;
            const inputId = `${baseId}-${item.id}`;
            const nameId = `${inputId}-name`;
            const descId = `${inputId}-desc`;
            return (
              <div
                key={item.id}
                className="look-tile"
                data-selected={selected ? "true" : undefined}
              >
                <input
                  id={inputId}
                  type="radio"
                  className="visually-hidden look-tile-input"
                  name={groupName}
                  value={item.id}
                  checked={selected}
                  aria-labelledby={nameId}
                  aria-describedby={descId}
                  onChange={() => setLook(item.id)}
                />
                {/* Carrying `data-hc-theme="certified"` (and `data-hc-mode`) on
                    the inner thumbnail resets Certified's base tokens before the
                    candidate preset or custom inline tokens override them, while
                    the outer tile border and focus outline still reflect the
                    active page theme. */}
                <div
                  className="look-tile-preview"
                  data-hc-theme="certified"
                  data-hc-mode={isDark ? "dark" : undefined}
                  data-hc-look-preview={item.previewAttr}
                  style={item.previewStyle}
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
                      {item.name}
                    </label>
                    <span className="look-tile-indicators" aria-hidden="true">
                      {item.isCustom && <Badge variant="tag">Custom</Badge>}
                      {selected && (
                        <span className="look-tile-check">
                          <Check size={14} />
                        </span>
                      )}
                    </span>
                  </span>
                  <Text id={descId} size="body-sm" tone="muted" className="look-tile-desc">
                    {item.description}
                  </Text>
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}

function SelectedCustomLookBar({
  look,
  onDelete,
}: {
  look: StoredCustomLook;
  onDelete: () => void;
}) {
  const [aiConfig] = useSessionAiConfig();
  const [refining, setRefining] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextController = useLatestAbort();

  const effectiveModel =
    aiConfig.model === CUSTOM_MODEL_SENTINEL ? aiConfig.customModel.trim() : aiConfig.model;
  const hasKey = aiConfig.apiKey.trim().length > 0;

  const handleRefine = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);

    if (!instruction.trim()) {
      setError("Describe the tweak you want to apply.");
      return;
    }
    if (!hasKey) {
      setError("Enter your AI API key in “Generate your own style” above to refine this style.");
      return;
    }
    if (!isValidModelId(aiConfig.provider, effectiveModel)) {
      setError("Select a valid model in “Generate your own style” above first.");
      return;
    }

    const controller = nextController();

    setBusy(true);
    try {
      const result = await refineLookSpec(look.spec, instruction, {
        provider: aiConfig.provider,
        model: effectiveModel,
        apiKey: aiConfig.apiKey,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!result.ok) {
        if (!result.aborted) setError(result.message);
        return;
      }
      const saved = saveCustomLook(result.spec, look.id);
      if (!saved.ok) {
        setError("Couldn't save the refined style in this browser.");
        return;
      }
      reapplyActiveCustomLook();
      setInstruction("");
      setRefining(false);
      toast(`Updated "${saved.look.spec.name}"`);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return (
    <div className="look-custom-bar">
      <div className="look-custom-bar-head">
        <div className="look-custom-bar-info">
          <Text as="span" size="body-sm" className="look-custom-bar-title">
            {look.spec.name}
          </Text>
          {look.spec.sourceHost && (
            <Text as="span" size="micro" tone="muted">
              Inspired by {look.spec.sourceHost}
            </Text>
          )}
        </div>
        <div className="look-custom-bar-actions">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={refining}
            disabled={busy}
            onClick={() => {
              setRefining((prev) => !prev);
              setError(null);
            }}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            {refining ? "Close refine" : "Refine"}
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDelete}>
            <Trash size={14} aria-hidden="true" />
            Delete
          </Button>
        </div>
      </div>

      {refining && (
        <form className="look-custom-refine" onSubmit={handleRefine}>
          <Field
            label="Adjustment"
            description={
              hasKey
                ? "Uses your selected provider and model above."
                : "Add your API key in “Generate your own style” above to refine."
            }
          >
            {(field) => (
              <Input
                {...field}
                type="text"
                value={instruction}
                disabled={busy}
                maxLength={MAX_REFINE_INSTRUCTION_LEN}
                placeholder="e.g. warmer paper background, sharper corners, deeper teal accent"
                onChange={(e) => setInstruction(e.currentTarget.value)}
              />
            )}
          </Field>
          {error && (
            <Banner tone="danger" role="alert">
              {error}
            </Banner>
          )}
          <div className="look-maker-actions">
            <Button type="submit" size="sm" disabled={busy || !instruction.trim()}>
              {busy ? "Refining style…" : "Apply tweak"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
