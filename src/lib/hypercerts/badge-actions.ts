"use server";

// Workspace badge actions: creating badge definitions, awarding badges to
// accounts or records, and accepting or rejecting received badge awards — all
// written with @hypercerts-org/sdk/badge (personal PDS, or CGS for an
// organization). Each waits briefly for the index, then expires affected tags.

import { awardBadge, createBadgeDefinition, respondToBadgeAward } from "@hypercerts-org/sdk/badge";
import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { isMember } from "@/lib/cgs";
import { stringFieldValidator } from "@/lib/form-rules";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import {
  badgeAwardIndexed,
  badgeDefinitionIndexed,
  getActorCards,
  getBadge,
  getIndexedBadgeAwardResponse,
} from "@/lib/hypercerts/queries";
import {
  clearPendingBadgeResponse,
  recordPendingBadgeAward,
  recordPendingBadgeDef,
  recordPendingBadgeResponse,
} from "@/lib/hypercerts/pending-writes";
import { resolveAccountDid, resolveAwardSubject } from "@/lib/hypercerts/resolve-target";
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import { collectionOf, didOf, formatDate, rkeyOf } from "@/lib/hypercerts/views";
import { detectImageMime } from "@/lib/image-mime";
import { badgeHref, subjectHref } from "@/lib/routes";
import { normalizeUrl } from "@/lib/safe-url";
import { isAtUri, isDid } from "@/lib/validate";

export type BadgeActionFailure = {
  ok: false;
  reason: WriteFailure | "signed-out";
  message: string;
};

export type RespondBadgeResult =
  | { ok: true; response: "accepted" | "rejected"; indexed: boolean }
  | BadgeActionFailure;

export type CreateBadgeResult =
  | { ok: true; uri: string; href: string; indexed: boolean }
  | BadgeActionFailure;

export type AwardBadgeActionResult =
  | { ok: true; uri: string; indexed: boolean }
  | BadgeActionFailure;

type BatchAwardBadgeResult =
  | { ok: true; count: number; uris: string[]; indexed: boolean }
  | (BadgeActionFailure & { unresolved?: string[] });

const ALLOWED_ICON_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_ICON_BYTES = 1_048_576; // 1 MiB, per app.certified.badge.definition lexicon

// Limits mirrored from @hypercerts-org/lexicon app.certified.badge.definition
// (verified against the schema in src/lib/activity-rules.test.ts).
const checkBadge = {
  title: stringFieldValidator({ maxLength: 256 }),
  badgeType: stringFieldValidator({ maxLength: 100 }),
  description: stringFieldValidator({ optional: true, maxLength: 5000, maxGraphemes: 500 }),
};

const MESSAGES: Record<
  "respond" | "create" | "award",
  Record<WriteFailure | "signed-out", string>
> = {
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

function fail(
  kind: keyof typeof MESSAGES,
  reason: WriteFailure | "signed-out",
  message = MESSAGES[kind][reason],
): BadgeActionFailure {
  return { ok: false, reason, message };
}

/** Accepts or rejects a received badge award for `repo`. */
export async function respondToBadge(
  repo: string,
  input: {
    awardUri: string;
    badgeUri?: string;
    response: "accepted" | "rejected";
  },
): Promise<RespondBadgeResult> {
  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    typeof input?.awardUri !== "string" ||
    !isAtUri(input.awardUri) ||
    collectionOf(input.awardUri) !== "app.certified.badge.award" ||
    (input.response !== "accepted" && input.response !== "rejected")
  ) {
    return fail("respond", "invalid");
  }

  try {
    const session = await getOAuthSession();
    if (!session) return fail("respond", "signed-out");
    if (!(await isMember(session, repo))) return fail("respond", "forbidden");

    await respondToBadgeAward(
      await sdkContext(session),
      { award: { uri: input.awardUri }, response: input.response },
      writeTo(session, repo),
    );
    const indexed = await waitForIndex(
      async () => (await getIndexedBadgeAwardResponse(input.awardUri)) === input.response,
    );
    if (indexed) {
      await clearPendingBadgeResponse(repo, input.awardUri);
      updateTag(tags.badges(repo));
      updateTag(tags.endorsements(repo));
      updateTag(tags.feed(repo));
      if (input.badgeUri && isAtUri(input.badgeUri)) {
        updateTag(tags.badge(input.badgeUri));
        const owner = didOf(input.badgeUri);
        if (owner && owner !== repo) updateTag(tags.badges(owner));
      }
    } else {
      await recordPendingBadgeResponse(repo, input.awardUri, input.response);
    }
    return { ok: true, response: input.response, indexed };
  } catch (err) {
    return fail("respond", writeFailure(err, "respond to badge"));
  }
}

