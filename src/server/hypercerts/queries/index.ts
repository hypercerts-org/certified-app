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
  listProjectActivitiesPage,
} from "./activities";
export {
  didOfSegment,
  getActor,
  getActorCards,
  getActorPlace,
  getIndexedOrganizationCid,
  getIndexedProfile,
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
  listBadgeHolders,
} from "./badges";
export { chunks } from "./client";
export { getCommentCounts, listComments } from "./comments";
export {
  type Count,
  getListCount,
  getNetworkCounts,
  getProjectCount,
  getRecordCounts,
} from "./counts";
export {
  evaluationIndexed,
  getEvaluationCount,
  listActorEvaluations,
  type ProfileEvaluation,
} from "./evaluations";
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
  hasFunding,
  hasRecordFunding,
  listReceiptsPage,
  type ReceiptFilter,
  type ReceiptRow,
} from "./funding";
export {
  getIndexedEndorsementsOf,
  getIndexedList,
  getIndexedListsByType,
  getList,
  getListItems,
  listEndorsementListsWithItems,
  listLists,
} from "./lists";
export { getPlace, listSavedPlaces, type SavedPlace } from "./locations";
export {
  getNetworkGraphData,
  getNetworkGraphKindData,
  type NetworkGraphKindSlice,
} from "./network-graph";
export { getProfileFeed } from "./profile-feed";
export {
  getIndexedProjectCid,
  getProjectPlace,
  getProjectRecord,
  getProjectsWith,
  projectIndexed,
} from "./projects";
export { getIndexedActorReaction, getReactions, listReactors } from "./reactions";
export { getReceipt, type ReceiptDetail } from "./receipt";
export { resolveRecordTitles } from "./record-titles";
export {
  getEndorsement,
  getEndorsements,
  getEndorsers,
  getEntityFollow,
  getFollow,
  getFollowCounts,
  getFollowerCount,
  getFollowingCounts,
  getIndexedEndorsement,
  getIndexedEndorsements,
  getIndexedEntityFollow,
  getIndexedFollow,
  getProjectFollowerCount,
  getProjectFollowers,
  getReceivedEndorsementCount,
  listEndorsements,
  listFollows,
  listProjectsFollowed,
  type PeoplePage,
  type ProjectFollowRow,
} from "./social";
export {
  attachmentIndexed,
  getIndexedAttachmentCid,
  getTimeline,
  type TimelineItem,
  type TimelineOn,
} from "./timeline";
export {
  getCombinedWorkspaceHistory,
  getWorkspaceHistory,
  type WorkspaceHistoryItem,
  type WorkspaceHistoryKind,
  type WorkspaceScope,
} from "./workspace-history";
