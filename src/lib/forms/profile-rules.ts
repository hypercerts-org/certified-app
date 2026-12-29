// The checks on a profile's and an organization's text, in the settings and
// when an organization is created. The limits come from @hypercerts-org/lexicon
// (app.certified.actor) through the generated lexicon-limits.ts.

import { createStringFieldValidator } from "@/lib/forms/form-rules";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";

const profile = lexiconLimits["app.certified.actor.profile"];
const organization = lexiconLimits["app.certified.actor.organization"];

/** The lexicon's limits for each text field. */
export const profileLimits = {
  displayName: profile.displayName,
  description: profile.description,
  legalName: organization.legalName,
  organizationType: organization.organizationType.items,
  longDescription: lexiconLimits["org.hypercerts.defs#descriptionString"].value,
  linkLabel: lexiconLimits["app.certified.actor.organization#urlItem"].label,
};

/** How many types an organization may have. */
export const MAX_ORGANIZATION_TYPES = organization.organizationType.maxItems;

/** How many additional links an organization may have: ours, the lexicon sets none. */
export const MAX_ORGANIZATION_LINKS = 10;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkProfileField = {
  displayName: createStringFieldValidator(profileLimits.displayName),
  description: createStringFieldValidator(profileLimits.description),
  legalName: createStringFieldValidator(profileLimits.legalName),
  organizationType: createStringFieldValidator(profileLimits.organizationType),
  longDescription: createStringFieldValidator(profileLimits.longDescription),
  linkLabel: createStringFieldValidator(profileLimits.linkLabel),
};
