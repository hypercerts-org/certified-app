import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ReceiptRow } from "@/server/hypercerts/queries";
import { MAEARTH_DID } from "@/server/hypercerts/views";
import { Ledger } from "./receipts";

const RECIPIENT = "did:plc:recipient111111111111111";
const DONOR = "did:plc:donor111111111111111111111";
const TX_ID = `0x${"ab".repeat(32)}`;

function sampleRow(overrides: Partial<ReceiptRow> = {}): ReceiptRow {
  return {
    uri: `at://${MAEARTH_DID}/org.hypercerts.funding.receipt/3rec1`,
    recorderDid: MAEARTH_DID,
    from: { kind: "account", did: DONOR },
    to: { kind: "account", did: RECIPIENT },
    viaDid: MAEARTH_DID,
    forUri: `at://${RECIPIENT}/org.hypercerts.collection/p1`,
    type: "Donation",
    amount: "$250.00",
    value: 250,
    currency: "USD",
    dateLabel: "19 Nov 2026",
    shortDateLabel: "19 Nov",
    dateTimeLabel: "19 Nov 2026, 08:42 UTC",
    time: 1795077720000,
    network: "Celo",
    transaction: {
      id: TX_ID,
      short: "0xabab…abab",
      href: `https://celoscan.io/tx/${TX_ID}`,
    },
    notes: null,
    fromActor: {
      did: DONOR,
      handle: "donor.example",
      displayName: "Alice Donor",
      description: null,
      avatarUrl: null,
      isOrganization: false,
    },
    toActor: {
      did: RECIPIENT,
      handle: "org.example",
      displayName: "Forest Org",
      description: null,
      avatarUrl: null,
      isOrganization: true,
    },
    recorder: {
      did: MAEARTH_DID,
      handle: "maearth.com",
      displayName: "Ma Earth",
      description: null,
      avatarUrl: null,
      isOrganization: true,
    },
    provenance: "platform",
    platformName: "Ma Earth",
    forTitle: "Watershed Project",
    forHref: `/${RECIPIENT}/project/p1`,
    ...overrides,
  };
}

describe("Ledger", () => {
  it("renders the empty state when there are no receipts and no further pages", () => {
    renderWithQuery(
      <Ledger
        filter={{ to: RECIPIENT }}
        initial={{ items: [], cursor: null, confirmationCapped: false }}
        omit={["to"]}
        empty="No funding received yet"
      />,
    );

    expect(screen.getByText("No funding received yet")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Funding receipts" })).not.toBeInTheDocument();
  });

  it("links every receipt row to its receipt page while keeping party, target, recorder, and tx links intact", () => {
    renderWithQuery(
      <Ledger
        filter={{ to: RECIPIENT }}
        initial={{ items: [sampleRow()], cursor: null, confirmationCapped: false }}
        omit={["to"]}
        empty="No funding received yet"
      />,
    );

    const table = screen.getByRole("table", { name: "Funding receipts" });
    expect(within(table).getByRole("columnheader", { name: "When" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "From" })).toBeInTheDocument();
    expect(within(table).queryByRole("columnheader", { name: "To" })).not.toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "Amount" })).toBeInTheDocument();

    const expectedReceiptHref = `/${MAEARTH_DID}/receipt/3rec1`;
    const dateLink = within(table).getByRole("link", {
      name: "View receipt from 19 Nov 2026, 08:42 UTC",
    });
    expect(dateLink).toHaveAttribute("href", expectedReceiptHref);
    expect(dateLink).toHaveTextContent("19 Nov");

    const amountLink = within(table).getByRole("link", { name: "$250.00" });
    expect(amountLink).toHaveAttribute("href", expectedReceiptHref);

    expect(within(table).getByRole("link", { name: /Alice Donor/ })).toHaveAttribute(
      "href",
      "/donor.example",
    );
    expect(within(table).getByRole("link", { name: "Watershed Project" })).toHaveAttribute(
      "href",
      `/${RECIPIENT}/project/p1`,
    );
    expect(within(table).getByRole("link", { name: "Ma Earth" })).toHaveAttribute(
      "href",
      "/maearth.com",
    );

    const txLink = within(table).getByRole("link", { name: /Celo/ });
    expect(txLink).toHaveAttribute("href", `https://celoscan.io/tx/${TX_ID}`);
    expect(txLink).toHaveAttribute("target", "_blank");
    expect(txLink).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("falls back to a Receipt label and generic date aria-label when amount and date are absent", () => {
    renderWithQuery(
      <Ledger
        filter={{ from: DONOR }}
        initial={{
          items: [
            sampleRow({
              uri: `at://${DONOR}/org.hypercerts.funding.receipt/3inkind`,
              recorderDid: DONOR,
              amount: null,
              shortDateLabel: null,
              dateTimeLabel: null,
            }),
          ],
          cursor: null,
          confirmationCapped: false,
        }}
        omit={["from"]}
        empty="No funding given yet"
      />,
    );

    const expectedReceiptHref = `/${DONOR}/receipt/3inkind`;
    const dateLink = screen.getByRole("link", { name: "View funding receipt" });
    expect(dateLink).toHaveAttribute("href", expectedReceiptHref);
    expect(dateLink).toHaveTextContent("—");

    const receiptLink = screen.getByRole("link", { name: "Receipt" });
    expect(receiptLink).toHaveAttribute("href", expectedReceiptHref);
    expect(screen.getByRole("link", { name: /Forest Org/ })).toHaveAttribute(
      "href",
      "/org.example",
    );
  });

  it("renders anonymous and shortened wallet parties plus recipient and mutual provenance labels", () => {
    const wallet = "0x1234567890abcdef1234567890abcdef12345678";
    renderWithQuery(
      <Ledger
        filter={{ to: RECIPIENT }}
        initial={{
          items: [
            sampleRow({
              uri: `at://${RECIPIENT}/org.hypercerts.funding.receipt/3anon`,
              from: { kind: "anonymous" },
              fromActor: null,
              provenance: "recipient",
              type: null,
              transaction: null,
            }),
            sampleRow({
              uri: `at://${DONOR}/org.hypercerts.funding.receipt/3wallet`,
              from: { kind: "text", value: wallet },
              fromActor: null,
              provenance: "both",
              type: "Grant",
              transaction: null,
            }),
          ],
          cursor: null,
          confirmationCapped: false,
        }}
        omit={["to", "for"]}
        empty="No funding received yet"
      />,
    );

    expect(screen.getByText("Anonymous")).toBeInTheDocument();
    expect(screen.getByText("Recorded by recipient")).toBeInTheDocument();
    expect(screen.getByText("0x1234…5678")).toHaveAttribute("title", wallet);
    expect(screen.getByText("confirmed by both sides")).toBeInTheDocument();
  });

  // Otherwise "recorded by recipient" reads as a finding, when nobody could check.
  it("says so when senders' confirmations couldn't all be checked, and only then", () => {
    const ledger = (confirmationCapped: boolean) => (
      <Ledger
        filter={{ to: RECIPIENT }}
        initial={{ items: [sampleRow()], cursor: null, confirmationCapped }}
        omit={["to"]}
        empty="No funding received yet"
      />
    );
    const capped = renderWithQuery(ledger(true));
    expect(screen.getByText(/couldn't check every sender's confirmation/)).toBeInTheDocument();
    capped.unmount();

    renderWithQuery(ledger(false));
    expect(screen.getByRole("table", { name: "Funding receipts" })).toBeInTheDocument();
    expect(
      screen.queryByText(/couldn't check every sender's confirmation/),
    ).not.toBeInTheDocument();
  });
});
