import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryForm } from "./query-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

afterEach(() => cleanup());

function renderForm() {
  const push = vi.fn();
  vi.mocked(useRouter).mockReturnValue({ push } as never);
  render(
    <QueryForm basePath="/items" aria-label="筛选">
      <select name="kind" defaultValue="">
        <option value="">全部</option>
        <option value="photo">照片</option>
      </select>
      <input name="year" defaultValue="2026" />
      <input name="empty" defaultValue="" />
      <input type="hidden" name="mode" value="lunar" />
      <button type="submit">看</button>
    </QueryForm>,
  );
  return push;
}

describe("QueryForm", () => {
  it("没有脚本时就是一张普通的 GET 表单", () => {
    renderForm();

    const form = screen.getByRole("form", { name: "筛选" });
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/items");
    expect(screen.getByRole("button", { name: "看" })).toHaveAttribute(
      "type",
      "submit",
    );
  });

  it("有脚本时拦下提交，只带着有值的项去，页面不滚回顶部", async () => {
    const push = renderForm();

    await userEvent.selectOptions(screen.getByRole("combobox"), "photo");
    await userEvent.click(screen.getByRole("button", { name: "看" }));

    expect(push).toHaveBeenCalledWith(
      "/items?kind=photo&year=2026&mode=lunar",
      { scroll: false },
    );
  });

  it("清掉能清的项以后，只剩下一直有值的隐藏项", async () => {
    const push = renderForm();

    await userEvent.clear(screen.getByDisplayValue("2026"));
    await userEvent.click(screen.getByRole("button", { name: "看" }));

    expect(push).toHaveBeenCalledWith("/items?mode=lunar", { scroll: false });
  });
});
