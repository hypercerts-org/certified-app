// The public profile's header, after the staging redesign: the banner when the
// account has one; the avatar (square for an organization) beside the name and
// one meta line of facts; the lead (the bio, cut to three lines with Read more,
// or an Add bio button for editable bio-less profiles); the links; and the
// viewer's actions. The tabs follow it (see the profile layout).

import {
  Avatar,
  AvatarStack,
  Button,
  ExpandableText,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { Link2, Mail, Plus } from "@hypercerts-org/ui-react/icons";
import { connection } from "next/server";
import { Fragment, type ReactNode, Suspense } from "react";
import { ActorName, toAvatarProps } from "@/components/accounts/actor";
import {
  CopyHandleButton,
  OwnerActions,
  VisitorActions,
} from "@/components/profile/profile-actions";
import { OrganizationRoleIndicator } from "@/components/profile/profile-organization-membership";
import { AlsoOnRow } from "@/components/records/also-on";
import { IntentLink } from "@/components/ui/intent-link";
import { PageTitle } from "@/components/ui/page-title";
import { ViewablePicture } from "@/components/ui/picture-viewer";
import { formatCount, getActorName, getPluralForm, getProfileFacts } from "@/lib/format";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { getDomain, stripTrailingSlashes } from "@/lib/safe-url";
import { getActingAs } from "@/server/auth/acting-as";
import { getAlsoOn } from "@/server/external/also-on";
import { canEditAccount } from "@/server/groups/memberships";
import {
  getAccountStats,
  getActorPlace,
  getEndorsement,
  getEndorsers,
  getFollow,
} from "@/server/hypercerts/queries";
import type { ActorCard, ActorDetail } from "@/server/hypercerts/views";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";

type SocialKind =
  | "bluesky"
  | "x"
  | "instagram"
  | "linkedin"
  | "github"
  | "youtube"
  | "facebook"
  | "telegram"
  | "discord"
  | "tiktok";

const SOCIAL_LABEL: Record<SocialKind, string> = {
  bluesky: "Bluesky",
  x: "X",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  github: "GitHub",
  youtube: "YouTube",
  facebook: "Facebook",
  telegram: "Telegram",
  discord: "Discord",
  tiktok: "TikTok",
};

const SOCIAL_ALIASES: Record<SocialKind, readonly string[]> = {
  bluesky: ["bluesky", "bsky"],
  x: ["x", "twitter", "x (twitter)", "twitter / x", "x / twitter", "x/twitter", "twitter/x"],
  instagram: ["instagram", "ig"],
  linkedin: ["linkedin"],
  github: ["github"],
  youtube: ["youtube", "yt"],
  facebook: ["facebook", "fb"],
  telegram: ["telegram"],
  discord: ["discord"],
  tiktok: ["tiktok", "tik tok"],
};

function isSocialPlatformLabel(kind: SocialKind, label: string): boolean {
  const normalized = label.trim().toLowerCase();
  return SOCIAL_ALIASES[kind].includes(normalized);
}

function getSocialKind(domain: string): SocialKind | null {
  if (domain === "bsky.app" || domain === "bsky.social") return "bluesky";
  if (domain === "x.com" || domain === "twitter.com") return "x";
  if (domain === "instagram.com") return "instagram";
  if (domain === "linkedin.com" || domain.endsWith(".linkedin.com")) return "linkedin";
  if (domain === "github.com") return "github";
  if (domain === "youtube.com" || domain === "youtu.be") return "youtube";
  if (domain === "facebook.com" || domain === "fb.com") return "facebook";
  if (domain === "t.me" || domain === "telegram.me" || domain === "telegram.org") return "telegram";
  if (domain === "discord.gg" || domain === "discord.com") return "discord";
  if (domain === "tiktok.com") return "tiktok";
  return null;
}

/** One of the header's links: known social profiles as icons, email as itself, others by label. */
function ProfileLink({ link }: { link: AccountLink }) {
  if (link.kind === "social") {
    const platform = SOCIAL_LABEL[link.social];
    return (
      <a
        href={link.href}
        target="_blank"
        rel="ugc nofollow noopener noreferrer"
        className="profile-link-icon"
        title={link.address ? `${platform} (${link.address})` : platform}
      >
        <SocialIcon kind={link.social} />
        <span className="visually-hidden">{platform} (opens in a new tab)</span>
      </a>
    );
  }
  if (link.kind === "email") {
    return (
      <>
        <Mail size={16} aria-hidden />
        <a href={link.href}>{link.label}</a>
      </>
    );
  }
  return (
    <>
      <Link2 size={16} aria-hidden />
      {/* A labelled link names its address on hover, where it leads. */}
      <a
        href={link.href}
        target="_blank"
        rel="ugc nofollow noopener noreferrer"
        title={link.address ?? undefined}
        dir="auto"
      >
        {link.label}
        <span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    </>
  );
}

type AccountLink =
  | {
      href: string;
      label: string;
      address: string | null;
      kind: "web" | "email";
    }
  | {
      href: string;
      label: string;
      address: string | null;
      kind: "social";
      social: SocialKind;
    };

const shortenAddress = (url: string) =>
  stripTrailingSlashes(url.replace(/^https?:\/\/(www\.)?/i, "")).toLowerCase();

/**
 * Every link once: the website and labelled links first, then public email,
 * then known social platforms (Bluesky, X, Instagram, LinkedIn, GitHub,
 * YouTube, Facebook, Telegram, Discord, TikTok) rendered consistently as icons.
 */
function getAccountLinks(actor: ActorDetail): AccountLink[] {
  const seen = new Set<string>();
  const primary: AccountLink[] = [];
  const socials: AccountLink[] = [];
  const entries = [...(actor.website ? [{ url: actor.website, label: null }] : []), ...actor.urls];
  for (const { url, label } of entries) {
    const address = shortenAddress(url); // http(s) only, checked when mapped (toSafeUrl)
    if (seen.has(address)) continue;
    seen.add(address);
    const domain = getDomain(url);
    const detected = getSocialKind(domain);
    const social = detected && (!label || isSocialPlatformLabel(detected, label)) ? detected : null;
    if (social) {
      socials.push({
        href: url,
        label: SOCIAL_LABEL[social],
        address,
        kind: "social",
        social,
      });
    } else {
      primary.push({
        href: url,
        // Long addresses made the list hard to read: the domain says where it
        // leads, and the full address shows on hover.
        label: label ?? domain,
        address,
        kind: "web",
      });
    }
  }
  if (actor.publicEmail) {
    primary.push({
      href: `mailto:${actor.publicEmail}`,
      label: actor.publicEmail,
      address: null,
      kind: "email",
    });
  }
  return [...primary, ...socials];
}

function LinkList({ links: items }: { links: AccountLink[] }) {
  if (items.length === 0) return null;
  const textLinks = items.filter((link) => link.kind !== "social");
  const socialLinks = items.filter((link) => link.kind === "social");
  return (
    <div className="profile-links-row">
      {textLinks.length > 0 && (
        <ul className="profile-links" aria-label="Links">
          {textLinks.map((link) => (
            <li key={link.href}>
              <ProfileLink link={link} />
            </li>
          ))}
        </ul>
      )}
      {socialLinks.length > 0 && (
        <ul className="profile-social-links" aria-label="Social profiles">
          {socialLinks.map((link) => (
            <li key={link.href}>
              <ProfileLink link={link} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The other apps that show the account ("Also on"), then its own links. A
 * link to one of those apps is left out: "Also on" already leads there.
 */
async function AppsAndLinks({
  did,
  what,
  links,
}: {
  did: Did;
  what: string;
  links: AccountLink[];
}) {
  await connection(); // per visit: not in the cached page (profile layout)
  const apps = await getAlsoOn(did);
  const shown = new Set(apps.map((app) => getDomain(app.href)));
  return (
    <>
      <AlsoOnRow links={apps} what={what} />
      <LinkList
        links={links.filter((link) => link.kind === "email" || !shown.has(getDomain(link.href)))}
      />
    </>
  );
}

/** An organization's place, last on the meta line: it takes a geocoder (getActorPlace). */
async function PlaceFact({
  identifier,
  after,
  afterHandle = false,
}: {
  identifier: string;
  after: boolean;
  afterHandle?: boolean;
}) {
  await connection(); // per visit: not in the cached page (profile layout)
  const place = await getActorPlace(identifier);
  if (!place?.short) return null;
  return (
    <>
      {after && (
        <span className={afterHandle ? "profile-meta-handle-sep" : undefined} aria-hidden>
          {" · "}
        </span>
      )}
      <span className="profile-meta-item">{place.short}</span>
    </>
  );
}

/**
 * The header from the account as the API has it (getActor); its place needs
 * a geocoder and streams in.
 */
export function ProfileHeader({ actor, base }: { actor: ActorDetail; base: string }) {
  const facts = getProfileFacts(actor);
  const bio = actor.profile.description.trim() || null;
  const accountLinks = getAccountLinks(actor);

  return (
    <header className="profile-header">
      {actor.bannerUrl && (
        <div className="profile-banner">
          {/* biome-ignore lint/performance/noImgElement: Bluesky's CDN, already sized */}
          <img src={actor.bannerUrl} alt="" fetchPriority="high" />
        </div>
      )}
      <div className="profile-head">
        {actor.avatarFullUrl ? (
          <ViewablePicture
            src={actor.avatarFullUrl}
            label={`View ${getActorName(actor)}'s profile picture full size`}
            className={`profile-avatar-trigger${actor.isOrganization ? " profile-avatar-trigger-org" : ""}`}
          >
            <Avatar {...toAvatarProps(actor)} size="lg" className="profile-avatar" />
          </ViewablePicture>
        ) : (
          <Avatar {...toAvatarProps(actor)} size="lg" className="profile-avatar" />
        )}
        <div className="profile-identity">
          {(() => {
            const title = actor.profile.displayName || getActorName(actor);
            const handle = actor.handle;
            const showHandle = Boolean(handle && title !== `@${handle}` && title !== handle);
            return (
              <>
                <div className="profile-name-row">
                  <PageTitle className="profile-name">
                    <span dir="auto">{title}</span>
                  </PageTitle>
                  {handle && !showHandle && <CopyHandleButton handle={handle} />}
                </div>
                {(showHandle || facts.length > 0 || actor.hasLocation) && (
                  <p className="profile-meta">
                    {showHandle && handle && (
                      <span className="profile-meta-item profile-handle-item" dir="ltr">
                        @{handle}
                        <CopyHandleButton handle={handle} />
                      </span>
                    )}
                    {facts.map((fact, i) => (
                      <Fragment key={fact}>
                        {(i > 0 || showHandle) && (
                          <span
                            className={
                              i === 0 && showHandle ? "profile-meta-handle-sep" : undefined
                            }
                            aria-hidden
                          >
                            {" · "}
                          </span>
                        )}
                        <span className="profile-meta-item">{fact}</span>
                      </Fragment>
                    ))}
                    {actor.hasLocation && (
                      <Suspense fallback={null}>
                        <PlaceFact
                          identifier={base.slice(1)}
                          after={facts.length > 0 || showHandle}
                          afterHandle={showHandle && facts.length === 0}
                        />
                      </Suspense>
                    )}
                  </p>
                )}
              </>
            );
          })()}
        </div>
        {/* Its own area, so on a wide page it can run on under the actions. */}
        <div className="profile-about">
          {actor.isOrganization && (
            <Suspense fallback={null}>
              <OrganizationRoleIndicator
                organization={{
                  did: actor.did,
                  handle: actor.handle,
                  displayName: actor.displayName,
                  avatarUrl: actor.avatarUrl,
                  isOrganization: actor.isOrganization,
                }}
              />
            </Suspense>
          )}
          {bio ? (
            <ExpandableText lines={4} className="profile-lead expandable-fade">
              <Text relaxed className="prewrap" dir="auto">
                {bio}
              </Text>
            </ExpandableText>
          ) : (
            <Suspense fallback={null}>
              <AddBioAction did={actor.did} />
            </Suspense>
          )}
          <Suspense fallback={<LinkList links={accountLinks} />}>
            <AppsAndLinks
              did={actor.did}
              what={actor.isOrganization ? "organization" : "profile"}
              links={accountLinks}
            />
          </Suspense>
          <TrustLine did={actor.did} base={base} />
        </div>
        <div className="profile-actions">
          {/* Who is viewing decides the actions; the rest of the page stays
              cached for everyone. */}
          <Suspense
            fallback={
              <VisitorActions
                did={actor.did}
                path={base}
                title={getActorName(actor)}
                actor={undefined}
                follow={null}
                endorsement={null}
              />
            }
          >
            <ViewerActions actor={actor} base={base} />
          </Suspense>
        </div>
      </div>
    </header>
  );
}

/**
 * Who is viewing decides the actions. The buttons don't wait for whether
 * they follow or endorse (those stream into them), nor for the handle: Share
 * uses the page's address.
 */
async function ViewerActions({ actor, base }: { actor: ActorDetail; base: string }) {
  const actingAs = await getActingAs();
  const title = getActorName(actor);
  if (actingAs === actor.did) {
    // Acting as an organization, only its admins and owners may edit it.
    const canEdit = await canEditAccount(actor.did);
    const editHref = canEdit ? `${getWorkspaceHref(actor.did)}/profile` : null;
    return <OwnerActions editHref={editHref} path={base} title={title} />;
  }
  return (
    <VisitorActions
      did={actor.did}
      path={base}
      title={title}
      actor={actingAs}
      follow={actingAs ? getFollow(actingAs, actor.did) : null}
      endorsement={
        actingAs
          ? getEndorsement(actingAs, actor.did).catch(
              createFallbackHandler("unavailable" as const, "[profile] endorsement lookup failed"),
            )
          : null
      }
    />
  );
}

/** Prompts the account's editor to add a bio when viewing their own bio-less profile. */
async function AddBioAction({ did }: { did: Did }) {
  if ((await getActingAs()) !== did) return null;
  if (!(await canEditAccount(did))) return null;
  return (
    <div>
      <Button variant="secondary" size="sm" href={`${getWorkspaceHref(did)}/profile`}>
        <Plus size={15} aria-hidden />
        Add bio
      </Button>
    </div>
  );
}

/** Brand marks (Simple Icons) for known social profiles on the profile header. */
function SocialIcon({ kind }: { kind: SocialKind }) {
  switch (kind) {
    case "bluesky":
      return (
        <svg viewBox="0 0 24 24" width={17} height={17} fill="currentColor" aria-hidden>
          <path d="M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.266.902 1.565.139 1.908 0 3.08 0 3.768c0 .69.378 5.65.624 6.479.815 2.736 3.713 3.66 6.383 3.364.136-.02.275-.039.415-.056-.138.022-.276.04-.415.056-3.912.58-7.387 2.005-2.83 7.078 5.013 5.19 6.87-1.113 7.823-4.308.953 3.195 2.05 9.271 7.733 4.308 4.267-4.308 1.172-6.498-2.74-7.078a8.741 8.741 0 0 1-.415-.056c.14.017.279.036.415.056 2.67.296 5.568-.628 6.383-3.364.246-.828.624-5.79.624-6.478 0-.69-.139-1.861-.902-2.206-.659-.298-1.664-.62-4.3 1.24C16.046 4.748 13.087 8.687 12 10.8Z" />
        </svg>
      );
    case "x":
      return (
        <svg viewBox="0 0 24 24" width={16} height={16} fill="currentColor" aria-hidden>
          <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
        </svg>
      );
    case "instagram":
      return (
        <svg viewBox="0 0 24 24" width={17} height={17} fill="currentColor" aria-hidden>
          <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069ZM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0Zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324ZM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881Z" />
        </svg>
      );
    case "linkedin":
      return (
        <svg viewBox="0 0 24 24" width={17} height={17} fill="currentColor" aria-hidden>
          <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286ZM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065Zm1.782 13.019H3.555V9h3.564v11.452ZM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003Z" />
        </svg>
      );
    case "github":
      return (
        <svg viewBox="0 0 24 24" width={17} height={17} fill="currentColor" aria-hidden>
          <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
        </svg>
      );
    case "youtube":
      return (
        <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor" aria-hidden>
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814ZM9.545 15.568V8.432L15.818 12l-6.273 3.568Z" />
        </svg>
      );
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" width={17} height={17} fill="currentColor" aria-hidden>
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073Z" />
        </svg>
      );
    case "telegram":
      return (
        <svg viewBox="0 0 24 24" width={17} height={17} fill="currentColor" aria-hidden>
          <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0Zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635Z" />
        </svg>
      );
    case "discord":
      return (
        <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor" aria-hidden>
          <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
        </svg>
      );
    case "tiktok":
      return (
        <svg viewBox="0 0 24 24" width={17} height={17} fill="currentColor" aria-hidden>
          <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07Z" />
        </svg>
      );
  }
}

const NAMED = 2;

/** "A", "A and B", "A, B and 3 others" (or "and others" past the latest page). */
function renderEndorserNames(endorsers: ActorCard[], more: boolean): ReactNode {
  const name = (actor: ActorCard) => <ActorName actor={actor} className="trust-name" />;
  const [first, second] = endorsers;
  const rest = endorsers.length - NAMED;
  if (!second) return name(first);
  if (rest <= 0 && !more)
    return (
      <>
        {name(first)} and {name(second)}
      </>
    );
  const others = more ? "others" : formatCount(rest, "other", "others");
  return (
    <>
      {name(first)}, {name(second)} and <span className="trust-name">{others}</span>
    </>
  );
}

/**
 * Who endorsed the account (faces and names), then its followers and whom it
 * follows, each leading to its tab. Parts with nothing in them are left out.
 * Each part comes on its own: the follow counts are quick, the endorsers may
 * take longer.
 */
function TrustLine({ did, base }: { did: Did; base: string }) {
  return (
    // Empty (hidden) when there is nothing to show this viewer.
    <div className="trust-line">
      <Suspense fallback={null}>
        <Endorsed did={did} base={base} />
      </Suspense>
      <Suspense fallback={null}>
        <FollowCounts did={did} base={base} />
      </Suspense>
    </div>
  );
}

/** Endorsements only when there are some: an absence says nothing here. */
async function Endorsed({ did, base }: { did: Did; base: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const { endorsers, more } = await getEndorsers(did);
  if (endorsers.length === 0) return null;
  return (
    <IntentLink href={`${base}/endorsements`} className="trust-endorsed">
      <AvatarStack
        avatars={endorsers.map(toAvatarProps)}
        total={endorsers.length + (more ? 1 : 0)}
      />
      <span>Endorsed by {renderEndorserNames(endorsers, more)}</span>
    </IntentLink>
  );
}

/** On one line under the endorsements, as staging has it. */
async function FollowCounts({ did, base }: { did: Did; base: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const [{ followers, following }] = await getAccountStats(did);
  if (followers === 0 && following === 0) return null;
  return (
    <p className="trust-counts">
      {followers > 0 && (
        <IntentLink href={`${base}/followers`} className="trust-count">
          <strong>{formatCount(followers)}</strong>
          {getPluralForm(followers, " follower", " followers")}
        </IntentLink>
      )}
      {followers > 0 && following > 0 && <span aria-hidden> · </span>}
      {following > 0 && (
        <IntentLink href={`${base}/following`} className="trust-count">
          <strong>{formatCount(following)}</strong> following
        </IntentLink>
      )}
    </p>
  );
}

/**
 * Shaped like the header (the avatar beside the name, the meta line and two
 * lines of lead) and the tabs under it, so the page doesn't jump when they
 * arrive. Only a profile nobody has opened in the last hour shows it: others
 * come from the cache with the page.
 */
export function ProfileHeaderSkeleton() {
  return (
    <div className="profile-header-skeleton" aria-hidden>
      <div className="profile-head">
        <Skeleton variant="box" className="skeleton-avatar" />
        <div className="profile-identity">
          <Skeleton variant="line" className="skeleton-name" />
          <Skeleton variant="line" className="skeleton-meta" />
        </div>
        <div className="profile-about">
          <Skeleton variant="text" lines={2} className="skeleton-lead" />
        </div>
      </div>
    </div>
  );
}
