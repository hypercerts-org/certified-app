// Read queries against the Hypercerts API.
//
// Every page and route handler reads through these functions; nothing else
// talks to the API. Domain modules live under `./queries/` and call XRPC
// endpoints with `@atproto/lex` and `@hypercerts-org/api`. When the Hypercerts
// SDK ships its read layer, only the bodies of these modules need to change.
import "server-only";

export {
  didOfSegment,
  getActor,
  getActorCards,
  getActorPlace,
  getIndexedProfile,
} from "./actors";
export {
  type AwardedBadge,
  type BadgeHolder,
  type BadgeHolders,
  type BadgeRecipient,
  type Badges,
  badgeAwardIndexed,
  badgeDefinitionIndexed,
  getAcceptedBadgeCount,
  getAwardedBadgeCount,
  getAwardedBadges,
  getBadge,
  getBadgeHolderCount,
  getBadges,
  getIndexedBadgeAwardResponse,
  getIssuedBadgeCount,
  getIssuedBadges,
  getIssuerBadgesForSubject,
  getProjectBadgeCount,
  getProjectBadges,
  getRecordBadgeCount,
  getRecordBadges,
  getRejectedBadgeCount,
  getRejectedBadges,
  getUnclaimedBadgeCount,
  getYourBadgeCount,
  getYourBadges,
  type IssuedBadge,
  listBadgeHolders,
  type ProjectBadge,
} from "./badges";
export {
  type AccountType,
  EXPLORE_PAGE,
  type ExploreItem,
  type ExploreSort,
  exploreAccounts,
  exploreActivities,
  exploreFeatured,
  exploreProjects,
  type FeaturedKind,
} from "./explore";
export {
  type FundingSummary,
  getFundingSummary,
  hasFunding,
  hasRecordFunding,
  listReceiptsPage,
  type ReceiptFilter,
  type ReceiptRow,
} from "./funding";
export {
  getIndexedList,
  getIndexedListsByType,
  getList,
  getListItems,
  LIST_ITEMS_PAGE,
  type ListDetail,
  listLists,
  resolveListItems,
} from "./lists";
export { getPlace, listSavedPlaces, type SavedPlace } from "./locations";
export { getProfileFeed } from "./profile-feed";
export {
  type Endorsements,
  type FollowCounts,
  getActorLikesForSubjects,
  getEndorsement,
  getEndorsements,
  getEndorsers,
  getEntityFollow,
  getFollow,
  getFollowCounts,
  getGivenEndorsementCount,
  getIndexedActorLike,
  getIndexedEndorsement,
  getIndexedEndorsements,
  getIndexedEntityFollow,
  getIndexedFollow,
  getLikeCounts,
  getProjectFollowerCount,
  getProjectFollowers,
  listEndorsements,
  listFollows,
  listProjectsFollowed,
  type PeoplePage,
  type ProjectFollowRow,
} from "./social";
export {
  type EvaluationWithEvaluators,
  getTimeline,
  type TimelineItem,
  type TimelineOn,
} from "./timeline";
export {
  type ActivityDetail,
  activityIndexed,
  type Count,
  getActivityContributors,
  getActivityRecord,
  getNetworkCounts,
  getProjectPlace,
  getProjectRecord,
  getProjectsWith,
  getRecordCounts,
  getWork,
  listActivitiesPage,
  listLatestRecords,
  listOwnActivities,
  listProjectActivitiesPage,
  listProjectsPage,
  type NetworkCounts,
  projectIndexed,
  type RecordCounts,
  resolveRecordTitles,
  type Work,
} from "./work";
