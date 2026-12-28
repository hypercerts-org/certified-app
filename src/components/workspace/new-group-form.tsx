"use client";

// Creating a shared organization account on CGS: the form, on the shared
// record form (record-form), then the new account's one-time credentials
// (handle, permanent ID, recovery password) and where to go next.

import {
  Banner,
  Button,
  Card,
  Checkbox,
  CopyableId,
  Heading,
  Text,
} from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { type CreateGroupResult, createGroup } from "@/actions/group";
import { useActionForm } from "@/components/forms/use-action-form";
import {
  LinkFields,
  NO_TYPES,
  OrganizationTypeFields,
  toLinks,
  toTypes,
} from "@/components/settings/organization-fields";
import { useActAs } from "@/hooks/use-act-as";
import { characters } from "@/lib/forms/form-rules";
import { type ImageChoice, imageProblem } from "@/lib/forms/image-choice";
import { avatarLimits, bannerLimits } from "@/lib/forms/project-rules";
import { queryKeys } from "@/lib/query-keys";
import {
  isEmail,
  isPdsHandleLabel,
  normalizeHandle,
  PDS_HANDLE_MAX,
  PDS_HANDLE_MIN,
} from "@/lib/records/validate";
import { normalizeUrl } from "@/lib/safe-url";
import type { OrganizationUrlItem } from "@/server/hypercerts/write/repo-reads";

const MAX_DISPLAY_NAME = 64;
const MAX_ABOUT = 256;

type Created = Extract<CreateGroupResult, { ok: true }>;

type OrganizationDraft = {
  handle: string;
  displayName: string;
  about: string;
  types: typeof NO_TYPES;
  email: string;
  banner: ImageChoice;
  avatar: ImageChoice;
  foundedDate: string;
  website: string;
  links: OrganizationUrlItem[];
};

const EMPTY: OrganizationDraft = {
  handle: "",
  displayName: "",
  about: "",
  types: NO_TYPES,
  email: "",
  banner: null,
  avatar: null,
  foundedDate: "",
  website: "",
  links: [],
};

const LABELS: Record<string, string> = {
  handle: "Username",
  displayName: "Display name",
  about: "About",
  email: "Recovery email",
  banner: "Banner image",
  avatar: "Profile icon",
  website: "Website",
  links: "Additional links",
};

const tooLong = (text: string, max: number, what: string) =>
  characters(text.trim()) > max ? `${what} can be at most ${max} characters.` : undefined;

export function NewGroupForm({
  pdsDomain = "certified.one",
  cancelHref,
}: {
  pdsDomain?: string;
  cancelHref: string;
}) {
  const [created, setCreated] = useState<Created | null>(null);
  return created ? (
    <OrganizationCreated created={created} cancelHref={cancelHref} />
  ) : (
    <OrganizationForm pdsDomain={pdsDomain} cancelHref={cancelHref} onCreated={setCreated} />
  );
}

function OrganizationForm({
  pdsDomain,
  cancelHref,
  onCreated,
}: {
  pdsDomain: string;
  cancelHref: string;
  onCreated: (created: Created) => void;
}) {
  const queryClient = useQueryClient();
  const form = useActionForm({
    defaultValues: EMPTY,
    action: async (draft) => {
      const urls = toLinks(draft.links);
      const organizationType = toTypes(draft.types);
      return createGroup({
        handle: normalizeHandle(draft.handle),
        displayName: draft.displayName.trim() || undefined,
        description: draft.about.trim() || undefined,
        email: draft.email.trim(),
        website: normalizeUrl(draft.website.trim()) || undefined,
        urls: urls.length > 0 ? urls : undefined,
        foundedDate: draft.foundedDate || undefined,
        organizationType: organizationType.length > 0 ? organizationType : undefined,
        avatar: draft.avatar instanceof Blob ? draft.avatar : null,
        banner: draft.banner instanceof Blob ? draft.banner : null,
      });
    },
    // The page stays, to show the new account's details.
    onDone: (result: Created) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`Created @${result.handle}`);
      onCreated(result);
    },
    lost: "We couldn't confirm whether the organization was created. Reload to check.",
  });

  return (
    <form.AppForm>
      <form.Form className="record-form">
        <form.AppField
          name="banner"
          validators={{ onDynamic: ({ value }) => imageProblem(value, bannerLimits) }}
        >
          {(field) => (
            <field.ImageField
              label="Banner image"
              description="Horizontal image shown across the top of your organization's profile (3:1)."
              dropLabel="Drop a horizontal banner image here, or click to choose one"
              shape="banner"
              limits={bannerLimits}
            />
          )}
        </form.AppField>

        <div className="columns record-form-columns">
          <div className="record-form-main">
            <form.AppField
              name="handle"
              validators={{
                onDynamic: ({ value }) => {
                  const handle = normalizeHandle(value);
                  if (!handle) return "Choose a username for the organization.";
                  return isPdsHandleLabel(handle)
                    ? undefined
                    : `Use ${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (cannot start or end with a hyphen).`;
                },
              }}
            >
              {(field) => (
                <field.TextField
                  label="Username (required)"
                  description={`${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens. You can connect your own domain like @yourorg.org later in settings.`}
                  placeholder="my-org"
                  limit={PDS_HANDLE_MAX}
                  suffix={`.${pdsDomain}`}
                />
              )}
            </form.AppField>

            <form.AppField
              name="displayName"
              validators={{
                onDynamic: ({ value }) => tooLong(value, MAX_DISPLAY_NAME, "Display name"),
              }}
            >
              {(field) => (
                <field.TextField
                  label="Display name"
                  description="Shown on the organization's profile."
                  placeholder="My Organization"
                  limit={MAX_DISPLAY_NAME}
                />
              )}
            </form.AppField>

            <form.AppField
              name="about"
              validators={{ onDynamic: ({ value }) => tooLong(value, MAX_ABOUT, "About") }}
            >
              {(field) => (
                <field.TextField
                  label="About"
                  description="A short overview of your organization's mission and work."
                  rows={4}
                  limit={MAX_ABOUT}
                />
              )}
            </form.AppField>

            <fieldset className="record-form-period">
              <legend className="record-form-legend">Organization type</legend>
              <OrganizationTypeFields form={form} fields="types" />
            </fieldset>

            <form.AppField
              name="email"
              validators={{
                onDynamic: ({ value }) =>
                  !value.trim()
                    ? "Enter a recovery email address."
                    : isEmail(value.trim())
                      ? undefined
                      : "Enter a valid recovery email address.",
              }}
            >
              {(field) => (
                <field.TextField
                  label="Recovery email (required)"
                  description="Used to reset the organization's account password if you ever lose access."
                  placeholder="team@example.org"
                  type="email"
                />
              )}
            </form.AppField>
          </div>

          <aside className="record-form-details">
            <form.AppField
              name="avatar"
              validators={{ onDynamic: ({ value }) => imageProblem(value, avatarLimits) }}
            >
              {(field) => (
                <field.ImageField
                  label="Profile icon"
                  description="Square symbol or brandmark shown next to the organization's name."
                  dropLabel="Drop a square icon here, or click to choose one"
                  shape="square"
                  limits={avatarLimits}
                />
              )}
            </form.AppField>

            <form.AppField name="foundedDate">
              {(field) => (
                <field.DateField
                  label="Founded"
                  description="When the organization was established."
                />
              )}
            </form.AppField>

            <form.AppField
              name="website"
              validators={{
                onDynamic: ({ value }) =>
                  !value.trim() || normalizeUrl(value.trim())
                    ? undefined
                    : "Enter a valid website URL (for example, example.org).",
              }}
            >
              {(field) => (
                <field.TextField
                  label="Website"
                  description="Shown on the organization's public profile."
                  placeholder="https://example.org"
                  type="url"
                />
              )}
            </form.AppField>

            <LinkFields form={form} fields={{ links: "links" }} max={10} />
          </aside>
        </div>

        <form.PublishBar labels={LABELS} label="Create organization" cancelHref={cancelHref} />
      </form.Form>
    </form.AppForm>
  );
}

