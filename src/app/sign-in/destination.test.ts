import { describe, expect, it } from "vitest";
import { Feed, LogIn, Overview, Settings } from "@/components/icons";
import { signInDestination } from "./destination";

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
