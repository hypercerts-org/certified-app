import { describe, expect, it } from "vitest";
import {
  evaluateMemberships,
  type MembershipAward,
  type MembershipResponse,
} from "./membership-awards";

// A membership shows on a profile only when the organization said so itself,
// under its own membership definition, while it is current, and the person
// agreed. Each test changes one thing about a membership that would show, so
// it fails for that one reason.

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
  };
}

function response(
  awardUri: string,
  answer: string,
  options: { repo?: string; rkey?: string; createdAt?: string; cid?: string } = {},
): MembershipResponse {
  return {
    uri: `at://${options.repo ?? PERSON}/app.certified.badge.response/${options.rkey ?? "r1"}`,
    record: {
      badgeAward: { uri: awardUri, cid: options.cid ?? "bafyaward" },
      response: answer,
      createdAt: options.createdAt ?? "2026-06-02T00:00:00Z",
    },
  };
}

function evaluate(awards: MembershipAward[], responses: MembershipResponse[] = []) {
  const { shown, pending, hidden } = evaluateMemberships({
    account: PERSON,
    awards,
    responses,
    now: NOW,
  });
  return {
    shown: shown.map((m) => ({ uri: m.award.uri, organization: m.organization, role: m.role })),
    pending: pending.map((m) => m.award.uri),
    hidden: hidden.map((m) => m.award.uri),
  };
}

/** Whether the award shows once accepted, is asked about, and can be shown again once rejected. */
function verdict(target: MembershipAward) {
  const accepted = evaluate([target], [response(target.uri, "accepted")]);
  const rejected = evaluate([target], [response(target.uri, "rejected")]);
  return {
    shown: accepted.shown.length > 0,
    asked: evaluate([target]).pending.length > 0,
    hidden: rejected.hidden.length > 0,
  };
}

const NEITHER = { shown: false, asked: false, hidden: false };

describe("a membership that holds", () => {
  it("shows once accepted, with the organization and its role", () => {
    const a = award({ record: { note: "  Board member  " } });
    expect(evaluate([a], [response(a.uri, "accepted")]).shown).toEqual([
      { uri: a.uri, organization: ORG, role: "Board member" },
    ]);
  });

  it("is only asked about until the person answers", () => {
    const a = award();
    expect(evaluate([a])).toEqual({ shown: [], pending: [a.uri], hidden: [] });
  });

  it("stays off the profile once rejected, and isn't asked again: it is hidden", () => {
    const a = award();
    expect(evaluate([a], [response(a.uri, "rejected")])).toEqual({
      shown: [],
      pending: [],
      hidden: [a.uri],
    });
  });

  it("shows no role when the note is empty", () => {
    const a = award({ record: { note: "   " } });
    expect(evaluate([a], [response(a.uri, "accepted")]).shown[0].role).toBeNull();
  });
});

describe("who may say someone is a member", () => {
  it("ignores a forged award: someone the definition doesn't allow, using the organization's definition", () => {
    expect(verdict(award({ repo: STRANGER }))).toEqual(NEITHER);
  });

  it("ignores an award by an allowed issuer that isn't the definition's owner (not self-issued)", () => {
    const allowedBoth = {
      allowedIssuers: [{ did: ORG }, { did: STRANGER }],
    };
    expect(verdict(award({ repo: STRANGER, definition: allowedBoth }))).toEqual(NEITHER);
    // The same definition, self-issued, holds.
    expect(verdict(award({ definition: allowedBoth }))).toEqual({
      shown: true,
      asked: true,
      hidden: true,
    });
  });

  it("enforces allowedIssuers: a definition without the list allows nobody", () => {
    expect(verdict(award({ definition: { allowedIssuers: undefined } }))).toEqual(NEITHER);
    expect(verdict(award({ definition: { allowedIssuers: [] } }))).toEqual(NEITHER);
  });

  it("enforces allowedIssuers: a list naming someone else", () => {
    expect(verdict(award({ definition: { allowedIssuers: [{ did: OTHER_ORG }] } }))).toEqual(
      NEITHER,
    );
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
    expect(verdict(award({ record: { validUntil: "2027-01-01T00:00:00Z" } })).shown).toBe(true);
  });

  it("hides a membership that hasn't started (validFrom future) and doesn't ask about it", () => {
    expect(verdict(award({ record: { validFrom: "2026-12-02T00:00:00Z" } }))).toEqual(NEITHER);
  });

  it("shows a membership from validFrom on", () => {
    expect(verdict(award({ record: { validFrom: "2026-01-01T00:00:00Z" } })).shown).toBe(true);
  });

  it("fails closed on a date it can't read", () => {
    expect(verdict(award({ record: { validFrom: "soon" } }))).toEqual(NEITHER);
    expect(verdict(award({ record: { validUntil: "" } }))).toEqual(NEITHER);
  });
});

