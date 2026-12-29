"use server";

// Workspace badge actions: creating badge definitions, awarding badges to
// accounts or records, and accepting or rejecting received badge awards — all
// written with @hypercerts-org/sdk/badge (personal PDS, or CGS for an
// organization). Each waits briefly for the index, then expires affected tags.

import { l } from "@atproto/lex";
import { app } from "@hypercerts-org/lexicon";
import { awardBadge, createBadgeDefinition, respondToBadgeAward } from "@hypercerts-org/sdk/badge";
import { plural } from "@/lib/format";
import { MAX_ALLOWED_ISSUERS, MAX_RECIPIENTS } from "@/lib/forms/badge-rules";
import { badgeHref } from "@/lib/navigation/routes";
import { normalizeUrl } from "@/lib/safe-url";
import { withinRateLimit } from "@/server/http/rate-limit";
import { tags } from "@/server/hypercerts/cache";
import {
  badgeAwardIndexed,
  badgeDefinitionIndexed,
  getIndexedBadgeAwardResponse,
} from "@/server/hypercerts/queries";
import { didOf, rkeyOf } from "@/server/hypercerts/views";
import {
  day,
  did,
  newImage,
  parseInput,
  recordUri,
  text,
  webAddress,
} from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { resolveAccountDid, resolveAwardSubject } from "@/server/hypercerts/write/resolve-target";
import { sdkContext, writeFailure, writeTo } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  failed,
  invalidInput,
  tooFast,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";

const BADGE_RATE_LIMIT = 30;

export type RespondBadgeResult =
  { ok: true; response: "accepted" | "rejected"; indexed: boolean } | ActionFailed;

export type CreateBadgeResult =
  | { ok: true; uri: string; href: string; indexed: boolean }
  | (ActionFailed & { fields?: Record<string, string> });

type BatchAwardBadgeResult =
  { ok: true; count: number; uris: string[]; indexed: boolean } | ActionFailed;

/** A new badge as its form sends it. */
export type NewBadge = {
  title: string;
  badgeType: string;
  description: string;
  icon: Blob | null;
  /** Who may award it, as DIDs, usernames or profile links; or anyone (null). */
  allowedIssuers: string[] | null;
};

/** What an award's form sends: the recipients as entered, and what each award says. */
export type NewAwards = {
  definitionUri: string;
  subjects: string[];
  note: string;
  url: string;
  /** The last day it is valid, as YYYY-MM-DD, or empty. */
  validUntil: string;
};

// The forms tell people what to fix. These only refuse what the forms wouldn't
// send, and lists too long to look up; the SDK checks the records themselves.
const RESPOND_INPUT = l.object({
  repo: did,
  awardUri: recordUri(app.certified.badge.award.$type),
  badgeUri: l.optional(recordUri(app.certified.badge.definition.$type)),
  response: l.enum(["accepted", "rejected"]),
});
const CREATE_INPUT = l.object({
  repo: did,
  badge: l.object({
    title: text,
    badgeType: text,
    description: text,
    icon: l.nullable(newImage),
    allowedIssuers: l.nullable(l.array(text, { minLength: 1, maxLength: MAX_ALLOWED_ISSUERS })),
  }),
});
const AWARD_INPUT = l.object({
  repo: did,
  awards: l.object({
    definitionUri: recordUri(app.certified.badge.definition.$type),
    subjects: l.array(text, { minLength: 1, maxLength: MAX_RECIPIENTS }),
    note: text,
    url: webAddress,
    validUntil: day,
  }),
});

const MESSAGES: Record<"respond" | "create" | "award", Record<ActionFailure, string>> = {
  respond: {
    "signed-out": "Your session has ended. Sign in again to respond to badges.",
    forbidden: "You can't respond to badges for this account.",
    invalid: "That badge response couldn't be saved.",
    unknown: "We couldn't confirm whether your response was saved. Reload to check.",
    unavailable: "Couldn't save your response right now. Please try again.",
  },
  create: {
    "signed-out": "Your session has ended. Sign in again to create a badge.",
    forbidden: "You can't create badges for this account.",
    invalid: "Check the badge details and try again.",
    unknown: "We couldn't confirm whether the badge was created. Reload to check.",
    unavailable: "Couldn't create the badge right now. Please try again.",
  },
  award: {
    "signed-out": "Your session has ended. Sign in again to award a badge.",
    forbidden: "This account isn't allowed to award this badge.",
    invalid: "Check the recipient and award details, then try again.",
    unknown: "We couldn't confirm whether the badge was awarded. Reload to check.",
    unavailable: "Couldn't award the badge right now. Please try again.",
  },
};

