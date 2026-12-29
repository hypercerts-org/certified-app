import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getBadgeStats, InNumbers, RecordFacts } from "./record-rail";

const emptyFunding = {
  hasReceipts: true,
  totals: [],
  gifts: 0,
  otherCurrencyGifts: 0,
  namedDonors: 0,
  anonymousGifts: 0,
  recipientOnlyGifts: 0,
  recipientOnlyTotals: [],
  senderRecordedGifts: 0,
  senderRecordedTotals: [],
  recordedBy: [],
};

describe("InNumbers", () => {
  it("renders nothing for an empty rail even if the ledger has an unpriced entry", () => {
    const { container } = render(<InNumbers stats={[]} funding={emptyFunding} base="/org" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("labels self-reported funding separately when no confirmed funding exists", () => {
    const claim = {
      ...emptyFunding,
      recipientOnlyGifts: 1,
      recipientOnlyTotals: [{ currency: "USD", amount: "$900.00" }],
    };

    render(<InNumbers stats={[]} funding={claim} base="/org" />);

    expect(screen.getByRole("heading", { level: 2, name: "In numbers" })).toBeInTheDocument();
    const fundingList = screen.getByRole("list", { name: "Funding" });
    const link = within(fundingList).getByRole("link", { name: /\$900\.00\s*Self-reported/ });
    expect(link).toHaveAttribute("href", "/org/funding");
    expect(screen.queryByText("Received")).not.toBeInTheDocument();
  });

  it("prefers confirmed funding over self-reported claims and links to the funding tab", () => {
    const both = {
      ...emptyFunding,
      gifts: 1,
      totals: [{ currency: "USD", amount: "$10.00" }],
      recipientOnlyGifts: 1,
      recipientOnlyTotals: [{ currency: "USD", amount: "$900.00" }],
    };

    render(<InNumbers stats={[]} funding={both} base="/org/project" />);

    const fundingList = screen.getByRole("list", { name: "Funding" });
    const link = within(fundingList).getByRole("link", { name: /\$10\.00\s*Received/ });
    expect(link).toHaveAttribute("href", "/org/project/funding");
    expect(screen.queryByText("$900.00")).not.toBeInTheDocument();
    expect(screen.queryByText("Self-reported")).not.toBeInTheDocument();
  });

  it("renders stats alongside funding and formats singular or capped badge counts", () => {
    const stats = getBadgeStats({ value: 1, capped: false }, "/org/project");
    render(<InNumbers stats={stats} funding={emptyFunding} base="/org/project" />);

    const statsList = screen.getByRole("list", { name: "In numbers" });
    const badgeLink = within(statsList).getByRole("link", { name: /1\s*Badge$/ });
    expect(badgeLink).toHaveAttribute("href", "/org/project/badges");
    expect(screen.queryByRole("list", { name: "Funding" })).not.toBeInTheDocument();
  });
});

describe("RecordFacts", () => {
  it("shows non-empty facts and the permanent ID while omitting null facts", () => {
    const uri = "at://did:plc:org111111111111111111111/org.hypercerts.collection/p1";
    render(
      <RecordFacts
        title="Project"
        uri={uri}
        facts={[
          ["Created", "19 Nov 2026"],
          ["Location", null],
        ]}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Project" })).toBeInTheDocument();
    expect(screen.getByText("Created")).toBeInTheDocument();
    expect(screen.getByText("19 Nov 2026")).toBeInTheDocument();
    expect(screen.queryByText("Location")).not.toBeInTheDocument();
    expect(screen.getByText("Permanent ID")).toBeInTheDocument();
    expect(screen.getByText(uri)).toBeInTheDocument();
  });
});
