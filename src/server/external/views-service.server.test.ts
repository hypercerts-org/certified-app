import { describe, expect, it, vi } from "vitest";
import { callView } from "./views-service";

const AUTHOR = "did:plc:author222222222222222222";
const SUBJECT = "did:plc:subject33333333333333333";

describe("callView", () => {
  it("sends a public account scope directly with no-store and redirect error", async () => {
    const body = { actors: [AUTHOR, SUBJECT] };
    const result = { accounts: [{ did: AUTHOR }, { did: SUBJECT }] };
    const fetchMock = vi.fn(async (_url: URL, _init: RequestInit) => Response.json(result));
    vi.stubGlobal("fetch", fetchMock);

    await expect(callView("getAccountStats", body)).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url.pathname).toBe("/xrpc/org.hypercerts.view.getAccountStats");
    expect(init).toMatchObject({
      method: "POST",
      cache: "no-store",
      redirect: "error",
      body: JSON.stringify(body),
    });
    expect(init.headers).toEqual({
      "content-type": "application/json",
      accept: "application/json",
    });
  });

  it("surfaces an invalid portfolio cursor without retrying or returning empty projects", async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: "InvalidCursor" }, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      callView("getPortfolio", { actors: [AUTHOR], trustedRecorders: [], cursor: "old" }),
    ).rejects.toMatchObject({ status: 400, code: "InvalidCursor" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
