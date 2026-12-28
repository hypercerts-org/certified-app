import { describe, expect, it } from "vitest";
import { withoutTrailingSlashes } from "./safe-url";

describe("withoutTrailingSlashes", () => {
  it("drops only the slashes a value ends with", () => {
    expect(withoutTrailingSlashes("example.org/")).toBe("example.org");
    expect(withoutTrailingSlashes("example.org/about///")).toBe("example.org/about");
    expect(withoutTrailingSlashes("example.org//about")).toBe("example.org//about");
    expect(withoutTrailingSlashes("example.org/?q=/")).toBe("example.org/?q=");
    expect(withoutTrailingSlashes("///")).toBe("");
    expect(withoutTrailingSlashes("")).toBe("");
  });

  it("takes no longer for a long run of slashes that isn't at the end", () => {
    // A record's URL of this shape stalled the render under `/\/+$/`, which
    // retried from every slash: seconds at this length, minutes beyond it.
    const url = `https://a.io/${"/".repeat(100_000)}?`;
    const started = performance.now();
    expect(withoutTrailingSlashes(url)).toBe(url);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
