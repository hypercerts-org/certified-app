import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityDraft } from "@/actions/activity";
import { imageLimits } from "@/lib/forms/activity-rules";
import { IMAGE_CROP_PRESETS } from "@/lib/images/image-crop";
import { type ActivityEditing, ActivityForm } from "./activity-form";
import type { PublishResult } from "./record-form";

const mocks = {
  push: vi.fn<(href: string) => void>(),
  toast: vi.fn<(message: string) => void>(),
  updateActivity:
    vi.fn<
      (
        repo: string,
        rkey: string,
        cid: string,
        draft: ActivityDraft,
        kept: { description: boolean; workScope: boolean },
      ) => Promise<PublishResult>
    >(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: (message: string) => mocks.toast(message),
}));

vi.mock("@/actions/activity", () => ({
  updateActivity: (
    repo: string,
    rkey: string,
    cid: string,
    draft: ActivityDraft,
    kept: { description: boolean; workScope: boolean },
  ) => mocks.updateActivity(repo, rkey, cid, draft, kept),
}));

vi.mock("@/components/accounts/actor-picker", () => ({
  ActorPicker: ({
    id,
    label,
    value,
    onChange,
    onBlur,
  }: {
    id?: string;
    label?: string;
    value: string;
    onChange: (next: string) => void;
    onBlur?: () => void;
  }) => (
    <input
      id={id}
      aria-label={label ?? "Contributor"}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      onBlur={onBlur}
    />
  ),
}));

vi.mock("@/components/maps/location-picker", () => ({
  LocationField: ({ label }: { label: string }) => <div>{label}</div>,
}));

const REPO = "did:plc:activityowner11111111111";

const EDITING: ActivityEditing = {
  uri: `at://${REPO}/org.hypercerts.claim.activity/3lactivity1`,
  cid: "bafyreiactivitycid1",
  kept: { description: false, workScope: false, contributors: 0, locations: 0 },
  initial: {
    title: "Riverbank Clean-up",
    shortDescription: "Cleared 400kg of plastic from the estuary.",
    description: "",
    image: null,
    startDate: "",
    endDate: "",
    workScope: "",
    contributors: [{ identity: "alice.bsky.social", role: "Lead", share: "1" }],
    location: null,
  },
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("ActivityForm", () => {
  it("renders server fields.contributors errors and clears them on retry", async () => {
    mocks.updateActivity
      .mockResolvedValueOnce({
        ok: false,
        message: "Couldn't save the activity.",
        fields: {
          contributors:
            "This activity has too many linked contributor records to change contributors here.",
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        href: `/${REPO}/activities/3lactivity1`,
        done: "Changes saved",
      });

    const { user } = renderWithQuery(
      <ActivityForm
        repo={REPO}
        self="alice.bsky.social"
        selfName={null}
        places={[]}
        cancelHref="/work"
        editing={EDITING}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText(
        "This activity has too many linked contributor records to change contributors here.",
      ),
    ).toBeInTheDocument();

    // Retrying clears the stale contributors error and submits again.
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      screen.queryByText(
        "This activity has too many linked contributor records to change contributors here.",
      ),
    ).not.toBeInTheDocument();
    expect(mocks.updateActivity).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledWith(`/${REPO}/activities/3lactivity1`);
  });

  it("caps the cover crop preset maxBytes within smallImage maxSize (5 MiB)", () => {
    expect(imageLimits.maxSize).not.toBeNull();
    expect(IMAGE_CROP_PRESETS.cover.maxBytes).toBeLessThanOrEqual(imageLimits.maxSize as number);
  });
});
