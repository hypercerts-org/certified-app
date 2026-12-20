"use client";

import { Banner, Button, Field, Input, Select, Text } from "@hypercerts-org/ui-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, Sparkles } from "@/components/icons";
import {
  AI_PROVIDERS,
  type AiProviderId,
  CUSTOM_MODEL_SENTINEL,
  detectProviderFromKey,
  getProviderConfig,
  isAiProviderId,
  isValidModelId,
  looksLikeApiKey,
} from "@/lib/look/ai-providers";
import {
  clearSessionAiConfig,
  saveCustomLook,
  useCustomLooks,
  useLatestAbort,
  useSessionAiConfig,
} from "@/lib/look/custom-looks";
import { fetchSiteDesignDigest, generateLookFromDigest } from "@/lib/look/generate-look";
import { applyLook } from "@/lib/look/looks";
import { validatePublicSiteUrl } from "@/lib/look/site-url";
import { MAX_CUSTOM_LOOKS } from "@/lib/look/spec";

type Stage = "idle" | "fetching" | "generating";

/**
 * Website-to-style generator using a bring-your-own AI API key across multiple
 * providers and models. Certified's server only fetches a compact CSS/HTML
 * design digest; the user's API key goes directly from their browser to their
 * chosen provider and is never sent to Certified.
 */
