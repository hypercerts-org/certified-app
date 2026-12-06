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
  getIndexedOrganizationCid,
  getIndexedProfile,
} from "./actors";
export {
  type AwardedBadge,
  type BadgeHolder,
  type Badges,
  badgeAwardIndexed,
  badgeDefinitionIndexed,
  getAcceptedBadgeCount,
  getAwardedBadges,
  getBadge,
  getBadgeHolderCount,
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
  type IssuedBadge,
  listBadgeHolders,
} from "./badges";
export { getCommentCounts, listComments } from "./comments";
export {
  type AccountType,
  EXPLORE_PAGE,
  type ExploreItem,
  type ExploreSort,
  exploreAccounts,
  exploreActivities,
  exploreFeatured,
  exploreProjects,
} from "./explore";
export {
  getFundingSummary,
  hasReceivedFunding,
  hasRecordFunding,
  listReceiptsPage,
  type ReceiptFilter,
  type ReceiptRow,
} from "./funding";
export {
  type EndorsementListMembership,
  getIndexedList,
  getIndexedListsByType,
  getList,
  getListItems,
  listEndorsementListsWithItems,
  listLists,
} from "./lists";
export { getPlace, listSavedPlaces, type SavedPlace } from "./locations";
export { getNetworkFundingData } from "./network-funding";
export {
  getNetworkGraphData,
  getNetworkGraphKindData,
  type NetworkGraphKindSlice,
} from "./network-graph";
export {
  getNetworkMapData,
  type MapPinKind,
  type NetworkMapArea,
  type NetworkMapData,
  type NetworkMapPin,
  type NetworkMapRegion,
} from "./network-map";
export { getProfileFeed } from "./profile-feed";
export {
  type Endorsements,
  type FollowCounts,
  getActorLikesForSubjects,
  getActorRepostsForSubjects,
  getEndorsement,
  getEndorsements,
  getEndorsers,
  getEntityFollow,
  getFollow,
  getFollowCounts,
  getGivenEndorsementCount,
  getIndexedActorLike,
  getIndexedActorRepost,
  getIndexedEndorsement,
  getIndexedEndorsements,
  getIndexedEntityFollow,
  getIndexedFollow,
  getLikeCounts,
  getProjectFollowerCount,
  getProjectFollowers,
  getRepostCounts,
  listEndorsements,
  listFollows,
  listLikes,
  listProjectsFollowed,
  listReposts,
  type PeoplePage,
  type ProjectFollowRow,
} from "./social";
export {
  attachmentIndexed,
  type EvaluationWithEvaluators,
  getIndexedAttachmentCid,
  getTimeline,
  type TimelineItem,
  type TimelineOn,
} from "./timeline";
export {
  activityIndexed,
  type Count,
  getActivityContributors,
  getActivityRecord,
  getIndexedActivityCid,
  getIndexedProjectCid,
  getListCount,
  getNetworkCounts,
  getProjectCount,
  getProjectPlace,
  getProjectRecord,
  getProjectsWith,
  getRecordCounts,
  getWork,
  getWorkspaceProjects,
  listActivitiesPage,
  listOwnProjects,
  listProjectActivitiesPage,
  listProjectsPage,
  type ProjectRole,
  projectIndexed,
  resolveRecordTitles,
  type Work,
  type WorkOwner,
  type WorkspaceProjectEntry,
} from "./work";
export {
  getCombinedWorkspaceTrail,
  getWorkspaceTrail,
  type TrailLink,
  type WorkspaceTrailItem,
  type WorkspaceTrailKind,
  type WorkspaceTrailScope,
} from "./workspace-trail";
