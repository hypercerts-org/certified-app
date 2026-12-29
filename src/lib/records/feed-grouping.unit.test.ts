import { FIXED_NOW_ISO } from "@test/clock";
import { describe, expect, it } from "vitest";
import type { Did } from "@/lib/records/identifiers";
import { groupNetworkFeed, type NetworkFeedEntry } from "./feed-grouping";

const actor = (did: Did, name: string) => ({
  did,
  handle: `${name.toLowerCase()}.certified.one`,
  displayName: name,
  description: null,
  avatarUrl: null,
  isOrganization: false,
});

const alice = actor("did:plc:alice1111111111111111111", "Alice");
const bob = actor("did:plc:bob222222222222222222222", "Bob");
const orgA = actor("did:plc:orga33333333333333333333", "OrgA");
const orgB = actor("did:plc:orgb44444444444444444444", "OrgB");
const orgC = actor("did:plc:orgc55555555555555555555", "OrgC");
const orgD = actor("did:plc:orgd66666666666666666666", "OrgD");

function endorsement(
  id: string,
  who = alice,
  subject = orgA,
  date = "Jun 15, 2026",
  group?: { groupCount: number; groupKey: string },
): NetworkFeedEntry {
  return {
    kind: "endorsement",
    uri: `at://${who.did}/app.certified.badge.award/${id}`,
    actor: who,
    subject,
    dateLabel: date,
    createdAt: FIXED_NOW_ISO,
    ...group,
  };
}

function activity(id: string, who = alice): NetworkFeedEntry {
  return {
    kind: "cert",
    uri: `at://${who.did}/org.hypercerts.claim.activity/${id}`,
    actor: who,
    href: `/${who.did}/activity/${id}`,
    title: `Activity ${id}`,
    summary: null,
    meta: null,
    imageUrl: null,
    dateLabel: "Jun 15, 2026",
    createdAt: FIXED_NOW_ISO,
  };
}

describe("groupNetworkFeed", () => {
  it("leaves a single endorsement ungrouped", () => {
    const items = groupNetworkFeed([endorsement("1", alice, orgA)]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: "entry", key: endorsement("1", alice, orgA).uri });
  });

  it("collapses consecutive endorsements by the same actor and deduplicates repeated subjects", () => {
    const items = groupNetworkFeed([
      endorsement("1", alice, orgA),
      endorsement("2", alice, orgB),
      endorsement("3", alice, orgA), // duplicate subject
      endorsement("4", alice, orgC),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: "endorsementGroup",
      key: `at://${alice.did}/app.certified.badge.award/1`,
      actor: alice,
      subjects: [orgA, orgB, orgC],
      total: 3,
    });
  });

  it("sums each source group's exact count once and adds plain endorsements", () => {
    const items = groupNetworkFeed([
      endorsement("1", alice, orgA, "Jun 15, 2026", { groupCount: 27, groupKey: "group-1" }),
      endorsement("2", alice, orgB, "Jun 15, 2026", { groupCount: 27, groupKey: "group-1" }),
      endorsement("3", alice, orgC, "Jun 15, 2026", { groupCount: 4, groupKey: "group-2" }),
      endorsement("4", alice, orgD, "Jun 15, 2026"),
      endorsement("5", alice, orgD, "Jun 15, 2026"),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: "endorsementGroup",
      subjects: [orgA, orgB, orgC, orgD],
      total: 32,
    });
  });

  it("breaks an endorsement group when another event kind or another actor intervenes", () => {
    const items = groupNetworkFeed([
      endorsement("1", alice, orgA),
      endorsement("2", alice, orgB),
      activity("a1", alice),
      endorsement("3", alice, orgC),
      endorsement("4", bob, orgA),
    ]);
    expect(items.map((i) => i.type)).toEqual(["endorsementGroup", "entry", "entry", "entry"]);
  });
});
