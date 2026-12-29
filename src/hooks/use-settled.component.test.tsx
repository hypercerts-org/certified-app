import { useFixedClock } from "@test/clock";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSettled } from "@/hooks/use-settled";

function DebouncedDisplay({
  value,
  ms,
  onRender,
}: {
  value: string;
  ms: number;
  onRender?: (settled: string) => void;
}) {
  const settled = useSettled(value, ms);
  onRender?.(settled);
  return <output>{settled}</output>;
}

describe("useSettled", () => {
  it("returns the initial value immediately and updates only after the full delay elapses", async () => {
    const clock = useFixedClock();

    const { rerender } = render(<DebouncedDisplay value="initial" ms={200} />);
    expect(screen.getByRole("status")).toHaveTextContent("initial");

    rerender(<DebouncedDisplay value="updated" ms={200} />);
    expect(screen.getByRole("status")).toHaveTextContent("initial");

    await act(async () => {
      await clock.advance(199);
    });
    expect(screen.getByRole("status")).toHaveTextContent("initial");

    await act(async () => {
      await clock.advance(1);
    });
    expect(screen.getByRole("status")).toHaveTextContent("updated");
  });

  it("resets the debounce timer on rapid changes so intermediate values never settle", async () => {
    const clock = useFixedClock();
    const observed: string[] = [];

    const { rerender } = render(
      <DebouncedDisplay value="" ms={250} onRender={(v) => observed.push(v)} />,
    );

    rerender(<DebouncedDisplay value="c" ms={250} onRender={(v) => observed.push(v)} />);
    await act(async () => {
      await clock.advance(150);
    });

    rerender(<DebouncedDisplay value="ce" ms={250} onRender={(v) => observed.push(v)} />);
    await act(async () => {
      await clock.advance(150);
    });

    rerender(<DebouncedDisplay value="cert" ms={250} onRender={(v) => observed.push(v)} />);
    await act(async () => {
      await clock.advance(249);
    });
    expect(screen.getByRole("status")).toHaveTextContent("");

    await act(async () => {
      await clock.advance(1);
    });
    expect(screen.getByRole("status")).toHaveTextContent("cert");
    expect(observed).not.toContain("c");
    expect(observed).not.toContain("ce");
  });
});
