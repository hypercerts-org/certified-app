import type { NextConfig } from "next";
import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";

/**
 * AI search and answer engines that fetch a page when someone asks about it.
 * Like the crawlers in Next's own list, they read the title and meta tags
 * from the first HTML and don't wait for streamed metadata. Training
 * crawlers (GPTBot, ClaudeBot, CCBot) stay off the list: every bot on it
 * skips the cached page and gets a full server render.
 */
const AI_RETRIEVAL_BOTS = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
  // Keep Satori and Resvg WASM external so standalone/Docker builds preserve
  // `@resvg/resvg-wasm/index_bg.wasm` on disk for `readFile()`.
  serverExternalPackages: ["satori", "@resvg/resvg-wasm"],
  outputFileTracingIncludes: {
    "/**/opengraph-image*": ["./node_modules/@resvg/resvg-wasm/index_bg.wasm"],
  },
  // Generates the Tailwind classes that src/app/globals.css asks for.
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"] } } },
  cacheComponents: true,
  // Bots that get the page's metadata in <head>, not streamed after it:
  // Next's default list and the AI retrieval bots above.
  htmlLimitedBots: new RegExp(
    [HTML_LIMITED_BOT_UA_RE.source, ...AI_RETRIEVAL_BOTS].join("|"),
    HTML_LIMITED_BOT_UA_RE.flags,
  ),
  partialPrefetching: true,
  // Public, indexed data (src/server/hypercerts/queries/): revalidated on the
  // server every minute, dropped after an hour. The browser reuses it for five
  // minutes (stale): five minutes or more puts it in the shell every link
  // prefetches, so pages open complete. Your own saves clear the browser's
  // copy at once (updateTag); others' changes show within five minutes on
  // in-app navigation, at once on a reload.
  cacheLife: {
    public: { stale: 300, revalidate: 60, expire: 3600 },
    // An answer that may change any moment, such as a record the index doesn't
    // have yet: kept seconds, so one just published shows as soon as it's there.
    brief: { stale: 0, revalidate: 2, expire: 5 },
  },
  // Images are sent to the Server Actions that publish them: an activity's
  // up to 5 MB, a project's banner up to 10 MB (the lexicon's limits). The
  // default limit is 1 MB.
  experimental: {
    serverActions: { bodySizeLimit: "11mb" },
  },
  // next/image resizes project banners from the image CDN (README, spike
  // finding 5), and nothing else from outside: /_next/image fetches only
  // these, never from an account's own server or any other host.
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "cdn.bsky.app", pathname: "/img/banner/plain/**", search: "" },
    ],
  },
  // Hosts allowed to load the dev server besides localhost. 127.0.0.1 always:
  // local sign-in only works there (atproto's loopback client), and Next
  // blocks its dev connection from any other host, which leaves pages without
  // JavaScript (nothing opens, nothing switches). More, for example over
  // Tailscale: ALLOWED_DEV_ORIGINS=myhost.tailnet.ts.net,100.64.0.1 pnpm dev
  allowedDevOrigins: ["127.0.0.1", ...(process.env.ALLOWED_DEV_ORIGINS?.split(",") ?? [])],
  // Permanent route redirects (kept out of page components so static shells stay clean).
  async redirects() {
    return [
      { source: "/settings/organizations", destination: "/workspace", permanent: true },
      { source: "/settings/security", destination: "/settings", permanent: true },
      { source: "/settings/account", destination: "/settings", permanent: true },
      { source: "/settings/app-passwords", destination: "/settings", permanent: true },
      { source: "/settings/social-graph", destination: "/settings#social-graph", permanent: true },
      { source: "/settings/bluesky-sync", destination: "/settings#social-graph", permanent: true },
      {
        source: "/:actor/settings/members",
        destination: "/:actor/workspace/members",
        permanent: true,
      },
      {
        source: "/:actor/settings/activity",
        destination: "/:actor/workspace/members/activity",
        permanent: true,
      },
      { source: "/:actor/settings/ownership", destination: "/:actor/settings", permanent: true },
      { source: "/:actor/settings/status", destination: "/:actor/settings", permanent: true },
      {
        source: "/:actor/settings/social-graph",
        destination: "/:actor/settings#social-graph",
        permanent: true,
      },
      {
        source: "/:actor/settings/bluesky-sync",
        destination: "/:actor/settings#social-graph",
        permanent: true,
      },
      { source: "/explore/activities", destination: "/explore/projects", permanent: true },
      { source: "/endorsement-graph", destination: "/graph", permanent: true },
      { source: "/search", destination: "/explore", permanent: true },
      { source: "/connected-apps", destination: "/apps", permanent: true },
      { source: "/profile/:handle", destination: "/:handle", permanent: true },
      { source: "/activity/:did/:rkey", destination: "/:did/activity/:rkey", permanent: true },
      { source: "/project/:did/:rkey", destination: "/:did/project/:rkey", permanent: true },
      {
        source: "/:actor/workspace/projects/activities",
        destination: "/:actor/workspace/projects",
        permanent: true,
      },
      {
        source: "/:actor/workspace/badges/yours",
        destination: "/:actor/workspace/badges/awarded",
        permanent: true,
      },
      {
        source: "/:actor/badges/awaiting",
        destination: "/:actor/badges",
        permanent: true,
      },
      {
        source: "/:actor/badges/projects",
        destination: "/:actor/badges",
        permanent: true,
      },
      {
        source: "/:actor/funding/confirmed",
        destination: "/:actor/funding",
        permanent: true,
      },
      {
        source: "/:actor/project/:rkey/updates",
        destination: "/:actor/project/:rkey",
        permanent: true,
      },
    ];
  },
  // Security headers on every response: no MIME sniffing, origin-only Referer,
  // HSTS, restricted browser features, no framing by other sites (clickjacking),
  // and a static script policy (without nonces so public pages keep PPR /
  // `cacheComponents` caching; see README "Security").
  async headers() {
    const scriptSrc =
      process.env.NODE_ENV === "production"
        ? "script-src 'self' 'unsafe-inline'"
        : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
    const csp = [
      scriptSrc,
      "worker-src 'self' blob:",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
    ].join("; ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
