"use client";

// Settings: changing the account's username, or using your own domain.

import {
  Banner,
  Button,
  CopyableId,
  Field,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Text,
} from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { updateOwnHandle } from "@/actions/settings/account";
import type { SimpleResult } from "@/actions/settings/types";
import { queryKeys } from "@/lib/query-keys";
import { isHandle, isPdsHandleLabel, PDS_HANDLE_MAX, PDS_HANDLE_MIN } from "@/lib/records/validate";
import { SettingsAction, SettingsFormActions, SettingsRow } from "./settings-frame";

function isSubdomainOfPds(handle: string | null, pdsDomain: string): boolean {
  if (!handle) return false;
  return (
    handle.endsWith(`.${pdsDomain}`) ||
    handle.endsWith(".certified.app") ||
    handle.endsWith(".certs.social")
  );
}

function suffixOf(handle: string | null, pdsDomain: string): string {
  if (handle?.includes(".") && isSubdomainOfPds(handle, pdsDomain)) {
    return handle.slice(handle.indexOf(".") + 1);
  }
  return pdsDomain;
}

/** Account handle row: inline subdomain edit and inline custom-domain DNS panel. */
export function HandleRow({
  did,
  initialHandle,
  pdsDomain,
  description = "The @username people use to find and mention you.",
  onSave,
}: {
  did: string;
  initialHandle: string | null;
  pdsDomain: string;
  description?: string;
  onSave?: (handle: string) => Promise<SimpleResult>;
}) {
  const queryClient = useQueryClient();
  const [handle, setHandle] = useState(initialHandle);
  const [mode, setMode] = useState<"view" | "subdomain" | "domain">("view");
  const [prefix, setPrefix] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [domainStep, setDomainStep] = useState<"enter" | "dns" | "done">("enter");
  const [domainInput, setDomainInput] = useState("");
  const [domainError, setDomainError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const suffix = suffixOf(handle, pdsDomain);
  const saveHandle = onSave ?? updateOwnHandle;

  const openEdit = () => {
    const currentPrefix =
      handle && isSubdomainOfPds(handle, pdsDomain) ? handle.slice(0, handle.indexOf(".")) : "";
    setPrefix(currentPrefix);
    setError(null);
    setMode("subdomain");
  };

  const openDomain = () => {
    setDomainStep("enter");
    setDomainInput("");
    setDomainError(null);
    setMode("domain");
  };

  const closeDomain = () => {
    if (verifying) return;
    setMode("view");
    setDomainStep("enter");
    setDomainInput("");
    setDomainError(null);
  };

  const submitSubdomain = async () => {
    const clean = prefix.trim().toLowerCase();
    if (!isPdsHandleLabel(clean)) {
      setError(
        `Use ${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (cannot start or end with a hyphen).`,
      );
      return;
    }
    const next = `${clean}.${suffix}`;
    setSaving(true);
    setError(null);
    try {
      const res = await saveHandle(next);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setHandle(next);
      setMode("view");
      toast(`Username updated to @${next}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    } catch {
      setError("Couldn't confirm whether your username was updated. Reload to check.");
    } finally {
      setSaving(false);
    }
  };

  const normalizedDomain = domainInput.trim().toLowerCase().replace(/^@/, "");
  const dnsHost = `_atproto.${normalizedDomain}`;
  const dnsValue = `did=${did}`;

  const advanceToDns = () => {
    if (!isHandle(normalizedDomain)) {
      setDomainError("Enter a valid domain name (for example, example.org).");
      return;
    }
    setDomainError(null);
    setDomainStep("dns");
  };

  const verifyCustomDomain = async () => {
    setVerifying(true);
    setDomainError(null);
    try {
      const res = await saveHandle(normalizedDomain);
      if (!res.ok) {
        setDomainError(res.message);
        return;
      }
      setHandle(normalizedDomain);
      setDomainStep("done");
      toast(`Username updated to @${normalizedDomain}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
    } catch {
      setDomainError("Couldn't confirm whether your username was updated. Reload to check.");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <SettingsRow
      label="Username"
      description={description}
      actions={
        mode !== "view" ? null : (
          <>
            <SettingsAction tone="muted" onClick={openDomain}>
              Custom domain
            </SettingsAction>
            <SettingsAction onClick={openEdit}>Edit</SettingsAction>
          </>
        )
      }
    >
      {mode === "subdomain" ? (
        <form
          method="post"
          className="settings-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submitSubdomain();
          }}
        >
          <Field label="New username" error={error ?? undefined}>
            {(field) => (
              <InputGroup>
                <InputGroupInput
                  {...field}
                  value={prefix}
                  onChange={(e) => setPrefix(e.currentTarget.value)}
                  placeholder="your-name"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={PDS_HANDLE_MAX}
                  disabled={saving}
                />
                <InputGroupAddon>.{suffix}</InputGroupAddon>
              </InputGroup>
            )}
          </Field>
          <SettingsFormActions
            saving={saving}
            onCancel={() => {
              setMode("view");
              setError(null);
            }}
          />
        </form>
      ) : (
        <>
          {handle ? (
            <CopyableId value={handle} displayValue={`@${handle}`} label="Username" wrap />
          ) : (
            <Text size="body-sm" tone="muted">
              No username set
            </Text>
          )}

          {mode === "domain" && (
            <div className="settings-inline-panel">
              <div className="settings-inline-panel-head">
                <div className="settings-inline-panel-copy">
                  <Text as="p" size="body" tone="ink" className="settings-inline-panel-title">
                    Use your own domain
                  </Text>
                  <Text as="p" size="body-sm" tone="muted">
                    {domainStep === "enter"
                      ? "Use a web domain you control (such as example.org or team.example.org) as your username."
                      : domainStep === "dns"
                        ? "Add this TXT record in your domain's DNS settings, then verify."
                        : "Your custom domain is active."}
                  </Text>
                </div>
              </div>

              {domainStep === "enter" && (
                <form
                  method="post"
                  className="stack"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    advanceToDns();
                  }}
                >
                  <Field label="Domain name" error={domainError ?? undefined}>
                    {(field) => (
                      <Input
                        {...field}
                        value={domainInput}
                        onChange={(e) => setDomainInput(e.currentTarget.value)}
                        placeholder="example.org"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        required
                      />
                    )}
                  </Field>
                  <div className="settings-form-actions">
                    <Button type="submit" variant="primary" size="sm">
                      Next
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={closeDomain}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}

              {domainStep === "dns" && (
                <div className="stack">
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
                        <CopyableId value={dnsHost} label="DNS host" wrap />
                      </dd>
                    </div>
                    <div className="fact">
                      <dt>Value</dt>
                      <dd>
                        <CopyableId value={dnsValue} label="DNS value" wrap />
                      </dd>
                    </div>
                  </dl>
                  <Text size="body-sm" tone="muted">
                    DNS changes can take a few minutes to propagate. If verification fails, wait a
                    moment and try again.
                  </Text>
                  {domainError && (
                    <Banner tone="danger" role="alert">
                      {domainError}
                    </Banner>
                  )}
                  <div className="settings-form-actions">
                    <Button
                      variant="primary"
                      size="sm"
                      loading={verifying}
                      onClick={() => void verifyCustomDomain()}
                    >
                      Verify DNS record
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={verifying}
                      onClick={() => {
                        setDomainError(null);
                        setDomainStep("enter");
                      }}
                    >
                      Back
                    </Button>
                    <Button variant="ghost" size="sm" disabled={verifying} onClick={closeDomain}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              {domainStep === "done" && (
                <div className="stack">
                  <Banner tone="success">
                    Your username is now <strong>@{normalizedDomain}</strong>.
                  </Banner>
                  <div className="settings-form-actions">
                    <Button variant="primary" size="sm" onClick={closeDomain}>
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