/** Accepts or rejects a received badge award for `repo`. */
export async function respondToBadge(
  repo: string,
  input: {
    awardUri: string;
    badgeUri?: string;
    response: "accepted" | "rejected";
  },
): Promise<RespondBadgeResult> {
  const checked = parseInput(RESPOND_INPUT, { ...input, repo });
  if (!checked) return failed("invalid", MESSAGES.respond);
  const { awardUri, badgeUri, response } = checked;

  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return failed(access.reason, MESSAGES.respond);
    const { session } = access;
    if (!(await withinRateLimit(`write:badge:${session.did}`, BADGE_RATE_LIMIT))) {
      return tooFast();
    }

    await respondToBadgeAward(
      await sdkContext(session),
      { award: { uri: awardUri }, response },
      writeTo(session, checked.repo),
    );
    const expired = [
      tags.badges(checked.repo),
      tags.endorsements(checked.repo),
      tags.feed(checked.repo),
    ];
    if (badgeUri) {
      expired.push(tags.badge(badgeUri));
      const owner = didOf(badgeUri);
      if (owner !== checked.repo) expired.push(tags.badges(owner));
    }
    const indexed = await waitAndExpire(
      async () => (await getIndexedBadgeAwardResponse(awardUri)) === response,
      expired,
    );
    await trackServerEvent("Respond to badge", {
      props: { status: response, scope: access.asOrg ? "organization" : "personal" },
    });
    return { ok: true, response, indexed };
  } catch (err) {
    return failed(writeFailure(err, "respond to badge"), MESSAGES.respond);
  }
}

/** Creates a new `app.certified.badge.definition` in `repo`. */
export async function createBadge(repo: string, badge: NewBadge): Promise<CreateBadgeResult> {
  const checked = parseInput(CREATE_INPUT, { repo, badge });
  if (!checked) return failed("invalid", MESSAGES.create);

  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return failed(access.reason, MESSAGES.create);
    const { session } = access;
    if (!(await withinRateLimit(`write:badge:${session.did}`, BADGE_RATE_LIMIT))) {
      return tooFast();
    }

    const allowedIssuers = new Set<string>();
    for (const entry of badge.allowedIssuers ?? []) {
      const issuer = await resolveAccountDid(entry);
      if (!issuer) {
        const message = `Couldn't find account "${entry}". Enter a username, profile link, or Permanent ID.`;
        return { ...invalidInput(message), fields: { issuers: message } };
      }
      allowedIssuers.add(issuer);
    }

    const created = await createBadgeDefinition(
      await sdkContext(session),
      {
        title: badge.title.trim(),
        badgeType: badge.badgeType.trim(),
        description: badge.description.trim() || undefined,
        icon: badge.icon ?? undefined,
        allowedIssuers: badge.allowedIssuers ? [...allowedIssuers] : undefined,
      },
      writeTo(session, checked.repo),
    );
    const indexed = await waitAndExpire(
      () => badgeDefinitionIndexed(created.uri),
      [tags.badges(repo), tags.feed(repo)],
    );
    await trackServerEvent("Create badge", {
      props: { scope: access.asOrg ? "organization" : "personal" },
    });
    const rkey = rkeyOf(created.uri);
    return {
      ok: true,
      uri: created.uri,
      href: badgeHref({ ownerDid: repo, rkey }),
      indexed,
    };
  } catch (err) {
    return failed(writeFailure(err, "create badge definition"), MESSAGES.create);
  }
}

const MAX_AWARDS_PER_MINUTE = 2 * MAX_RECIPIENTS;

type CreatedAward = { uri: string; subject: { did: string } | { uri: string } };

/**
 * After awards were written (all of a batch, or the ones before an error):
 * waits for the last in the index, then expires every page they change.
 */
