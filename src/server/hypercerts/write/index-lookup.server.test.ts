import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
}));

vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { lookupIndexed } from "./index-lookup";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("lookupIndexed", () => {
  it("returns found with the value when the index returns a match", async () => {
    const result = await lookupIndexed(
      async () => ({ uri: "at://did:plc:abc/app.certified.graph.follow/1" }),
      "[follow] index check failed",
    );

    expect(result).toEqual({
      status: "found",
      value: { uri: "at://did:plc:abc/app.certified.graph.follow/1" },
    });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("returns absent when the index answers null or undefined", async () => {
    expect(await lookupIndexed(async () => null, "[follow] index check failed")).toEqual({
      status: "absent",
    });
    expect(await lookupIndexed(async () => undefined, "[follow] index check failed")).toEqual({
      status: "absent",
    });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("returns unavailable and logs when the index throws instead of treating failure as absent", async () => {
    const err = new Error("index timeout");
    const result = await lookupIndexed(
      async () => {
        throw err;
      },
      "[follow] index check failed",
      { actor: "did:plc:abc" },
    );

    expect(result).toEqual({ status: "unavailable", cause: err });
    expect(mocks.logError).toHaveBeenCalledWith("[follow] index check failed", err, {
      actor: "did:plc:abc",
    });
  });
});
