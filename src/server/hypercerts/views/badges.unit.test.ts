import { FIXED_NOW, FIXED_NOW_MS } from "@test/clock";
import { beforeEach, describe, expect, it } from "vitest";
import { sortBadges, toBadgeCard } from "./badges";

// The rules for which awards show as badges, and in what order.

const ISSUER = "did:plc:issuer";
const DAY_MS = 86_400_000;

let nextAwardId = 0;

beforeEach(() => {
  nextAwardId = 0;
});

function award(
  definition: Record<string, unknown>,
  options: { response?: string; record?: Record<string, unknown>; author?: string } = {},
) {
  nextAwardId += 1;
  return {
    uri: `at://${options.author ?? ISSUER}/app.certified.badge.award/award-${nextAwardId}`,
    cid: "bafy",
    did: options.author ?? ISSUER,
    indexedAt: null,
    author: { did: options.author ?? ISSUER, profile: null, organization: null },
    record: {
      createdAt: "2026-06-12T00:00:00Z",
      subject: { did: "did:plc:me" },
      ...options.record,
    },
    badge: {
      uri: `at://${ISSUER}/app.certified.badge.definition/1`,
      cid: "bafy",
      did: ISSUER,
      indexedAt: null,
      record: { badgeType: "certification", title: "Good Market Approved", ...definition },
    },
    responseStatus: options.response ?? "accepted",
    recipientResponse: null,
  } as unknown as Parameters<typeof toBadgeCard>[0];
}

describe("toBadgeCard", () => {
  it("shows a badge with its own title, type and issuer", () => {
    const card = toBadgeCard(award({}, { record: { note: "Reviewed" } }), FIXED_NOW_MS);
    expect(card).toMatchObject({
      title: "Good Market Approved",
      type: "Certification",
      note: "Reviewed",
      status: "accepted",
      expired: false,
    });
    expect(card?.issuer.did).toBe(ISSUER);
  });

  it("leaves plain endorsements to the Endorsements section, not other endorsement badges", () => {
    expect(
      toBadgeCard(award({ badgeType: "endorsement", title: "Endorsement" }), FIXED_NOW_MS),
    ).toBeNull();
    expect(
      toBadgeCard(award({ badgeType: "endorsement", title: "Trusted Evaluator" }), FIXED_NOW_MS)
        ?.title,
    ).toBe("Trusted Evaluator");
  });

  it("never shows a rejected award", () => {
    expect(toBadgeCard(award({}, { response: "rejected" }), FIXED_NOW_MS)).toBeNull();
  });

  it("keeps an award awaiting a response apart", () => {
    expect(toBadgeCard(award({}, { response: "unanswered" }), FIXED_NOW_MS)?.status).toBe(
      "unanswered",
    );
  });

  it("drops an award from an issuer the definition doesn't allow (including empty allowedIssuers)", () => {
    const definition = { allowedIssuers: [{ did: "did:plc:someone-else" }] };
    expect(toBadgeCard(award(definition), FIXED_NOW_MS)).toBeNull();
    expect(toBadgeCard(award({ allowedIssuers: [] }), FIXED_NOW_MS)).toBeNull();
    expect(toBadgeCard(award({ allowedIssuers: [{ did: ISSUER }] }), FIXED_NOW_MS)).not.toBeNull();
  });

  it("marks a badge past its validity as expired and keeps future ones active", () => {
    const prevYear = FIXED_NOW.getUTCFullYear() - 1;
    const expiredCard = toBadgeCard(
      award({}, { record: { validUntil: `${prevYear}-03-01T00:00:00Z` } }),
      FIXED_NOW_MS,
    );
    expect(expiredCard).toMatchObject({ expired: true, validUntilLabel: `Mar ${prevYear}` });

    const activeCard = toBadgeCard(
      award({}, { record: { validUntil: new Date(FIXED_NOW_MS + 30 * DAY_MS).toISOString() } }),
      FIXED_NOW_MS,
    );
    expect(activeCard?.expired).toBe(false);
  });
});

describe("sortBadges", () => {
  it("puts badges in force first, by weight then newest, and expired ones last", () => {
    const at = (date: string, extra: Record<string, unknown> = {}) => {
      const card = toBadgeCard(
        award({ title: date }, { record: { createdAt: date, ...extra } }),
        FIXED_NOW_MS,
      );
      if (!card) throw new Error("expected a badge");
      return card;
    };
    const expired = at("2026-09-01T00:00:00Z", {
      validUntil: new Date(FIXED_NOW_MS - DAY_MS).toISOString(),
    });
    const older = at("2026-01-01T00:00:00Z");
    const newer = at("2026-08-01T00:00:00Z");
    const weighted = { ...at("2025-01-01T00:00:00Z"), weight: 5 };
    expect(sortBadges([expired, older, newer, weighted]).map((card) => card.title)).toEqual([
      "2025-01-01T00:00:00Z",
      "2026-08-01T00:00:00Z",
      "2026-01-01T00:00:00Z",
      "2026-09-01T00:00:00Z",
    ]);
  });
});