/**
 * The new organization's details, shown once: its username, permanent ID and
 * recovery password (until it is marked saved, leaving is held back), then
 * where to go next, acting as the organization.
 */
function OrganizationCreated({ created, cancelHref }: { created: Created; cancelHref: string }) {
  const router = useRouter();
  const actAs = useActAs();
  const [openingDest, setOpeningDest] = useState<"workspace" | "members" | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const needsPasswordConfirm = Boolean(created.accountPassword && !passwordSaved);

  useEffect(() => {
    if (!needsPasswordConfirm) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [needsPasswordConfirm]);

  const leaveDisabled = openingDest !== null || needsPasswordConfirm;
  const openDestination = async (dest: "workspace" | "members") => {
    if (openingDest !== null) return;
    const { groupDid, href } = created;
    setOpeningDest(dest);
    const switched = await actAs(groupDid, "your new organization");
    setOpeningDest(null);
    if (switched) router.push(dest === "members" ? `${href}/members` : href);
  };
  return (
    <Card variant="panel" className="record-form-panel">
      <div className="stack">
        <div className="stack">
          <Heading level={2} size="heading">
            Organization created
          </Heading>
          <Text tone="muted">
            {created.accountPassword
              ? "Save the recovery password below before leaving. It is shown only once."
              : "Your organization is ready. You can open its workspace or invite teammates from its Members page."}
          </Text>
        </div>

        {created.accountPassword && (
          <Banner tone="warning">
            Store this recovery password in a password manager before leaving this page. It will not
            be shown again.
          </Banner>
        )}
        {created.profileNote && <Banner tone="warning">{created.profileNote}</Banner>}

        <dl className="facts">
          <div className="fact">
            <dt>Username</dt>
            <dd>
              <CopyableId
                value={created.handle}
                displayValue={`@${created.handle}`}
                label="Organization username"
                wrap
              />
            </dd>
          </div>
          <div className="fact">
            <dt>Permanent ID</dt>
            <dd>
              <CopyableId value={created.groupDid} label="Organization permanent ID" wrap />
            </dd>
          </div>
          {created.accountPassword && (
            <div className="fact">
              <dt>Recovery password</dt>
              <dd>
                <CopyableId value={created.accountPassword} label="Recovery password" wrap />
              </dd>
            </div>
          )}
        </dl>

        {created.accountPassword && (
          <Checkbox
            checked={passwordSaved}
            onChange={(e) => setPasswordSaved(e.currentTarget.checked)}
            label="I've saved this recovery password"
          />
        )}

        <div className="form-action-bar">
          <Button variant="ghost" disabled={leaveDisabled} onClick={() => router.push(cancelHref)}>
            Back to organizations
          </Button>
          <Button
            variant="secondary"
            disabled={leaveDisabled}
            loading={openingDest === "members"}
            onClick={() => void openDestination("members")}
          >
            Add members
          </Button>
          <Button
            variant="primary"
            disabled={leaveDisabled}
            loading={openingDest === "workspace"}
            onClick={() => void openDestination("workspace")}
          >
            Open workspace
          </Button>
        </div>
      </div>
    </Card>
  );
}
