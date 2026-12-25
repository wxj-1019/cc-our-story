import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Pagination } from "@/components/ui/pagination";

function renderPagination(page: number, totalPages: number) {
  render(
    <Pagination page={page} totalPages={totalPages} basePath="/moments" />,
  );
  return screen.queryByRole("navigation", { name: "翻页" });
}

/** 翻页器里所有链接的 [文字, 地址]。只有图标的上一页、下一页文字是空串。 */
const links = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);

describe("Pagination", () => {
  it("只有一页时什么都不显示", () => {
    expect(renderPagination(1, 1)).toBeNull();
    expect(renderPagination(1, 0)).toBeNull();
  });

  it("当前页在中间：上一页、首尾和当前页左右各两页、下一页，地址正确", () => {
    const nav = renderPagination(5, 12);
    if (!nav) throw new Error("翻页器不存在");

    expect(links(nav)).toEqual([
      ["", "/moments?page=4"],
      ["1", "/moments"],
      ["3", "/moments?page=3"],
      ["4", "/moments?page=4"],
      ["6", "/moments?page=6"],
      ["7", "/moments?page=7"],
      ["12", "/moments?page=12"],
      ["", "/moments?page=6"],
    ]);
    // 图标按钮有给读屏看的名字。
    expect(within(nav).getByRole("link", { name: "上一页" })).toHaveAttribute(
      "href",
      "/moments?page=4",
    );
    expect(within(nav).getByRole("link", { name: "下一页" })).toHaveAttribute(
      "href",
      "/moments?page=6",
    );
  });

  it("当前页不是链接，标明「当前所在页」；第 1 页就是栏目本身，不带参数", () => {
    const nav = renderPagination(2, 3);
    if (!nav) throw new Error("翻页器不存在");

    const current = within(nav).getByText("2");
    expect(current.tagName).toBe("SPAN");
    expect(current).toHaveAttribute("aria-current", "page");
    expect(links(nav)).toEqual([
      ["", "/moments"],
      ["1", "/moments"],
      ["3", "/moments?page=3"],
      ["", "/moments?page=3"],
    ]);
  });

  // 第 1 页和最后一页本身就在页码里，不再另设「首页」「尾页」：同一个目标不出现两次。
  it("在第一页：没有「上一页」，第 1 页标成了当前页", () => {
    const nav = renderPagination(1, 12);
    if (!nav) throw new Error("翻页器不存在");

    expect(within(nav).queryByRole("link", { name: "上一页" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "首页" })).toBeNull();
    expect(
      within(nav).getByRole("link", { name: "下一页" }),
    ).toBeInTheDocument();
    expect(within(nav).getByText("1")).toHaveAttribute("aria-current", "page");
  });

  it("在最后一页：没有「下一页」", () => {
    const nav = renderPagination(12, 12);
    if (!nav) throw new Error("翻页器不存在");

    expect(within(nav).queryByRole("link", { name: "下一页" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "尾页" })).toBeNull();
    expect(
      within(nav).getByRole("link", { name: "上一页" }),
    ).toBeInTheDocument();
    expect(within(nav).getByText("12")).toHaveAttribute("aria-current", "page");
  });

  it("窄屏上收起来的页码不交给读屏，替它出现的省略号也不读出来", () => {
    render(<Pagination page={5} totalPages={12} basePath="/moments" />);
    const nav = screen.getByRole("navigation", { name: "翻页" });

    expect(
      within(nav).getByRole("link", { name: "3" }).closest("li"),
    ).toHaveClass("hidden", "sm:block");
    const gaps = within(nav).getAllByText("…");
    expect(gaps.length).toBeGreaterThan(0);
    expect(
      gaps.every((gap) => gap.getAttribute("aria-hidden") === "true"),
    ).toBe(true);
  });
});
