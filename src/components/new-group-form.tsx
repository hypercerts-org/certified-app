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
  ErrorMessage,
  Heading,
  Input,
  Text,
} from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useStore } from "@tanstack/react-form";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useRecordForm } from "@/components/record-form";
import { switchActingAs } from "@/lib/acting-as-actions";
import { characters } from "@/lib/form-rules";
import { type CreateGroupResult, createGroup } from "@/lib/hypercerts/group-actions";
import { type ImageChoice, imageProblem } from "@/lib/image-choice";
import { avatarLimits, bannerLimits } from "@/lib/project-rules";
import { queryKeys } from "@/lib/query-keys";
import { normalizeUrl } from "@/lib/safe-url";
import { isEmail, isPdsHandleLabel, PDS_HANDLE_MAX, PDS_HANDLE_MIN } from "@/lib/validate";

const MAX_DISPLAY_NAME = 64;
const MAX_ABOUT = 256;
const MAX_EXTRA_LINKS = 10;
const MAX_LINK_LABEL = 64;

const COMMON_ORG_TYPES = [
  { value: "nonprofit", label: "Nonprofit" },
  { value: "ngo", label: "NGO" },
  { value: "government", label: "Government" },
  { value: "social-enterprise", label: "Social enterprise" },
  { value: "cooperative", label: "Cooperative" },
  { value: "foundation", label: "Foundation" },
  { value: "research", label: "Research" },
  { value: "community", label: "Community" },
] as const;

type Created = Extract<CreateGroupResult, { ok: true }>;

type ExtraLink = { label: string; url: string };

type OrganizationDraft = {
  handle: string;
  displayName: string;
  about: string;
  organizationTypes: string[];
  customTypes: string;
  email: string;
  banner: ImageChoice;
  avatar: ImageChoice;
  foundedDate: string;
  website: string;
  links: ExtraLink[];
};

const EMPTY: OrganizationDraft = {
  handle: "",
  displayName: "",
  about: "",
  organizationTypes: [],
  customTypes: "",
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
};
const labelOf = (name: string) =>
  LABELS[name] ?? (name.startsWith("links") ? "Additional links" : name);

/** The handle as it will be registered: no @, lower case. */
const cleanHandle = (handle: string) => handle.trim().replace(/^@/, "").toLowerCase();

const tooLong = (text: string, max: number, what: string) =>
  characters(text.trim()) > max ? `${what} can be at most ${max} characters.` : undefined;

