import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceScope } from "@/hooks/use-workspace-scope";

const useSearchParamsMock = vi.fn<() => URLSearchParams>();

vi.mock("next/navigation", () => ({
  useSearchParams: () => useSearchParamsMock(),
}));

function ScopeControl() {
  const [scope, setScope] = useWorkspaceScope();
  return (
    <div>
      <p>scope: {scope}</p>
      <button type="button" onClick={() => setScope("all")}>
        All
      </button>
      <button type="button" onClick={() => setScope("groups")}>
        My organizations
      </button>
      <button type="button" onClick={() => setScope("personal")}>
        Personal
      </button>
    </div>
  );
}

describe("useWorkspaceScope", () => {
  beforeEach(() => {
    useSearchParamsMock.mockReset();
    useSearchParamsMock.mockReturnValue(new URLSearchParams());
  });

  it("reads groups, personal, and defaults missing or unknown values to all", () => {
    useSearchParamsMock.mockReturnValue(new URLSearchParams("scope=groups"));
    const { rerender } = render(<ScopeControl />);
    expect(screen.getByText("scope: groups")).toBeInTheDocument();

    useSearchParamsMock.mockReturnValue(new URLSearchParams("scope=personal"));
    rerender(<ScopeControl />);
    expect(screen.getByText("scope: personal")).toBeInTheDocument();

    useSearchParamsMock.mockReturnValue(new URLSearchParams());
    rerender(<ScopeControl />);
    expect(screen.getByText("scope: all")).toBeInTheDocument();

    useSearchParamsMock.mockReturnValue(new URLSearchParams("scope=unexpected"));
    rerender(<ScopeControl />);
    expect(screen.getByText("scope: all")).toBeInTheDocument();
  });

  it("updates ?scope= via history.replaceState while preserving other query params and hash", async () => {
    window.history.replaceState(null, "", "/workspace/projects?tab=active&q=solar#summary");
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    const user = userEvent.setup();

    render(<ScopeControl />);

    await user.click(screen.getByRole("button", { name: "My organizations" }));
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe("/workspace/projects");
    expect(window.location.search).toBe("?tab=active&q=solar&scope=groups");
    expect(window.location.hash).toBe("#summary");

    await user.click(screen.getByRole("button", { name: "Personal" }));
    expect(replaceSpy).toHaveBeenCalledTimes(2);
    expect(window.location.search).toBe("?tab=active&q=solar&scope=personal");

    await user.click(screen.getByRole("button", { name: "All" }));
    expect(replaceSpy).toHaveBeenCalledTimes(3);
    expect(window.location.search).toBe("?tab=active&q=solar");
    expect(window.location.hash).toBe("#summary");
  });
});
