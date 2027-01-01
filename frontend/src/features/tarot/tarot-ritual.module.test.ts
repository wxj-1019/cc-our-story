import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  resolve(process.cwd(), "src/features/tarot/tarot-ritual.module.css"),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

function keyframeBlocks(source: string) {
  const blocks: Array<{ name: string; body: string }> = [];
  const start = /@keyframes\s+([\w-]+)\s*\{/g;
  for (let match = start.exec(source); match; match = start.exec(source)) {
    let depth = 1;
    let end = start.lastIndex;
    while (depth > 0 && end < source.length) {
      if (source[end] === "{") depth++;
      if (source[end] === "}") depth--;
      end++;
    }
    blocks.push({
      name: match[1]!,
      body: source.slice(start.lastIndex, end - 1),
    });
    start.lastIndex = end;
  }
  return blocks;
}

describe("塔罗局部动画契约", () => {
  it("星轨、发牌与翻牌光环都有定义，关键帧只改变 transform / opacity", () => {
    const blocks = keyframeBlocks(css);
    expect(blocks.map((block) => block.name)).toEqual(
      expect.arrayContaining([
        "tarot-hero-orbit",
        "tarot-deal-in",
        "tarot-reveal-aura",
      ]),
    );
    for (const block of blocks) {
      const properties = Array.from(
        block.body.matchAll(/([a-z-]+)\s*:/g),
        (match) => match[1],
      );
      expect(properties.length, `${block.name} 应该有动画帧`).toBeGreaterThan(
        0,
      );
      for (const property of properties) {
        expect(["transform", "opacity"], `${block.name}.${property}`).toContain(
          property,
        );
      }
    }
  });

  it("离屏暂停只改 play-state，不卸载动画节点", () => {
    expect(css).toContain('[data-paused="true"]');
    expect(css).toContain("animation-play-state: paused !important");
    expect(css).toContain("prefers-reduced-motion: no-preference");
  });
});
