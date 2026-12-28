import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { InNumbers } from "./record-rail";

vi.mock("@/server/hypercerts/queries", () => ({}));
vi.mock("@/components/ui/intent-link", () => ({ IntentLink: "a" }));

const empty = {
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

it("hides an empty rail even if the ledger has an unpriced entry", () => {
  expect(renderToStaticMarkup(<InNumbers stats={[]} funding={empty} base="/org" />)).toBe("");
});

it("labels self-reports separately and prefers confirmed funding when both exist", () => {
  const claim = {
    ...empty,
    recipientOnlyGifts: 1,
    recipientOnlyTotals: [{ currency: "USD", amount: "$900.00" }],
  };
  const self = renderToStaticMarkup(<InNumbers stats={[]} funding={claim} base="/org" />);
  expect(self).toContain("Self-reported");
  expect(self).toContain("$900.00");
  expect(self).not.toContain("Received");

  const both = { ...claim, gifts: 1, totals: [{ currency: "USD", amount: "$10.00" }] };
  const received = renderToStaticMarkup(
    <InNumbers stats={[]} funding={both} base="/org/project" />,
  );
  expect(received).toContain('href="/org/project/funding"');
  expect(received).toContain("Received");
  expect(received).toContain("$10.00");
  expect(received).not.toContain("$900.00");
});
