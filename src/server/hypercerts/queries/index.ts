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
export {
  type ActivityDetail,
  activityIndexed,
  getActivityContributors,
  getActivityRecord,
  getIndexedActivityCid,
  getProjectActivities,
} from "./activities";
export {
  didOfSegment,
  getActor,
  getActorCards,
  getActorPlace,
  getIndexedOrganizationCid,
  getIndexedProfile,
  getUnlisted,
  hasPublishedRecords,
} from "./actors";
export {
  type AwardedBadge,
  type BadgeHolder,
  badgeAwardIndexed,
  badgeDefinitionIndexed,
  getAcceptedBadgeCount,
  getAwardedBadges,
  getBadge,
  getBadgeCount,
  getBadgeHolders,
  getBadges,
  getIndexedBadgeAwardResponse,
  getIssuedBadgeCount,
  getIssuedBadges,
  getIssuerBadgesForSubject,
  getRecordBadgeCount,
  getRecordBadges,
  getRejectedBadgeCount,
  getRejectedBadges,
  getUnclaimedBadgeCount,
  getWorkspaceAwardedBadgeCount,
  getYourBadgeCount,
  getYourBadges,
  hasAwardsTo,
} from "./badges";
export { chunks, mapBounded } from "./client";
export { getCommentCounts, getComments } from "./comments";
export {
  type Count,
  getListCount,
  getNetworkCounts,
  getProjectCount,
  getRecordCounts,
} from "./counts";
export {
  evaluationIndexed,
  getActorEvaluations,
  getEvaluationCount,
  type ProfileEvaluation,
} from "./evaluations";
export { getProfileFeed } from "./event-pages";
export {
  type AccountType,
  EXPLORE_PAGE,
  type ExploreItem,
  type ExploreSort,
  exploreAccounts,
  exploreFeatured,
  exploreProjects,
} from "./explore";
export {
  getFundingSummary,
  getReceipts,
  hasFunding,
  hasRecordFunding,
  type ReceiptFilter,
  type ReceiptRow,
} from "./funding";
export {
  getEndorsementLists,
  getIndexedEndorsementsOf,
  getIndexedList,
  getIndexedListsByType,
  getList,
  getListItems,
  getLists,
} from "./lists";
export { getPlace, getSavedPlaces, type SavedPlace } from "./locations";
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
  projectIndexed,
} from "./projects";
export { getIndexedActorReaction, getReactions, getReactors } from "./reactions";
export { getReceipt, type ReceiptDetail } from "./receipt";
export { getRecordTitles } from "./record-titles";
export {
  getEndorsement,
  getEndorsementSummary,
  getEndorsements,
  getEndorsers,
  getEntityFollow,
  getFollow,
  getFollowCounts,
  getFollowedProjects,
  getFollowerCount,
  getFollowingCounts,
  getFollows,
  getIndexedEndorsement,
  getIndexedEndorsements,
  getIndexedEntityFollow,
  getIndexedFollow,
  getProjectFollowerCount,
  getProjectFollowers,
  getReceivedEndorsementCount,
  type PeoplePage,
  type ProjectFollowRow,
} from "./social";
export {
  attachmentIndexed,
  getIndexedAttachmentCid,
  type TimelineItem,
  type TimelineOn,
} from "./timeline";
export { timelineForVisit } from "./timeline-access";
export {
  getCombinedWorkspaceHistory,
  getWorkspaceHistory,
  type WorkspaceHistoryItem,
  type WorkspaceHistoryKind,
  type WorkspaceScope,
} from "./workspace-history";
