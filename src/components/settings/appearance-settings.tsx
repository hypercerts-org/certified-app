// Settings → Appearance: color mode and visual style.

import { Skeleton } from "@hypercerts-org/ui-react";
import { ThemeModeControl } from "@/components/layout/theme-control";
import { getSkeletonKeys } from "@/components/records/cards";
import { LookPicker } from "@/components/settings/look-picker";
import {
  SettingsGroup,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@/components/settings/settings-frame";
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
        title="Style"
        description="Change colors, typefaces, and corners across Certified."
      >
        <LookPicker />
      </SettingsGroup>
    </SettingsSection>
  );
}

/** Loading placeholder shaped like Color mode + the 6-card style gallery. */
export function AppearanceSettingsSkeleton() {
  return (
    <div className="settings-panel" aria-hidden>
      <div className="settings">
        <SettingsRowsSkeleton rows={1} />
        <div className="settings-group">
          <div className="settings-group-head">
            <Skeleton variant="line" className="skeleton-label" />
          </div>
          <div className="look-picker-fieldset">
            <div className="look-picker-grid">
              {getSkeletonKeys(LOOKS.length).map((slot) => (
                <Skeleton key={slot} variant="box" className="look-tile-skeleton" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
