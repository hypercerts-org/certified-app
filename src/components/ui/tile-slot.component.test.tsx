import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TileSlot } from "./tile-slot";

function Bomb({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error("Tile query failed");
  }
  return <p>Loaded tile content</p>;
}

function RecoverableTile({ state }: { state: { broken: boolean } }) {
  if (state.broken) {
    throw new Error("Temporary outage");
  }
  return <p>Recovered tile data</p>;
}

function AlwaysPending(): never {
  throw new Promise<void>(() => {});
}

describe("TileSlot", () => {
  it("isolates a throwing child with fallback UI while keeping sibling content rendered", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <div>
        <TileSlot title="Team" skeleton={<p>Loading team</p>}>
          <Bomb shouldThrow />
        </TileSlot>
        <section>
          <h2>Overview</h2>
          <p>Sibling content stays visible</p>
        </section>
      </div>,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Team" })).toBeInTheDocument();
    expect(screen.getByText("This couldn't be loaded right now.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByText("Sibling content stays visible")).toBeInTheDocument();
  });

  it("recovers when the user clicks Try again after the failure clears", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    const state = { broken: true };

    render(
      <TileSlot title="Activity" skeleton={<p>Loading activity</p>}>
        <RecoverableTile state={state} />
      </TileSlot>,
    );

    expect(screen.getByText("This couldn't be loaded right now.")).toBeInTheDocument();

    state.broken = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Recovered tile data")).toBeInTheDocument();
    expect(screen.queryByText("This couldn't be loaded right now.")).not.toBeInTheDocument();
  });

  it("renders the skeleton inside a titled tile while suspended, or nothing when skeleton is null", () => {
    const { container } = render(
      <div>
        <TileSlot title="Stats" skeleton={<p>Loading stats</p>}>
          <AlwaysPending />
        </TileSlot>
        <TileSlot title="Hidden while loading" skeleton={null}>
          <AlwaysPending />
        </TileSlot>
      </div>,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Stats" })).toBeInTheDocument();
    expect(screen.getByText("Loading stats")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: "Hidden while loading" }),
    ).not.toBeInTheDocument();
    expect(container).not.toBeEmptyDOMElement();
  });
});
