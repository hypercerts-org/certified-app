import { QueryClient } from "@tanstack/react-query";
import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { useState } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type SwitchResult, switchActingAs } from "@/actions/acting-as";
import { useActAs } from "@/hooks/use-act-as";
import { queryKeys } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";

vi.mock("@/actions/acting-as", () => ({
  switchActingAs: vi.fn<(did: Did) => Promise<SwitchResult>>(),
}));

const switchActingAsMock = vi.mocked(switchActingAs);

function ActAsHarness({ did, name }: { did: Did; name: string }) {
  const actAs = useActAs();
  const [status, setStatus] = useState("idle");

  function handleClick() {
    void actAs(did, name).then((previous) => {
      setStatus(previous === null ? "failed" : `previous:${previous}`);
    });
  }

  return (
    <div>
      <button type="button" onClick={handleClick}>
        Switch identity
      </button>
      <p>{status}</p>
    </div>
  );
}

describe("useActAs", () => {
  beforeEach(() => {
    switchActingAsMock.mockReset();
  });

  it("calls switchActingAs, returns the previous DID, and resets reactions and comments caches", async () => {
    const errorToast = vi.spyOn(toast, "error").mockImplementation(() => "");
    switchActingAsMock.mockResolvedValue({ ok: true, previous: "did:plc:alice" });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
    });
    const reactionsKey = queryKeys.reactionsBatch(["at://did:plc:alice/post/1"]);
    const commentsKey = queryKeys.commentsBatch(["at://did:plc:alice/post/1"]);
    queryClient.setQueryData(reactionsKey, { actor: "did:plc:alice", reactions: {} });
    queryClient.setQueryData(commentsKey, { actor: "did:plc:alice", counts: {} });
    queryClient.setQueryData(queryKeys.myOrganizations, [{ groupDid: "did:plc:org1" }]);

    const { user } = renderWithQuery(<ActAsHarness did="did:plc:org1" name="Acme Org" />, {
      queryClient,
    });

    await user.click(screen.getByRole("button", { name: "Switch identity" }));

    expect(await screen.findByText("previous:did:plc:alice")).toBeInTheDocument();
    expect(switchActingAsMock).toHaveBeenCalledWith("did:plc:org1");
    expect(queryClient.getQueryData(reactionsKey)).toBeUndefined();
    expect(queryClient.getQueryData(commentsKey)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.myOrganizations)).toEqual([
      { groupDid: "did:plc:org1" },
    ]);
    expect(errorToast).not.toHaveBeenCalled();
  });

  it("shows an error toast and keeps caches intact when switchActingAs returns ok: false", async () => {
    const errorToast = vi.spyOn(toast, "error").mockImplementation(() => "");
    switchActingAsMock.mockResolvedValue({ ok: false });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
    });
    const reactionsKey = queryKeys.reactionsBatch(["at://did:plc:alice/post/1"]);
    const commentsKey = queryKeys.commentsBatch(["at://did:plc:alice/post/1"]);
    queryClient.setQueryData(reactionsKey, { actor: "did:plc:alice", reactions: {} });
    queryClient.setQueryData(commentsKey, { actor: "did:plc:alice", counts: {} });

    const { user } = renderWithQuery(<ActAsHarness did="did:plc:org1" name="Acme Org" />, {
      queryClient,
    });

    await user.click(screen.getByRole("button", { name: "Switch identity" }));

    expect(await screen.findByText("failed")).toBeInTheDocument();
    expect(errorToast).toHaveBeenCalledWith("Couldn't switch to Acme Org. Try again.");
    expect(queryClient.getQueryData(reactionsKey)).toEqual({
      actor: "did:plc:alice",
      reactions: {},
    });
    expect(queryClient.getQueryData(commentsKey)).toEqual({
      actor: "did:plc:alice",
      counts: {},
    });
  });

  it("shows an error toast and returns null when switchActingAs rejects", async () => {
    const errorToast = vi.spyOn(toast, "error").mockImplementation(() => "");
    switchActingAsMock.mockRejectedValue(new Error("network down"));

    const { user } = renderWithQuery(<ActAsHarness did="did:plc:org2" name="Forest Lab" />);

    await user.click(screen.getByRole("button", { name: "Switch identity" }));

    expect(await screen.findByText("failed")).toBeInTheDocument();
    expect(errorToast).toHaveBeenCalledWith("Couldn't switch to Forest Lab. Try again.");
  });
});
