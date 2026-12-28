import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const ipAddress = vi.fn<(h: Headers) => string | undefined>();
vi.mock("@vercel/functions", () => ({ ipAddress: (h: Headers) => ipAddress(h) }));

const logError = vi.fn();
vi.mock("@/server/telemetry/log", () => ({ logError: (...args: unknown[]) => logError(...args) }));

const { clientIp } = await import("./client-ip");

const ORIGINAL_VERCEL = process.env.VERCEL;
const ORIGINAL_TRUST = process.env.TRUST_X_FORWARDED_FOR;

beforeEach(() => {
  vi.clearAllMocks();
  ipAddress.mockReturnValue(undefined);
  delete process.env.VERCEL;
  delete process.env.TRUST_X_FORWARDED_FOR;
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (ORIGINAL_VERCEL === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = ORIGINAL_VERCEL;
  if (ORIGINAL_TRUST === undefined) delete process.env.TRUST_X_FORWARDED_FOR;
  else process.env.TRUST_X_FORWARDED_FOR = ORIGINAL_TRUST;
});

describe("clientIp", () => {
  it("prefers Vercel's ipAddress helper when running on Vercel (VERCEL=1)", () => {
    process.env.VERCEL = "1";
    ipAddress.mockReturnValue("198.51.100.7");
    const headers = new Headers({
      "x-real-ip": "203.0.113.1",
      "x-forwarded-for": "203.0.113.2",
    });
    expect(clientIp(headers)).toBe("198.51.100.7");
  });

  it("falls back to x-real-ip on Vercel when ipAddress returns nothing", () => {
    process.env.VERCEL = "1";
    const headers = new Headers({
      "x-real-ip": " 203.0.113.9 ",
      "x-forwarded-for": "203.0.113.2",
    });
    expect(clientIp(headers)).toBe("203.0.113.9");
  });

  it("ignores spoofable x-real-ip and ipAddress off Vercel even if ipAddress would return a value", () => {
    ipAddress.mockReturnValue("198.51.100.7");
    const headers = new Headers({
      "x-real-ip": "203.0.113.9",
      "x-forwarded-for": "203.0.113.2",
    });
    expect(clientIp(headers)).toBe("unknown");
    expect(ipAddress).not.toHaveBeenCalled();

    process.env.VERCEL = "0";
    expect(clientIp(headers)).toBe("unknown");
    expect(ipAddress).not.toHaveBeenCalled();
  });

  it("ignores spoofable x-forwarded-for off Vercel when TRUST_X_FORWARDED_FOR is not 1", () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.42, 10.0.0.1" });
    expect(clientIp(headers)).toBe("unknown");

    process.env.TRUST_X_FORWARDED_FOR = "0";
    expect(clientIp(headers)).toBe("unknown");
  });

  it("honors the first hop of x-forwarded-for off Vercel when TRUST_X_FORWARDED_FOR=1", () => {
    process.env.TRUST_X_FORWARDED_FOR = "1";
    const headers = new Headers({
      "x-real-ip": "198.51.100.99",
      "x-forwarded-for": " 203.0.113.42 , 10.0.0.1",
    });
    expect(clientIp(headers)).toBe("203.0.113.42");
    expect(ipAddress).not.toHaveBeenCalled();

    const ipv6 = new Headers({ "x-forwarded-for": "2001:db8::1, 10.0.0.1" });
    expect(clientIp(ipv6)).toBe("2001:db8::1");
  });

  // Railway's edge sets x-real-ip; its docs don't promise anything of x-forwarded-for.
  it("reads x-real-ip on Railway, unless told to trust x-forwarded-for", () => {
    vi.stubEnv("RAILWAY_PUBLIC_DOMAIN", "certified.up.railway.app");
    const headers = new Headers({
      "x-real-ip": "198.51.100.99",
      "x-forwarded-for": "203.0.113.42",
    });
    expect(clientIp(headers)).toBe("198.51.100.99");

    vi.stubEnv("TRUST_X_FORWARDED_FOR", "1");
    expect(clientIp(headers)).toBe("203.0.113.42");
  });

  // Otherwise the first sign is visitors locked out by each other's sign-ins.
  it("says once in production that every visitor shares one limit", () => {
    vi.stubEnv("NODE_ENV", "production");
    clientIp(new Headers());
    clientIp(new Headers());
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it("returns unknown when IP headers are missing or malformed", () => {
    expect(clientIp(new Headers())).toBe("unknown");

    process.env.VERCEL = "1";
    expect(clientIp(new Headers({ "x-real-ip": "not-an-ip" }))).toBe("unknown");

    ipAddress.mockReturnValue("999.999.999.999");
    expect(clientIp(new Headers())).toBe("unknown");

    delete process.env.VERCEL;
    ipAddress.mockReturnValue(undefined);
    process.env.TRUST_X_FORWARDED_FOR = "1";
    expect(clientIp(new Headers({ "x-forwarded-for": "spoofed, 203.0.113.5" }))).toBe("unknown");
  });
});