describe("the person's answer", () => {
  it("counts only responses in the person's own repository", () => {
    const a = award();
    const forged = response(a.uri, "accepted", { repo: STRANGER });
    expect(evaluate([a], [forged])).toEqual({ shown: [], pending: [a.uri], hidden: [] });
  });

  it("matches a response to the award by URI, even when it pinned an older CID", () => {
    const a = award();
    const pinnedOld = response(a.uri, "accepted", { cid: "bafy-before-the-org-edited-the-role" });
    expect(evaluate([a], [pinnedOld]).shown).toHaveLength(1);
  });

  it("ignores responses to other awards", () => {
    const a = award();
    const other = response(`at://${ORG}/app.certified.badge.award/other`, "accepted");
    expect(evaluate([a], [other])).toEqual({ shown: [], pending: [a.uri], hidden: [] });
  });

  it("goes by the latest response: accepted, then rejected, hides it", () => {
    const a = award();
    const answers = [
      response(a.uri, "accepted", { rkey: "r1", createdAt: "2026-06-02T00:00:00Z" }),
      response(a.uri, "rejected", { rkey: "r2", createdAt: "2026-07-01T00:00:00Z" }),
    ];
    expect(evaluate([a], answers)).toEqual({ shown: [], pending: [], hidden: [a.uri] });
  });

  it("goes by the latest response: rejected, then accepted, shows it", () => {
    const a = award();
    const answers = [
      response(a.uri, "accepted", { rkey: "r2", createdAt: "2026-07-01T00:00:00Z" }),
      response(a.uri, "rejected", { rkey: "r1", createdAt: "2026-06-02T00:00:00Z" }),
    ];
    expect(evaluate([a], answers).shown).toHaveLength(1);
  });

  it("breaks a createdAt tie by record key (TIDs sort by time)", () => {
    const a = award();
    const at = "2026-06-02T00:00:00Z";
    const answers = [
      response(a.uri, "rejected", { rkey: "3kaaa", createdAt: at }),
      response(a.uri, "accepted", { rkey: "3kbbb", createdAt: at }),
    ];
    expect(evaluate([a], answers).shown).toHaveLength(1);
  });

  it("ignores an answer it doesn't know, so the person is still asked", () => {
    const a = award();
    expect(evaluate([a], [response(a.uri, "maybe")])).toEqual({
      shown: [],
      pending: [a.uri],
      hidden: [],
    });
  });
});

describe("several awards", () => {
  it("shows an organization once, with its newest accepted award", () => {
    const old = award({ rkey: "a1", record: { note: "Volunteer" } });
    const recent = award({
      rkey: "a2",
      record: { note: "Board member", createdAt: "2026-09-01T00:00:00Z" },
    });
    const both = [
      response(old.uri, "accepted", { rkey: "r1" }),
      response(recent.uri, "accepted", { rkey: "r2" }),
    ];
    expect(evaluate([old, recent], both).shown).toEqual([
      { uri: recent.uri, organization: ORG, role: "Board member" },
    ]);
  });

  it("doesn't ask about an organization already shown", () => {
    const old = award({ rkey: "a1" });
    const recent = award({ rkey: "a2", record: { createdAt: "2026-09-01T00:00:00Z" } });
    const result = evaluate([old, recent], [response(old.uri, "accepted")]);
    expect(result.shown.map((m) => m.uri)).toEqual([old.uri]);
    expect(result.pending).toEqual([]);
  });

  it("asks about a newer award after an older one was declined, but not the other way round", () => {
    const old = award({ rkey: "a1" });
    const recent = award({ rkey: "a2", record: { createdAt: "2026-09-01T00:00:00Z" } });
    expect(evaluate([old, recent], [response(old.uri, "rejected")])).toMatchObject({
      pending: [recent.uri],
      hidden: [],
    });
    expect(evaluate([old, recent], [response(recent.uri, "rejected")])).toMatchObject({
      pending: [],
      hidden: [recent.uri],
    });
  });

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
    const accepted = [
      response(first.uri, "accepted", { rkey: "r1" }),
      response(second.uri, "accepted", { rkey: "r2" }),
    ];
    expect(evaluate([first, second], accepted).shown.map((m) => m.organization)).toEqual([
      OTHER_ORG,
      ORG,
    ]);
  });

  it("counts an award listed twice once", () => {
    const a = award();
    expect(evaluate([a, a]).pending).toEqual([a.uri]);
  });

  it("keeps a real membership when a forged one sits beside it", () => {
    const real = award();
    const forged = award({ repo: STRANGER, rkey: "f1" });
    const result = evaluate(
      [real, forged],
      [response(real.uri, "accepted"), response(forged.uri, "accepted", { rkey: "r2" })],
    );
    expect(result.shown.map((m) => m.uri)).toEqual([real.uri]);
  });
});
