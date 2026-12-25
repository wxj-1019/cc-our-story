import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// 浏览器环境里 import.meta.url 不是文件地址，按工作目录找（vitest 在 frontend/ 下跑）。
const css = readFileSync(
  path.join(process.cwd(), "src", "app", "globals.css"),
  "utf8",
);

/** 一段样式块里的「变量: 值」，顺序不管。 */
function declarations(block: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    result.set(name, value.trim());
  }
  return result;
}

function blockAfter(marker: string): string {
  const start = css.indexOf(marker);
  expect(start, `样式里找不到「${marker}」`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < css.length; index++) {
    if (css[index] === "{") depth += 1;
    if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, index);
    }
  }
  throw new Error(`「${marker}」这一块没有收尾`);
}

describe("globals.css 的深色", () => {
  it("写明 data-theme=dark 时和「脚本还没写、系统是深色」时用的是同一套变量", () => {
    // 带「 {」是为了跳过 dark 变体里也出现的那一处。
    const declared = declarations(blockAfter('[data-theme="dark"] {'));
    const fallback = declarations(blockAfter("html:not([data-theme]) {"));

    expect(declared.size).toBeGreaterThan(20);
    expect([...fallback.entries()]).toEqual([...declared.entries()]);
  });

  it("深色变量包住了浅色用到的每一个变量", () => {
    // --radius 是尺寸，不随配色变。
    const colors = (block: string) =>
      [...declarations(block).keys()].filter((name) => name !== "--radius");
    const light = colors(blockAfter(":root {"));
    const dark = colors(blockAfter('[data-theme="dark"] {'));

    expect(dark.sort()).toEqual(light.sort());
  });

  it("dark: 变体在两种情况下都生效", () => {
    const variant = blockAfter("@custom-variant dark");

    expect(variant).toContain('[data-theme="dark"]');
    expect(variant).toContain("@media (prefers-color-scheme: dark)");
    expect(variant).toContain("html:not([data-theme])");
  });

  it("body 没有颜色过渡：它只会把首屏的主题切换拖成一段发灰的画面", () => {
    const body = blockAfter("\n  body {");

    expect(body).toContain("bg-background");
    expect(body).not.toContain("transition");
  });

  it("脚本还没写到之前，系统是深色时浏览器界面也按深色画", () => {
    const base = blockAfter("@layer base {");

    expect(base).toContain("html:not([data-theme])");
    expect(base).toMatch(
      /@media \(prefers-color-scheme: dark\) \{\s*html:not\(\[data-theme\]\) \{\s*color-scheme: dark;/,
    );
  });
});
