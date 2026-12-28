import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ReceiptRow } from "@/server/hypercerts/queries";
import { MAEARTH_DID } from "@/server/hypercerts/views";

vi.mock("@/components/ui/intent-link", () => ({
  IntentLink: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    className?: string;
    "aria-label"?: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@hypercerts-org/ui-react", () => ({
  Banner: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  IdentityLink: ({ name, href }: { name: string; href: string }) => <a href={href}>{name}</a>,
}));

const { Ledger } = await import("./receipts");

const RECIPIENT = "did:plc:recipient111111111111111";
const DONOR = "did:plc:donor111111111111111111111";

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
      id: `0x${"ab".repeat(32)}`,
      short: "0xabab…abab",
      href: `https://celoscan.io/tx/0x${"ab".repeat(32)}`,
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

function renderLedger(node: ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>,
  );
}

describe("Ledger receipt links", () => {
  it("links every receipt row to its dedicated receipt page while keeping party, target, and tx links intact", () => {
    const html = renderLedger(
      <Ledger
        filter={{ to: RECIPIENT }}
        initial={{ items: [sampleRow()], cursor: null, confirmationCapped: false }}
        omit={["to"]}
        empty="No funding received yet"
      />,
    );

    const expectedReceiptHref = `/${MAEARTH_DID}/receipt/3rec1`;
    expect(html).toContain(`href="${expectedReceiptHref}"`);
    expect(html).toContain("<span>$250.00</span>");
    expect(html).toContain('class="ledger-receipt-chevron"');
    expect(html).toContain(">19 Nov</a>");
    // Existing nested/sibling links stay independent and intact.
    expect(html).toContain('href="/donor.example"');
    expect(html).toContain(`href="/${RECIPIENT}/project/p1"`);
    expect(html).toContain('href="/maearth.com"');
    expect(html).toContain(`href="https://celoscan.io/tx/0x${"ab".repeat(32)}"`);
  });

  it("still links to the receipt page when amount and date are absent", () => {
    const html = renderLedger(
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

    expect(html).toContain(`href="/${DONOR}/receipt/3inkind"`);
    expect(html).toContain("<span>Receipt</span>");
  });

  // Otherwise "recorded by the recipient" reads as a finding, when nobody could check.
  it("says so when senders' confirmations couldn't all be checked", () => {
    const ledger = (confirmationCapped: boolean) =>
      renderLedger(
        <Ledger
          filter={{ to: RECIPIENT }}
          initial={{ items: [sampleRow()], cursor: null, confirmationCapped }}
          omit={["to"]}
          empty="No funding received yet"
        />,
      );
    expect(ledger(true)).toContain("check every sender");
    expect(ledger(false)).not.toContain("check every sender");
  });
});
