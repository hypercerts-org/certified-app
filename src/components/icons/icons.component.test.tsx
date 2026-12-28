import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_STROKE_WIDTH, Shield } from "./index";

describe("Certified icons accessibility and sizing", () => {
  it("hides decorative icons from assistive technology by default", () => {
    const { container } = render(<Shield />);

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).not.toHaveAttribute("role");
    expect(svg).toHaveAttribute("width", "24");
    expect(svg).toHaveAttribute("height", "24");
    expect(svg).toHaveAttribute("stroke-width", String(DEFAULT_STROKE_WIDTH));
  });

  it("exposes role=img and an accessible name when given a title", () => {
    render(<Shield title="Verified organization" />);

    const img = screen.getByRole("img", { name: "Verified organization" });
    expect(img).not.toHaveAttribute("aria-hidden");
    expect(img.querySelector("title")).toHaveTextContent("Verified organization");
  });

  it("exposes role=img when given aria-label or aria-labelledby", () => {
    render(
      <div>
        <Shield aria-label="Security badge" />
        <span id="org-shield-label">Organization protection</span>
        <Shield aria-labelledby="org-shield-label" />
      </div>,
    );

    const byLabel = screen.getByRole("img", { name: "Security badge" });
    expect(byLabel).not.toHaveAttribute("aria-hidden");

    const byLabelledBy = screen.getByRole("img", { name: "Organization protection" });
    expect(byLabelledBy).not.toHaveAttribute("aria-hidden");
  });

  it("keeps stroke weight visually constant when absoluteStrokeWidth is enabled", () => {
    const { container } = render(<Shield size={12} strokeWidth={1.5} absoluteStrokeWidth />);

    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("width", "12");
    expect(svg).toHaveAttribute("height", "12");
    expect(svg).toHaveAttribute("stroke-width", "3");
  });
});
