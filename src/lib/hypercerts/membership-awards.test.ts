import { describe, expect, it } from "vitest";
import {
  evaluateMemberships,
  isGroupMembershipDefinition,
  type MembershipAward,
  membershipIssuers,
  parseDate,
  shownMembers,
} from "./membership-awards";

// A membership shows on a profile only when the organization said so itself,
// under its own membership definition, while it is current, and the person's
// latest answer is yes. Each test changes one thing about a membership that
// would show, so it fails for that one reason.

const PERSON = "did:plc:person";
const ORG = "did:plc:org";
const OTHER_ORG = "did:plc:otherorg";
const STRANGER = "did:plc:stranger";
const NOW = Date.parse("2026-12-01T12:00:00Z");

const definitionUri = (repo = ORG) => `at://${repo}/app.certified.badge.definition/member`;

function award(
  options: {
    rkey?: string;
    repo?: string;
    author?: string;
    record?: Partial<MembershipAward["record"]>;
    badge?: MembershipAward["badge"];
    definition?: Record<string, unknown>;
  } = {},
): MembershipAward {
  const repo = options.repo ?? ORG;
  const badgeUri = (options.record?.badge as { uri?: string } | undefined)?.uri ?? definitionUri();
  return {
    uri: `at://${repo}/app.certified.badge.award/${options.rkey ?? "a1"}`,
    author: { did: options.author ?? repo },
    record: {
      subject: { $type: "app.certified.defs#did", did: PERSON },
      badge: { uri: badgeUri, cid: "bafydefinition" },
      note: "Board member",
      createdAt: "2026-06-01T00:00:00Z",
      ...options.record,
    },
    badge:
      options.badge !== undefined
        ? options.badge
        : {
            uri: badgeUri,
            record: {
              badgeType: "membership",
              allowedIssuers: [{ $type: "app.certified.defs#did", did: ORG }],
              ...options.definition,
            },
          },
    recipientResponse: null,
  };
}

/** The award with the person's response joined to it, as the API returns it. */
function answered(
  target: MembershipAward,
  answer: string,
  options: {
    repo?: string;
    rkey?: string;
    createdAt?: unknown;
    awardUri?: string;
    cid?: string;
  } = {},
): MembershipAward {
  return {
    ...target,
    recipientResponse: {
      uri: `at://${options.repo ?? PERSON}/app.certified.badge.response/${options.rkey ?? "r1"}`,
      record: {
        badgeAward: { uri: options.awardUri ?? target.uri, cid: options.cid ?? "bafyaward" },
        response: answer,
        createdAt: options.createdAt ?? "2026-06-02T00:00:00Z",
      },
    },
  };
}

function evaluate(awards: MembershipAward[]) {
  const { shown, pending, hidden } = evaluateMemberships({ account: PERSON, awards, now: NOW });
  return {
    shown: shown.map((m) => ({ uri: m.award.uri, organization: m.organization, role: m.role })),
    pending: pending.map((m) => m.award.uri),
    hidden: hidden.map((m) => m.award.uri),
  };
}

/** Whether the award shows once accepted, is asked about, and is hidden once rejected. */
function verdict(target: MembershipAward) {
  return {
    shown: evaluate([answered(target, "accepted")]).shown.length > 0,
    asked: evaluate([target]).pending.length > 0,
    hidden: evaluate([answered(target, "rejected")]).hidden.length > 0,
  };
}

const NEITHER = { shown: false, asked: false, hidden: false };
const HOLDS = { shown: true, asked: true, hidden: true };

describe("a membership that holds", () => {
  it("shows once accepted, with the organization and its role", () => {
    const a = award({ record: { note: "  Board member  " } });
    expect(evaluate([answered(a, "accepted")]).shown).toEqual([
      { uri: a.uri, organization: ORG, role: "Board member" },
    ]);
  });

  it("is only asked about until the person answers", () => {
    const a = award();
    expect(evaluate([a])).toEqual({ shown: [], pending: [a.uri], hidden: [] });
  });

  it("stays off the profile once rejected, and isn't asked again: it is hidden", () => {
    const a = award();
    expect(evaluate([answered(a, "rejected")])).toEqual({
      shown: [],
      pending: [],
      hidden: [a.uri],
    });
  });

  it("shows no role when the note is empty", () => {
    const a = award({ record: { note: "   " } });
    expect(evaluate([answered(a, "accepted")]).shown[0].role).toBeNull();
  });
});

