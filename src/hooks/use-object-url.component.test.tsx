import { render, screen } from "@testing-library/react";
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
});
