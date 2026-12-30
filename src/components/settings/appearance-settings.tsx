// Settings → Appearance: color mode and visual style.

import { ThemeModeControl } from "@/components/layout/theme-control";
import { LookPicker, LookPickerSkeleton } from "@/components/settings/look-picker";
import {
  SettingsGroup,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@/components/settings/settings-frame";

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

/** Loading placeholder shaped like Color mode + the style gallery. */
export function AppearanceSettingsSkeleton() {
  return (
    <div aria-hidden>
      <SettingsSection>
        <SettingsRowsSkeleton rows={1} />
        <LookPickerSkeleton />
      </SettingsSection>
    </div>
  );
}