/** What is wrong with an additional link row, if anything (an empty row is skipped). */
function linkProblem({ label, url }: ExtraLink): string | undefined {
  if (!url.trim() && !label.trim()) return undefined;
  if (!normalizeUrl(url.trim())) return `Link "${url.trim() || label.trim()}" must be a valid URL.`;
  return tooLong(label, MAX_LINK_LABEL, "Link labels");
}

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
  const { form, formProps, failure } = useRecordForm({
    defaultValues: EMPTY,
    publish: async (draft) => {
      const custom = draft.customTypes
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      const organizationType = [...new Set([...draft.organizationTypes, ...custom])];
      const urls = draft.links.flatMap(({ label, url }) => {
        const href = normalizeUrl(url.trim());
        if (!href) return [];
        return [label.trim() ? { url: href, label: label.trim() } : { url: href }];
      });
      const result = await createGroup({
        handle: cleanHandle(draft.handle),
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
      if (!result.ok) return result;
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`Created @${result.handle}`);
      onCreated(result);
      // No address: the page stays to show the new account's details.
      return { ok: true };
    },
    labelOf,
    lost: "We couldn't confirm whether the organization was created. Reload to check.",
  });
  const attempted = useStore(form.store, (state) => state.submissionAttempts > 0);

  return (
    <form {...formProps} className="record-form">
      <form.AppForm>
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
                  const handle = cleanHandle(value);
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
              <form.Field name="organizationTypes">
                {(field) => (
                  <div className="settings-checkbox-grid">
                    {COMMON_ORG_TYPES.map((type) => (
                      <Checkbox
                        key={type.value}
                        label={type.label}
                        checked={field.state.value.includes(type.value)}
                        onChange={(event) => {
                          const others = field.state.value.filter((item) => item !== type.value);
                          field.handleChange(
                            event.currentTarget.checked ? [...others, type.value] : others,
                          );
                        }}
                      />
                    ))}
                  </div>
                )}
              </form.Field>
              <form.AppField name="customTypes">
                {(field) => (
                  <field.TextField
                    label="Other types"
                    description="Comma-separated custom types if none of the above fit."
                    placeholder="e.g. dao, mutual-aid"
                  />
                )}
              </form.AppField>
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

            <form.Field name="links" mode="array">
              {(list) => {
                const problem = attempted
                  ? list.state.value.map(linkProblem).find(Boolean)
                  : undefined;
                return (
                  <div className="org-extra-links">
                    <div className="org-extra-links-head">
                      <span className="record-form-legend">Additional links</span>
                      {list.state.value.length < MAX_EXTRA_LINKS && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => list.pushValue({ label: "", url: "" })}
                        >
                          <Plus size={14} aria-hidden />
                          Add link
                        </Button>
                      )}
                    </div>
                    {list.state.value.length === 0 ? (
                      <Text size="body-sm" tone="muted">
                        Social profiles, donation pages, or other reference links.
                      </Text>
                    ) : (
                      <div className="org-extra-links-list">
                        {list.state.value.map((_, index) => (
                          <form.Field
                            // Rows have no identity of their own until filled in.
                            // biome-ignore lint/suspicious/noArrayIndexKey: TanStack Form addresses array rows by index
                            key={index}
                            name={`links[${index}]`}
                            validators={{ onDynamic: ({ value }) => linkProblem(value) }}
                          >
                            {(row) => (
                              <div className="org-extra-link-row">
                                <div className="org-extra-link-inputs">
                                  <Input
                                    aria-label={`Additional link ${index + 1} label`}
                                    value={row.state.value.label}
                                    maxLength={MAX_LINK_LABEL}
                                    placeholder="Label (e.g. Donation page)"
                                    onChange={(event) =>
                                      row.handleChange({
                                        ...row.state.value,
                                        label: event.currentTarget.value,
                                      })
                                    }
                                  />
                                  <Input
                                    type="url"
                                    aria-label={`Additional link ${index + 1} URL`}
                                    value={row.state.value.url}
                                    maxLength={2048}
                                    placeholder="https://example.org"
                                    aria-invalid={
                                      attempted && row.state.meta.errors.length > 0
                                        ? true
                                        : undefined
                                    }
                                    onChange={(event) =>
                                      row.handleChange({
                                        ...row.state.value,
                                        url: event.currentTarget.value,
                                      })
                                    }
                                    onBlur={() => {
                                      const url = normalizeUrl(row.state.value.url.trim());
                                      if (url) row.handleChange({ ...row.state.value, url });
                                      row.handleBlur();
                                    }}
                                  />
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Remove additional link ${index + 1}`}
                                  onClick={() => list.removeValue(index)}
                                >
                                  <Trash2 size={15} aria-hidden />
                                </Button>
                              </div>
                            )}
                          </form.Field>
                        ))}
                      </div>
                    )}
                    {problem && <ErrorMessage live>{problem}</ErrorMessage>}
                  </div>
                );
              }}
            </form.Field>
          </aside>
        </div>

        <form.PublishBar label="Create organization" cancelHref={cancelHref} failure={failure} />
      </form.AppForm>
    </form>
  );
}

/**
 * The new organization's details, shown once: its username, permanent ID and
 * recovery password (until it is marked saved, leaving is held back), then
 * where to go next, acting as the organization.
 */
function OrganizationCreated({ created, cancelHref }: { created: Created; cancelHref: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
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
    const switched = await switchActingAs(groupDid).catch(() => null);
    if (switched?.ok) {
      void queryClient.resetQueries({ queryKey: queryKeys.reactionsAll });
      void queryClient.resetQueries({ queryKey: queryKeys.commentsAll });
    }
    setOpeningDest(null);
    router.push(dest === "members" ? `${href}/members` : href);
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
