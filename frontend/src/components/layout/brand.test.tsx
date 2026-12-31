import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Brand } from "./brand";
import { JUN_PATH, XIN_PATH } from "./brand-seal-paths";

const read = (...parts: string[]) =>
  readFileSync(path.join(process.cwd(), ...parts));

describe("Brand 站点入口", () => {
  it("印章固定是「信珺」，不跟着站点名称变；右边是站点名称", () => {
    render(<Brand title="心与君" />);
    const brand = screen.getByRole("link", { name: /^信珺\s*心与君$/ });
    expect(brand).toHaveAttribute("href", "/");
    // 名称就是看得见的文字，不另起 aria-label。
    expect(brand).not.toHaveAttribute("aria-label");

    render(<Brand title="随便改成什么都行" />);
    const seals = document.querySelectorAll("svg[viewBox='0 0 1000 1000']");
    expect(seals).toHaveLength(2);
    for (const seal of seals) {
      expect(seal).toHaveAttribute("aria-hidden", "true");
      expect(seal.querySelectorAll("path")).toHaveLength(2);
    }
  });

  it("印章是内联矢量图：印框 + 两个字形路径，颜色跟 currentColor，不依赖字体或外部资源", () => {
    const { container } = render(<Brand title="心与君" />);
    const seal = container.querySelector("svg[viewBox='0 0 1000 1000']");
    const frame = seal?.querySelector("rect");
    expect(frame).toHaveAttribute("stroke", "currentColor");
    expect(frame).toHaveAttribute("fill", "none");
    const paths = [...(seal?.querySelectorAll("path") ?? [])];
    expect(paths.map((p) => p.getAttribute("d"))).toEqual([XIN_PATH, JUN_PATH]);
    // 两个字形各自落在印面的上半和下半。
    expect(paths[0].getAttribute("transform")).toContain("translate(500 265)");
    expect(paths[1].getAttribute("transform")).toContain("translate(500 735");
    expect(seal?.querySelector("text, image, use")).toBeNull();
  });

  it("没有 JavaScript 时，静态标记里印章和站点名称都在", () => {
    const html = renderToStaticMarkup(<Brand title="心与君" />);
    expect(html).toContain('viewBox="0 0 1000 1000"');
    expect(html).toContain(XIN_PATH.slice(0, 40));
    expect(html).toContain(JUN_PATH.slice(0, 40));
    expect(html).toContain("信珺");
    expect(html).toContain("心与君");
  });

  it("标签页和应用图标文件齐全，和多尺寸 favicon 一起由 scripts/brand/make-icons.mjs 生成", () => {
    for (const name of [
      "icon-16.png",
      "icon-32.png",
      "icon-180.png",
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
    ]) {
      const png = read("public", "assets", "icons", name);
      expect(png.subarray(1, 4).toString("latin1"), name).toBe("PNG");
    }
    const ico = read("src", "app", "favicon.ico");
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(6);
  });
});
