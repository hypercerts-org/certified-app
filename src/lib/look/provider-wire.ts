// Request builders and tool-call payload parsers for the 4 direct-browser AI
// providers (Anthropic, OpenAI, Google Gemini, OpenRouter), including native
// multimodal vision image attachments.

import type { AiProviderId } from "./ai-providers";
import { LOOK_SPEC_TOOL_SCHEMA, LOOK_SYSTEM_PROMPT } from "./look-prompt";
import { isRecord } from "./spec";
import type { VisualSample } from "./visual-sample";

function tryParseJsonFromText(text: string): unknown {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function buildProviderRequest(
  provider: AiProviderId,
  model: string,
  apiKey: string,
  userPrompt: string,
  visualSample?: VisualSample,
): { url: string; headers: Record<string, string>; body: unknown } {
  if (provider === "anthropic") {
    const content = visualSample
      ? [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: visualSample.mediaType,
              data: visualSample.base64,
            },
          },
          { type: "text", text: userPrompt },
        ]
      : userPrompt;
    return {
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: {
        model,
        max_tokens: 4096,
        system: LOOK_SYSTEM_PROMPT,
        tools: [
          {
            name: "emit_look_spec",
            description: "Emit the generated Certified visual style specification.",
            input_schema: LOOK_SPEC_TOOL_SCHEMA,
          },
        ],
        tool_choice: { type: "auto" },
        messages: [{ role: "user", content }],
      },
    };
  }

  if (provider === "gemini") {
    const parts = visualSample
      ? [
          { inlineData: { mimeType: visualSample.mediaType, data: visualSample.base64 } },
          { text: userPrompt },
        ]
      : [{ text: userPrompt }];
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      headers: { "x-goog-api-key": apiKey },
      body: {
        systemInstruction: { parts: [{ text: LOOK_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts }],
        tools: [
          {
            functionDeclarations: [
              {
                name: "emit_look_spec",
                description: "Emit the generated Certified visual style specification.",
                parameters: LOOK_SPEC_TOOL_SCHEMA,
              },
            ],
          },
        ],
        toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      },
    };
  }

  const userContent = visualSample
    ? [
        {
          type: "image_url",
          image_url: {
            url: `data:${visualSample.mediaType};base64,${visualSample.base64}`,
            detail: "low",
          },
        },
        { type: "text", text: userPrompt },
      ]
    : userPrompt;

  return {
    url:
      provider === "openrouter"
        ? "https://openrouter.ai/api/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions",
    headers: {
      authorization: `Bearer ${apiKey}`,
      ...(provider === "openrouter" ? { "x-title": "Certified" } : {}),
    },
    body: {
      model,
      ...(provider === "openai" ? { max_completion_tokens: 4096 } : { max_tokens: 4096 }),
      tools: [
        {
          type: "function",
          function: {
            name: "emit_look_spec",
            description: "Emit the generated Certified visual style specification.",
            parameters: LOOK_SPEC_TOOL_SCHEMA,
          },
        },
      ],
      tool_choice: "auto",
      messages: [
        { role: "system", content: LOOK_SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
    },
  };
}

export function extractToolPayload(provider: AiProviderId, json: unknown): unknown {
  if (!isRecord(json)) return null;

  if (provider === "anthropic") {
    const content = Array.isArray(json.content) ? json.content : [];
    for (const block of content) {
      if (isRecord(block) && block.type === "tool_use" && block.name === "emit_look_spec") {
        return block.input;
      }
    }
    for (const block of content) {
      if (isRecord(block) && typeof block.text === "string") {
        const parsed = tryParseJsonFromText(block.text);
        if (parsed) return parsed;
      }
    }
    return null;
  }

  if (provider === "gemini") {
    const first =
      Array.isArray(json.candidates) && isRecord(json.candidates[0]) ? json.candidates[0] : null;
    const content = first && isRecord(first.content) ? first.content : null;
    const parts = content && Array.isArray(content.parts) ? content.parts : [];
    for (const part of parts) {
      if (
        isRecord(part) &&
        isRecord(part.functionCall) &&
        part.functionCall.name === "emit_look_spec"
      ) {
        if (part.functionCall.args) return part.functionCall.args;
      }
    }
    for (const part of parts) {
      if (isRecord(part) && typeof part.text === "string") {
        const parsed = tryParseJsonFromText(part.text);
        if (parsed) return parsed;
      }
    }
    return null;
  }

  const first = Array.isArray(json.choices) && isRecord(json.choices[0]) ? json.choices[0] : null;
  const message = first && isRecord(first.message) ? first.message : null;
  const toolCalls = message && Array.isArray(message.tool_calls) ? message.tool_calls : [];
  for (const call of toolCalls) {
    if (
      isRecord(call) &&
      isRecord(call.function) &&
      call.function.name === "emit_look_spec" &&
      typeof call.function.arguments === "string"
    ) {
      try {
        return JSON.parse(call.function.arguments);
      } catch {
        return null;
      }
    }
  }
  return message && typeof message.content === "string"
    ? tryParseJsonFromText(message.content)
    : null;
}
