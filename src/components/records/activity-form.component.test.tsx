import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityDraft, SaveActivityResult } from "@/actions/activity";
import { imageLimits } from "@/lib/forms/activity-rules";
import { IMAGE_CROP_PRESETS } from "@/lib/images/image-crop";
import { ActivityForm, type StoredActivity } from "./activity-form";

const mocks = {
  push: vi.fn<(href: string) => void>(),
  toast: vi.fn<(message: string) => void>(),
  updateActivity:
    vi.fn<
      (
        uri: string,
        cid: string,
        draft: ActivityDraft,
        kept: { description: boolean; workScope: boolean },
      ) => Promise<SaveActivityResult>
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
    uri: string,
    cid: string,
    draft: ActivityDraft,
    kept: { description: boolean; workScope: boolean },
  ) => mocks.updateActivity(uri, cid, draft, kept),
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

const ACTIVITY: StoredActivity = {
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
  it("shows the server's error on the contributor row at fault, and clears it on retry", async () => {
    mocks.updateActivity
      .mockResolvedValueOnce({
        ok: false,
        message: "Couldn't save the activity.",
        fields: {
          contributors: "This activity has too many linked contributor records.",
          "contributors[0].identity": "No account has this handle.",
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        href: `/${REPO}/activities/3lactivity1`,
        indexed: true,
      });

    const { user } = renderWithQuery(
      <ActivityForm
        repo={REPO}
        self="alice.bsky.social"
        selfName={null}
        places={[]}
        cancelHref="/work"
        activity={ACTIVITY}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Couldn't save the activity.")).toBeInTheDocument();
    expect(screen.getByText("No account has this handle.")).toBeInTheDocument();
    expect(screen.getByText(/too many linked contributor records/)).toBeInTheDocument();
    expect(mocks.push).not.toHaveBeenCalled();

    // Saving again as it is must not stop at the server's last answer.
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(screen.queryByText("No account has this handle.")).not.toBeInTheDocument();
    expect(mocks.updateActivity).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledWith(`/${REPO}/activities/3lactivity1`);
  });

  it("caps the cover crop preset maxBytes within smallImage maxSize (5 MiB)", () => {
    expect(imageLimits.maxSize).not.toBeNull();
    expect(IMAGE_CROP_PRESETS.cover.maxBytes).toBeLessThanOrEqual(imageLimits.maxSize as number);
  });
});
