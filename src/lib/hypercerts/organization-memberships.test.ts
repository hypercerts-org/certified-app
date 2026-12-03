import { describe, expect, it } from "vitest";
import { byOrganization, toBadgeCard, toBadgeDetail, toOrganizationMembership } from "./views";

// Which membership awards a profile may show as the account's organizations.
// Anyone can write an award naming anyone, so only an organization's own
// membership badge, awarded by itself and not ended, counts.

const ORG = "did:plc:org";
const MEMBER = "did:plc:member";
const NOW = new Date("2026-12-04T00:00:00Z").getTime();

function membershipAward(
  options: {
    author?: string;
    definitionAuthor?: string;
    allowedIssuers?: unknown[];
    badgeType?: string;
    record?: Record<string, unknown>;
    response?: string;
    rkey?: string;
  } = {},
) {
  const author = options.author ?? ORG;
  const definitionAuthor = options.definitionAuthor ?? author;
  return {
    uri: `at://${author}/app.certified.badge.award/${options.rkey ?? "a1"}`,
    cid: "bafyaward",
    did: author,
    indexedAt: null,
    author: {
      did: author,
      handle: "forest.certified.one",
      profile: { record: { displayName: "Forest Co" } },
      organization: { record: {} },
    },
    record: {
      subject: { $type: "app.certified.defs#did", did: MEMBER },
      validFrom: "2026-03-10T00:00:00Z",
      createdAt: "2026-11-01T00:00:00Z",
      ...options.record,
    },
    badge: {
      uri: `at://${definitionAuthor}/app.certified.badge.definition/m1`,
      cid: "bafydef",
      did: definitionAuthor,
      indexedAt: null,
      record: {
        badgeType: options.badgeType ?? "membership",
        title: "Member",
        allowedIssuers: options.allowedIssuers ?? [{ did: definitionAuthor }],
      },
    },
    responseStatus: options.response ?? "accepted",
    recipientResponse: null,
  } as unknown as Parameters<typeof toOrganizationMembership>[0];
}

describe("toOrganizationMembership", () => {
  it("reads the organization, the role title and when the membership began", () => {
    const membership = toOrganizationMembership(
      membershipAward({ record: { note: "  Programme lead " } }),
      NOW,
    );
    expect(membership).toMatchObject({
      awardUri: `at://${ORG}/app.certified.badge.award/a1`,
      badgeUri: `at://${ORG}/app.certified.badge.definition/m1`,
      role: "Programme lead",
      since: expect.stringContaining("2026"),
      status: "accepted",
    });
    expect(membership?.organization).toMatchObject({
      did: ORG,
      displayName: "Forest Co",
      isOrganization: true,
    });
  });

  it("is only for membership badges", () => {
    expect(toOrganizationMembership(membershipAward({ badgeType: "affiliation" }), NOW)).toBeNull();
  });

  it("refuses an award of someone else's membership badge", () => {
    // A third party awards the organization's badge: claims a membership it can't grant.
    const award = membershipAward({
      author: "did:plc:mallory",
      definitionAuthor: ORG,
      allowedIssuers: [{ did: ORG }],
    });
    expect(toOrganizationMembership(award, NOW)).toBeNull();
  });

  it("refuses a definition that doesn't allow its own author", () => {
    expect(toOrganizationMembership(membershipAward({ allowedIssuers: [] }), NOW)).toBeNull();
    expect(
      toOrganizationMembership(membershipAward({ allowedIssuers: [{ did: "did:plc:x" }] }), NOW),
    ).toBeNull();
  });

  it("refuses a membership that has ended, and keeps one that ends later", () => {
    const ended = membershipAward({ record: { validUntil: "2026-12-01T00:00:00Z" } });
    expect(toOrganizationMembership(ended, NOW)).toBeNull();
    const later = membershipAward({ record: { validUntil: "2027-01-01T00:00:00Z" } });
    expect(toOrganizationMembership(later, NOW)).not.toBeNull();
  });

  it("refuses an award whose definition the index doesn't have", () => {
    const award = { ...membershipAward(), badge: null } as unknown as Parameters<
      typeof toOrganizationMembership
    >[0];
    expect(toOrganizationMembership(award, NOW)).toBeNull();
  });

  it("falls back to the award's date when it doesn't say when the membership began", () => {
    const membership = toOrganizationMembership(
      membershipAward({ record: { validFrom: undefined } }),
      NOW,
    );
    expect(membership?.time).toBe(new Date("2026-11-01T00:00:00Z").getTime());
  });
});

describe("byOrganization", () => {
  const at = (author: string, validFrom: string, rkey = "a1") => {
    const membership = toOrganizationMembership(
      membershipAward({ author, rkey, record: { validFrom } }),
      NOW,
    );
    if (!membership) throw new Error("expected a membership");
    return membership;
  };

  it("keeps one membership per organization, the newer, most recently joined first", () => {
    const older = at("did:plc:a", "2025-01-01T00:00:00Z");
    const newer = at("did:plc:b", "2026-06-01T00:00:00Z");
    const duplicate = at("did:plc:a", "2026-02-01T00:00:00Z", "a2");
    expect(byOrganization([older, newer, duplicate]).map((m) => m.awardUri)).toEqual([
      newer.awardUri,
      duplicate.awardUri,
    ]);
  });
});

describe("membership badges stay out of the badge views", () => {
  it("is neither a badge an account holds nor one it issues", () => {
    expect(toBadgeCard(membershipAward(), NOW)).toBeNull();
    const award = membershipAward();
    const definition = {
      uri: award.badge?.uri,
      cid: "bafydef",
      did: ORG,
      indexedAt: null,
      author: award.author,
      record: award.badge?.record,
    } as unknown as Parameters<typeof toBadgeDetail>[0];
    expect(toBadgeDetail(definition)).toBeNull();
  });
});
