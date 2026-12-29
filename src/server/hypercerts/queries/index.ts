// The read queries that pages, route handlers and actions use, gathered from
// the modules beside this one.

// upstream: sdk-read-layer
// Read queries against the Hypercerts API.
//
// Every page and route handler reads through these functions; nothing else
// talks to the API. Domain modules live under `./queries/` and call XRPC
// endpoints with `@atproto/lex` and `@hypercerts-org/api`. When the Hypercerts
// SDK ships its read layer, only the bodies of these modules need to change.
import "server-only";

export {
  type AccountProject,
  getAccountProjects,
  type ProjectOwner,
  type ProjectRole,
} from "./account-projects";
export { getAccountStats } from "./account-stats";
export {
  type ActivityDetail,
  getActivityContributors,
  getActivityRecord,
  getIndexedActivityCid,
  getProjectActivities,
  isActivityIndexed,
} from "./activities";
export {
  getActor,
  getActorCards,
  getActorPlace,
  getIndexedOrganizationCid,
  getIndexedProfile,
  getUnlisted,
  hasPublishedRecords,
  resolveSegmentDid,
} from "./actors";
export {
  type AwardedBadge,
  type BadgeHolder,
  getAwardedBadges,
  getBadge,
  getBadgeHolders,
  getBadges,
  getIndexedBadgeAwardResponse,
  getIssuedBadges,
  getIssuerBadgesForSubject,
  getRecordBadgeCount,
  getRecordBadges,
  getRejectedBadges,
  getYourBadges,
  hasAwardsTo,
  isBadgeAwardIndexed,
  isBadgeDefinitionIndexed,
} from "./badges";
export { getCommentCounts, getComments } from "./comments";
export {
  type Count,
  getNetworkCounts,
  getProjectCount,
} from "./counts";
export {
  getActorEvaluations,
  isEvaluationIndexed,
  type ProfileEvaluation,
} from "./evaluations";
export { getProfileFeed } from "./event-pages";
export {
  type AccountType,
  EXPLORE_PAGE,
  type ExploreItem,
  type ExploreSort,
  getExploreAccounts,
  getExploreFeatured,
  getExploreProjects,
} from "./explore";
export {
  getFundingSummary,
  getReceipts,
  hasFunding,
  type ReceiptFilter,
  type ReceiptRow,
} from "./funding";
export {
  getEndorsementLists,
  getIndexedList,
  getIndexedListsByType,
  getList,
  getListItems,
  getLists,
} from "./lists";
export { getPlace, getSavedPlaces, type SavedPlace } from "./locations";
export { getNetworkFeed } from "./network-feed";
export {
  getNetworkGraphData,
  getNetworkGraphKindData,
  type NetworkGraphKindSlice,
} from "./network-graph";
export {
  getIndexedProjectCid,
  getProjectPlace,
  getProjectRecord,
  getProjectsWith,
  isProjectIndexed,
} from "./projects";
export { getIndexedActorReaction, getReactions, getReactors } from "./reactions";
export { getReceipt, type ReceiptDetail } from "./receipt";
export {
  getEndorsement,
  getEndorsements,
  getEndorsers,
  getEntityFollow,
  getFollow,
  getFollowedProjects,
  getFollows,
  getIndexedEndorsement,
  getIndexedEndorsements,
  getIndexedEndorsementsOf,
  getIndexedEntityFollow,
  getIndexedFollow,
  getProjectFollowerCount,
  getProjectFollowers,
  type PeoplePage,
  type ProjectFollowRow,
} from "./social";
export {
  getIndexedAttachmentCid,
  isAttachmentIndexed,
  type TimelineItem,
  type TimelineOn,
} from "./timeline";
export { getTimelineForVisit } from "./timeline-access";
export { getTrustedEvaluatorDids, getTrustedEvaluators } from "./trusted-evaluators";
export {
  getCombinedWorkspaceHistory,
  getWorkspaceHistory,
  type WorkspaceHistoryItem,
  type WorkspaceHistoryKind,
  type WorkspaceScope,
} from "./workspace-history";
