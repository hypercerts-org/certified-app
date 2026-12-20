import { Badge, Heading, Skeleton, Text } from "@hypercerts-org/ui-react";
import { skeletonSlots } from "@/components/cards";
import { CustomLookMaker } from "@/components/settings/custom-look-maker";
import { LookPicker } from "@/components/settings/look-picker";
import {
  SettingsGroup,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@/components/settings/settings-frame";
import { ThemeModeControl } from "@/components/theme-control";
import { LOOKS } from "@/lib/look/look-data";

/**
 * Shared appearance settings body for personal and self-owned organization
 * settings. Explicitly notes browser-local scope so organization admins know
 * selecting a style does not restyle their public organization profile.
 */
export function AppearanceSettingsContent() {
  return (
    <SettingsSection description="Saved in this browser only — only you see these appearance settings.">
      <SettingsGroup>
        <SettingsRow
          label="Color mode"
          description="Choose light mode, dark mode, or follow your operating system preference."
        >
          <ThemeModeControl />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup
        title="Experimental"
        description="Custom visual styles are experimental and only affect this browser."
        action={<Badge variant="tag">Experimental</Badge>}
      >
        <div className="look-experimental-stack">
          <div className="look-experimental-block">
            <div className="section-heading">
              <Heading level={3} size="heading">
                Generate your own style
              </Heading>
              <Text size="body-sm" tone="muted" className="measure">
                Create a custom style from any public website using your own AI API key.
              </Text>
            </div>
            <CustomLookMaker />
          </div>

          <div className="look-experimental-block look-experimental-block-divided">
            <div className="section-heading">
              <Heading level={3} size="heading">
                Or use one of these styles
              </Heading>
              <Text size="body-sm" tone="muted" className="measure">
                Change colors, typefaces, and corners across Certified.
              </Text>
            </div>
            <LookPicker />
          </div>
        </div>
      </SettingsGroup>
    </SettingsSection>
  );
}

/** Loading placeholder shaped like Color mode + Experimental styles. */
export function AppearanceSettingsSkeleton() {
  return (
    <div className="settings-panel" aria-hidden>
      <div className="settings">
        <SettingsRowsSkeleton rows={1} />
        <div className="settings-group">
          <div className="settings-group-head">
            <Skeleton variant="line" className="skeleton-label" />
          </div>
          <div className="look-experimental-stack">
            <Skeleton variant="box" className="look-tile-skeleton" />
            <div className="look-picker-fieldset">
              <div className="look-picker-grid">
                {skeletonSlots(LOOKS.length).map((slot) => (
                  <Skeleton key={slot} variant="box" className="look-tile-skeleton" />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
