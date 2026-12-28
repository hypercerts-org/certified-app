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
  it("does not fire a search for the previously picked handle when the user edits or clears the input", async () => {
    const clock = useFixedClock();
    const searchedQueries: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
          "http://localhost",
        );
        const q = url.searchParams.get("q") ?? "";
        searchedQueries.push(q);
        return new Response(JSON.stringify({ actors: [ALICE] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    renderWithQuery(<ControlledPicker />);

    const input = screen.getByRole("combobox", { name: "Account" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "alice" } });
    await act(async () => {
      await clock.advance(250);
    });
    await act(async () => {
      await clock.advance(0);
    });

    expect(searchedQueries).toEqual(["alice"]);
    const option = screen.getByRole("option", { name: /Alice Watershed/ });
    fireEvent.mouseDown(option);
    fireEvent.click(option);
    expect(input).toHaveValue("@alice.example");

    // Settling on the picked handle must NOT trigger a search for "@alice.example".
    await act(async () => {
      await clock.advance(250);
    });
    expect(searchedQueries).toEqual(["alice"]);

    // Editing the picked handle must NOT fire a premature search for the stale
    // previously picked "@alice.example" while useSettled still holds the old value.
    fireEvent.change(input, { target: { value: "@alice.exampl" } });
    expect(input).toHaveValue("@alice.exampl");
    expect(searchedQueries).toEqual(["alice"]);

    // Once the edited value settles, it searches for the new edited query only.
    await act(async () => {
      await clock.advance(250);
    });
    expect(searchedQueries).toEqual(["alice", "@alice.exampl"]);

    // Clearing the input after picking must also never fire a search for the old handle.
    fireEvent.change(input, { target: { value: "" } });
    await act(async () => {
      await clock.advance(250);
    });
    expect(searchedQueries).toEqual(["alice", "@alice.exampl"]);
  });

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
