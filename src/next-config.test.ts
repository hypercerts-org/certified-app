import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../next.config";

describe("htmlLimitedBots", () => {
  // Next turns the RegExp into its source and matches it without case.
  const bots = new RegExp(String((config.htmlLimitedBots as RegExp).source), "i");

  it("gives Next's own bots and the AI retrieval bots their metadata in <head>", () => {
    expect(bots.source.startsWith(`${HTML_LIMITED_BOT_UA_RE.source}|`)).toBe(true);
    for (const ua of [
      "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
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

  it("leaves browsers and training crawlers on streamed metadata", () => {
    for (const ua of [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
      "CCBot/2.0 (https://commoncrawl.org/faq/)",
      // Googlebot isn't on Next's list: it runs scripts, so streamed metadata reaches it.
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ]) {
      expect(bots.test(ua), ua).toBe(false);
    }
  });
});

describe("security headers and CSP (#341)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("disables X-Powered-By and omits unsafe-eval in production while allowing it in dev", async () => {
    expect(config.poweredByHeader).toBe(false);

    vi.stubEnv("NODE_ENV", "production");
    const prodRules = (await config.headers?.()) ?? [];
    const prodHeaders = new Map(
      (prodRules.find((rule) => rule.source === "/:path*")?.headers ?? []).map((h) => [
        h.key,
        h.value,
      ]),
    );
    const prodCsp = prodHeaders.get("Content-Security-Policy") ?? "";
    expect(prodCsp.split("; ")).toContain("script-src 'self' 'unsafe-inline'");
    expect(prodCsp).not.toContain("'unsafe-eval'");
    expect(prodCsp).toContain("worker-src 'self' blob:");
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain("base-uri 'self'");
    expect(prodHeaders.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    expect(prodHeaders.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
    expect(prodHeaders.get("X-Frame-Options")).toBe("DENY");

    vi.stubEnv("NODE_ENV", "development");
    const devRules = (await config.headers?.()) ?? [];
    const devHeaders = new Map(
      (devRules.find((rule) => rule.source === "/:path*")?.headers ?? []).map((h) => [
        h.key,
        h.value,
      ]),
    );
    expect(devHeaders.get("Content-Security-Policy") ?? "").toContain(
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    );
  });
});
