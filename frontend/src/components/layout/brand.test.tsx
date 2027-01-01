import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Brand } from "./brand";
import { BRAND_MOUNTAIN_PATH, BRAND_RIVER_PATH } from "./brand-mark";

const read = (...parts: string[]) =>
  readFileSync(path.join(process.cwd(), ...parts));

describe("Brand 站点入口", () => {
  it("标识固定是「信珺」，右边是站点名称；「山水相依」由山、水、暖日组成", () => {
    render(<Brand title="心与君" />);
    const brand = screen.getByRole("link", { name: /^信珺\s*心与君$/ });
    expect(brand).toHaveAttribute("href", "/");
    expect(brand).not.toHaveAttribute("aria-label");

    render(<Brand title="随便改成什么都行" />);
    const seals = document.querySelectorAll(
      "svg[data-brand='landscape'][viewBox='0 0 1000 1000']",
    );
    expect(seals).toHaveLength(2);
    for (const seal of seals) {
      expect(seal).toHaveAttribute("aria-hidden", "true");
      expect(seal).toHaveAttribute("focusable", "false");
      expect(seal.querySelectorAll("path")).toHaveLength(4);
      expect(seal.querySelectorAll("circle")).toHaveLength(1);
    }
  });

  it("山水相依是原创内联矢量：印框、山脊、河流、雾气与暖日，主色跟 currentColor", () => {
    const { container } = render(<Brand title="心与君" />);
    const seal = container.querySelector("svg[data-brand='landscape']");
    const frame = seal?.querySelector("rect");
    expect(frame).toHaveAttribute("x", "58");
    expect(frame).toHaveAttribute("width", "884");
    expect(frame).toHaveAttribute("rx", "236");
    expect(frame).toHaveAttribute("stroke", "currentColor");
    expect(frame).toHaveAttribute("stroke-width", "var(--seal-frame, 46)");
    expect(frame).toHaveAttribute("fill", "none");

    const sun = seal?.querySelector("circle");
    expect(sun).toHaveAttribute("cx", "664");
    expect(sun).toHaveAttribute("cy", "276");
    expect(sun).toHaveAttribute("r", "76");
    expect(sun).toHaveAttribute("fill", "var(--brand-sun)");

    const mountain = seal?.querySelector("[data-part='mountain']");
    expect(mountain).toHaveAttribute("d", BRAND_MOUNTAIN_PATH);
    expect(mountain).toHaveAttribute("fill", "none");
    expect(mountain).toHaveAttribute("stroke", "currentColor");
    expect(mountain).toHaveAttribute("stroke-width", "54");
    expect(mountain).toHaveAttribute("stroke-linecap", "round");
    expect(mountain).toHaveAttribute("stroke-linejoin", "round");

    const river = seal?.querySelector("[data-part='river']");
    expect(river).toHaveAttribute("d", BRAND_RIVER_PATH);
    expect(river).toHaveAttribute("fill", "none");
    expect(river).toHaveAttribute("stroke", "var(--brand-river)");
    expect(river).toHaveAttribute("stroke-width", "48");
    expect(river).toHaveAttribute("stroke-linecap", "round");
    expect(seal?.querySelector("[data-part='mist']")).toHaveAttribute(
      "opacity",
      ".35",
    );
    expect(seal?.querySelector("text, image, use")).toBeNull();
  });

  it("没有 JavaScript 时，静态标记里山水与站点名称都在", () => {
    const html = renderToStaticMarkup(<Brand title="心与君" />);
    expect(html).toContain('viewBox="0 0 1000 1000"');
    expect(html).toContain(BRAND_MOUNTAIN_PATH);
    expect(html).toContain(BRAND_RIVER_PATH);
    expect(html).toContain("信珺");
    expect(html).toContain("心与君");
  });

  it("图标生成器与页面共用同一组山水几何，不再各自维护字形", () => {
    const generator = read("scripts", "brand", "make-icons.mjs").toString(
      "utf8",
    );
    expect(generator).toContain("brand-mark.ts");
    expect(generator).toContain("BRAND_MOUNTAIN_PATH");
    expect(generator).toContain("BRAND_RIVER_PATH");
    expect(generator).not.toContain("brand-seal-paths.ts");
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
