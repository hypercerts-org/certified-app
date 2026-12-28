import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../next.config";

function parseCsp(header: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of header.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const [name, ...values] = tokens;
    directives.set(name, values);
  }
  return directives;
}

async function getGlobalHeaders(): Promise<Map<string, string>> {
  const rules = (await config.headers?.()) ?? [];
  const rule = rules.find((entry) => entry.source === "/:path*");
  return new Map((rule?.headers ?? []).map((h) => [h.key, h.value]));
}

describe("htmlLimitedBots", () => {
  // Next compiles htmlLimitedBots into a case-insensitive RegExp from its source.
  const bots = new RegExp((config.htmlLimitedBots as RegExp).source, "i");

  it("serves blocking <head> metadata to standard preview/crawler bots and AI retrieval bots", () => {
    for (const ua of [
      "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "Twitterbot/1.0",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
      "Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)",
      "Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)",
    ]) {
      expect(bots.test(ua), ua).toBe(true);
    }
  });

  it("leaves browsers, Googlebot, and AI training crawlers on streamed metadata", () => {
    for (const ua of [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ClaudeBot/1.0; +claudebot@anthropic.com",
      "CCBot/2.0 (https://commoncrawl.org/faq/)",
      // Googlebot runs JS, so streamed metadata reaches it without sacrificing PPR caching.
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ]) {
      expect(bots.test(ua), ua).toBe(false);
    }
  });
});

describe("security headers and CSP", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("disables X-Powered-By and serves strict headers without unsafe-eval in production", async () => {
    expect(config.poweredByHeader).toBe(false);

    vi.stubEnv("NODE_ENV", "production");
    const headers = await getGlobalHeaders();

    expect(headers.get("Strict-Transport-Security")).toBe("max-age=31536000; includeSubDomains");
    expect(headers.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");

    const csp = parseCsp(headers.get("Content-Security-Policy") ?? "");
    expect(csp.get("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp.get("script-src")).not.toContain("'unsafe-eval'");
    expect(csp.get("worker-src")).toEqual(["'self'", "blob:"]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
  });

  it("allows unsafe-eval in script-src during development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const headers = await getGlobalHeaders();
    const csp = parseCsp(headers.get("Content-Security-Policy") ?? "");

    expect(csp.get("script-src")).toEqual(["'self'", "'unsafe-inline'", "'unsafe-eval'"]);
  });
});
