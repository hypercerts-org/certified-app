"use client";

// Settings: changing the account's username, or using your own domain.

import { Banner, Button, CopyableId, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { updateOwnHandle } from "@/actions/settings/account";
import type { SimpleResult } from "@/actions/settings/types";
import { checking, useActionForm, useAppForm } from "@/components/forms/use-action-form";
import { queryKeys } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";
import {
  isHandle,
  isPdsHandleLabel,
  normalizeHandle,
  PDS_HANDLE_MAX,
  PDS_HANDLE_MIN,
} from "@/lib/records/validate";
import { SettingsAction, SettingsRow } from "./settings-frame";

function isSubdomainOfPds(handle: string | null, pdsDomain: string): boolean {
  if (!handle) return false;
  return (
    handle.endsWith(`.${pdsDomain}`) ||
    handle.endsWith(".certified.app") ||
    handle.endsWith(".certs.social")
  );
}

function getHandleSuffix(handle: string | null, pdsDomain: string): string {
  if (handle?.includes(".") && isSubdomainOfPds(handle, pdsDomain)) {
    return handle.slice(handle.indexOf(".") + 1);
  }
  return pdsDomain;
}

type SaveHandle = (handle: string) => Promise<SimpleResult>;
type StepProps = { save: SaveHandle; onSaved: (handle: string) => void; onCancel: () => void };

const LOST = "Couldn't confirm whether your username was updated. Reload to check.";

/** Account handle row: inline subdomain edit and inline custom-domain DNS panel. */
export function HandleRow({
  did,
  initialHandle,
  pdsDomain,
  description = "The @username people use to find and mention you.",
  onSave = updateOwnHandle,
}: {
  did: Did;
  initialHandle: string | null;
  pdsDomain: string;
  description?: string;
  onSave?: SaveHandle;
}) {
  const queryClient = useQueryClient();
  const [handle, setHandle] = useState(initialHandle);
  const [step, setStep] = useState<"view" | "subdomain" | "domain" | "dns" | "done">("view");
  const [domain, setDomain] = useState("");

  const cancel = () => setStep("view");
  const saved = (next: string) => {
    setHandle(next);
    toast(`Username updated to @${next}`);
    void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
  };

  return (
    <SettingsRow
      label="Username"
      description={description}
      actions={
        step !== "view" ? null : (
          <>
            <SettingsAction
              tone="muted"
              onClick={() => {
                setDomain("");
                setStep("domain");
              }}
            >
              Custom domain
            </SettingsAction>
            <SettingsAction onClick={() => setStep("subdomain")}>Edit</SettingsAction>
          </>
        )
      }
    >
      {step === "subdomain" ? (
        <SubdomainForm
          prefix={handle && isSubdomainOfPds(handle, pdsDomain) ? handle.split(".")[0] : ""}
          suffix={getHandleSuffix(handle, pdsDomain)}
          save={onSave}
          onSaved={(next) => {
            saved(next);
            setStep("view");
          }}
          onCancel={cancel}
        />
      ) : (
        <>
          {handle ? (
            <CopyableId value={handle} displayValue={`@${handle}`} label="Username" wrap />
          ) : (
            <Text size="body-sm" tone="muted">
              No username set
            </Text>
          )}

          {step !== "view" && (
            <div className="settings-inline-panel">
              <div className="settings-inline-panel-copy">
                <Text as="p" size="body" tone="ink" className="settings-inline-panel-title">
                  Use your own domain
                </Text>
                <Text as="p" size="body-sm" tone="muted">
                  {step === "domain"
                    ? "Use a web domain you control (such as example.org or team.example.org) as your username."
                    : step === "dns"
                      ? "Add this TXT record in your domain's DNS settings, then verify."
                      : "Your custom domain is active."}
                </Text>
              </div>

              {step === "domain" && (
                <DomainForm
                  domain={domain}
                  onNext={(next) => {
                    setDomain(next);
                    setStep("dns");
                  }}
                  onCancel={cancel}
                />
              )}

              {step === "dns" && (
                <DnsForm
                  did={did}
                  domain={domain}
                  save={onSave}
                  onSaved={(next) => {
                    saved(next);
                    setStep("done");
                  }}
                  onBack={() => setStep("domain")}
                  onCancel={cancel}
                />
              )}

              {step === "done" && (
                <div className="stack">
                  <Banner tone="success">
                    Your username is now <strong>@{domain}</strong>.
                  </Banner>
                  <div className="settings-form-actions">
                    <Button variant="primary" size="sm" onClick={cancel}>
                      Done
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </SettingsRow>
  );
}

/** A username under our own domain: its first part. */
function SubdomainForm({
  prefix,
  suffix,
  save,
  onSaved,
  onCancel,
}: StepProps & { prefix: string; suffix: string }) {
  const toHandle = (typed: string) => `${typed.trim().toLowerCase()}.${suffix}`;
  const form = useActionForm({
    defaultValues: { prefix },
    action: ({ prefix }) => save(toHandle(prefix)),
    onDone: (_, { prefix }) => onSaved(toHandle(prefix)),
    lost: LOST,
  });
  return (
    <form.AppForm>
      <form.Form className="settings-form">
        <form.AppField
          name="prefix"
          validators={{
            onDynamic: ({ value }) =>
              isPdsHandleLabel(value.trim().toLowerCase())
                ? undefined
                : `Use ${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (cannot start or end with a hyphen).`,
          }}
        >
          {(field) => (
            <field.TextField
              label="New username"
              placeholder="your-name"
              maxLength={PDS_HANDLE_MAX}
              suffix={`.${suffix}`}
            />
          )}
        </form.AppField>
        <form.SaveActions onCancel={onCancel} />
      </form.Form>
    </form.AppForm>
  );
}

/** First step to a domain of one's own: which. */
function DomainForm({
  domain,
  onNext,
  onCancel,
}: {
  domain: string;
  onNext: (domain: string) => void;
  onCancel: () => void;
}) {
  const form = useAppForm({
    ...checking,
    defaultValues: { domain },
    onSubmit: ({ value }) => onNext(normalizeHandle(value.domain)),
  });
  return (
    <form.AppForm>
      <form.Form className="stack">
        <form.AppField
          name="domain"
          validators={{
            onDynamic: ({ value }) =>
              isHandle(normalizeHandle(value))
                ? undefined
                : "Enter a valid domain name (for example, example.org).",
          }}
        >
          {(field) => <field.TextField label="Domain name" placeholder="example.org" required />}
        </form.AppField>
        <form.SaveActions label="Next" onCancel={onCancel} />
      </form.Form>
    </form.AppForm>
  );
}

/** Second step: the DNS record that proves the domain is theirs, which the server looks up. */
function DnsForm({
  did,
  domain,
  save,
  onSaved,
  onBack,
  onCancel,
}: StepProps & { did: Did; domain: string; onBack: () => void }) {
  const form = useActionForm({
    defaultValues: {},
    action: () => save(domain),
    onDone: () => onSaved(domain),
    lost: LOST,
  });
  return (
    <form.AppForm>
      <form.Form className="stack">
        <dl className="facts">
          <div className="fact">
            <dt>Type</dt>
            <dd>
              <Text as="span" size="body-sm" tone="ink">
                TXT
              </Text>
            </dd>
          </div>
          <div className="fact">
            <dt>Host</dt>
            <dd>
              <CopyableId value={`_atproto.${domain}`} label="DNS host" wrap />
            </dd>
          </div>
          <div className="fact">
            <dt>Value</dt>
            <dd>
              <CopyableId value={`did=${did}`} label="DNS value" wrap />
            </dd>
          </div>
        </dl>
        <Text size="body-sm" tone="muted">
          DNS changes can take a few minutes to propagate. If verification fails, wait a moment and
          try again.
        </Text>
        <form.SaveActions label="Verify DNS record" onCancel={onCancel}>
          <Button variant="secondary" size="sm" onClick={onBack}>
            Back
          </Button>
        </form.SaveActions>
      </form.Form>
    </form.AppForm>
  );
}