export function CustomLookMaker() {
  const customLooks = useCustomLooks();
  const [aiConfig, setAiConfig] = useSessionAiConfig();
  const [siteUrl, setSiteUrl] = useState("");
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const nextController = useLatestAbort();

  const providerConfig = getProviderConfig(aiConfig.provider);
  const isCustomModel = aiConfig.model === CUSTOM_MODEL_SENTINEL;
  const effectiveModel = isCustomModel ? aiConfig.customModel.trim() : aiConfig.model;
  const atLimit = customLooks.length >= MAX_CUSTOM_LOOKS;
  const busy = stage !== "idle";

  const handleProviderChange = (nextRaw: string) => {
    if (!isAiProviderId(nextRaw)) return;
    const nextConfig = getProviderConfig(nextRaw);
    setAiConfig({
      ...aiConfig,
      provider: nextRaw,
      model: nextConfig.models[0].id,
      customModel: "",
    });
    setError(null);
  };

  const handleApiKeyChange = (value: string) => {
    const detected: AiProviderId | null = detectProviderFromKey(value);
    if (detected && detected !== aiConfig.provider && !isCustomModel) {
      const detectedConfig = getProviderConfig(detected);
      setAiConfig({
        ...aiConfig,
        provider: detected,
        model: detectedConfig.models[0].id,
        apiKey: value,
      });
    } else {
      setAiConfig({ ...aiConfig, apiKey: value });
    }
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);

    if (atLimit) {
      setError(
        `You already have ${MAX_CUSTOM_LOOKS} custom styles. Delete one below to add another.`,
      );
      return;
    }

    const trimmedUrl = siteUrl.trim();
    if (looksLikeApiKey(trimmedUrl)) {
      setError("That looks like an API key — enter a website address here and put your key below.");
      return;
    }
    const validUrl = validatePublicSiteUrl(trimmedUrl);
    if (!validUrl) {
      setError("Enter a public website address (for example, https://example.org).");
      return;
    }
    if (!aiConfig.apiKey.trim()) {
      setError(`Enter your ${providerConfig.label} API key to generate a style.`);
      return;
    }
    if (!isValidModelId(aiConfig.provider, effectiveModel)) {
      setError("Enter a valid model ID (letters, numbers, ., _, -, or /).");
      return;
    }

    const controller = nextController();

    setStage("fetching");
    const siteResult = await fetchSiteDesignDigest(validUrl.toString(), controller.signal);
    if (controller.signal.aborted) return;
    if (!siteResult.ok) {
      if (!siteResult.aborted) setError(siteResult.message);
      setStage("idle");
      return;
    }

    setStage("generating");
    try {
      const generated = await generateLookFromDigest(
        siteResult.digest,
        {
          provider: aiConfig.provider,
          model: effectiveModel,
          apiKey: aiConfig.apiKey,
          signal: controller.signal,
        },
        siteResult.visualSample,
      );
      if (controller.signal.aborted) return;
      if (!generated.ok) {
        if (!generated.aborted) setError(generated.message);
        return;
      }

      const saved = saveCustomLook(generated.spec);
      if (!saved.ok) {
        setError(
          saved.reason === "limit"
            ? `You already have ${MAX_CUSTOM_LOOKS} custom styles. Delete one below first.`
            : "Couldn't save this style in your browser storage.",
        );
        return;
      }

      applyLook(saved.look.id);
      setSiteUrl("");
      toast(`Created "${saved.look.spec.name}" style`);
    } finally {
      if (!controller.signal.aborted) setStage("idle");
    }
  };

  return (
    <form className="look-maker" onSubmit={handleSubmit}>
      <Field
        label="Website URL"
        description="Any public HTTPS website whose colors and feel you like."
      >
        {(field) => (
          <Input
            {...field}
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            disabled={busy || atLimit}
            value={siteUrl}
            placeholder="https://example.org"
            onChange={(e) => {
              setSiteUrl(e.currentTarget.value);
              if (error) setError(null);
            }}
          />
        )}
      </Field>

      <div className="look-maker-row">
        <Field label="AI provider">
          {(field) => (
            <Select
              {...field}
              value={aiConfig.provider}
              disabled={busy}
              onChange={(e) => handleProviderChange(e.currentTarget.value)}
            >
              {AI_PROVIDERS.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.label}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="Model">
          {(field) => (
            <Select
              {...field}
              value={aiConfig.model}
              disabled={busy}
              onChange={(e) => {
                setAiConfig({ ...aiConfig, model: e.currentTarget.value });
                setError(null);
              }}
            >
              {providerConfig.models.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
              <option value={CUSTOM_MODEL_SENTINEL}>Custom model…</option>
            </Select>
          )}
        </Field>
      </div>

      {isCustomModel && (
        <Field
          label="Custom model ID"
          description={`Exact model identifier accepted by ${providerConfig.label}.`}
        >
          {(field) => (
            <Input
              {...field}
              type="text"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              value={aiConfig.customModel}
              placeholder={providerConfig.models[0].id}
              onChange={(e) => {
                setAiConfig({ ...aiConfig, customModel: e.currentTarget.value });
                setError(null);
              }}
            />
          )}
        </Field>
      )}

      <Field
        label={`${providerConfig.label} API key`}
        description={
          <>
            Create a key in{" "}
            <a
              href={providerConfig.keyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="settings-action look-maker-link"
            >
              {providerConfig.keyUrlLabel}
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            . Kept in memory only for this tab — never saved to browser storage or sent to
            Certified. Use a spend-capped key.
          </>
        }
      >
        {(field) => (
          <div className="look-maker-key-row">
            <Input
              {...field}
              type="password"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              value={aiConfig.apiKey}
              placeholder={providerConfig.keyPlaceholder}
              onChange={(e) => handleApiKeyChange(e.currentTarget.value)}
            />
            {aiConfig.apiKey.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => clearSessionAiConfig()}
              >
                Clear
              </Button>
            )}
          </div>
        )}
      </Field>

      {error && (
        <Banner tone="danger" role="alert">
          {error}
        </Banner>
      )}

      <div className="look-maker-actions">
        <Button type="submit" disabled={busy || atLimit}>
          <Sparkles size={15} aria-hidden="true" />
          {stage === "fetching"
            ? "Reading website styles…"
            : stage === "generating"
              ? "Designing style…"
              : "Generate style"}
        </Button>
        {customLooks.length > 0 && (
          <Text size="body-sm" tone="muted">
            {customLooks.length} of {MAX_CUSTOM_LOOKS} custom styles saved
          </Text>
        )}
      </div>
    </form>
  );
}
