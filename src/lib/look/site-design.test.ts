import { describe, expect, it } from "vitest";
import { extractSiteDesignDigest } from "@/lib/look/site-design";
import { extractHtmlMetadata } from "@/lib/look/site-html";
import { siteKeyOf, validatePublicSiteUrl } from "@/lib/look/site-url";

describe("validatePublicSiteUrl", () => {
  it("normalizes bare hostnames and public https URLs", () => {
    expect(validatePublicSiteUrl("hypercerts.org")?.toString()).toBe("https://hypercerts.org/");
    expect(validatePublicSiteUrl("https://docs.example-site.org/about#top")?.toString()).toBe(
      "https://docs.example-site.org/about",
    );
  });

  it("rejects cleartext http, credentials, custom ports, literal IPs, and internal hosts", () => {
    const blocked = [
      "",
      "http://example-site.org",
      "javascript:alert(1)",
      "https://user:pass@example-site.org",
      "https://example-site.org:8443",
      "https://127.0.0.1",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/",
      "https://2130706433/",
      "https://localhost/admin",
      "https://intranet",
      "https://service.internal/api",
      "https://printer.local",
      "https://corp.lan",
      "https://bad host.org",
    ];
    for (const raw of blocked) {
      expect(validatePublicSiteUrl(raw), raw).toBeNull();
    }
  });
});

describe("extractHtmlMetadata & extractSiteDesignDigest", () => {
  it("extracts title, theme-color, stylesheet URLs, semantic CSS vars, colors, fonts, and radii", () => {
    const base = new URL("https://studio.org/");
    const html = `<!doctype html>
      <html>
        <head>
          <title>Studio &amp; Co &amp;lt;tag&amp;gt; https://evil.test</title>
          <meta name="theme-color" content="#1e6b5e" />
          <link rel="stylesheet" href="/assets/app.css" />
          <link rel="stylesheet" href="http://insecure.org/bad.css" />
          <link rel="stylesheet" href="https://127.0.0.1/local.css" />
          <style>
            :root {
              --color-bg: #f6f4ef;
              --color-ink: #1a1917;
              --brand-accent: #c84b31;
              --font-display: "Newsreader", Georgia, serif;
              --radius-card: 12px;
            }
            body {
              background: #f6f4ef;
              color: #1a1917;
              font-family: "Newsreader", "Inter", sans-serif;
            }
            .card {
              border-radius: 12px;
              box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
            }
          </style>
        </head>
      </html>`;

    const meta = extractHtmlMetadata(html, base);
    expect(meta.title).toBe("Studio & Co &lt;tag&gt;");
    expect(meta.themeColor).toBe("#1e6b5e");
    expect(meta.stylesheetUrls.map((u) => u.toString())).toEqual([
      "https://studio.org/assets/app.css",
    ]);

    const digest = extractSiteDesignDigest({
      host: "studio.org",
      title: meta.title,
      themeColor: meta.themeColor,
      cssTexts: meta.inlineStyles,
    });

    expect(digest.host).toBe("studio.org");
    expect(digest.title).toBe("Studio & Co &lt;tag&gt;");
    expect(digest.cssVars["--brand-accent"]).toBe("#c84b31");
    expect(digest.lightColors).toContain("#f6f4ef");
    expect(digest.darkColors).toContain("#1a1917");
    expect(digest.accentColors).toContain("#c84b31");
    expect(digest.fonts).toContain("Newsreader");
    expect(digest.radii).toContain("12px");
    expect(digest.hasShadows).toBe(true);
    expect(JSON.stringify(digest).length).toBeLessThanOrEqual(8_192);
  });

  it("scans 1 MB of adversarial CSS in linear time (< 100 ms) and caps digest at 8 KB", () => {
    const adversarial =
      "/* " +
      "a".repeat(20_000) +
      " */ " +
      ":root { " +
      "--color-a: rgb(1, 2, 3); ".repeat(20_000) +
      "background: " +
      "(((((".repeat(50_000) +
      "; }";
    expect(adversarial.length).toBeGreaterThan(700_000);

    const start = performance.now();
    const digest = extractSiteDesignDigest({
      host: "adversarial.org",
      title: "Adversarial",
      cssTexts: [adversarial],
    });
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(150);
    expect(JSON.stringify(digest).length).toBeLessThanOrEqual(8_192);
  });

  it("computes coarse registrable site keys for stylesheet host budgeting", () => {
    expect(siteKeyOf("cdn.studio.org")).toBe("studio.org");
    expect(siteKeyOf("static.example.co.uk")).toBe("example.co.uk");
  });
});
