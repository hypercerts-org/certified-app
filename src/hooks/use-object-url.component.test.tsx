import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useObjectUrl } from "@/hooks/use-object-url";

function Preview({ file }: { file: Blob | null }) {
  const url = useObjectUrl(file);
  return <p>{url ?? "none"}</p>;
}

function stubObjectUrls() {
  let seq = 0;
  const create = vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    seq += 1;
    return `blob:preview-${seq}`;
  });
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  return { create, revoke };
}

describe("useObjectUrl", () => {
  it("returns null without creating or revoking an object URL when file is null", () => {
    const { create, revoke } = stubObjectUrls();

    render(<Preview file={null} />);

    expect(screen.getByText("none")).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
  });

  it("creates an object URL, revokes previous URLs on file change or clearing, and revokes on unmount", () => {
    const { create, revoke } = stubObjectUrls();
    const first = new Blob(["first"], { type: "image/png" });
    const second = new Blob(["second"], { type: "image/png" });
    const third = new Blob(["third"], { type: "image/png" });

    const { rerender, unmount } = render(<Preview file={first} />);
    expect(screen.getByText("blob:preview-1")).toBeInTheDocument();
    expect(create).toHaveBeenCalledExactlyOnceWith(first);
    expect(revoke).not.toHaveBeenCalled();

    rerender(<Preview file={second} />);
    expect(screen.getByText("blob:preview-2")).toBeInTheDocument();
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:preview-1");
    expect(create).toHaveBeenLastCalledWith(second);

    rerender(<Preview file={null} />);
    expect(screen.getByText("none")).toBeInTheDocument();
    expect(revoke).toHaveBeenCalledWith("blob:preview-2");
    expect(create).toHaveBeenCalledTimes(2);

    rerender(<Preview file={third} />);
    expect(screen.getByText("blob:preview-3")).toBeInTheDocument();

    unmount();
    expect(revoke).toHaveBeenCalledWith("blob:preview-3");
    expect(revoke).toHaveBeenCalledTimes(3);
  });

  it("remains StrictMode-safe by keeping the final effect's object URL active until unmount", () => {
    const { create, revoke } = stubObjectUrls();
    const file = new Blob(["strict"], { type: "image/png" });

    const { unmount } = render(
      <StrictMode>
        <Preview file={file} />
      </StrictMode>,
    );

    expect(create).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:preview-1");
    expect(screen.getByText("blob:preview-2")).toBeInTheDocument();

    unmount();
    expect(revoke).toHaveBeenCalledWith("blob:preview-2");
    expect(revoke).toHaveBeenCalledTimes(2);
  });
});