describe("who may say someone is a member", () => {
  it("ignores a forged award: someone else, using the organization's definition", () => {
    expect(verdict(award({ repo: STRANGER }))).toEqual(NEITHER);
  });

  it("ignores an award by an allowed issuer that isn't the definition's owner (not self-issued)", () => {
    const allowedBoth = { allowedIssuers: [{ did: ORG }, { did: STRANGER }] };
    expect(verdict(award({ repo: STRANGER, definition: allowedBoth }))).toEqual(NEITHER);
    // The same definition, self-issued, holds.
    expect(verdict(award({ definition: allowedBoth }))).toEqual(HOLDS);
  });

  it("holds without allowedIssuers: anyone may issue it, and it is self-issued", () => {
    expect(verdict(award({ definition: { allowedIssuers: undefined } }))).toEqual(HOLDS);
  });

  it("enforces allowedIssuers when the list is there, even empty", () => {
    expect(verdict(award({ definition: { allowedIssuers: [] } }))).toEqual(NEITHER);
    expect(verdict(award({ definition: { allowedIssuers: [{ did: OTHER_ORG }] } }))).toEqual(
      NEITHER,
    );
  });

  it("fails closed on an allowedIssuers that isn't a list", () => {
    expect(verdict(award({ definition: { allowedIssuers: ORG } }))).toEqual(NEITHER);
    expect(verdict(award({ definition: { allowedIssuers: null } }))).toEqual(NEITHER);
  });

  it("ignores an award whose reported author isn't the repository it lives in", () => {
    expect(verdict(award({ author: STRANGER }))).toEqual(NEITHER);
  });

  it("ignores an award under a definition in another repository", () => {
    const elsewhere = definitionUri(OTHER_ORG);
    expect(
      verdict(
        award({
          record: { badge: { uri: elsewhere, cid: "bafy" } },
          definition: { allowedIssuers: [{ did: ORG }, { did: OTHER_ORG }] },
        }),
      ),
    ).toEqual(NEITHER);
  });
});

describe("what kind of award it is", () => {
  it("ignores a definition that isn't a membership", () => {
    expect(verdict(award({ definition: { badgeType: "affiliation" } }))).toEqual(NEITHER);
    expect(verdict(award({ definition: { badgeType: "Membership" } }))).toEqual(NEITHER);
  });

  it("ignores an award whose definition can't be read", () => {
    expect(verdict(award({ badge: null }))).toEqual(NEITHER);
  });

  it("judges the award by the definition it names, not one handed in beside it", () => {
    const named = { uri: `at://${ORG}/app.certified.badge.definition/volunteer`, cid: "bafy" };
    expect(verdict(award({ record: { badge: named }, badge: award().badge }))).toEqual(NEITHER);
  });

  it("ignores an award about a record rather than the account", () => {
    const subject = {
      $type: "com.atproto.repo.strongRef",
      uri: `at://${PERSON}/org.hypercerts.collection/p1`,
      cid: "bafy",
    };
    expect(verdict(award({ record: { subject } }))).toEqual(NEITHER);
    // Even one that also carries the person's DID: it is still about the record.
    expect(verdict(award({ record: { subject: { ...subject, did: PERSON } } }))).toEqual(NEITHER);
  });

  it("ignores an award about someone else", () => {
    const subject = { $type: "app.certified.defs#did", did: STRANGER };
    expect(verdict(award({ record: { subject } }))).toEqual(NEITHER);
  });
});

describe("when it applies", () => {
  it("hides an ended membership (validUntil past) and doesn't ask about it", () => {
    expect(verdict(award({ record: { validUntil: "2026-11-30T00:00:00Z" } }))).toEqual(NEITHER);
  });

  it("shows a membership that ends later", () => {
    expect(verdict(award({ record: { validUntil: "2027-01-01T00:00:00Z" } }))).toEqual(HOLDS);
  });

  it("hides a membership that hasn't started (validFrom future) and doesn't ask about it", () => {
    expect(verdict(award({ record: { validFrom: "2026-12-02T00:00:00Z" } }))).toEqual(NEITHER);
  });

  it("shows a membership from validFrom on", () => {
    expect(verdict(award({ record: { validFrom: "2026-01-01T00:00:00Z" } }))).toEqual(HOLDS);
  });

  it("starts a membership without validFrom when it was made (createdAt)", () => {
    expect(verdict(award({ record: { createdAt: "2026-12-02T00:00:00Z" } }))).toEqual(NEITHER);
  });

  it("reads the time zone of a date", () => {
    // 13:30 at +02:00 is 11:30 UTC, before now (12:00 UTC): ended.
    expect(verdict(award({ record: { validUntil: "2026-12-01T13:30:00+02:00" } }))).toEqual(
      NEITHER,
    );
    // 11:30 at -02:00 is 13:30 UTC, after now: still current.
    expect(verdict(award({ record: { validUntil: "2026-12-01T11:30:00-02:00" } }))).toEqual(HOLDS);
  });

  it("fails closed on any date that isn't RFC 3339 with a time zone", () => {
    for (const date of [
      "soon",
      "",
      "1",
      "2030",
      "Tue, 01 Jan 2030 00:00:00 GMT",
      "2030-02-30T00:00:00Z",
      "2030-01-01T00:00:00",
      "2030-01-01t00:00:00z",
      null,
    ]) {
      expect(verdict(award({ record: { validUntil: date } })), String(date)).toEqual(NEITHER);
      expect(verdict(award({ record: { validFrom: date } })), String(date)).toEqual(NEITHER);
      expect(verdict(award({ record: { createdAt: date } })), String(date)).toEqual(NEITHER);
    }
  });
});

