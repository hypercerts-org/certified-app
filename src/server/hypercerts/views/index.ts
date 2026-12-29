// Plain, serializable view models for the UI, and the mappers that make them
// from the API's answers. One module per kind of record.
//
// The API returns records whose blob references and union types are
// awkward to pass across the server/client boundary. Pages and tiles only see
// these shapes, so swapping the data source (@hypercerts-org/api today, the
// Hypercerts SDK later) does not touch any component.
//
// The mappers take the typed API views and trust them: the API leaves out
// records that don't match their Lexicon. A field that allows several types
// (a union) is told apart with the type's own `$isTypeOf`.

import "server-only";

export { getCollectionFromUri, getDidFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
export {
  type ActivityCard,
  type Contributor,
  formatPeriod,
  toActivityCard,
  toContributors,
} from "./activities";
export {
  type ActorCard,
  type ActorDetail,
  type FollowRef,
  isUnlisted,
  type PersonRow,
  type ProfileVersion,
  toActorCard,
  toActorDetail,
  toEmailAddress,
  toFollowRow,
  toProfileVersion,
} from "./actors";
export {
  type BadgeCard,
  type BadgeDetail,
  ENDORSEMENT_BADGE_TYPE,
  type EndorsementRef,
  isAllowedBadgeIssuer,
  isPlainEndorsement,
  PLAIN_ENDORSEMENT,
  sortBadges,
  toBadgeCard,
  toBadgeDetail,
  toEndorsementCard,
} from "./badges";
export {
  type Attachment,
  type Evaluation,
  type FileLink,
  type Measurement,
  toAttachment,
  toEvaluation,
  toMeasurement,
} from "./context";
export {
  formatMoney,
  isCountableFundingReceipt,
  isOtherCurrencyReceipt,
  isUnlistedTokenTicker,
  isValidCurrencyCode,
  sumByCurrency,
} from "./currencies";
export {
  type Age,
  type ExploreAccount,
  type ExploreProject,
  toAge,
  toExploreProject,
} from "./explore";
export type { FeedLink, FeedRecipient, FeedRow, FeedTarget } from "./feed";
export {
  formatDate,
  formatValue,
  getAwardSubject,
  getImageUrl,
  getPlainText,
  type Page,
} from "./fields";
export {
  BIOME_TRUST_DID,
  classifyFundingReceipts,
  type FundingProvenance,
  GAINFOREST_DID,
  getTrustedFundingAuthors,
  getTrustedPlatformName,
  isTrustedFundingPlatform,
  isTrustedFundingReceipt,
  MAEARTH_DID,
  TRUSTED_FUNDING_PLATFORMS,
} from "./funding-sources";
export type { ListCard, ListItem } from "./lists";
export { getLocationBlobCid, type Place, toPlace, toPlainLocation } from "./places";
export {
  getProjectTimeframe,
  type ProjectCard,
  type ProjectDetail,
  toProjectCard,
  toProjectDetail,
} from "./projects";
export {
  type Receipt,
  type ReceiptParty,
  toReceipt,
  toReceiptDetail,
  toWalletTarget,
} from "./receipts";
