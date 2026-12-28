import { describe, expect, it } from "vitest";
import { Feed, LogIn, Overview, Settings } from "@/components/icons";
import { signInDestination, signInErrorReason } from "./destination";

describe("signInDestination", () => {
  it("anchors gated destinations with their section icon and heading", () => {
    expect(signInDestination("/settings")).toEqual({
      icon: Settings,
      title: "Sign in to open Settings",
    });
    expect(signInDestination("/settings/appearance?tab=1")).toEqual({
      icon: Settings,
      title: "Sign in to open Settings",
    });
    expect(signInDestination("/did:plc:org1/settings")).toEqual({
      icon: Settings,
      title: "Sign in to open Settings",
    });
    expect(signInDestination("/workspace")).toEqual({
      icon: Overview,
      title: "Sign in to open your Workspace",
    });
    expect(signInDestination("/did:plc:user1/workspace/projects")).toEqual({
      icon: Overview,
      title: "Sign in to open your Workspace",
    });
    expect(signInDestination("/did%3Aplc%3Auser1/workspace")).toEqual({
      icon: Overview,
      title: "Sign in to open your Workspace",
    });
    expect(signInDestination("/feed")).toEqual({
      icon: Feed,
      title: "Sign in to see your Feed",
    });
    expect(signInDestination("/did:plc:user1/edit")).toEqual({
      icon: Settings,
      title: "Sign in to edit this profile",
    });
  });

  it("distinguishes signed-out actions on public pages from direct sign-in visits", () => {
    expect(signInDestination("/alice.bsky.social")).toEqual({
      icon: LogIn,
      title: "Sign in to continue",
    });
    expect(signInDestination("/did:plc:abc/project/rkey1#comments")).toEqual({
      icon: LogIn,
      title: "Sign in to continue",
    });
    expect(signInDestination("/")).toEqual({
      icon: LogIn,
      title: "Sign in to Certified",
    });
  });
});

describe("signInErrorReason", () => {
  it("returns plain-language messages for known sign-in errors", () => {
    expect(signInErrorReason("denied")).toBe("Sign-in was cancelled.");
    expect(signInErrorReason("busy")).toContain("Too many sign-in attempts");
    expect(signInErrorReason("unavailable")).toContain("unavailable");
    expect(signInErrorReason("handle")).toContain("username");
  });

  it("falls back safely for missing, unknown, or Object.prototype property names", () => {
    const fallback = signInErrorReason("failed");
    expect(signInErrorReason(undefined)).toBe(fallback);
    expect(signInErrorReason("unknown")).toBe(fallback);
    expect(signInErrorReason("__proto__")).toBe(fallback);
    expect(signInErrorReason("toString")).toBe(fallback);
    expect(signInErrorReason("constructor")).toBe(fallback);
  });
});