describe("parseDate", () => {
  it("reads RFC 3339 dates with a time zone, to the millisecond", () => {
    expect(parseDate("2026-12-01T12:00:00Z")).toBe(Date.UTC(2026, 11, 1, 12));
    expect(parseDate("2026-12-01T12:00:00.123456789Z")).toBe(Date.UTC(2026, 11, 1, 12, 0, 0, 123));
    expect(parseDate("2026-12-01T14:00:00+02:00")).toBe(Date.UTC(2026, 11, 1, 12));
    expect(parseDate("2028-02-29T00:00:00Z")).toBe(Date.UTC(2028, 1, 29));
  });

  it("refuses dates that don't exist", () => {
    expect(parseDate("2026-02-29T00:00:00Z")).toBeNull();
    expect(parseDate("2026-13-01T00:00:00Z")).toBeNull();
    expect(parseDate("2026-12-01T24:00:00Z")).toBeNull();
    expect(parseDate("2026-12-01T12:00:00+24:00")).toBeNull();
  });
});

describe("the person's answer", () => {
  it("counts only a response in the person's own repository", () => {
    const a = award();
    expect(evaluate([answered(a, "accepted", { repo: STRANGER })])).toEqual({
      shown: [],
      pending: [a.uri],
      hidden: [],
    });
  });

  it("matches a response to its award by URI, whatever CID it pinned", () => {
    const pinnedOld = answered(award(), "accepted", { cid: "bafy-before-the-org-edited-the-role" });
    expect(evaluate([pinnedOld]).shown).toHaveLength(1);
  });

  it("ignores a response to another award", () => {
    const a = award();
    const other = `at://${ORG}/app.certified.badge.award/other`;
    expect(evaluate([answered(a, "accepted", { awardUri: other })]).pending).toEqual([a.uri]);
  });

  it("ignores an answer it doesn't know, or an undated one, so the person is still asked", () => {
    const a = award();
    expect(evaluate([answered(a, "maybe")]).pending).toEqual([a.uri]);
    expect(evaluate([answered(a, "accepted", { createdAt: "yesterday" })]).pending).toEqual([
      a.uri,
    ]);
  });
});

