import { useFixedClock } from "@test/clock";
import { renderWithQuery } from "@test/render";
import { act, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SearchActorHit } from "@/server/hypercerts/search";
import { ActorPicker } from "./actor-picker";

const ALICE: SearchActorHit = {
  did: "did:plc:alice111111111111111111",
  handle: "alice.example",
  displayName: "Alice Watershed",
  href: "/alice.example",
  avatarUrl: null,
  isOrganization: false,
  certified: true,
};

function ControlledPicker({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return <ActorPicker value={value} onChange={setValue} label="Account" />;
}

describe("ActorPicker", () => {
  it("skips searching when the input holds a pasted URL or AT-URI", async () => {
    const clock = useFixedClock();
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ actors: [ALICE] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderWithQuery(<ControlledPicker />);

    const input = screen.getByRole("combobox", { name: "Account" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "https://certified.app/alice.example" } });
    await act(async () => {
      await clock.advance(250);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(input, {
      target: { value: "at://did:plc:alice111111111111111111/app.certified.actor.profile/self" },
    });
    await act(async () => {
      await clock.advance(250);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
