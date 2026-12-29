import { renderWithQuery } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RespondBadgeResult } from "@/actions/badge";
import type { EndorseResult, UnendorseResult } from "@/actions/endorsement";
import {
  EndorsementsHeaderAction,
  EndorsementVisibilityButton,
  GivenEndorsementRows,
  RevokeEndorsementButton,
} from "./endorsement-controls";

const mockPush = vi.fn();
const mockPathname = vi.fn(() => "/workspace/endorsements/received");
const mockRespondToBadge =
  vi.fn<
    (
      repo: string,
      input: { awardUri: string; response: "accepted" | "rejected" },
    ) => Promise<RespondBadgeResult>
  >();
const mockRevokeEndorsement =
  vi.fn<
    (repo: string, input: { awardUri: string; subjectDid: string }) => Promise<UnendorseResult>
  >();
const mockEndorseFromWorkspace =
  vi.fn<(repo: string, input: { target: string; note?: string }) => Promise<EndorseResult>>();
const mockToast = vi.fn();
const mockToastError = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname(),
}));

vi.mock("@/actions/badge", () => ({
  respondToBadge: (repo: string, input: { awardUri: string; response: "accepted" | "rejected" }) =>
    mockRespondToBadge(repo, input),
}));

vi.mock("@/actions/endorsement", () => ({
  revokeEndorsement: (repo: string, input: { awardUri: string; subjectDid: string }) =>
    mockRevokeEndorsement(repo, input),
  endorseFromWorkspace: (repo: string, input: { target: string; note?: string }) =>
    mockEndorseFromWorkspace(repo, input),
}));

vi.mock("sonner", () => ({
  toast: Object.assign((...args: unknown[]) => mockToast(...args), {
    error: (...args: unknown[]) => mockToastError(...args),
  }),
}));

const REPO = "did:plc:workspace11111111111111";
const SUBJECT_DID = "did:plc:recipient22222222222222";
const AWARD_URI = `at://${REPO}/app.certified.badge.award/award001`;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockPush.mockReset();
  mockPathname.mockReset();
  mockPathname.mockReturnValue("/workspace/endorsements/received");
  mockRespondToBadge.mockReset();
  mockRevokeEndorsement.mockReset();
  mockEndorseFromWorkspace.mockReset();
  mockToast.mockReset();
  mockToastError.mockReset();
});

describe("EndorsementVisibilityButton", () => {
  it("optimistically flips visibility while saving and commits on success", async () => {
    const pending = deferred<RespondBadgeResult>();
    mockRespondToBadge.mockReturnValue(pending.promise);

    const { user, rerender } = renderWithQuery(
      <EndorsementVisibilityButton repo={REPO} awardUri={AWARD_URI} renderedHidden={false} />,
    );

    const hideButton = screen.getByRole("button", { name: "Hide from profile" });
    await user.click(hideButton);

    const pendingButton = screen.getByRole("button", { name: "Show on profile" });
    expect(pendingButton).toBeDisabled();
    expect(mockRespondToBadge).toHaveBeenCalledWith(REPO, {
      awardUri: AWARD_URI,
      response: "rejected",
    });

    await act(async () => {
      pending.resolve({ ok: true, response: "rejected", indexed: false });
    });

    // Holds written hidden state when index lags even if server props stay stale.
    rerender(
      <EndorsementVisibilityButton repo={REPO} awardUri={AWARD_URI} renderedHidden={false} />,
    );
    const heldButton = screen.getByRole("button", { name: "Show on profile" });
    expect(heldButton).toBeEnabled();
    expect(mockToast).toHaveBeenCalledWith("Endorsement hidden from profile");
  });

  it("rolls back optimistic label and shows an error toast on failure", async () => {
    const pending = deferred<RespondBadgeResult>();
    mockRespondToBadge.mockReturnValue(pending.promise);

    const { user } = renderWithQuery(
      <EndorsementVisibilityButton repo={REPO} awardUri={AWARD_URI} renderedHidden={true} />,
    );

    await user.click(screen.getByRole("button", { name: "Show on profile" }));
    expect(screen.getByRole("button", { name: "Hide from profile" })).toBeDisabled();
    expect(mockRespondToBadge).toHaveBeenCalledWith(REPO, {
      awardUri: AWARD_URI,
      response: "accepted",
    });

    await act(async () => {
      pending.resolve({
        ok: false,
        reason: "unavailable",
        message: "Couldn't save your response right now. Please try again.",
      });
    });

    const rolledBack = screen.getByRole("button", { name: "Show on profile" });
    expect(rolledBack).toBeEnabled();
    expect(mockToastError).toHaveBeenCalledWith(
      "Couldn't save your response right now. Please try again.",
    );
  });

  it("rolls back and reports unknown outcome if respondToBadge throws", async () => {
    const pending = deferred<RespondBadgeResult>();
    mockRespondToBadge.mockReturnValue(pending.promise);

    const { user } = renderWithQuery(
      <EndorsementVisibilityButton repo={REPO} awardUri={AWARD_URI} renderedHidden={false} />,
    );

    await user.click(screen.getByRole("button", { name: "Hide from profile" }));

    await act(async () => {
      pending.reject(new Error("offline"));
    });

    expect(screen.getByRole("button", { name: "Hide from profile" })).toBeEnabled();
    expect(mockToastError).toHaveBeenCalledWith(
      "We couldn't confirm whether the change was saved. Reload to check.",
    );
  });
});