describe("the person's latest answer decides, for each organization", () => {
  const old = award({ rkey: "a1", record: { note: "Volunteer" } });
  const recent = award({
    rkey: "a2",
    record: { note: "Board member", createdAt: "2026-09-01T00:00:00Z" },
  });

  it("shows an organization once, with the role of its newest accepted award", () => {
    const result = evaluate([
      answered(old, "accepted", { rkey: "r1", createdAt: "2026-06-02T00:00:00Z" }),
      answered(recent, "accepted", { rkey: "r2", createdAt: "2026-09-02T00:00:00Z" }),
    ]);
    expect(result.shown).toEqual([{ uri: recent.uri, organization: ORG, role: "Board member" }]);
  });

  it("hides the organization when the person hides it, though an older award stays accepted", () => {
    const result = evaluate([
      answered(old, "accepted", { rkey: "r1", createdAt: "2026-06-02T00:00:00Z" }),
      answered(recent, "rejected", { rkey: "r3", createdAt: "2026-11-30T00:00:00Z" }),
    ]);
    expect(result).toEqual({ shown: [], pending: [], hidden: [recent.uri] });
  });

  it("shows it again when the person accepts after hiding it", () => {
    const result = evaluate([
      answered(old, "rejected", { rkey: "r1", createdAt: "2026-06-02T00:00:00Z" }),
      answered(recent, "accepted", { rkey: "r2", createdAt: "2026-11-30T00:00:00Z" }),
    ]);
    expect(result.shown.map((m) => m.uri)).toEqual([recent.uri]);
    expect(result.hidden).toEqual([]);
  });

  it("asks about a newer award, a new role, and keeps the membership shown meanwhile", () => {
    const result = evaluate([
      answered(old, "accepted", { createdAt: "2026-06-02T00:00:00Z" }),
      recent,
    ]);
    expect(result).toEqual({
      shown: [{ uri: old.uri, organization: ORG, role: "Volunteer" }],
      pending: [recent.uri],
      hidden: [],
    });
  });

  it("asks about a newer award after a rejection, and keeps the membership off meanwhile", () => {
    const result = evaluate([
      answered(old, "rejected", { createdAt: "2026-06-02T00:00:00Z" }),
      recent,
    ]);
    expect(result).toEqual({ shown: [], pending: [recent.uri], hidden: [] });
  });

  it("doesn't ask about an award older than the latest answer", () => {
    // `recent` was made in September; the person rejected `old` in October.
    const result = evaluate([
      answered(old, "rejected", { createdAt: "2026-10-01T00:00:00Z" }),
      recent,
    ]);
    expect(result).toEqual({ shown: [], pending: [], hidden: [recent.uri] });
  });

  it("breaks a tie between two answers by the response's record key (TIDs sort by time)", () => {
    const at = "2026-10-01T00:00:00Z";
    const result = evaluate([
      answered(old, "rejected", { rkey: "3kaaa", createdAt: at }),
      answered(recent, "accepted", { rkey: "3kbbb", createdAt: at }),
    ]);
    expect(result.shown.map((m) => m.uri)).toEqual([recent.uri]);
  });
});

describe("several organizations", () => {
  it("keeps organizations apart, newest first", () => {
    const first = award({ repo: ORG, rkey: "a1" });
    const second = award({
      repo: OTHER_ORG,
      rkey: "b1",
      record: {
        badge: { uri: definitionUri(OTHER_ORG), cid: "bafy" },
        createdAt: "2026-08-01T00:00:00Z",
      },
      definition: { allowedIssuers: [{ did: OTHER_ORG }] },
    });
    const result = evaluate([
      answered(first, "accepted", { rkey: "r1" }),
      answered(second, "accepted", { rkey: "r2" }),
    ]);
    expect(result.shown.map((m) => m.organization)).toEqual([OTHER_ORG, ORG]);
  });

  it("counts an award listed twice once", () => {
    const a = award();
    expect(evaluate([a, a]).pending).toEqual([a.uri]);
  });

  it("keeps a real membership when a forged one sits beside it", () => {
    const real = award();
    const forged = award({ repo: STRANGER, rkey: "f1" });
    const result = evaluate([
      answered(real, "accepted"),
      answered(forged, "accepted", { rkey: "r2" }),
    ]);
    expect(result.shown.map((m) => m.uri)).toEqual([real.uri]);
  });
});

describe("isGroupMembershipDefinition", () => {
  const group = { isOrganization: true };
  const person = { isOrganization: false };

  it("is the group service's definition, at its key or of its type in a group", () => {
    expect(
      isGroupMembershipDefinition({ rkey: "2222222222222", membership: true, issuer: group }),
    ).toBe(true);
    expect(
      isGroupMembershipDefinition({ rkey: "2222222222222", membership: false, issuer: person }),
    ).toBe(true);
    expect(isGroupMembershipDefinition({ rkey: "3m3rev", membership: true, issuer: group })).toBe(
      true,
    );
  });

  it("leaves other badges, and a person's own, to be awarded as usual", () => {
    expect(isGroupMembershipDefinition({ rkey: "3m3rev", membership: false, issuer: group })).toBe(
      false,
    );
    expect(isGroupMembershipDefinition({ rkey: "3m3rev", membership: true, issuer: person })).toBe(
      false,
    );
  });
});

describe("membershipIssuers", () => {
  const org = "did:plc:org";
  const definition = `at://${org}/app.certified.badge.definition/2222222222222`;

  it("is the definition's own account when it has no allowedIssuers list", () => {
    expect(membershipIssuers(definition, undefined)).toEqual([org]);
  });

  it("is that account when the list names it, and no one else on the list", () => {
    expect(membershipIssuers(definition, ["did:plc:other", org])).toEqual([org]);
  });

  it("is no one when the list is empty or leaves the account out", () => {
    expect(membershipIssuers(definition, [])).toEqual([]);
    expect(membershipIssuers(definition, ["did:plc:other"])).toEqual([]);
  });

  it("is no one for what isn't a definition's address", () => {
    expect(membershipIssuers(`at://${org}/app.certified.badge.award/a1`, undefined)).toEqual([]);
    expect(membershipIssuers("not a uri", undefined)).toEqual([]);
  });
});

