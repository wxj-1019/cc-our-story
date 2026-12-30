import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BackupDownloads } from "./backup-downloads";
import { apiDownload } from "@/lib/client-api";

vi.mock("@/lib/client-api", () => ({ apiDownload: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  vi.mocked(apiDownload).mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn(() => "blob:backup"),
      revokeObjectURL: vi.fn(),
    }),
  );
});

describe("备份下载", () => {
  it("内容导出取得 ZIP 后用响应里的文件名下载", async () => {
    vi.mocked(apiDownload).mockResolvedValue(
      new Response(new Blob(["zip"]), {
        status: 200,
        headers: {
          "content-type": "application/zip",
          "content-disposition":
            'attachment; filename="cc-our-story-export.zip"',
        },
      }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    render(<BackupDownloads />);

    await userEvent.click(screen.getByRole("button", { name: "导出可读内容" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(apiDownload).toHaveBeenCalledWith("/api/v1/admin/backup/export");
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it("完整备份失败时显示原因，按钮可以再试", async () => {
    const { ApiError } = await import("@/lib/api-error");
    vi.mocked(apiDownload).mockRejectedValue(
      new ApiError(500, "磁盘空间不足，稍后再试。"),
    );
    render(<BackupDownloads />);

    await userEvent.click(screen.getByRole("button", { name: "下载完整备份" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("磁盘空间不足，稍后再试。"),
    );
    expect(screen.getByRole("button", { name: "下载完整备份" })).toBeEnabled();
  });
});