describe("GivenEndorsementRows and RevokeEndorsementButton", () => {
  it("confirms revocation, invokes revokeEndorsement, and removes the row immediately", async () => {
    mockRevokeEndorsement.mockResolvedValue({ ok: true, endorsement: null, indexed: false });

    const { user } = renderWithQuery(
      <GivenEndorsementRows
        rows={[
          {
            uri: AWARD_URI,
            row: (
              <tr key={AWARD_URI}>
                <td>Alice</td>
                <td>—</td>
                <td>15 Jun 2026</td>
                <td>
                  <RevokeEndorsementButton
                    repo={REPO}
                    awardUri={AWARD_URI}
                    subjectDid={SUBJECT_DID}
                    subjectName="Alice"
                  />
                </td>
              </tr>
            ),
          },
        ]}
        empty={<p>No given endorsements.</p>}
      />,
    );

    const region = screen.getByRole("region", { name: "Given endorsements" });
    expect(within(region).getByRole("table", { name: "Given endorsements" })).toBeInTheDocument();
    await user.tab();
    expect(region).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Revoke" })).toHaveFocus();
    await user.keyboard("{Enter}");

    const dialog = screen.getByRole("dialog", { name: "Revoke endorsement?" });
    expect(dialog).toHaveTextContent(/Your endorsement of Alice will be removed/);

    await user.click(within(dialog).getByRole("button", { name: "Revoke endorsement" }));

    expect(await screen.findByText("No given endorsements.")).toBeInTheDocument();
    expect(mockRevokeEndorsement).toHaveBeenCalledWith(REPO, {
      awardUri: AWARD_URI,
      subjectDid: SUBJECT_DID,
    });
    expect(mockToast).toHaveBeenCalledWith("Endorsement revoked");
  });

  it("keeps the row and notifies with an error toast when revocation fails", async () => {
    mockRevokeEndorsement.mockResolvedValue({
      ok: false,
      reason: "forbidden",
      message: "Only the group's admins and owners can revoke an endorsement another member made.",
    });

    const { user } = renderWithQuery(
      <GivenEndorsementRows
        rows={[
          {
            uri: AWARD_URI,
            row: (
              <tr key={AWARD_URI}>
                <td>Alice</td>
                <td>—</td>
                <td>15 Jun 2026</td>
                <td>
                  <RevokeEndorsementButton
                    repo={REPO}
                    awardUri={AWARD_URI}
                    subjectDid={SUBJECT_DID}
                    subjectName="Alice"
                  />
                </td>
              </tr>
            ),
          },
        ]}
        empty={<p>No given endorsements.</p>}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Revoke" }));
    const dialog = screen.getByRole("dialog", { name: "Revoke endorsement?" });
    await user.click(within(dialog).getByRole("button", { name: "Revoke endorsement" }));

    expect(screen.queryByText("No given endorsements.")).not.toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(mockToastError).toHaveBeenCalledWith(
      "Only the group's admins and owners can revoke an endorsement another member made.",
    );
  });
});

describe("EndorsementsHeaderAction (Endorse someone dialog)", () => {
  it("validates required account input, submits target and note, and navigates to Given tab", async () => {
    mockEndorseFromWorkspace.mockResolvedValue({
      ok: true,
      endorsement: { uri: AWARD_URI, cid: "bafyreitest" },
      indexed: true,
    });

    const { user } = renderWithQuery(<EndorsementsHeaderAction repo={REPO} />);

    await user.click(screen.getByRole("button", { name: "Endorse someone" }));

    const dialog = await screen.findByRole("dialog", { name: "Endorse someone" });
    await user.click(within(dialog).getByRole("button", { name: "Endorse" }));

    expect(
      within(dialog).getByText("Enter a username, profile link, or Permanent ID."),
    ).toBeInTheDocument();
    expect(mockEndorseFromWorkspace).not.toHaveBeenCalled();

    // Pasting a profile URL skips actor-picker typeahead fetches.
    await user.click(within(dialog).getByRole("combobox", { name: "Account" }));
    await user.paste("https://certified.app/alice.example");
    await user.click(within(dialog).getByLabelText("Note"));
    await user.paste("Trusted steward of local watershed work.");
    await user.click(within(dialog).getByRole("button", { name: "Endorse" }));

    expect(mockEndorseFromWorkspace).toHaveBeenCalledWith(REPO, {
      target: "https://certified.app/alice.example",
      note: "Trusted steward of local watershed work.",
    });
    expect(mockToast).toHaveBeenCalledWith("Endorsement sent");
    expect(mockPush).toHaveBeenCalledWith(`/${REPO}/workspace/endorsements/given`);
  });

  it("displays server error feedback and keeps the dialog open when endorsing fails", async () => {
    mockEndorseFromWorkspace.mockResolvedValue({
      ok: false,
      reason: "invalid",
      message: "This account is already endorsed.",
    });

    const { user } = renderWithQuery(<EndorsementsHeaderAction repo={REPO} />);

    await user.click(screen.getByRole("button", { name: "Endorse someone" }));
    const dialog = await screen.findByRole("dialog", { name: "Endorse someone" });

    await user.click(within(dialog).getByRole("combobox", { name: "Account" }));
    await user.paste("https://certified.app/alice.example");
    await user.click(within(dialog).getByRole("button", { name: "Endorse" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "This account is already endorsed.",
    );
    expect(screen.getByRole("dialog", { name: "Endorse someone" })).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