describe("shownMembers: an organization's members, a definition's holders", () => {
  const SECOND = "did:plc:second";
  const D1 = definitionUri();
  const D2 = `at://${ORG}/app.certified.badge.definition/board`;
  /** ORG's award to `account` under `definition`, answered `answer` a day later. */
  const given = (
    rkey: string,
    day: string,
    answer: "accepted" | "rejected",
    { account = PERSON, definition = D1 } = {},
  ) =>
    answered(
      award({
        rkey,
        record: {
          subject: { $type: "app.certified.defs#did", did: account },
          badge: { uri: definition, cid: "bafydefinition" },
          createdAt: `2026-${day}T00:00:00Z`,
        },
      }),
      answer,
      { repo: account, rkey: `r-${rkey}`, createdAt: `2026-${day}T12:00:00Z` },
    );
  const members = (awards: MembershipAward[], definition?: string) =>
    shownMembers({ organization: ORG, definitionUri: definition, awards, now: NOW }).map(
      (member) => [member.account, member.award.uri],
    );

  it("lists an account once, with its newest accepted award", () => {
    const first = given("a1", "06-01", "accepted");
    const second = given("a2", "07-01", "accepted");
    expect(members([first, second])).toEqual([[PERSON, second.uri]]);
  });

  it("leaves out an account that hid the organization, though an older award stays accepted", () => {
    const awards = [given("a1", "06-01", "accepted"), given("a2", "07-01", "rejected")];
    expect(members(awards)).toEqual([]);
    expect(members(awards, D1)).toEqual([]);
  });

  it("leaves out an ended membership", () => {
    const ended = given("a1", "06-01", "accepted");
    ended.record.validUntil = "2026-09-01T00:00:00Z";
    expect(members([ended], D1)).toEqual([]);
  });

  it("lists only the organization's members, not those of another it awards beside", () => {
    const other = answered(
      award({
        repo: OTHER_ORG,
        record: { badge: { uri: definitionUri(OTHER_ORG), cid: "c" } },
        definition: { allowedIssuers: [{ did: OTHER_ORG }] },
      }),
      "accepted",
    );
    expect(members([other])).toEqual([]);
    expect(
      shownMembers({ organization: OTHER_ORG, awards: [other], now: NOW }).map((m) => m.account),
    ).toEqual([PERSON]);
  });

  it("leaves out a stranger's award, though the account accepted it", () => {
    const stranger = answered(award({ repo: STRANGER }), "accepted");
    expect(members([stranger], D1)).toEqual([]);
  });

  it("judges each account apart, newest award first", () => {
    const person = given("a1", "06-01", "accepted");
    const second = given("b1", "07-01", "accepted", { account: SECOND });
    const hid = given("b2", "08-01", "rejected", { account: "did:plc:hid" });
    expect(members([person, hid, second])).toEqual([
      [SECOND, second.uri],
      [PERSON, person.uri],
    ]);
  });

  it("lists a definition's holders only while the organization shows, each with that definition's award", () => {
    const onBoard = given("b1", "05-01", "accepted", { definition: D2 });
    const member = given("a1", "06-01", "accepted");
    const second = given("c1", "06-01", "accepted", { account: SECOND, definition: D2 });
    expect(members([onBoard, member, second], D1)).toEqual([[PERSON, member.uri]]);
    expect(members([onBoard, member, second], D2)).toEqual([
      [SECOND, second.uri],
      [PERSON, onBoard.uri],
    ]);
    // Hiding the organization, through any of its definitions, takes both down.
    const hidden = given("b2", "07-01", "rejected", { definition: D2 });
    expect(members([onBoard, member, hidden], D1)).toEqual([]);
  });

  it("leaves out a definition whose own latest answer is rejected while another shows", () => {
    const awards = [
      given("a1", "06-01", "accepted"),
      given("a2", "07-01", "rejected"),
      given("b1", "08-01", "accepted", { definition: D2 }),
    ];
    expect(members(awards, D1)).toEqual([]);
    expect(members(awards, D2)).toEqual([[PERSON, awards[2].uri]]);
  });
});
