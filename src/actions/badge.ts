"use server";

// Workspace badge actions: creating badge definitions, awarding badges to
// accounts or records, and accepting or rejecting received badge awards — all
// written with @hypercerts-org/sdk/badge (personal PDS, or CGS for an
// organization). Each waits briefly for the index, then expires affected tags.

import { l } from "@atproto/lex";
import { awardBadge, createBadgeDefinition, respondToBadgeAward } from "@hypercerts-org/sdk/badge";
import { plural } from "@/lib/format";
import { checkBadgeField as checkBadge, iconLimits } from "@/lib/forms/badge-rules";
import { sniffImage } from "@/lib/images/image-mime";
import { badgeHref } from "@/lib/navigation/routes";
import { isAtUri, isDid } from "@/lib/records/validate";
import { normalizeUrl } from "@/lib/safe-url";
import { tags } from "@/server/hypercerts/cache";
import {
  badgeAwardIndexed,
  badgeDefinitionIndexed,
  getIndexedBadgeAwardResponse,
} from "@/server/hypercerts/queries";
import { collectionOf, didOf, rkeyOf } from "@/server/hypercerts/views";
import { atUri, did, parseInput, text } from "@/server/hypercerts/write/action-input";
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
import { withinRateLimit } from "@/server/valkey";

const BADGE_RATE_LIMIT = 30;

export type RespondBadgeResult =
  { ok: true; response: "accepted" | "rejected"; indexed: boolean } | ActionFailed;

export type CreateBadgeResult =
  { ok: true; uri: string; href: string; indexed: boolean } | ActionFailed;

type BatchAwardBadgeResult =
  | { ok: true; count: number; uris: string[]; indexed: boolean }
  | (ActionFailed & { unresolved?: string[] });

