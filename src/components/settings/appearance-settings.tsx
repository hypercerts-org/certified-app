import { Eyebrow, Heading, Skeleton, Text } from "@hypercerts-org/ui-react";
import { ChevronDown } from "@/components/icons";
import { CustomLookMaker } from "@/components/settings/custom-look-maker";
import { LookPicker } from "@/components/settings/look-picker";
import {
  SettingsGroup,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@/components/settings/settings-frame";
import { ThemeModeControl } from "@/components/theme-control";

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

      <details className="look-experimental-details">
        <summary className="look-experimental-summary">
          <span className="section-heading">
            <Heading level={2} size="heading">
              Experimental
            </Heading>
            <Text as="span" size="body-sm" tone="muted" className="measure">
              Generate a custom style or try experimental visual themes in this browser.
            </Text>
          </span>
          <ChevronDown size={18} className="look-experimental-chevron" aria-hidden="true" />
        </summary>

        <div className="look-experimental-stack">
          <section className="look-experimental-block">
            <div className="section-heading">
              <Eyebrow>Custom style</Eyebrow>
              <Heading level={3} size="heading">
                Generate your own style
              </Heading>
              <Text size="body-sm" tone="muted" className="measure">
                Create a custom style from any public website using your own AI API key.
              </Text>
            </div>
            <CustomLookMaker />
          </section>

          <section className="look-experimental-block look-experimental-block-divided">
            <div className="section-heading">
              <Eyebrow>Style library</Eyebrow>
              <Heading level={3} size="heading">
                Or use one of these styles
              </Heading>
              <Text size="body-sm" tone="muted" className="measure">
                Your custom styles and built-in themes — changes colors, typefaces, and corners
                across Certified.
              </Text>
            </div>
            <LookPicker />
          </section>
        </div>
      </details>
    </SettingsSection>
  );
}

/** Loading placeholder shaped like Color mode + collapsed Experimental disclosure. */
export function AppearanceSettingsSkeleton() {
  return (
    <div className="settings-panel" aria-hidden>
      <div className="settings">
        <SettingsRowsSkeleton rows={1} />
        <div className="look-experimental-details look-experimental-skeleton">
          <Skeleton variant="line" className="skeleton-heading" />
          <Skeleton variant="line" className="skeleton-meta" />
        </div>
      </div>
    </div>
  );
}