/** Creates a new `app.certified.badge.definition` in `repo`. */
export async function createBadge(repo: string, formData: FormData): Promise<CreateBadgeResult> {
  if (typeof repo !== "string" || !isDid(repo) || !(formData instanceof FormData)) {
    return fail("create", "invalid");
  }

  const title = String(formData.get("title") ?? "").trim();
  const badgeType = String(formData.get("badgeType") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const issuerPolicy = String(formData.get("issuerPolicy") ?? "self");
  const iconEntry = formData.get("icon");

  if (!title) return fail("create", "invalid", "Add a title for the badge.");
  const titleError = checkBadge.title({ value: title });
  if (titleError) return fail("create", "invalid", titleError);
  if (!badgeType) return fail("create", "invalid", "Choose a badge type.");
  const typeError = checkBadge.badgeType({ value: badgeType });
  if (typeError) return fail("create", "invalid", typeError);
  const descError = checkBadge.description({ value: description });
  if (descError) return fail("create", "invalid", descError);

  if (issuerPolicy !== "self" && issuerPolicy !== "specific" && issuerPolicy !== "anyone") {
    return fail("create", "invalid");
  }

  let requestedIssuers: string[] = [];
  if (issuerPolicy === "specific") {
    const rawList = formData.get("allowedIssuers");
    if (typeof rawList !== "string") {
      return fail("create", "invalid", "Add at least one account allowed to award this badge.");
    }
    try {
      const parsed: unknown = JSON.parse(rawList);
      if (
        !Array.isArray(parsed) ||
        parsed.length === 0 ||
        parsed.length > 100 ||
        !parsed.every((item): item is string => typeof item === "string")
      ) {
        return fail(
          "create",
          "invalid",
          "Choose between 1 and 100 accounts allowed to award this badge.",
        );
      }
      requestedIssuers = [...new Set(parsed.map((item) => item.trim()).filter(Boolean))];
      if (requestedIssuers.length === 0) {
        return fail("create", "invalid", "Add at least one account allowed to award this badge.");
      }
    } catch {
      return fail("create", "invalid");
    }
  }

  if (iconEntry instanceof File && iconEntry.size > 0) {
    if (!ALLOWED_ICON_TYPES.has(iconEntry.type)) {
      return fail("create", "invalid", "Icon must be a PNG, JPEG, or WebP image.");
    }
    if (iconEntry.size > MAX_ICON_BYTES) {
      return fail("create", "invalid", "Icon must be 1 MB or smaller.");
    }
  }

  try {
    const session = await getOAuthSession();
    if (!session) return fail("create", "signed-out");
    if (!(await isMember(session, repo))) return fail("create", "forbidden");

    let icon: Blob | undefined;
    if (iconEntry instanceof File && iconEntry.size > 0) {
      const bytes = new Uint8Array(await iconEntry.arrayBuffer());
      const detected = detectImageMime(bytes);
      if (!detected) {
        return fail("create", "invalid", "Icon must be a valid PNG, JPEG, or WebP image.");
      }
      icon = new Blob([bytes], { type: detected });
    }

    let allowedIssuers: string[] | undefined;
    if (issuerPolicy === "self") {
      allowedIssuers = [repo];
    } else if (issuerPolicy === "specific") {
      const resolved: string[] = [];
      for (const entry of requestedIssuers) {
        const did = isDid(entry) ? entry : await resolveAccountDid(entry);
        if (!did || !isDid(did)) {
          return fail(
            "create",
            "invalid",
            `Couldn't find account "${entry}". Enter a username, profile link, or Permanent ID.`,
          );
        }
        resolved.push(did);
      }
      allowedIssuers = [...new Set(resolved)];
      if (allowedIssuers.length === 0 || allowedIssuers.length > 100) {
        return fail(
          "create",
          "invalid",
          "Choose between 1 and 100 accounts allowed to award this badge.",
        );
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
    const indexed = await waitForIndex(() => badgeDefinitionIndexed(created.uri));
    const rkey = rkeyOf(created.uri);
    if (indexed) {
      updateTag(tags.badges(repo));
      updateTag(tags.feed(repo));
    } else {
      const formattedType = badgeType.charAt(0).toUpperCase() + badgeType.slice(1);
      const issuerCards = await getActorCards([repo]).catch(() => []);
      const issuer = issuerCards[0] ?? {
        did: repo,
        handle: null,
        displayName: repo,
        description: null,
        avatarUrl: null,
        isOrganization: false,
      };
      await recordPendingBadgeDef(repo, {
        uri: created.uri,
        ownerDid: repo,
        rkey,
        title,
        type: formattedType,
        description: description || null,
        iconUrl: null,
        issuer,
        allowedIssuers: allowedIssuers ?? [],
        holders: 0,
      });
    }
    return {
      ok: true,
      uri: created.uri,
      href: badgeHref({ ownerDid: repo, rkey }),
      indexed,
    };
  } catch (err) {
    return fail("create", writeFailure(err, "create badge definition"));
  }
}

/** Awards an existing badge definition to an account or record, as `repo`. */
export async function awardBadgeToSubject(
  repo: string,
  input: {
    definitionUri: string;
    subject: string;
    note?: string;
    url?: string;
    validUntil?: string;
  },
): Promise<AwardBadgeActionResult> {
  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    typeof input?.definitionUri !== "string" ||
    !isAtUri(input.definitionUri) ||
    collectionOf(input.definitionUri) !== "app.certified.badge.definition" ||
    typeof input.subject !== "string" ||
    (input.note !== undefined && typeof input.note !== "string") ||
    (input.url !== undefined && typeof input.url !== "string") ||
    (input.validUntil !== undefined && typeof input.validUntil !== "string")
  ) {
    return fail("award", "invalid");
  }

  const note = (input.note ?? "").trim();
  if (note.length > 500) return fail("award", "invalid", "Note must be 500 characters or fewer.");

  const rawUrl = (input.url ?? "").trim();
  if (rawUrl.length > 2048) return fail("award", "invalid", "Link is too long.");
  const checkedUrl = rawUrl ? normalizeUrl(rawUrl) : null;
  if (rawUrl && !checkedUrl) {
    return fail("award", "invalid", "Enter a valid website URL (for example, example.org).");
  }

  const rawUntil = (input.validUntil ?? "").trim();
  if (rawUntil && !/^\d{4}-\d{2}-\d{2}$/.test(rawUntil)) {
    return fail("award", "invalid", "Use a valid expiration date (YYYY-MM-DD).");
  }
  const validUntil = rawUntil ? `${rawUntil}T23:59:59Z` : undefined;

  try {
    const session = await getOAuthSession();
    if (!session) return fail("award", "signed-out");
    if (!(await isMember(session, repo))) return fail("award", "forbidden");

    const subject = await resolveAwardSubject(input.subject);
    if (!subject) {
      return fail(
        "award",
        "invalid",
        "Couldn't find that account or record. Enter a username, DID, Certified link, or AT-URI.",
      );
    }

    const created = await awardBadge(
      await sdkContext(session),
      {
        definition: { uri: input.definitionUri },
        subject,
        note: note || undefined,
        url: checkedUrl ?? undefined,
        validUntil,
      },
      writeTo(session, repo),
    );
    const indexed = await waitForIndex(() => badgeAwardIndexed(created.uri));

    if (indexed) {
      updateTag(tags.badge(input.definitionUri));
      updateTag(tags.badges(repo));
      updateTag(tags.endorsements(repo));
      updateTag(tags.feed(repo));
      const definitionOwner = didOf(input.definitionUri);
      if (definitionOwner && definitionOwner !== repo) {
        updateTag(tags.badges(definitionOwner));
      }
      if ("did" in subject) {
        updateTag(tags.badges(subject.did));
        updateTag(tags.endorsements(subject.did));
        updateTag(tags.feed(subject.did));
      } else {
        updateTag(tags.badges(subject.uri));
        updateTag(tags.project(subject.uri));
        const owner = didOf(subject.uri);
        if (owner) {
          updateTag(tags.badges(owner));
          updateTag(tags.feed(owner));
        }
      }
    } else {
      const [def, issuerCards, recipientCards] = await Promise.all([
        getBadge(input.definitionUri).catch(() => null),
        getActorCards([repo]).catch(() => []),
        "did" in subject ? getActorCards([subject.did]).catch(() => []) : Promise.resolve([]),
      ]);
      const issuer = issuerCards[0] ?? {
        did: repo,
        handle: null,
        displayName: repo,
        description: null,
        avatarUrl: null,
        isOrganization: false,
      };
      const recipient =
        "did" in subject
          ? {
              kind: "account" as const,
              actor: recipientCards[0] ?? {
                did: subject.did,
                handle: null,
                displayName: subject.did,
                description: null,
                avatarUrl: null,
                isOrganization: false,
              },
            }
          : {
              kind: "record" as const,
              title: rkeyOf(subject.uri) || "Record",
              href: subjectHref(subject.uri) ?? "#",
            };
      const nowIso = new Date().toISOString();
      await recordPendingBadgeAward(repo, {
        uri: created.uri,
        ownerDid: def?.ownerDid ?? didOf(input.definitionUri),
        rkey: def?.rkey ?? rkeyOf(input.definitionUri),
        title: def?.title ?? "Badge",
        type: def?.type ?? null,
        description: def?.description ?? null,
        iconUrl: def?.iconUrl ?? null,
        issuer,
        note: note || null,
        url: checkedUrl,
        awarded: formatDate(nowIso),
        time: Date.now(),
        weight: 0,
        validUntil: validUntil ? formatDate(validUntil) : null,
        expired: false,
        status: "unanswered",
        recipient,
      });
    }
    return { ok: true, uri: created.uri, indexed };
  } catch (err) {
    return fail("award", writeFailure(err, "award badge"));
  }
}

const MAX_BATCH_AWARDS = 50;

/**
 * Awards an existing badge definition to one or many recipients (up to 50) with
 * the same note, reference link, and expiration date. Resolves all recipients
 * before writing so typos fail cleanly without partial batches.
 */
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
  if (
    typeof repo !== "string" ||
    !isDid(repo) ||
    typeof input?.definitionUri !== "string" ||
    !isAtUri(input.definitionUri) ||
    collectionOf(input.definitionUri) !== "app.certified.badge.definition" ||
    !Array.isArray(input.subjects) ||
    input.subjects.length === 0 ||
    (input.note !== undefined && typeof input.note !== "string") ||
    (input.url !== undefined && typeof input.url !== "string") ||
    (input.validUntil !== undefined && typeof input.validUntil !== "string")
  ) {
    return fail("award", "invalid");
  }

  const rawSubjects = [
    ...new Set(input.subjects.map((s) => String(s ?? "").trim()).filter(Boolean)),
  ];
  if (rawSubjects.length === 0) {
    return fail("award", "invalid", "Add at least one recipient.");
  }
  if (rawSubjects.length > MAX_BATCH_AWARDS) {
    return fail("award", "invalid", `You can award up to ${MAX_BATCH_AWARDS} recipients at once.`);
  }

  const note = (input.note ?? "").trim();
  if (note.length > 500) return fail("award", "invalid", "Note must be 500 characters or fewer.");

  const rawUrl = (input.url ?? "").trim();
  if (rawUrl.length > 2048) return fail("award", "invalid", "Link is too long.");
  const checkedUrl = rawUrl ? normalizeUrl(rawUrl) : null;
  if (rawUrl && !checkedUrl) {
    return fail("award", "invalid", "Enter a valid website URL (for example, example.org).");
  }

  const rawUntil = (input.validUntil ?? "").trim();
  if (rawUntil && !/^\d{4}-\d{2}-\d{2}$/.test(rawUntil)) {
    return fail("award", "invalid", "Use a valid expiration date (YYYY-MM-DD).");
  }
  const validUntil = rawUntil ? `${rawUntil}T23:59:59Z` : undefined;

  let createdAwards: Array<{ uri: string; subject: { did: string } | { uri: string } }> = [];
  try {
    const session = await getOAuthSession();
    if (!session) return fail("award", "signed-out");
    if (!(await isMember(session, repo))) return fail("award", "forbidden");

    const resolvedEntries = await Promise.all(
      rawSubjects.map(async (raw) => ({ raw, subject: await resolveAwardSubject(raw) })),
    );
    const unresolved = resolvedEntries.filter((e) => !e.subject).map((e) => e.raw);
    if (unresolved.length > 0) {
      const sample = unresolved.slice(0, 3).join(", ");
      const extra = unresolved.length > 3 ? ` and ${unresolved.length - 3} more` : "";
      return {
        ...fail(
          "award",
          "invalid",
          `Couldn't find ${unresolved.length === 1 ? "recipient" : "recipients"}: ${sample}${extra}. Check the username, link, or Permanent ID.`,
        ),
        unresolved,
      };
    }

    // Deduplicate by resolved DID or AT-URI so pasting both @handle and DID awards once.
    const seenKeys = new Set<string>();
    const targets: Array<{ did: string } | { uri: string }> = [];
    for (const { subject } of resolvedEntries) {
      if (!subject) continue;
      const key = "did" in subject ? subject.did : subject.uri;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      targets.push(subject);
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

    const lastUri = createdAwards.at(-1)?.uri;
    const indexed = lastUri ? await waitForIndex(() => badgeAwardIndexed(lastUri)) : true;

    if (indexed) {
      updateTag(tags.badge(input.definitionUri));
      updateTag(tags.badges(repo));
      updateTag(tags.endorsements(repo));
      updateTag(tags.feed(repo));
      const definitionOwner = didOf(input.definitionUri);
      if (definitionOwner && definitionOwner !== repo) {
        updateTag(tags.badges(definitionOwner));
      }
      for (const { subject } of createdAwards) {
        if ("did" in subject) {
          updateTag(tags.badges(subject.did));
          updateTag(tags.endorsements(subject.did));
          updateTag(tags.feed(subject.did));
        } else {
          updateTag(tags.badges(subject.uri));
          updateTag(tags.project(subject.uri));
          const owner = didOf(subject.uri);
          if (owner) {
            updateTag(tags.badges(owner));
            updateTag(tags.feed(owner));
          }
        }
      }
    } else {
      const accountDids = [
        ...new Set(createdAwards.flatMap(({ subject }) => ("did" in subject ? [subject.did] : []))),
      ];
      const [def, issuerCards, recipientCards] = await Promise.all([
        getBadge(input.definitionUri).catch(() => null),
        getActorCards([repo]).catch(() => []),
        accountDids.length > 0 ? getActorCards(accountDids).catch(() => []) : Promise.resolve([]),
      ]);
      const issuer = issuerCards[0] ?? {
        did: repo,
        handle: null,
        displayName: repo,
        description: null,
        avatarUrl: null,
        isOrganization: false,
      };
      const cardsByDid = new Map(recipientCards.map((c) => [c.did, c]));
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      await Promise.all(
        createdAwards.map(({ uri, subject }) => {
          const recipient =
            "did" in subject
              ? {
                  kind: "account" as const,
                  actor: cardsByDid.get(subject.did) ?? {
                    did: subject.did,
                    handle: null,
                    displayName: subject.did,
                    description: null,
                    avatarUrl: null,
                    isOrganization: false,
                  },
                }
              : {
                  kind: "record" as const,
                  title: rkeyOf(subject.uri) || "Record",
                  href: subjectHref(subject.uri) ?? "#",
                };
          return recordPendingBadgeAward(repo, {
            uri,
            ownerDid: def?.ownerDid ?? didOf(input.definitionUri),
            rkey: def?.rkey ?? rkeyOf(input.definitionUri),
            title: def?.title ?? "Badge",
            type: def?.type ?? null,
            description: def?.description ?? null,
            iconUrl: def?.iconUrl ?? null,
            issuer,
            note: note || null,
            url: checkedUrl,
            awarded: formatDate(nowIso),
            time: nowMs,
            weight: 0,
            validUntil: validUntil ? formatDate(validUntil) : null,
            expired: false,
            status: "unanswered",
            recipient,
          });
        }),
      );
    }

    return {
      ok: true,
      count: createdAwards.length,
      uris: createdAwards.map((a) => a.uri),
      indexed,
    };
  } catch (err) {
    if (createdAwards.length > 0) {
      return fail(
        "award",
        "unknown",
        `Awarded ${createdAwards.length} before an error interrupted the batch. Reload to check which recipients received the badge before trying again.`,
      );
    }
    return fail("award", writeFailure(err, "award badge"));
  }
}