const RESPOND_INPUT = l.object({ awardUri: atUri, response: l.enum(["accepted", "rejected"]) });
const AWARD_INPUT = l.object({
  definitionUri: atUri,
  subjects: l.array(l.unknown(), { minLength: 1 }),
  note: l.optional(text),
  url: l.optional(text),
  validUntil: l.optional(text),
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
  const checked = parseInput(RESPOND_INPUT, input);
  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    !checked ||
    collectionOf(checked.awardUri) !== "app.certified.badge.award"
  ) {
    return failed("invalid", MESSAGES.respond);
  }
  const { awardUri, response } = checked;

  try {
    const access = await authorizeWrite(repo, "member");
    if (!access.ok) return failed(access.reason, MESSAGES.respond);
    const { session } = access;
    if (!(await withinRateLimit(`write:badge:${session.did}`, BADGE_RATE_LIMIT))) {
      return tooFast();
    }

    await respondToBadgeAward(
      await sdkContext(session),
      { award: { uri: awardUri }, response },
      writeTo(session, repo),
    );
    const expired = [tags.badges(repo), tags.endorsements(repo), tags.feed(repo)];
    if (input.badgeUri && isAtUri(input.badgeUri)) {
      expired.push(tags.badge(input.badgeUri));
      const owner = didOf(input.badgeUri);
      if (owner && owner !== repo) expired.push(tags.badges(owner));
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

const MAX_ALLOWED_ISSUERS = 100;

/** Creates a new `app.certified.badge.definition` in `repo`. */
export async function createBadge(repo: string, formData: FormData): Promise<CreateBadgeResult> {
  if (!parseInput(did, repo) || !(formData instanceof FormData)) {
    return failed("invalid", MESSAGES.create);
  }

  const title = String(formData.get("title") ?? "").trim();
  const badgeType = String(formData.get("badgeType") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const issuerPolicy = String(formData.get("issuerPolicy") ?? "self");
  const iconEntry = formData.get("icon");

  if (!title) return invalidInput("Add a title for the badge.");
  const titleError = checkBadge.title({ value: title });
  if (titleError) return invalidInput(titleError);
  if (!badgeType) return invalidInput("Choose a badge type.");
  const typeError = checkBadge.badgeType({ value: badgeType });
  if (typeError) return invalidInput(typeError);
  const descError = checkBadge.description({ value: description });
  if (descError) return invalidInput(descError);

  if (!parseInput(l.enum(["self", "specific", "anyone"]), issuerPolicy)) {
    return failed("invalid", MESSAGES.create);
  }

  let requestedIssuers: string[] = [];
  if (issuerPolicy === "specific") {
    const rawList = formData.get("allowedIssuers");
    if (typeof rawList !== "string") {
      return invalidInput("Add at least one account allowed to award this badge.");
    }
    try {
      const parsed = parseInput(
        l.array(text, { minLength: 1, maxLength: MAX_ALLOWED_ISSUERS }),
        JSON.parse(rawList),
      );
      if (!parsed) {
        return invalidInput("Choose between 1 and 100 accounts allowed to award this badge.");
      }
      requestedIssuers = [...new Set(parsed.map((item) => item.trim()).filter(Boolean))];
      if (requestedIssuers.length === 0) {
        return invalidInput("Add at least one account allowed to award this badge.");
      }
    } catch {
      return failed("invalid", MESSAGES.create);
    }
  }

  if (iconEntry instanceof File && iconEntry.size > 0) {
    if (!iconLimits.accept.includes(iconEntry.type)) {
      return invalidInput("Icon must be a PNG, JPEG, or WebP image.");
    }
    if (iconLimits.maxSize !== null && iconEntry.size > iconLimits.maxSize) {
      return invalidInput("Icon must be 1 MB or smaller.");
    }
  }

  try {
    const access = await authorizeWrite(repo, "member");
    if (!access.ok) return failed(access.reason, MESSAGES.create);
    const { session } = access;
    if (!(await withinRateLimit(`write:badge:${session.did}`, BADGE_RATE_LIMIT))) {
      return tooFast();
    }

    let icon: Blob | undefined;
    if (iconEntry instanceof File && iconEntry.size > 0) {
      const sniffed = await sniffImage(iconEntry);
      if (!sniffed) {
        return invalidInput("Icon must be a valid PNG, JPEG, or WebP image.");
      }
      icon = sniffed;
    }

    let allowedIssuers: string[] | undefined;
    if (issuerPolicy === "self") {
      allowedIssuers = [repo];
    } else if (issuerPolicy === "specific") {
      const resolved: string[] = [];
      for (const entry of requestedIssuers) {
        const did = isDid(entry) ? entry : await resolveAccountDid(entry);
        if (!did || !isDid(did)) {
          return invalidInput(
            `Couldn't find account "${entry}". Enter a username, profile link, or Permanent ID.`,
          );
        }
        resolved.push(did);
      }
      allowedIssuers = [...new Set(resolved)];
      if (allowedIssuers.length === 0 || allowedIssuers.length > 100) {
        return invalidInput("Choose between 1 and 100 accounts allowed to award this badge.");
      }
    }

    const created = await createBadgeDefinition(
      await sdkContext(session),
      {
        title,
        badgeType,
        description: description || undefined,
        icon,
        allowedIssuers,
      },
      writeTo(session, repo),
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

const MAX_BATCH_AWARDS = 200;
const MAX_AWARDS_PER_MINUTE = 2 * MAX_BATCH_AWARDS;

/**
 * Awards an existing badge definition to one or many recipients (up to 200) with
 * the same note, reference link, and expiration date. Resolves all recipients
 * before writing so typos fail cleanly without partial batches.
 */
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

// upstream: sdk-batch-writes
export async function awardBadgeToSubjects(
  repo: string,
  input: {
    definitionUri: string;
    subjects: string[];
    note?: string;
    url?: string;
    validUntil?: string;
  },
): Promise<BatchAwardBadgeResult> {
  const checked = parseInput(AWARD_INPUT, input);
  if (
    !parseInput(did, repo) ||
    !checked ||
    collectionOf(checked.definitionUri) !== "app.certified.badge.definition"
  ) {
    return failed("invalid", MESSAGES.award);
  }

  const rawSubjects = [
    ...new Set(input.subjects.map((s) => String(s ?? "").trim()).filter(Boolean)),
  ];
  if (rawSubjects.length === 0) {
    return invalidInput("Add at least one recipient.");
  }
  if (rawSubjects.length > MAX_BATCH_AWARDS) {
    return invalidInput(`You can award up to ${MAX_BATCH_AWARDS} recipients at once.`);
  }

  const note = (input.note ?? "").trim();
  if (note.length > 500) return invalidInput("Note must be 500 characters or fewer.");

  const rawUrl = (input.url ?? "").trim();
  if (rawUrl.length > 2048) return invalidInput("Link is too long.");
  const checkedUrl = rawUrl ? normalizeUrl(rawUrl) : null;
  if (rawUrl && !checkedUrl) {
    return invalidInput("Enter a valid website URL (for example, example.org).");
  }

  const rawUntil = (input.validUntil ?? "").trim();
  if (rawUntil && !/^\d{4}-\d{2}-\d{2}$/.test(rawUntil)) {
    return invalidInput("Use a valid expiration date (YYYY-MM-DD).");
  }
  const validUntil = rawUntil ? `${rawUntil}T23:59:59Z` : undefined;

  let createdAwards: CreatedAward[] = [];
  try {
    const access = await authorizeWrite(repo, "member");
    if (!access.ok) return failed(access.reason, MESSAGES.award);
    const { session } = access;
    if (!(await withinRateLimit(`write:badge:${session.did}`, BADGE_RATE_LIMIT))) {
      return tooFast();
    }

    // Resolve recipients in bounded chunks so large batches don't open 200
    // concurrent outbound handle/record lookups at once.
    const resolvedEntries: Array<{
      raw: string;
      subject: Awaited<ReturnType<typeof resolveAwardSubject>>;
    }> = [];
    for (let i = 0; i < rawSubjects.length; i += 10) {
      const batch = rawSubjects.slice(i, i + 10);
      const settled = await Promise.all(
        batch.map(async (raw) => ({ raw, subject: await resolveAwardSubject(raw) })),
      );
      resolvedEntries.push(...settled);
    }
    const unresolved = resolvedEntries.filter((e) => !e.subject).map((e) => e.raw);
    if (unresolved.length > 0) {
      const sample = unresolved.slice(0, 3).join(", ");
      const extra = unresolved.length > 3 ? ` and ${unresolved.length - 3} more` : "";
      return {
        ...invalidInput(
          `Couldn't find ${plural(unresolved.length, "recipient", "recipients")}: ${sample}${extra}. Check the username, link, or Permanent ID.`,
        ),
        unresolved,
      };
    }

    const seenKeys = new Set<string>();
    const targets: Array<{ did: string } | { uri: string }> = [];
    for (const { subject } of resolvedEntries) {
      if (!subject) continue;
      const key = "did" in subject ? subject.did : subject.uri;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      targets.push(subject);
    }

    const awardsKey = `write:badge-award:${session.did}`;
    if (!(await withinRateLimit(awardsKey, MAX_AWARDS_PER_MINUTE, targets.length))) {
      return tooFast();
    }

    const ctx = await sdkContext(session);
    const targetRepo = writeTo(session, repo);
    createdAwards = [];
    for (const subject of targets) {
      const created = await awardBadge(
        ctx,
        {
          definition: { uri: input.definitionUri },
          subject,
          note: note || undefined,
          url: checkedUrl ?? undefined,
          validUntil,
        },
        targetRepo,
      );
      createdAwards.push({ uri: created.uri, subject });
    }

    const indexed = await expireAwards(repo, input.definitionUri, createdAwards);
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
      await expireAwards(repo, input.definitionUri, createdAwards);
      return failed("unknown", {
        ...MESSAGES.award,
        unknown: `Awarded ${createdAwards.length} before an error interrupted the batch. Reload to check which recipients received the badge before trying again.`,
      });
    }
    return failed(writeFailure(err, "award badge"), MESSAGES.award);
  }
}
