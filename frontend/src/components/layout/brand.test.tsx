import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Brand } from "./brand";

// 样式是否生效由真实浏览器量；这里只盯契约：字体子集的地址、兜底和主题分支不能被顺手改掉。
const css = readFileSync(
  path.join(process.cwd(), "src", "components", "layout", "brand.css"),
  "utf8",
);

describe("Brand 站点入口", () => {
  it("印章固定是「信珺」，不跟着站点名称变；右边是站点名称", () => {
    render(<Brand title="心与君" />);
    const brand = screen.getByRole("link", { name: /^信珺\s*心与君$/ });
    expect(brand).toHaveAttribute("href", "/");
    // 名称就是看得见的文字，不另起 aria-label。
    expect(brand).not.toHaveAttribute("aria-label");
    expect(brand.querySelector(".brand-seal")?.textContent).toBe("信珺");

    render(<Brand title="随便改成什么都行" />);
    const seals = document.querySelectorAll(".brand-seal");
    expect(seals).toHaveLength(2);
    for (const seal of seals) expect(seal.textContent).toBe("信珺");
  });

  it("没有 JavaScript 时，静态标记里印章和站点名称都在", () => {
    const html = renderToStaticMarkup(<Brand title="心与君" />);
    expect(html).toContain('class="brand-seal');
    expect(html).toContain("信</span><span>珺");
    expect(html).toContain("心与君");
  });

  it("标识字体随站自带：声明了子集、系统宋体兜底，深色主题另有投影", () => {
    expect(css).toMatch(/@font-face\s*{[^}]*font-family:\s*"Xinjun Seal"/);
    expect(css).toContain(
      'url("/fonts/xinjun-seal-700.woff2") format("woff2")',
    );
    expect(css).toMatch(/font-display:\s*swap/);
    expect(css).toMatch(
      /\.brand-seal\s*{[^}]*font-family:\s*"Xinjun Seal",\s*"Songti SC"/,
    );
    expect(css).toMatch(/\[data-theme="dark"\]\s+\.brand-seal\s*{/);
  });
});