async function expireAwards(
  repo: string,
  definitionUri: string,
  created: CreatedAward[],
): Promise<boolean> {
  const lastUri = created.at(-1)?.uri;
  if (!lastUri) return true;
  const expired = [
    tags.badge(definitionUri),
    tags.badges(repo),
    tags.endorsements(repo),
    tags.feed(repo),
  ];
  const definitionOwner = didOf(definitionUri);
  if (definitionOwner && definitionOwner !== repo) expired.push(tags.badges(definitionOwner));
  for (const { subject } of created) {
    if ("did" in subject) {
      expired.push(
        tags.badges(subject.did),
        tags.endorsements(subject.did),
        tags.feed(subject.did),
      );
    } else {
      expired.push(tags.badges(subject.uri), tags.project(subject.uri));
      const owner = didOf(subject.uri);
      if (owner) expired.push(tags.badges(owner), tags.feed(owner));
    }
  }
  return waitAndExpire(() => badgeAwardIndexed(lastUri), expired);
}

/** The account or record each of `entries` names, or null; ten at a time. */
async function resolveRecipients(entries: string[]) {
  const recipients: Awaited<ReturnType<typeof resolveAwardSubject>>[] = [];
  for (let i = 0; i < entries.length; i += 10) {
    recipients.push(...(await Promise.all(entries.slice(i, i + 10).map(resolveAwardSubject))));
  }
  return recipients;
}

// upstream: sdk-batch-writes
/**
 * Awards a badge to one or many recipients, with the same note, link and last
 * day. Looks up every recipient before writing, so a typo leaves nothing written.
 */
export async function awardBadgeToSubjects(
  repo: string,
  awards: NewAwards,
): Promise<BatchAwardBadgeResult> {
  const checked = parseInput(AWARD_INPUT, { repo, awards });
  if (!checked) return failed("invalid", MESSAGES.award);
  const { definitionUri, subjects, validUntil } = awards;

  const createdAwards: CreatedAward[] = [];
  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return failed(access.reason, MESSAGES.award);
    const { session } = access;
    if (!(await withinRateLimit(`write:badge:${session.did}`, BADGE_RATE_LIMIT))) {
      return tooFast();
    }

    const recipients = await resolveRecipients(subjects);
    const unresolved = subjects.filter((_, i) => !recipients[i]);
    if (unresolved.length > 0) {
      const sample = unresolved.slice(0, 3).join(", ");
      const extra = unresolved.length > 3 ? ` and ${unresolved.length - 3} more` : "";
      return invalidInput(
        `Couldn't find ${plural(unresolved.length, "recipient", "recipients")}: ${sample}${extra}. Check the username, link, or Permanent ID.`,
      );
    }
    // Two entries can name the same one.
    const targets = new Map(
      recipients.flatMap((subject) =>
        subject ? [["did" in subject ? subject.did : subject.uri, subject]] : [],
      ),
    );

    const awardsKey = `write:badge-award:${session.did}`;
    if (!(await withinRateLimit(awardsKey, MAX_AWARDS_PER_MINUTE, { count: targets.size }))) {
      return tooFast();
    }

    const ctx = await sdkContext(session);
    const targetRepo = writeTo(session, checked.repo);
    for (const subject of targets.values()) {
      const created = await awardBadge(
        ctx,
        {
          definition: { uri: definitionUri },
          subject,
          note: awards.note.trim() || undefined,
          url: normalizeUrl(awards.url) ?? undefined,
          validUntil: validUntil ? `${validUntil}T23:59:59Z` : undefined,
        },
        targetRepo,
      );
      createdAwards.push({ uri: created.uri, subject });
    }

    const indexed = await expireAwards(repo, definitionUri, createdAwards);
    await trackServerEvent("Award badge", {
      props: { count: createdAwards.length, scope: access.asOrg ? "organization" : "personal" },
    });
    return {
      ok: true,
      count: createdAwards.length,
      uris: createdAwards.map((a) => a.uri),
      indexed,
    };
  } catch (err) {
    if (createdAwards.length > 0) {
      // Some were written: pages must show them, or a retry duplicates them.
      await expireAwards(repo, definitionUri, createdAwards);
      return failed("unknown", {
        ...MESSAGES.award,
        unknown: `Awarded ${createdAwards.length} before an error interrupted the batch. Reload to check which recipients received the badge before trying again.`,
      });
    }
    return failed(writeFailure(err, "award badge"), MESSAGES.award);
  }
}
