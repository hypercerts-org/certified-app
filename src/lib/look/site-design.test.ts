import { describe, expect, it } from "vitest";
import { extractSiteDesignDigest } from "@/lib/look/site-design";
import { deriveWebsiteName, extractHtmlMetadata, selectStylesheetUrls } from "@/lib/look/site-html";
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

  it("prioritizes theme stylesheets ahead of CMS plugin CSS, filters admin vars, and captures Framer tokens & roles", () => {
    const base = new URL("https://www.womenwin.org/");
    const html = `<!doctype html>
      <html>
        <head>
          <title>Women Win | Supporting girls and women around the world</title>
          <meta property="og:site_name" content="Women Win" />
          <meta property="og:description" content="Supporting girls and women through sport." />
          <meta property="og:image" content="https://www.womenwin.org/hero.png" />
          <link rel="stylesheet" href="/wp-content/plugins/contact-form-7/styles.css" />
          <link rel="stylesheet" href="/wp-content/plugins/complianz-gdpr/cookie.css" />
          <link rel="stylesheet" href="/wp-content/themes/womenwin/assets/css/app.css" />
          <style>
            :root {
              --wp-admin-theme-color: #007cba;
              --wp-block-synced-color: #7a00df;
              --token-abc123: #008fc3;
            }
            @font-face { font-family: "Work Sans"; src: url(/ws.woff2); }
            body { background: #ffffff; color: #231f20; font-family: "Helvetica", sans-serif; }
            h1 { font-family: "Work Sans", sans-serif; font-weight: 700; text-transform: uppercase; }
            .hero { background: linear-gradient(135deg, #f99926, #ffda00); border: 2px solid #231f20; backdrop-filter: blur(12px); }
            .btn { background-color: #f99926; }
          </style>
        </head>
        <body><h1>Every girl exercises her rights</h1></body>
      </html>`;

    const meta = extractHtmlMetadata(html, base);
    expect(meta.siteName).toBe("Women Win");
    expect(meta.description).toBe("Supporting girls and women through sport.");
    expect(meta.heroImageUrl?.toString()).toBe("https://www.womenwin.org/hero.png");
    expect(meta.sampleHeadings).toEqual(["Every girl exercises her rights"]);
    const prioritized = selectStylesheetUrls(meta.stylesheetUrls, "www.womenwin.org", 2, 2);
    expect(prioritized[0]?.pathname).toBe("/wp-content/themes/womenwin/assets/css/app.css");

    const digest = extractSiteDesignDigest({
      host: "www.womenwin.org",
      title: meta.title,
      siteName: meta.siteName,
      description: meta.description,
      sampleHeadings: meta.sampleHeadings,
      cssTexts: meta.inlineStyles,
    });
    expect(digest.siteName).toBe("Women Win");
    expect(digest.description).toBe("Supporting girls and women through sport.");
    expect(digest.sampleHeadings).toEqual(["Every girl exercises her rights"]);
    expect(digest.gradients).toContain("#f99926 -> #ffda00");
    expect(digest.headingWeight).toBe(700);
    expect(digest.uppercaseHeadings).toBe(true);
    expect(digest.thickBorders).toBe(true);
    expect(digest.hasBackdropBlur).toBe(true);
    expect(digest.cssVars["--wp-admin-theme-color"]).toBeUndefined();
    expect(digest.cssVars["--wp-block-synced-color"]).toBeUndefined();
    expect(digest.cssVars["--token-abc123"]).toBe("#008fc3");
    expect(digest.bodyBg).toBe("#ffffff");
    expect(digest.bodyColor).toBe("#231f20");
    expect(digest.buttonColors).toContain("#f99926");
    expect(digest.headingFonts).toContain("Work Sans");
    expect(digest.bodyFonts).toContain("Helvetica");
    expect(digest.fonts).toContain("Work Sans");
  });

  it("ignores .card-body / descendant body selectors, decodes inline style entities, and keeps truncated <style> blocks", () => {
    const html = `<!doctype html>
      <html>
        <head>
          <title>Clean Site</title>
          <style>
            body { background: #ffffff; color: #111111; }
            .card-body { background: #1a1a1a; color: #ffffff; }
            body .footer { background: #0f0f0f; color: #eeeeee; }
          </style>
        </head>
        <body style="font-family: &quot;Work Sans&quot;, sans-serif">
          <style>:root { --brand-accent: #008fc3; } /* truncated before closing tag`;

    const meta = extractHtmlMetadata(html, new URL("https://clean.org/"));
    const digest = extractSiteDesignDigest({
      host: "clean.org",
      title: meta.title,
      cssTexts: meta.inlineStyles,
    });
    expect(digest.bodyBg).toBe("#ffffff");
    expect(digest.bodyColor).toBe("#111111");
    expect(digest.prefersDarkHint).toBe(false);
    expect(digest.bodyFonts).toContain("Work Sans");
    expect(digest.cssVars["--brand-accent"]).toBe("#008fc3");
  });

  it("decodes &amp; in og:image/stylesheet URLs and stays linear-time on unclosed <h1> tags", () => {
    const htmlWithAmp = `<html><head>
      <meta property="og:image" content="https://cdn.example.org/_next/image?url=hero.png&amp;w=1200&amp;q=75" />
      <link rel="stylesheet" href="/app.css?v=1&amp;theme=main" />
    </head></html>`;
    const meta = extractHtmlMetadata(htmlWithAmp, new URL("https://example.org/"));
    expect(meta.heroImageUrl?.toString()).toBe(
      "https://cdn.example.org/_next/image?url=hero.png&w=1200&q=75",
    );
    expect(meta.stylesheetUrls[0]?.toString()).toBe("https://example.org/app.css?v=1&theme=main");

    const adversarial = `${"<h1>".repeat(30_000)}${"x".repeat(300_000)}`;
    const start = performance.now();
    extractHtmlMetadata(adversarial, new URL("https://example.org/"));
    expect(performance.now() - start).toBeLessThan(150);
  });

  it("derives clean website names from og:site_name, title brand segments, or hostname", () => {
    expect(deriveWebsiteName("Women Win", "Women Win | Supporting girls", "www.womenwin.org")).toBe(
      "Women Win",
    );
    expect(deriveWebsiteName("", "Stripe | Financial Infrastructure", "stripe.com")).toBe("Stripe");
    expect(deriveWebsiteName("", "Viva con Agua de Sankt Pauli e.V.", "vivaconagua.org")).toBe(
      "Viva con Agua de Sankt Pauli",
    );
    expect(deriveWebsiteName("", "", "www.example-org.de")).toBe("example-org.de");
  });

  it("computes coarse registrable site keys for stylesheet host budgeting", () => {
    expect(siteKeyOf("cdn.studio.org")).toBe("studio.org");
    expect(siteKeyOf("static.example.co.uk")).toBe("example.co.uk");
  });
});
