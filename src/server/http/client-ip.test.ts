import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const ipAddress = vi.fn<(h: Headers) => string | undefined>();
vi.mock("@vercel/functions", () => ({ ipAddress: (h: Headers) => ipAddress(h) }));

const { clientIp } = await import("./client-ip");

const ORIGINAL_TRUST = process.env.TRUST_X_FORWARDED_FOR;

beforeEach(() => {
  vi.clearAllMocks();
  ipAddress.mockReturnValue(undefined);
  delete process.env.TRUST_X_FORWARDED_FOR;
});

afterEach(() => {
  if (ORIGINAL_TRUST === undefined) delete process.env.TRUST_X_FORWARDED_FOR;
  else process.env.TRUST_X_FORWARDED_FOR = ORIGINAL_TRUST;
});

describe("clientIp", () => {
  it("prefers Vercel's ipAddress helper when it returns a valid IP", () => {
    ipAddress.mockReturnValue("198.51.100.7");
    const headers = new Headers({
      "x-real-ip": "203.0.113.1",
      "x-forwarded-for": "203.0.113.2",
    });
    expect(clientIp(headers)).toBe("198.51.100.7");
  });

  it("falls back to x-real-ip when Vercel's helper has no IP", () => {
    const headers = new Headers({
      "x-real-ip": " 203.0.113.9 ",
      "x-forwarded-for": "203.0.113.2",
    });
    expect(clientIp(headers)).toBe("203.0.113.9");
  });

  it("ignores spoofable x-forwarded-for by default when TRUST_X_FORWARDED_FOR is not 1", () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.42, 10.0.0.1" });
    expect(clientIp(headers)).toBe("unknown");

    process.env.TRUST_X_FORWARDED_FOR = "0";
    expect(clientIp(headers)).toBe("unknown");
  });

  it("honors the first hop of x-forwarded-for when TRUST_X_FORWARDED_FOR=1", () => {
    process.env.TRUST_X_FORWARDED_FOR = "1";
    const headers = new Headers({ "x-forwarded-for": " 203.0.113.42 , 10.0.0.1" });
    expect(clientIp(headers)).toBe("203.0.113.42");

    const ipv6 = new Headers({ "x-forwarded-for": "2001:db8::1, 10.0.0.1" });
    expect(clientIp(ipv6)).toBe("2001:db8::1");
  });

  it("returns unknown when IP headers are missing or malformed", () => {
    expect(clientIp(new Headers())).toBe("unknown");
    expect(clientIp(new Headers({ "x-real-ip": "not-an-ip" }))).toBe("unknown");

    ipAddress.mockReturnValue("999.999.999.999");
    expect(clientIp(new Headers())).toBe("unknown");

    ipAddress.mockReturnValue(undefined);
    process.env.TRUST_X_FORWARDED_FOR = "1";
    expect(clientIp(new Headers({ "x-forwarded-for": "spoofed, 203.0.113.5" }))).toBe("unknown");
  });
});
