import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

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

/** marker 可以是正则：选择器被 prettier 折成两行时，用 \s+ 接上前缀与后半段。 */
function blockAfter(marker: string | RegExp, from = 0): string {
  const start =
    typeof marker === "string"
      ? css.indexOf(marker, from)
      : (() => {
          const at = css.slice(from).search(marker);
          return at < 0 ? -1 : at + from;
        })();
  expect(start, `样式里找不到「${String(marker)}」`).toBeGreaterThanOrEqual(0);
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

/**
 * 轻量规则解析：保留 @media 上下文与层叠先后顺序，让测试断言「哪个选择器在什么条件下
 * 最终拿到什么声明」，而不是数某个字符串出现了几次。支持括号、属性选择器和字符串里的分隔符。
 */
type CssRule = {
  selectors: string[];
  declarations: Map<string, string>;
  media: string[];
  index: number;
};

function canonSelector(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/\(\s*/g, "(")
    .replace(/\s*\)/g, ")")
    .replace(/\s*,\s*/g, ", ")
    .trim();
}

function splitTopLevel(input: string, separator: "," | ";"): string[] {
  const parts: string[] = [];
  let start = 0;
  let parens = 0;
  let brackets = 0;
  let quote: string | null = null;
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(") parens += 1;
    else if (char === ")") parens -= 1;
    else if (char === "[") brackets += 1;
    else if (char === "]") brackets -= 1;
    else if (char === separator && parens === 0 && brackets === 0) {
      parts.push(input.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(input.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

function parseRuleDeclarations(body: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of splitTopLevel(body, ";")) {
    const colon = item.indexOf(":");
    if (colon <= 0) continue;
    const name = item.slice(0, colon).trim();
    const value = item
      .slice(colon + 1)
      .replace(/\s+/g, " ")
      .trim();
    if (value) map.set(name, value);
  }
  return map;
}

function parseCssRules(source: string): CssRule[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];

  function walk(start: number, end: number, media: string[]) {
    let cursor = start;
    while (cursor < end) {
      while (cursor < end && /\s/.test(text[cursor])) cursor += 1;
      if (cursor >= end) break;

      let open = cursor;
      let parens = 0;
      let quote: string | null = null;
      while (open < end) {
        const char = text[open];
        if (quote) {
          if (char === "\\") open += 1;
          else if (char === quote) quote = null;
        } else if (char === '"' || char === "'") {
          quote = char;
        } else if (char === "(") {
          parens += 1;
        } else if (char === ")") {
          parens -= 1;
        } else if ((char === "{" || char === ";") && parens === 0) {
          break;
        }
        open += 1;
      }
      if (open >= end) break;

      const prelude = text.slice(cursor, open).trim();
      if (text[open] === ";") {
        cursor = open + 1;
        continue;
      }

      let depth = 1;
      let close = open + 1;
      let innerQuote: string | null = null;
      for (; close < end && depth > 0; close++) {
        const char = text[close];
        if (innerQuote) {
          if (char === "\\") close += 1;
          else if (char === innerQuote) innerQuote = null;
          continue;
        }
        if (char === '"' || char === "'") innerQuote = char;
        else if (char === "{") depth += 1;
        else if (char === "}") depth -= 1;
      }

      const body = text.slice(open + 1, close - 1);
      if (
        prelude.startsWith("@media") ||
        prelude.startsWith("@supports") ||
        prelude.startsWith("@layer")
      ) {
        walk(open + 1, close - 1, [
          ...media,
          prelude.replace(/\s+/g, " ").trim(),
        ]);
      } else if (!prelude.startsWith("@")) {
        rules.push({
          selectors: splitTopLevel(prelude, ",").map(canonSelector),
          declarations: parseRuleDeclarations(body),
          media,
          index: rules.length,
        });
      }
      cursor = close;
    }
  }

  walk(0, text.length, []);
  return rules;
}

type RuleContext = {
  unlayered?: boolean;
  screenOnly?: boolean;
  screenAtWidth?: number;
  media?: string;
  supports?: boolean;
};

const parsedRules = parseCssRules(css);

function inContext(rule: CssRule, context: RuleContext = {}): boolean {
  if (
    !context.supports &&
    rule.media.some((item) => item.startsWith("@supports"))
  ) {
    return false;
  }
  if (context.unlayered) return rule.media.length === 0;
  if (context.screenOnly) {
    return rule.media.length === 1 && rule.media[0] === "@media screen";
  }
  if (context.screenAtWidth !== undefined) {
    if (!rule.media.includes("@media screen")) return false;
    const width = context.screenAtWidth;
    for (const item of rule.media) {
      if (!item.startsWith("@media") || item === "@media screen") continue;
      const min = /\(min-width:\s*([\d.]+)rem\)/.exec(item);
      const max = /\(max-width:\s*([\d.]+)rem\)/.exec(item);
      if (min && width < Number(min[1]) * 16) return false;
      if (max && width > Number(max[1]) * 16) return false;
      // 视口上下文只模拟屏幕类型与宽度断点；其他媒体条件不混入。
      if (!min && !max) return false;
    }
    return true;
  }
  if (context.media) {
    return rule.media.some(
      (item) => item.startsWith("@media") && item.includes(context.media!),
    );
  }
  return !rule.media.some(
    (item) => item.startsWith("@media") && item.includes("print"),
  );
}

function rulesFor(selector: string, context: RuleContext = {}): CssRule[] {
  const target = canonSelector(selector);
  return parsedRules.filter(
    (rule) => rule.selectors.includes(target) && inContext(rule, context),
  );
}

/** 同一精确选择器的特异性相同，按源码顺序合并即得层叠结果（后写的 shorthand 清掉对应 longhand）。 */
function mergedDeclarations(
  selector: string,
  context: RuleContext = {},
): Map<string, string> {
  const matches = rulesFor(selector, context);
  expect(
    matches.length,
    `找不到规则 ${selector}（上下文 ${JSON.stringify(context)}）`,
  ).toBeGreaterThan(0);
  const result = new Map<string, string>();
  for (const rule of matches) {
    for (const [name, value] of rule.declarations) {
      if (name === "background") {
        result.delete("background-color");
        result.delete("background-image");
      } else if (name === "background-color" || name === "background-image") {
        result.delete("background");
      }
      result.set(name, value);
    }
  }
  return result;
}

type Specificity = [number, number, number];

function compareSpecificity(a: Specificity, b: Specificity): number {
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index]! - b[index]!;
  }
  return 0;
}

/** CSS Selectors 4 特异性：(a,b,c)；:where 为 0，:not/:is/:has 取参数最大值。 */
function specificity(selector: string): Specificity {
  let ids = 0;
  let classes = 0;
  let types = 0;
  let index = 0;
  while (index < selector.length) {
    const char = selector[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === "[") {
      classes += 1;
      while (index < selector.length && selector[index] !== "]") {
        if (selector[index] === "\\") index += 1;
        index += 1;
      }
      index += 1;
      continue;
    }
    if (char === "#") {
      ids += 1;
      index += 1;
      continue;
    }
    if (char === ".") {
      classes += 1;
      index += 1;
      while (index < selector.length && /[\w-]/.test(selector[index])) index++;
      continue;
    }
    if (char === ":") {
      if (selector[index + 1] === ":") {
        types += 1;
        index += 2;
        continue;
      }
      let nameEnd = index + 1;
      while (nameEnd < selector.length && /[\w-]/.test(selector[nameEnd])) {
        nameEnd++;
      }
      const name = selector.slice(index + 1, nameEnd);
      if (selector[nameEnd] === "(") {
        let depth = 1;
        let close = nameEnd + 1;
        for (; close < selector.length && depth > 0; close++) {
          if (selector[close] === "(") depth += 1;
          else if (selector[close] === ")") depth -= 1;
        }
        const inner = selector.slice(nameEnd + 1, close - 1);
        if (name !== "where") {
          const list = splitTopLevel(inner, ",").map(specificity);
          list.sort(compareSpecificity);
          const best = list[list.length - 1] ?? [0, 0, 0];
          ids += best[0];
          classes += best[1];
          types += best[2];
        }
        index = close;
        continue;
      }
      classes += 1;
      index = nameEnd;
      continue;
    }
    if (/[a-zA-Z]/.test(char)) {
      const before = selector.slice(0, index).trimEnd();
      if (before === "" || /[>+~,(]$/.test(before)) {
        types += 1;
        while (index < selector.length && /[\w-]/.test(selector[index])) {
          index++;
        }
        continue;
      }
    }
    index++;
  }
  return [ids, classes, types];
}

/**
 * 两个都能匹配同一元素的选择器之间，某属性真正胜出的声明：
 * 先比特异性，再比源码先后（覆盖未嵌套 screen 与视口宽度命中的嵌套断点）。
 */
function winningDeclaration(
  selectors: string[],
  property: string,
  context: RuleContext,
): string | undefined {
  const candidates: { rule: CssRule; selector: string }[] = [];
  for (const selector of selectors) {
    for (const rule of rulesFor(selector, context)) {
      if (rule.declarations.has(property)) candidates.push({ rule, selector });
    }
  }
  expect(candidates.length).toBeGreaterThan(0);
  candidates.sort((a, b) => {
    const bySpec = compareSpecificity(
      specificity(a.selector),
      specificity(b.selector),
    );
    return bySpec !== 0 ? bySpec : a.rule.index - b.rule.index;
  });
  return candidates[candidates.length - 1]!.rule.declarations.get(property);
}

function numberFrom(value: string | undefined, unit: string): number {
  const match = new RegExp(`(-?[\\d.]+)\\s*${unit}`).exec(value ?? "");
  expect(match, `数值里找不到 ${unit}：${value}`).toBeTruthy();
  return Number(match![1]);
}

function parseHexChannels(hex: string): [number, number, number] {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linear = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(parseHexChannels(a));
  const second = relativeLuminance(parseHexChannels(b));
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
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

describe("天气场景本身（拟真细节与动效）", () => {
  it("装饰场景绝对定位且不拦截交互，天气卡稳定在内容层", () => {
    const scene = blockAfter(".weather-scene {");
    expect(scene).toContain("position: absolute");
    expect(scene).toContain("pointer-events: none");
    expect(scene).toContain("overflow: hidden");

    const card = blockAfter("\n  .weather-card {");
    expect(card).toContain("position: relative");
    expect(card).toContain("margin-inline: auto");
  });

  it("附近天气触控目标至少 44px", () => {
    expect(blockAfter(".weather-nearby {")).toContain("min-height: 44px");
  });

  it("V2 有日冕、雨幕涟漪、远雪和三层雾，静态剪影也有专属样式", () => {
    for (const selector of [
      ".weather-cloud-far",
      ".weather-cloud-mid",
      ".weather-cloud-near",
    ]) {
      expect(mergedDeclarations(selector).get("top")).toBeTruthy();
    }
    expect(css).toContain("@keyframes weather-corona-turn");
    expect(css).toContain("@keyframes weather-ripple-grow");
    expect(css).toContain("@keyframes weather-cloud-light");
  });

  it("夜景叠加层不覆盖天气色，雨强和整体强度都参与表现", () => {
    expect(
      blockAfter('.weather-scene-frame[data-scene-day="night"] {'),
    ).toContain("--weather-night-opacity");
    expect(blockAfter(".weather-scene-wash::after {")).toContain(
      "opacity: var(--weather-night-opacity",
    );
    expect(css).toContain(
      '.weather-scene-frame[data-weather-force="3"] .weather-rain-veil',
    );
    expect(css).toContain('[data-intensity="standard"] .weather-scene-content');
    expect(blockAfter(".weather-temperature-value {")).toContain(
      "font-size: inherit",
    );
  });

  it("天气关键帧只合成 transform/opacity，不在帧里改布局或滤镜", () => {
    for (const name of [
      "weather-rainfall",
      "weather-snowfall",
      "weather-corona-turn",
      "weather-ripple-grow",
      "weather-cloud-light",
      "weather-rain-streak-fall",
      "weather-rain-impact-ring",
      "weather-rain-impact-spray",
      "weather-rain-impact-jet",
      "weather-glass-drop-slide",
      "weather-glass-drop-trail",
    ]) {
      const keyframes = blockAfter(`@keyframes ${name}`);
      expect(keyframes).not.toMatch(
        /\b(top|left|right|bottom|filter|background)\s*:/,
      );
    }
  });

  it("雨幕与远雪是整周期无缝下落：linear 循环，位移距离等于瓦片纵向周期", () => {
    // 位移 = background-size 的纵向周期，所以 to 帧回到 0 时图案与 from 帧重合，循环点没有跳帧。
    const sheets: [
      animationRule: string,
      layerRule: string,
      name: string,
      tile: string,
      seconds: string,
    ][] = [
      [
        '.weather-scene[data-animated="true"] .weather-rain-veil {',
        ".weather-rain-veil {",
        "weather-rain-veil-flow",
        "139px",
        "0.41s",
      ],
      [
        '.weather-scene[data-animated="true"] .weather-rain-veil::before {',
        ".weather-rain-veil::before {",
        "weather-rain-sheet-near",
        "307px",
        "0.34s",
      ],
      [
        '.weather-scene[data-animated="true"] .weather-rain-veil::after {',
        ".weather-rain-veil::after {",
        "weather-rain-sheet-mid",
        "211px",
        "0.37s",
      ],
      [
        '.weather-scene[data-animated="true"] .weather-snow-far {',
        ".weather-snow-far {",
        "weather-snow-veil",
        "89px",
        "2.4s",
      ],
      [
        '.weather-scene[data-animated="true"] .weather-rain-near::before {',
        ".weather-rain-near::before {",
        "weather-rain-near-drop",
        "400px",
        "0.26s",
      ],
      [
        '.weather-scene[data-animated="true"] .weather-rain-near::after {',
        ".weather-rain-near::after {",
        "weather-rain-near-blur",
        "520px",
        "0.3s",
      ],
    ];
    for (const [animationRule, layerRule, name, tile, seconds] of sheets) {
      const block = blockAfter(animationRule);
      expect(block).toContain(
        `animation: ${name} calc(${seconds} * var(--motion-scale, 1))`,
      );
      expect(block).toMatch(/linear\s+infinite/);
      expect(block).not.toContain("alternate");

      const keyframes = blockAfter(`@keyframes ${name}`);
      expect(keyframes).toContain(`translate3d(0, -${tile}, 0)`);
      expect(keyframes).toContain("translate3d(0, 0, 0)");

      // 瓦片纵向周期必须就是这个位移距离，否则 to→from 的瞬间图案对不上。
      // .weather-rain-near::after 先出现在「两个伪元素共用定位」的选择器列表里，要从 ::before 的图层之后找它自己的图层。
      const from = layerRule.includes("rain-near::after")
        ? css.indexOf(".weather-rain-near::before {")
        : 0;
      const sizes = /background-size:\s*([^;]+);/.exec(
        blockAfter(layerRule, from),
      )?.[1];
      expect(sizes, `${name} 的瓦片`).toBeTruthy();
      const heights = [...sizes!.matchAll(/(\d+)px (\d+)px/g)].map(
        (match) => match[2],
      );
      expect(heights.length).toBeGreaterThan(0);
      for (const height of heights) expect(height).toBe(tile.slice(0, -2));
    }

    // 雪花纵向匀速、横向摆动：整条 linear，不再用 ease-in-out 跨多段关键帧造成顿挫。
    expect(
      blockAfter('.weather-scene[data-animated="true"] .weather-snowflake {'),
    ).toMatch(
      /weather-snowfall var\(--duration\) linear var\(--delay\)\s+infinite/,
    );
  });

  it("循环效果只在 no-preference 启用，reduce 下所有场景静止", () => {
    expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
    const reduced = blockAfter("@media (prefers-reduced-motion: reduce)");
    expect(reduced).toContain(".weather-scene-content");
    expect(reduced).toContain("animation: none !important");
  });

  it("拟真修正：云漂移接入风速、雾带四边渐隐、闪电双脉冲不频闪、雪量按强度递增、轻柔档放慢", () => {
    // 云车道的周期取自风速档 --cloud-drift；关键帧行程恰好一个车道宽（-100%），linear 无缝、不往复倒退。
    expect(blockAfter(".weather-cloud-lane {")).toContain("var(--cloud-drift");
    const cloudDrift = blockAfter("@keyframes weather-cloud-drift");
    expect(cloudDrift).toContain("translate3d(-100%, 0, 0)");
    expect(cloudDrift).not.toContain("alternate");
    // 雪花的横摆与漂移量从 --cloud-drift 推出来，再进入关键帧。
    const flake = blockAfter(".weather-snowflake {");
    expect(flake).toContain("var(--cloud-drift");
    const snowfall = blockAfter("@keyframes weather-snowfall");
    expect(snowfall).toContain("var(--snow-wind)");
    expect(snowfall).toContain("var(--snow-sway)");
    expect(snowfall).not.toContain("ease-in-out");

    // 雾带本体是径向椭圆（上下左右都渐隐），不再是一条 90deg 横向渐变的「胶囊」。
    const fog = blockAfter(".weather-fog {");
    expect(fog).toContain("radial-gradient");
    expect(fog).not.toMatch(/background:\s*linear-gradient/);
    expect(blockAfter(".weather-fog-mid {")).toContain("top:");

    // 闪电：每周期最多两次脉冲、峰值 ≤ 1，最后一次亮过之后直到 100% 全黑。
    // 关键帧只推「亮度电平」（已注册的数字属性，见文件顶部 @property），天空远光与全站表面都读同一组值。
    const levelProperty = {
      "weather-lightning-sheet": "--weather-lightning-sheet",
      "weather-lightning-core": "--weather-lightning-core",
    } as const;
    for (const name of [
      "weather-lightning-sheet",
      "weather-lightning-core",
    ] as const) {
      const property = levelProperty[name];
      const { byPoint } = keyframeStops(name);
      const level = (point: number) =>
        byPoint.get(point)?.get(property) ?? "missing";
      expect(level(0)).toBe("0");
      expect(level(100)).toBe("0");
      const bright = [...byPoint.entries()].filter(
        ([, declarations]) => Number(declarations.get(property)) > 0.2,
      );
      expect(bright.length).toBeLessThanOrEqual(2);
      const lastBright = Math.max(...bright.map(([point]) => point));
      expect(lastBright).toBeLessThanOrEqual(8);
      // 亮点之后只剩缓慢熄灭的余辉（≤ 0.15），到 10–12% 就全黑。
      for (const [point, declarations] of byPoint) {
        if (point <= lastBright) continue;
        expect(Number(declarations.get(property))).toBeLessThanOrEqual(0.15);
      }
      for (const declarations of byPoint.values()) {
        for (const prop of declarations.keys()) {
          expect([property], `${name}: ${prop}`).toContain(prop);
        }
      }
    }
    // 时钟只在「雷暴 + data-animated」时挂在 body 上，且受 no-preference 门控；两条周期错开 -6s。
    const lightningClock = parsedRules.find(
      (rule) =>
        rule.declarations.has("animation") &&
        rule.selectors.some((selector) =>
          selector.includes(
            '[data-weather-scene="thunderstorm"][data-animated="true"]',
          ),
        ),
    )!;
    expect(
      lightningClock.selectors.every(
        (selector) =>
          selector.startsWith("body:has(") &&
          selector.includes(".weather-backdrop .weather-scene"),
      ),
    ).toBe(true);
    expect(
      lightningClock.media.some((m) =>
        m.includes("prefers-reduced-motion: no-preference"),
      ),
    ).toBe(true);
    const clock = lightningClock.declarations.get("animation")!;
    expect(clock).toContain("weather-lightning-sheet 12s linear infinite");
    expect(clock).toContain("weather-lightning-core 17s linear -6s infinite");

    // 远光伪元素只读时钟，不再各跑各的动画（否则场景重挂后天空与表面会错拍）。
    const glowBefore = mergedDeclarations(".weather-distant-glow::before");
    const glowAfter = mergedDeclarations(".weather-distant-glow::after");
    expect(glowBefore.get("opacity")).toContain(
      "var(--weather-lightning-sheet",
    );
    expect(glowBefore.get("transform")).toContain(
      "var(--weather-lightning-sheet",
    );
    expect(glowAfter.get("opacity")).toContain("var(--weather-lightning-core");
    expect(glowAfter.get("transform")).toContain(
      "var(--weather-lightning-core",
    );
    for (const glow of [glowBefore, glowAfter]) {
      expect(glow.has("animation")).toBe(false);
      expect(glow.get("pointer-events")).toBe("none");
    }
    // 原有的 22s 呼吸保留，同样受 no-preference + data-animated 门控。

    // 雪量按强度递增：小雪只显示前 10 片、中雪 14 片、大雪全部；只叠加 display:none。
    const snowCuts = parsedRules.filter(
      (rule) =>
        rule.selectors.some((s) =>
          s.includes(".weather-snowflake:nth-child("),
        ) && rule.declarations.get("display") === "none",
    );
    const cutSelectors = snowCuts.flatMap((rule) => rule.selectors);
    expect(
      cutSelectors.some(
        (s) =>
          s.includes('[data-weather-force="1"]') &&
          s.includes("nth-child(n + 11)"),
      ),
    ).toBe(true);
    expect(
      cutSelectors.some(
        (s) =>
          s.includes('[data-weather-force="2"]') &&
          s.includes("nth-child(n + 15)"),
      ),
    ).toBe(true);

    // 轻柔档：--motion-scale 放慢所有循环，粒子的简写不动、用 longhand 叠加，且仍在 no-preference 块内。
    const subtle = declarations(
      blockAfter('.weather-scene-frame[data-intensity="subtle"] {'),
    );
    expect(subtle.get("--motion-scale")).toBe("1.35");
    const motionQuery = blockAfter(
      "@media (prefers-reduced-motion: no-preference)",
    );
    expect(motionQuery).toContain("animation-duration: calc(var(--duration");
    expect(motionQuery).toContain("var(--motion-scale, 1)");
  });

  it("晨昏只换天色：dawn / dusk 各有一套只用于白天的色板，雨雪雾雷暴的地平线更收敛", () => {
    for (const phase of ["dawn", "dusk"]) {
      const day = blockAfter(
        `.weather-scene-frame[data-scene-day="day"][data-scene-phase="${phase}"] {`,
      );
      expect(day).toContain("--sky-top:");
      expect(day).toContain("--sky-horizon:");
      expect(day).toContain("--sky-glow:");
      expect(day).not.toContain("--rain-streak");
      expect(day).not.toContain("--cloud-body");
      // 浅色/深色站点各给一套值。
      expect(day.match(/light-dark\(/g)?.length).toBeGreaterThanOrEqual(4);
      // 太阳贴着地平线：黎明在左、黄昏在右，光晕跟着同一个圆心。
      const vars = declarations(day);
      expect(
        Number.parseFloat(vars.get("--celestial-y")!.replace("%", "")),
        phase,
      ).toBeGreaterThanOrEqual(50);
    }
    expect(
      declarations(
        blockAfter(
          '.weather-scene-frame[data-scene-day="day"][data-scene-phase="dawn"] {',
        ),
      ).get("--celestial-x"),
    ).toBe("16%");
    expect(
      declarations(
        blockAfter(
          '.weather-scene-frame[data-scene-day="day"][data-scene-phase="dusk"] {',
        ),
      ).get("--celestial-x"),
    ).toBe("84%");
    const muted =
      css.match(
        /:is\(\s*\[data-scene-condition="rain"\],[\s\S]*?\)\s*\[data-scene-phase="(?:dawn|dusk)"\]/g,
      ) ?? [];
    expect(muted).toHaveLength(2);
    for (const block of muted) {
      expect(block).toContain('[data-scene-condition="thunderstorm"]');
      expect(block).toContain('[data-scene-condition="snow"]');
    }
    // 夜晚不设晨昏：夜空仍由 [data-scene-day="night"] 负责。
    expect(css).not.toContain('[data-scene-phase="night"]');
  });

  it("拟真第二轮：面纱随天色分布并染色、近景大水滴、地平线雨雾与湿地、云幕压顶", () => {
    const veil = (value: string | undefined, theme: "light" | "dark") => {
      const match =
        /light-dark\(\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\),\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)\s*\)/.exec(
          value ?? "",
        );
      expect(match, value).toBeTruthy();
      const offset = theme === "light" ? 1 : 5;
      return {
        rgb: [
          Number(match![offset]),
          Number(match![offset + 1]),
          Number(match![offset + 2]),
        ],
        alpha: Number(match![offset + 3]),
      };
    };
    const conditionRule = (condition: string) =>
      parsedRules.find(
        (rule) =>
          rule.media.length === 0 &&
          rule.selectors.some(
            (selector) =>
              selector.startsWith("body:has(") &&
              selector.includes(`[data-weather-scene="${condition}"]`),
          ),
      )!;
    expect(conditionRule("rain")).toBeTruthy();

    // 浅色面纱：雨 / 雪 / 雾 / 雷暴改成「天顶多盖、地平线少盖」，而且染了一点天色，不再是纯白。
    for (const [condition, gap] of [
      ["rain", 0.3],
      ["snow", 0.15],
      ["fog", 0.15],
      ["thunderstorm", 0.4],
    ] as const) {
      const declarations = conditionRule(condition).declarations;
      const top = veil(declarations.get("--weather-veil-top"), "light");
      const bottom = veil(declarations.get("--weather-veil-bottom"), "light");
      expect(
        top.alpha - bottom.alpha,
        `${condition} 上下面纱差`,
      ).toBeGreaterThanOrEqual(gap);
      expect(bottom.alpha).toBeLessThanOrEqual(0.2);
      expect(top.rgb[0]).toBeLessThan(240);
    }
    // 雷暴天顶压得最重，保证深墨色在暗天前仍有 4.5:1。
    expect(
      veil(
        conditionRule("thunderstorm").declarations.get("--weather-veil-top"),
        "light",
      ).alpha,
    ).toBeGreaterThanOrEqual(0.7);

    // 深色站点：天色本身就是深的，面纱只留很轻的一层（最重不过 0.6），光斑也压到 0.1 以下。
    const bodyRule = parsedRules.find(
      (rule) => rule.media.length === 0 && rule.selectors.includes("body"),
    )!;
    for (const rule of [
      bodyRule,
      ...parsedRules.filter(
        (item) =>
          item.media.length === 0 &&
          item.selectors.some((selector) => selector.startsWith("body:has(")),
      ),
    ]) {
      if (!rule.declarations.has("--weather-veil-top")) continue;
      const top = veil(rule.declarations.get("--weather-veil-top"), "dark");
      expect(top.alpha, rule.selectors.join()).toBeGreaterThanOrEqual(0.35);
      // 雪除外：雪花、远雪点阵和云都比天亮，要厚一档；其余最多 0.6。
      const cap = rule.selectors.some((selector) =>
        selector.includes('[data-weather-scene="snow"]'),
      )
        ? 0.8
        : 0.6;
      expect(top.alpha).toBeLessThanOrEqual(cap);
      if (rule.declarations.has("--weather-veil-glow")) {
        const glow = veil(rule.declarations.get("--weather-veil-glow"), "dark");
        expect(glow.alpha).toBeLessThanOrEqual(0.1);
      }
    }

    // 近景大水滴：贴着镜头掠过的虚焦雨丝，是雨幕里最快的一层。
    for (const [pseudo, name] of [
      ["before", "weather-rain-near-drop"],
      ["after", "weather-rain-near-blur"],
    ] as const) {
      const from =
        pseudo === "after" ? css.indexOf(".weather-rain-near::before {") : 0;
      const layer = blockAfter(`.weather-rain-near::${pseudo} {`, from);
      expect(layer).toContain("var(--rain-near-drop)");
      // 透明度跟着雨势 --rain-energy 走，两层一浓一淡。
      expect(layer).toMatch(
        /opacity: calc\(var\(--rain-energy, 1\) \* 0\.[45]\d\)/,
      );
      expect(blockAfter(`@keyframes ${name}`)).toContain(
        "rotate(var(--rain-angle, 12deg))",
      );
    }
    // 触屏省掉第二层近景。
    expect(
      blockAfter(".weather-backdrop .weather-rain-near::after {"),
    ).toContain("display: none");
    // 地平线雨雾 + 湿地反光带，压在可读性面纱下面。
    const mist = blockAfter(".weather-ripples::before {");
    expect(mist).toContain("var(--rain-mist)");
    expect(mist).toContain("var(--rain-ground)");
    // 反光雨丝：近景雨幕里有一条比天空更亮的亮丝。
    expect(blockAfter(".weather-rain-veil::before {")).toContain(
      "var(--rain-glint)",
    );

    // 云幕：顶部最厚、往下散开；雨天 / 雷暴头顶多压一层。
    const deck = blockAfter(".weather-clouds::before {");
    expect(deck).toContain("var(--cloud-body) 0%");
    expect(deck).toContain("var(--cloud-body) 70%, transparent) 30%");
    expect(deck).toContain("transparent 84%");
    expect(
      declarations(blockAfter(".weather-clouds-heavy {")).get("--cloud-cover"),
    ).toBe("0.36");

    // 卡片染色有上限：品牌粉小字落在卡片上仍要 ≥ 4.5:1，强度越大染得越多，但都 ≤ 7%。
    const tint = (force: number) =>
      numberFrom(
        mergedDeclarations(
          `body:has(.weather-backdrop .weather-scene[data-weather-force="${force}"])`,
          { unlayered: true },
        ).get("--weather-card-tint-alpha"),
        "%",
      );
    expect(tint(2)).toBeLessThanOrEqual(7);
    expect(tint(3)).toBeLessThanOrEqual(7);
  });

  it("深色站点用一套真正暗的天空：按天气分天色，雨雪雾的云是深色的（夜晚也沿用）", () => {
    const redOf = (hex: string) => Number.parseInt(hex.slice(1, 3), 16);
    const base = declarations(
      blockAfter('[data-theme="dark"] .weather-scene-frame {'),
    );
    expect(redOf(base.get("--sky-top")!)).toBeLessThan(40);
    expect(redOf(base.get("--sky-horizon")!)).toBeLessThan(60);

    // 白天：六种天气各有天色，只接管 data-scene-phase="day"，不带云色；系统深色回退与显式深色一致。
    for (const condition of [
      "clear",
      "snow",
      "cloudy",
      "rain",
      "fog",
      "thunderstorm",
    ]) {
      const day = declarations(
        blockAfter(
          new RegExp(
            String.raw`\[data-theme="dark"\]\s+\.weather-scene-frame\[data-scene-condition="${condition}"\]\[data-scene-phase="day"\] \{`,
          ),
        ),
      );
      expect(redOf(day.get("--sky-top")!), condition).toBeLessThan(40);
      expect(day.has("--cloud-body")).toBe(false);
      const fallback = declarations(
        blockAfter(
          new RegExp(
            String.raw`html:not\(\[data-theme\]\)\s+\.weather-scene-frame\[data-scene-condition="${condition}"\]\[data-scene-phase="day"\] \{`,
          ),
        ),
      );
      expect([...fallback.entries()], condition).toEqual([...day.entries()]);
    }
    // 雷暴最暗、晴最亮。
    const midOf = (condition: string) =>
      redOf(
        declarations(
          blockAfter(
            new RegExp(
              String.raw`\[data-theme="dark"\]\s+\.weather-scene-frame\[data-scene-condition="${condition}"\]\[data-scene-phase="day"\] \{`,
            ),
          ),
        ).get("--sky-mid")!,
      );
    expect(midOf("thunderstorm")).toBeLessThan(midOf("clear"));

    // 云色按天气取，不带天色；雨 / 雪 / 雷暴是深色的云，而且写在 night 块之后，夜晚也沿用。
    const nightAt = css.indexOf(
      '[data-theme="dark"] .weather-scene-frame[data-scene-day="night"] {',
    );
    for (const condition of ["snow", "cloudy", "fog"]) {
      const marker = `[data-theme="dark"] .weather-scene-frame[data-scene-condition="${condition}"] {`;
      const clouds = declarations(blockAfter(marker));
      expect(clouds.has("--sky-top")).toBe(false);
      expect(clouds.get("--cloud-body")).toBeTruthy();
      // 比基础块的冰雪云（R=156）更暗。
      expect(
        Number(/rgb\((\d+)/.exec(clouds.get("--cloud-body")!)![1]),
        condition,
      ).toBeLessThan(Number(/rgb\((\d+)/.exec(base.get("--cloud-body")!)![1]));
      expect(css.indexOf(marker)).toBeGreaterThan(nightAt);
      const fallback = declarations(
        blockAfter(
          `html:not([data-theme]) .weather-scene-frame[data-scene-condition="${condition}"] {`,
        ),
      );
      expect([...fallback.entries()], condition).toEqual([...clouds.entries()]);
    }
    // 雨 / 雷暴的云挂在 .weather-clouds-heavy 自己身上（会盖过 frame 的继承值），所以深色也要写在那里。
    const heavy = declarations(blockAfter(".weather-clouds-heavy {"));
    expect(heavy.get("--cloud-body")).toBe(
      "light-dark(rgb(72 88 114 / 0.9), rgb(58 70 94 / 0.85))",
    );
    expect(heavy.get("--cloud-hi")).toBe(
      "light-dark(rgb(156 174 198 / 0.56), rgb(110 126 156 / 0.4))",
    );
    // 雪仍是独立的冰雪色，绝不绑 --card；但远雪点阵在深色天前要几乎透明，否则整屏被点亮。
    expect(base.get("--snow-color")).toBe("#f0f7ff");
    expect(base.get("--snow-veil")).toBe("rgb(220 236 255 / 0.1)");
  });

  it("天气墨色：落在天空上的粉 / 灰小字换深墨色，纸面上的不动，hover 变体仍然生效", () => {
    // 变量规则在 @media screen 里，这里不限上下文。
    const bodyRule = (marker: string) =>
      parsedRules.find((rule) =>
        rule.selectors.some(
          (selector) =>
            selector.startsWith("body:has(") && selector.includes(marker),
        ),
      );
    const ink = bodyRule("body:has(.weather-backdrop .weather-scene)")!;
    expect(ink?.selectors).toEqual([
      "body:has(.weather-backdrop .weather-scene)",
    ]);
    expect(ink.declarations.get("--weather-ink-accent")).toBe(
      "light-dark(rgb(120 28 58), var(--pink-dark))",
    );
    expect(ink.declarations.get("--weather-ink-muted")).toBe(
      "light-dark(rgb(70 64 78), var(--muted-foreground))",
    );
    // 深一档挂在雷暴与夜晚各自的 body:has 规则里，不另起一条按条件的规则。
    for (const marker of [
      '[data-weather-scene="thunderstorm"]',
      '.weather-scene[data-day="false"]',
    ]) {
      expect(bodyRule(marker)?.declarations.get("--weather-ink-accent")).toBe(
        "light-dark(rgb(98 20 48), var(--pink-dark))",
      );
      expect(bodyRule(marker)?.declarations.get("--weather-ink-muted")).toBe(
        "light-dark(rgb(56 51 64), var(--muted-foreground))",
      );
    }

    // 规则放在 utilities 层 + @media screen，只用 .site-weather-content 限定，取不到变量时回落原色。
    const inkRules = parsedRules.filter(
      (rule) =>
        rule.media.includes("@layer utilities") &&
        rule.media.includes("@media screen") &&
        rule.selectors.some((selector) =>
          selector.startsWith(":where(.site-weather-content)"),
        ),
    );
    expect(inkRules).toHaveLength(4);
    const colorOf = (prefix: string) =>
      inkRules.find((rule) => rule.selectors[0]!.startsWith(prefix))!;
    expect(
      colorOf(":where(.site-weather-content) .page-kicker").declarations.get(
        "color",
      ),
    ).toBe("var(--weather-ink-accent, var(--pink-dark))");
    expect(
      colorOf(
        ":where(.site-weather-content) .page-description",
      ).declarations.get("color"),
    ).toBe("var(--weather-ink-muted, var(--muted-foreground))");

    // 优先级：前缀与「纸面」判断都包在 :where() 里，整条规则只剩工具类那一点，
    // hover:text-foreground 这类变体多一个伪类，照常盖过它。
    for (const [token, color] of [
      ["text-pink-dark", "var(--weather-ink-accent, var(--pink-dark))"],
      [
        "text-muted-foreground",
        "var(--weather-ink-muted, var(--muted-foreground))",
      ],
    ] as const) {
      const rule = colorOf(`:where(.site-weather-content) .${token}:where(`);
      expect(rule.declarations.get("color")).toBe(color);
      const selector = rule.selectors[0]!;
      expect(selector.match(/:where\(/g)).toHaveLength(2);
      expect(selector).not.toContain(".weather-backdrop");
      // 纸面 = class 里以 bg- 开头的工具类（带前缀的 hover:bg- 不算）、底栏、天气卡、弹层、表单控件。
      for (const surface of [
        '[class^="bg-"]',
        '[class*=" bg-"]',
        ".mobile-core-nav",
        ".weather-card",
        '[data-slot="dialog-content"]',
        '[data-slot="drawer-content"]',
        "input, textarea, select",
      ]) {
        expect(selector).toContain(surface);
      }
      // 幽灵按钮 / 虚线框是透明的，照样换墨色。
      expect(selector).not.toContain('[data-slot="button"]');
    }
  });

  it("舞台只排切城与天气卡：透明无本地投影，卡与切换器层级高于背板", () => {
    const stage = mergedDeclarations(".weather-stage");
    expect(stage.get("position")).toBe("relative");
    expect(stage.get("width")).toBe("min(100%, 36rem)");
    expect(stage.get("background")).toBe("transparent");
    expect(stage.get("box-shadow")).toBe("none");

    expect(
      mergedDeclarations(".weather-stage:has(.weather-card-empty)").get(
        "background",
      ),
    ).toBe("transparent");

    const localSceneSelectors = parsedRules
      .flatMap((rule) => rule.selectors)
      .filter(
        (selector) =>
          selector.includes(".weather-stage") &&
          (selector.includes(".weather-scene") ||
            selector.includes(".weather-backdrop")),
      );
    expect(localSceneSelectors).toEqual([]);

    const cardZ = Number(mergedDeclarations(".weather-card").get("z-index"));
    const switchZ = Number(
      mergedDeclarations(".weather-city-switch").get("z-index"),
    );
    expect(cardZ).toBeGreaterThan(0);
    expect(switchZ).toBeGreaterThan(0);
    expect(
      mergedDeclarations(".weather-city-switch ~ .weather-card").has(
        "margin-top",
      ),
    ).toBe(true);
  });

  it("天气卡基础磨砂可读，屏幕覆盖层更通透且带天气色；详情字号与度数对齐不变", () => {
    const card = blockAfter("\n  .weather-card {");
    expect(card).toContain("background: color-mix(in srgb, var(--card) 90%");
    expect(card).toContain("backdrop-filter: blur(18px) saturate");

    const weatherCard = mergedDeclarations(".weather-stage .weather-card", {
      screenOnly: true,
    });
    expect(weatherCard.get("background")).toContain(
      "var(--weather-card-alpha)",
    );
    expect(weatherCard.get("background")).toContain("var(--weather-tint)");
    expect(weatherCard.has("opacity")).toBe(false);

    expect(blockAfter(".weather-card-details {")).toContain(
      "font-size: 0.75rem",
    );
    expect(blockAfter(".weather-card-footer {")).toContain(
      "font-size: 0.72rem",
    );
    expect(blockAfter(".weather-temperature {")).toContain(
      "font-size: 2.65rem",
    );

    const value = blockAfter(".weather-temperature-value {");
    expect(value).toContain("align-items: flex-start");
    expect(value).toContain("line-height: 1");
    const degree = blockAfter(".weather-temperature-value > span {");
    expect(degree).not.toContain("vertical-align");
    expect(degree).toContain("line-height: 1");
    expect(degree).toContain("transform: translateY(");
  });

  it("城市切换器是稳定玻璃轨道，长文案在窄屏内换行而不撑破", () => {
    const track = blockAfter(".weather-city-switch {");
    expect(track).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(track).toContain("max-width: 100%");
    expect(track).toContain("backdrop-filter: blur(");

    const option = blockAfter(".weather-city-switch .weather-city-option {");
    expect(option).toContain("min-width: 0");
    expect(option).toContain("min-height: 2.75rem");
    expect(option).toContain("overflow-wrap: anywhere");
    expect(option).toContain("white-space: normal");
    expect(option).toContain("background: transparent");

    const selected = blockAfter(
      '.weather-city-switch .weather-city-option[aria-pressed="true"] {',
    );
    expect(selected).toContain("var(--pink)");
    expect(selected).toContain("font-weight: 600");
  });

  it("天空分层变量挂在场景 frame 而不进 :root，并按条件、昼夜与 WMO 区分", () => {
    const rootVars = declarations(blockAfter(":root {"));
    for (const name of rootVars.keys()) {
      expect(name).not.toMatch(/^--(sky|cloud|light|star|moon|snow)-/);
    }

    const frame = declarations(blockAfter(".weather-scene-frame {"));
    for (const name of [
      "--sky-top",
      "--sky-mid",
      "--sky-horizon",
      "--cloud-hi",
      "--cloud-body",
      "--cloud-shade",
      "--light-halo",
      "--light-ray",
    ]) {
      expect(frame.get(name)).toBeTruthy();
    }

    const night = declarations(
      blockAfter('.weather-scene-frame[data-scene-day="night"] {'),
    );
    expect(night.get("--sky-top")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(
      Number.parseInt(night.get("--sky-top")!.slice(1, 3), 16),
    ).toBeLessThan(40);

    expect(css).toContain('data-wmo-code="2"');
    expect(css).toContain('data-wmo-code="3"');
    const wmo2 = declarations(
      blockAfter(
        '.weather-scene-frame[data-wmo-code="2"][data-scene-day="day"],',
      ),
    );
    const wmo3 = declarations(
      blockAfter(
        '.weather-scene-frame[data-wmo-code="3"][data-scene-day="day"],',
      ),
    );
    expect(wmo3.get("--cloud-body")).not.toBe(wmo2.get("--cloud-body"));
    expect(blockAfter(".weather-clouds::before {")).toContain(
      "var(--cloud-cover",
    );
  });

  it("显式深色与系统深色回退共享天气变量，雪色独立于卡片色", () => {
    const explicit = declarations(
      blockAfter('[data-theme="dark"] .weather-scene-frame {'),
    );
    const fallback = declarations(
      blockAfter("html:not([data-theme]) .weather-scene-frame {"),
    );
    expect(explicit.size).toBeGreaterThan(10);
    expect([...fallback.entries()]).toEqual([...explicit.entries()]);
    expect(css).toContain(
      'html:not([data-theme]) .weather-scene-frame[data-scene-day="night"]',
    );

    for (const marker of [
      ".weather-snowflake {",
      ".weather-snow-far {",
      ".weather-static-detail-snow {",
    ]) {
      const block = blockAfter(marker);
      expect(block).not.toContain("var(--card)");
      expect(block).toContain("--snow-");
    }
  });

  it("太阳三层同心共圆心且光线柔和散射，日冕只做小角度呼吸摇曳", () => {
    const positioned = blockAfter(
      ".weather-sun-corona,\n  .weather-sun-rays,\n  .weather-sun-core {",
    );
    expect(positioned).toContain("position: absolute");
    expect(positioned).toContain("top: var(--celestial-y");
    expect(positioned).toContain("left: var(--celestial-x");

    for (const [marker, size, half] of [
      [".weather-sun-corona {", "23rem", "11.5rem"],
      [".weather-sun-rays {", "19rem", "9.5rem"],
      [".weather-sun-core {", "5rem", "2.5rem"],
    ] as const) {
      const block = blockAfter(marker, css.indexOf(".weather-sun-corona {"));
      expect(block).toContain(`width: ${size}`);
      expect(block).toContain(`margin: -${half} 0 0 -${half}`);
    }

    const rays = blockAfter(".weather-sun-rays {");
    expect(rays).toContain("conic-gradient");
    expect(rays).not.toContain("repeating-conic-gradient");
    expect(rays).toContain("filter: blur(");
    expect(rays).toContain("mask-image:");

    const coronaTurn = blockAfter("@keyframes weather-corona-turn");
    expect(coronaTurn).toContain("rotate(-4deg)");
    expect(coronaTurn).toContain("rotate(4deg)");
    expect(coronaTurn).not.toContain("360deg");
    const breathe = blockAfter("@keyframes weather-light-breathe");
    expect(breathe).not.toContain("translate");

    expect(
      blockAfter('.weather-scene[data-animated="true"] .weather-sun-rays {'),
    ).toContain("weather-corona-turn");
  });

  it("月亮用伪元素柔边月晕，星星为星白冰蓝而非品牌粉", () => {
    expect(css).toContain(".weather-moon-crescent::before,");
    expect(blockAfter(".weather-moon-crescent::before,")).toContain("blur(");
    expect(blockAfter(".weather-moon-crescent::after,")).toContain(
      "mask-image:",
    );

    const star = blockAfter(".weather-star {");
    expect(star).toContain("background: var(--star-color)");
    expect(star).not.toContain("pink");
    expect(
      declarations(blockAfter(".weather-scene-frame {")).get("--star-color"),
    ).toBe("#f5f9ff");
  });

  it("云由亮团与阴影伪元素塑体积，far/mid/near 同向近快远慢且切换条件位置", () => {
    const before = blockAfter(".weather-cloud::before,");
    const after = blockAfter(".weather-cloud::after,");
    expect(before).toContain("var(--cloud-hi)");
    expect(after).toContain("var(--cloud-shade)");
    expect(before).not.toContain("background: inherit");
    expect(after).not.toContain("background: inherit");

    for (const selector of [
      ".weather-cloud-far",
      ".weather-cloud-mid",
      ".weather-cloud-near",
    ]) {
      expect(mergedDeclarations(selector).get("top")).toBeTruthy();
    }

    const animated = blockAfter(
      "@media (prefers-reduced-motion: no-preference) {",
    );
    // 云在各自车道上 linear 向左循环（近快远慢），不再往复摆动。
    for (const layer of ["far", "mid", "near"]) {
      const block = blockAfter(
        `.weather-scene[data-animated="true"] .weather-cloud-lane-${layer} {`,
      );
      expect(block).toContain("weather-cloud-drift var(--cloud-lane-speed)");
      expect(block).toContain("linear");
      expect(block).not.toContain("alternate");
    }
    expect(animated).not.toContain("alternate-reverse");
    expect(css).not.toContain("bottom: 7%");
    // 车道铺满场景；回声副本右移一个视口宽且同宽，循环处正好接上。
    const lane = blockAfter(".weather-cloud-lane {");
    expect(lane).toContain("position: absolute");
    expect(lane).toContain("inset: 0");
    const echo = blockAfter(".weather-cloud-echo {");
    expect(echo).toContain("left: 100%");
    expect(echo).toContain("width: 100%");
    expect(blockAfter(".weather-cloud-lane-far {")).toContain("160s");
    expect(blockAfter(".weather-cloud-lane-near {")).toContain("90s");
  });

  it("雨强风力分档含 force=1、雨丝角度与运动同向、涟漪双环与连续雨幕伪元素", () => {
    const veilOpacities = [0, 1, 2, 3].map((force) => {
      const block = blockAfter(
        `.weather-scene-frame[data-weather-force="${force}"] .weather-rain-veil {`,
      );
      const match =
        /opacity:\s*calc\(var\(--weather-opacity\) \* ([\d.]+)\)/.exec(block);
      expect(match).toBeTruthy();
      return Number(match![1]);
    });
    for (let index = 1; index < veilOpacities.length; index++) {
      expect(veilOpacities[index]).toBeGreaterThan(veilOpacities[index - 1]);
    }

    expect(
      blockAfter('.weather-scene-frame[data-weather-force="1"] {'),
    ).toContain("--rain-angle:");
    const drop = blockAfter(".weather-raindrop {");
    expect(drop).toContain("transform: rotate(var(--rain-angle");
    expect(drop).toContain("var(--rain-energy");
    const rainfall = blockAfter("@keyframes weather-rainfall");
    expect(rainfall).toContain("rotate(var(--rain-angle, 12deg)) translate3d(");

    expect(blockAfter(".weather-ripple::after {")).toContain(
      "border: 1px solid",
    );

    const nearSheet = blockAfter(
      '.weather-scene[data-animated="true"] .weather-rain-veil::before {',
    );
    const farSheet = blockAfter(
      '.weather-scene[data-animated="true"] .weather-rain-veil::after {',
    );
    expect(nearSheet).toContain("infinite");
    expect(farSheet).toContain("infinite");
    expect(
      blockAfter(
        '.weather-scene[data-animated="true"] .weather-snow-near::before {',
      ),
    ).toContain("infinite");
    expect(blockAfter(".weather-snow-near::before {")).toContain("blur(");

    expect(blockAfter(".weather-fog-far {")).toBeTruthy();
    expect(blockAfter(".weather-fog-mid {")).toContain("top:");
    expect(blockAfter(".weather-fog-near {")).toContain("bottom:");
    expect(blockAfter(".weather-distant-glow {")).toContain("blur(");
    expect(
      blockAfter(
        '.weather-scene[data-animated="true"] .weather-distant-glow {',
      ),
    ).toContain("weather-cloud-light 22s");
    expect(blockAfter("@keyframes weather-cloud-light")).not.toMatch(
      /\*\s*0\.[3-9]/,
    );
  });

  it("静态分支补齐 cloudy、still-orb 与体积云，reduce/ambient false 不挂循环动画", () => {
    const still = blockAfter(".weather-still-orb {");
    expect(still).toContain("position: absolute");
    expect(still).toMatch(/width:\s*\d/);
    expect(still).toMatch(/height:\s*\d/);

    const staticCloud = blockAfter(".weather-static-cloud {");
    expect(staticCloud).toContain("position: absolute");
    expect(staticCloud).toMatch(/width:\s*\d/);
    expect(staticCloud).toMatch(/height:\s*\d/);
    expect(blockAfter(".weather-static-detail-cloudy {")).toContain(
      "--cloud-hi",
    );

    const weatherSlice = css.slice(
      css.indexOf(".weather-scene {"),
      css.indexOf(".home-latest-link {"),
    );
    const motionQuery = blockAfter(
      "@media (prefers-reduced-motion: no-preference)",
    );
    const withoutMotionQuery = weatherSlice.replace(motionQuery, "");
    expect(withoutMotionQuery).not.toMatch(
      /\banimation(?!-play-state)(?:-[a-z]+)?\s*:/,
    );

    // 解析器按规则检查：场景与玻璃所有循环动画都必须同时受 no-preference 与 [data-animated="true"] 门控，
    // 不再依赖文本 split("}")（多行选择器与 var() 逗号都不会让断言失真）。
    const weatherLoopRules = parsedRules.filter(
      (rule) =>
        rule.declarations.has("animation") &&
        !rule.declarations.get("animation")!.startsWith("none") &&
        rule.selectors.some(
          (s) =>
            s.includes(".weather-scene") || s.includes(".weather-rain-glass"),
        ),
    );
    for (const rule of weatherLoopRules) {
      expect(
        rule.media.some((m) =>
          m.includes("prefers-reduced-motion: no-preference"),
        ),
        rule.selectors.join(", "),
      ).toBe(true);
      for (const selector of rule.selectors) {
        expect(selector).toContain('[data-animated="true"]');
      }
    }
    expect(
      weatherLoopRules.some((rule) =>
        rule.selectors.some((s) =>
          s.includes('.weather-rain-glass[data-animated="true"]'),
        ),
      ),
    ).toBe(true);

    expect(css).toContain(
      '.weather-scene[data-paused="true"] .weather-scene-content *::before',
    );
    expect(css).toContain(
      '.weather-scene[data-paused="true"] .weather-scene-content *::after',
    );
    const paused = blockAfter(
      '.weather-scene[data-paused="true"] .weather-scene-frame,',
    );
    expect(paused).toContain("animation-play-state: paused !important");
    // 调色层是 frame 的直接子元素、不在内容层子树里，却带着 26s 的呼吸：
    // 不单独列进这条规则，页面隐藏 / 滚出视口时它还在动（e2e admin-weather / weather 的暂停断言）。
    const pauseStart = css.indexOf(
      '.weather-scene[data-paused="true"] .weather-scene-frame,',
    );
    expect(pauseStart).toBeGreaterThanOrEqual(0);
    const pauseSelectors = css.slice(pauseStart, css.indexOf("{", pauseStart));
    for (const selector of [
      '.weather-scene[data-paused="true"] .weather-grade,',
      '.weather-scene[data-paused="true"] .weather-grade::before,',
      '.weather-scene[data-paused="true"] .weather-grade::after,',
    ]) {
      expect(pauseSelectors).toContain(selector);
    }
  });
});

describe("全站天气背板、材质与性能边界", () => {
  it("唯一全局背板 fixed 铺满视口且不拦截交互，位于 body 主题底色与内容层之间", () => {
    expect(blockAfter("\n  body {")).toContain("bg-background");

    const backdrop = mergedDeclarations(".weather-backdrop", {
      unlayered: true,
    });
    expect(backdrop.get("position")).toBe("fixed");
    expect(backdrop.get("inset")).toBe("0");
    expect(backdrop.get("width")).toBe("100vw");
    expect(backdrop.get("height")).toBe("100dvh");
    expect(backdrop.get("pointer-events")).toBe("none");
    expect(backdrop.get("overflow")).toBe("hidden");
    expect(backdrop.get("isolation")).toBe("isolate");

    const backdropZ = Number(backdrop.get("z-index"));
    const sceneZ = Number(mergedDeclarations(".weather-scene").get("z-index"));
    const veilZ = Number(
      mergedDeclarations(".weather-backdrop::after").get("z-index"),
    );
    const content = mergedDeclarations(".site-weather-content", {
      unlayered: true,
    });
    const contentZ = Number(content.get("z-index"));

    expect(backdropZ).toBe(0);
    expect(sceneZ).toBeGreaterThanOrEqual(0);
    expect(veilZ).toBeGreaterThan(sceneZ);
    expect(content.get("position")).toBe("relative");
    expect(contentZ).toBeGreaterThan(backdropZ);
    // 内容包装层自身不能再用不透明底色把背板盖掉。
    expect(content.has("background")).toBe(false);
    expect(content.has("background-color")).toBe(false);
    expect(content.get("pointer-events")).not.toBe("none");

    const sceneInBackdrop = mergedDeclarations(
      ".weather-backdrop > .weather-scene",
      { unlayered: true },
    );
    expect(sceneInBackdrop.get("position")).toBe("absolute");
    expect(sceneInBackdrop.get("inset")).toBe("0");
    expect(sceneInBackdrop.get("width")).toBe("100%");
    expect(sceneInBackdrop.get("height")).toBe("100%");
    expect(sceneInBackdrop.get("mask-image")).toBe("none");
    expect(sceneInBackdrop.get("border-radius")).toBe("0");

    // 背板规则只在根级声明一次，不依赖它与内容层的相邻兄弟顺序。
    expect(
      rulesFor(".weather-backdrop", { unlayered: true }).every(
        (rule) =>
          !rule.selectors.some((s) => s.includes("+") || s.includes("~")),
      ),
    ).toBe(true);
    expect(
      parsedRules.some((rule) =>
        rule.selectors.some(
          (s) =>
            s.includes(".site-weather-content") &&
            s.includes(".weather-backdrop"),
        ),
      ),
    ).toBe(false);
  });

  it("SSR/无 JS 默认 veil 不依赖 :has，浅/深 veil 分明，纸面与输入底色对比充足", () => {
    const bodyVars = mergedDeclarations("body", { unlayered: true });
    for (const name of [
      "--weather-tint",
      "--weather-veil-top",
      "--weather-veil-mid",
      "--weather-veil-bottom",
      "--weather-veil-glow",
      "--weather-card-alpha",
      "--weather-surface-alpha",
      "--weather-paper-bg",
      "--weather-input-bg",
    ]) {
      expect(bodyVars.get(name), name).toBeTruthy();
    }

    for (const name of [
      "--weather-veil-top",
      "--weather-veil-mid",
      "--weather-veil-bottom",
    ]) {
      const match =
        /^light-dark\(\s*rgb\(([^)]+)\)\s*,\s*rgb\(([^)]+)\)\s*\)$/.exec(
          bodyVars.get(name)!,
        );
      expect(match, `${name} 应使用 light-dark 区分浅深 veil`).toBeTruthy();
      const lightChannels = match![1]!.trim().split(/\s+/).map(Number);
      const darkChannels = match![2]!.trim().split(/\s+/).map(Number);
      expect(lightChannels[0]).toBeGreaterThan(220);
      expect(darkChannels[0]).toBeLessThan(40);
    }

    expect(
      numberFrom(bodyVars.get("--weather-paper-alpha"), "%"),
    ).toBeGreaterThanOrEqual(90);
    expect(bodyVars.get("--weather-input-bg")).toBe(
      "light-dark(var(--background), var(--surface))",
    );

    const lightTheme = declarations(blockAfter(":root {"));
    const darkTheme = declarations(blockAfter('[data-theme="dark"] {'));
    expect(
      contrastRatio(
        lightTheme.get("--foreground")!,
        lightTheme.get("--paper")!,
      ),
    ).toBeGreaterThan(10);
    expect(
      contrastRatio(darkTheme.get("--foreground")!, darkTheme.get("--paper")!),
    ).toBeGreaterThan(10);
    expect(
      contrastRatio(
        darkTheme.get("--foreground")!,
        darkTheme.get("--surface")!,
      ),
    ).toBeGreaterThan(10);
    expect(
      contrastRatio(
        lightTheme.get("--muted-foreground")!,
        lightTheme.get("--paper")!,
      ),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        darkTheme.get("--muted-foreground")!,
        darkTheme.get("--paper")!,
      ),
    ).toBeGreaterThanOrEqual(4.5);
    for (const name of ["--primary", "--pink-dark"]) {
      expect(
        contrastRatio(lightTheme.get(name)!, lightTheme.get("--surface-soft")!),
        `${name} 在页脚浅底上也要达到正文对比度`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("六种天气 data-weather-scene、data-day 与 force 通过 body:has 联动全站变量", () => {
    const tints = new Set<string>();
    for (const condition of [
      "clear",
      "cloudy",
      "rain",
      "snow",
      "thunderstorm",
      "fog",
    ]) {
      const conditionRules = parsedRules.filter(
        (rule) =>
          rule.media.length === 0 &&
          rule.selectors.some(
            (selector) =>
              selector.startsWith("body:has(") &&
              selector.includes(".weather-backdrop .weather-scene") &&
              selector.includes(`[data-weather-scene="${condition}"]`),
          ),
      );
      expect(conditionRules, condition).toHaveLength(1);
      const tint = conditionRules[0]!.declarations.get("--weather-tint");
      expect(tint, `${condition} 的全站光色`).toMatch(/^#[0-9a-f]{6}$/i);
      tints.add(tint!);
    }
    // 六种条件各自给出不同光色，而不是都落到同一个浅色光斑。
    expect(tints.size).toBe(6);

    const clearRule = parsedRules.find((rule) =>
      rule.selectors.some((selector) =>
        selector.includes('.weather-scene[data-weather-scene="clear"]'),
      ),
    );
    expect(clearRule?.declarations.get("--weather-veil-top")).toContain(
      "rgb(255 253 251 / 0.22)",
    );
    expect(clearRule?.declarations.get("--weather-veil-top")).toContain(
      "rgb(12 20 36 / 0.4)",
    );

    const defaultVeilTop = mergedDeclarations("body", { unlayered: true }).get(
      "--weather-veil-top",
    );
    const nightRules = parsedRules.filter(
      (rule) =>
        rule.media.length === 0 &&
        rule.selectors.some(
          (selector) =>
            selector.startsWith("body:has(") &&
            selector.includes('.weather-scene[data-day="false"]'),
        ),
    );
    expect(nightRules).toHaveLength(1);
    const nightVars = nightRules[0]!.declarations;
    expect(nightVars.get("--weather-veil-top")).toBeTruthy();
    expect(nightVars.get("--weather-veil-top")).not.toBe(defaultVeilTop);
    expect(nightVars.get("--weather-veil-bottom")).toBeTruthy();
    expect(nightVars.get("--weather-surface-shadow")).toBeTruthy();
    expect(nightVars.get("--weather-surface-shadow")).not.toBe(
      mergedDeclarations("body", { unlayered: true }).get(
        "--weather-surface-shadow",
      ),
    );
    // 夜里背板更暗，卡片更实一些，品牌粉小字在卡片上才保得住 4.5:1。
    expect(
      numberFrom(nightVars.get("--weather-surface-alpha"), "%"),
    ).toBeGreaterThan(
      numberFrom(
        mergedDeclarations("body", { unlayered: true }).get(
          "--weather-surface-alpha",
        ),
        "%",
      ),
    );

    const force2 = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene[data-weather-force="2"])',
      { unlayered: true },
    );
    const force3 = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene[data-weather-force="3"])',
      { unlayered: true },
    );
    expect(force2.get("--weather-force-veil")).toBeTruthy();
    expect(force3.get("--weather-force-veil")).not.toBe(
      force2.get("--weather-force-veil"),
    );
    expect(
      numberFrom(force3.get("--weather-card-tint-alpha"), "%"),
    ).toBeGreaterThan(numberFrom(force2.get("--weather-card-tint-alpha"), "%"));

    const veil = mergedDeclarations(".weather-backdrop::after", {
      unlayered: true,
    });
    expect(veil.get("pointer-events")).toBe("none");
    expect(veil.get("background")).toContain("var(--weather-force-veil)");
    expect(veil.get("background")).toContain("var(--weather-veil-top)");
    expect(veil.get("background")).toContain("var(--weather-veil-bottom)");
    for (const expensive of ["filter", "backdrop-filter", "mask-image"]) {
      expect(veil.has(expensive), `veil 不应使用 ${expensive}`).toBe(false);
    }
  });

  it("hero、登录壳、相册主表面是受控半透明 veil；玻璃卡片换材质但不把文字变透明", () => {
    for (const selector of [
      ".site-weather-content .home-weather-hero",
      ".site-weather-content .auth-weather-shell",
      ".site-weather-content .album-gallery",
    ]) {
      const surface = mergedDeclarations(selector, { screenOnly: true });
      const visual = `${surface.get("background") ?? ""} ${surface.get("background-color") ?? ""}`;
      expect(visual, selector).toContain("transparent");
      expect(visual, selector).toContain("var(--weather-");
    }

    for (const selector of [
      ".weather-stage .weather-card",
      '.site-weather-content :where([data-slot="card"])',
      ".site-weather-content .mobile-core-nav",
      ".stat-pill",
      '.site-weather-content header[class~="bg-background/80"]',
    ]) {
      const surface = mergedDeclarations(selector);
      expect(surface.get("opacity"), selector).toBeUndefined();
      expect(surface.get("color"), selector).not.toBe("transparent");
      const fill = `${surface.get("background") ?? ""} ${surface.get("background-color") ?? ""}`;
      expect(fill, selector).toContain("transparent");
      expect(fill, selector).toContain("color-mix");
      expect(
        surface.get("border-color") ?? surface.get("border-bottom-color"),
        selector,
      ).toContain("var(--weather-surface-border)");
    }

    const bodyVars = mergedDeclarations("body", { unlayered: true });
    expect(numberFrom(bodyVars.get("--weather-card-alpha"), "%")).toBeLessThan(
      numberFrom(bodyVars.get("--weather-paper-alpha"), "%"),
    );
  });

  it("选中城市和页脚小号文字使用稳定对比色，不把可读性交给动态背景", () => {
    const selected = mergedDeclarations(
      '.weather-city-switch .weather-city-option[aria-pressed="true"]',
    );
    expect(selected.get("color")).toBe("var(--accent-foreground)");

    const footer = mergedDeclarations(
      '.site-weather-content footer[class~="bg-surface-soft"]',
      { screenOnly: true },
    );
    expect(footer.get("background")).toBe("var(--surface-soft)");
    expect(footer.get("border-top-color")).toBe(
      "var(--weather-surface-border)",
    );
  });

  it("文章正文、登录/留言/后台裸 form、editor 与 textarea 使用稳定纸面且在玻璃规则之后", () => {
    const bareForm =
      '.site-weather-content form[data-js-only]:not([class~="bg-card"]):not([class~="bg-background"])';
    const adminBareForm =
      '.admin-weather-shell main form:not([class~="bg-card"]):not([class*="bg-surface"]):not([role="search"])';
    const paperSelectors = [
      ".site-weather-content main > article:has(> .article-body)",
      '.site-weather-content section[aria-labelledby="login-title"]',
      ".site-weather-content .settings-form",
      '.site-weather-content [data-slot="tabs"][class~="bg-card"]',
      bareForm,
      adminBareForm,
    ];

    const bgCardGlass =
      '.site-weather-content :where([class~="bg-card"]):not(:where([class*="rounded-full"], [data-slot="button"]))';
    const glassIndex = parsedRules.findIndex((rule) =>
      rule.selectors.includes(bgCardGlass),
    );
    expect(glassIndex).toBeGreaterThanOrEqual(0);

    for (const selector of paperSelectors) {
      const paper = mergedDeclarations(selector, { screenOnly: true });
      expect(paper.get("background"), selector).toBe("var(--weather-paper-bg)");
      expect(paper.get("backdrop-filter"), selector).toBe("none");
      expect(paper.get("border"), selector).toContain("1px solid");
      expect(paper.get("opacity"), selector).toBeUndefined();
    }

    // 真实同时命中 .bg-card 与纸面选择器的元素，在桌面 1280px 下 background 与 backdrop-filter 都必须由纸面胜出。
    const desktopScreen = { screenAtWidth: 1280 };
    for (const paperSelector of [
      '.site-weather-content section[aria-labelledby="login-title"]',
      ".site-weather-content .settings-form",
      '.site-weather-content [data-slot="tabs"][class~="bg-card"]',
    ]) {
      expect(
        winningDeclaration(
          [paperSelector, bgCardGlass],
          "background",
          desktopScreen,
        ),
      ).toBe("var(--weather-paper-bg)");
      expect(
        winningDeclaration(
          [paperSelector, bgCardGlass],
          "backdrop-filter",
          desktopScreen,
        ),
      ).toBe("none");
    }

    const genericCardGlass = '.site-weather-content :where([data-slot="card"])';
    expect(
      mergedDeclarations(genericCardGlass, { screenAtWidth: 1280 }).get(
        "backdrop-filter",
      ),
    ).toContain("blur(10px)");
    expect(
      mergedDeclarations(genericCardGlass, { screenAtWidth: 390 }).has(
        "backdrop-filter",
      ),
    ).toBe(false);
    expect(
      mergedDeclarations(".weather-stage .weather-card", {
        screenAtWidth: 390,
      }).get("backdrop-filter"),
    ).toBe("none");

    const inputRule = parsedRules.find(
      (rule) =>
        inContext(rule, { screenOnly: true }) &&
        rule.declarations.get("background-color") === "var(--weather-input-bg)",
    );
    expect(inputRule).toBeTruthy();
    const inputSelectors = inputRule!.selectors.join(" ");
    for (const token of [
      "textarea",
      '[data-slot="textarea"]',
      '[data-slot="input"]',
      '[contenteditable="true"]',
    ]) {
      expect(inputSelectors).toContain(token);
    }
    expect(inputRule!.declarations.get("color")).toBe("var(--foreground)");
    // 不用阴影简写盖掉 focus-visible 的焦点环。
    expect(inputRule!.declarations.has("box-shadow")).toBe(false);
    expect(inputRule!.declarations.has("outline")).toBe(false);
  });

  it("导航与移动底栏原有 z-index/bottom 不被破坏，弹窗/抽屉/Toast/Lightbox 真实在天气层之上", () => {
    const nav = mergedDeclarations(".mobile-core-nav");
    expect(nav.get("position")).toBe("fixed");
    expect(nav.get("z-index")).toBe("45");
    expect(nav.get("bottom")).toBe("max(0.75rem, env(safe-area-inset-bottom))");

    for (const selector of [
      ".site-weather-content .mobile-core-nav",
      '.site-weather-content header[class~="bg-background/80"]',
    ]) {
      for (const rule of rulesFor(selector)) {
        expect(rule.declarations.has("z-index")).toBe(false);
        expect(rule.declarations.has("position")).toBe(false);
        expect(rule.declarations.has("bottom")).toBe(false);
      }
    }

    const controls = mergedDeclarations(".weather-backdrop-controls", {
      unlayered: true,
    });
    const contentZ = Number(
      mergedDeclarations(".site-weather-content", { unlayered: true }).get(
        "z-index",
      ),
    );
    const controlsZ = Number(controls.get("z-index"));
    expect(controls.get("position")).toBe("fixed");
    expect(controls.get("pointer-events")).toBe("none");
    expect(controlsZ).toBeGreaterThan(contentZ);
    expect(controlsZ).toBeLessThan(50);

    const dialogSource = readFileSync(
      path.join(process.cwd(), "src", "components", "ui", "dialog.tsx"),
      "utf8",
    );
    const drawerSource = readFileSync(
      path.join(process.cwd(), "src", "components", "ui", "drawer.tsx"),
      "utf8",
    );
    expect(dialogSource).toContain('data-slot="dialog-content"');
    expect(dialogSource).toContain("z-50");
    expect(drawerSource).toContain('data-slot="drawer-content"');
    expect(drawerSource).toContain("z-50");

    const yarlStyles = readFileSync(
      path.join(
        process.cwd(),
        "node_modules",
        "yet-another-react-lightbox",
        "dist",
        "styles.css",
      ),
      "utf8",
    );
    const yarlPortal = /\.yarl__portal\{([^}]*)\}/.exec(yarlStyles)?.[1] ?? "";
    expect(yarlPortal).toContain("position:fixed");
    expect(
      Number(/z-index:[^,]*,(\d+)\)/.exec(yarlPortal)?.[1]),
    ).toBeGreaterThan(contentZ);

    const sonnerStyles = readFileSync(
      path.join(process.cwd(), "node_modules", "sonner", "dist", "styles.css"),
      "utf8",
    );
    const toasterRule =
      /\[data-sonner-toaster\]\s*\{([^}]*)\}/.exec(sonnerStyles)?.[1] ?? "";
    expect(Number(/z-index:\s*(\d+)/.exec(toasterRule)?.[1])).toBeGreaterThan(
      contentZ,
    );
  });

  it("弹窗/抽屉/Lightbox 打开时暂停全屏 CSS 动画含伪元素，不绑定常驻触发器", () => {
    const modalHas =
      'body:has([data-slot="dialog-content"], [data-slot="drawer-content"], .yarl__portal)';
    for (const target of [
      ".weather-backdrop",
      ".weather-backdrop *",
      ".weather-backdrop *::before",
      ".weather-backdrop *::after",
    ]) {
      expect(
        mergedDeclarations(`${modalHas} ${target}`, { unlayered: true }).get(
          "animation-play-state",
        ),
      ).toBe("paused !important");
    }

    const pauseSelectors = parsedRules
      .filter(
        (rule) =>
          rule.declarations.get("animation-play-state") ===
            "paused !important" &&
          rule.selectors.some((s) => s.includes(".weather-backdrop")),
      )
      .flatMap((rule) => rule.selectors);
    expect(pauseSelectors.length).toBeGreaterThanOrEqual(4);
    for (const selector of pauseSelectors) {
      expect(selector).toContain(".weather-backdrop");
      expect(selector).not.toContain("[data-lightbox]");
      expect(selector).not.toContain("dialog-trigger");
      expect(selector).not.toContain("drawer-trigger");
      expect(selector).not.toContain(".weather-card");
    }
  });

  it("reduce 下全站背板与场景的所有元素/伪元素禁用 animation 和 transition，不只首页", () => {
    const reduceContext: RuleContext = {
      media: "(prefers-reduced-motion: reduce)",
    };
    for (const selector of [
      ".weather-backdrop",
      ".weather-backdrop::before",
      ".weather-backdrop::after",
      ".weather-backdrop *",
      ".weather-backdrop *::before",
      ".weather-backdrop *::after",
      ".weather-stage",
      ".weather-stage *::before",
      ".weather-stage *::after",
      ".weather-scene",
      ".weather-scene *::before",
      ".weather-scene *::after",
      ".weather-scene-content",
      ".weather-scene-content *",
      ".weather-scene-content *::before",
      ".weather-scene-content *::after",
    ]) {
      const rule = mergedDeclarations(selector, reduceContext);
      expect(rule.get("animation"), selector).toBe("none !important");
      expect(rule.get("transition"), selector).toBe("none !important");
    }

    expect(
      mergedDeclarations("*", reduceContext).get("animation-duration"),
    ).toBe("0.01ms !important");
    expect(
      mergedDeclarations("html", reduceContext).get("scroll-behavior"),
    ).toBe("auto");
  });

  it("print 完全隐藏 fixed 天气与控件、恢复白底静态流，不改年度 PDF 与相册规则", () => {
    const printContext: RuleContext = { media: "print" };
    for (const selector of [
      ".weather-backdrop",
      ".weather-backdrop::before",
      ".weather-backdrop::after",
      ".weather-backdrop-controls",
      ".weather-nearby-exit",
    ]) {
      expect(mergedDeclarations(selector, printContext).get("display")).toBe(
        "none !important",
      );
    }

    const printBody = mergedDeclarations("body", printContext);
    expect(printBody.get("background-color")).toBe("#ffffff !important");
    expect(printBody.get("background-image")).toBe("none !important");

    const printContent = mergedDeclarations(
      ".site-weather-content",
      printContext,
    );
    expect(printContent.get("position")).toBe("static !important");
    expect(printContent.get("z-index")).toBe("auto !important");

    // 屏幕玻璃与纸面规则在打印媒体里不存在，原 Tailwind 年度 PDF 卡片、分页和表格规则照常生效。
    expect(
      rulesFor(
        '.site-weather-content :where([data-slot="card"])',
        printContext,
      ),
    ).toEqual([]);
    expect(rulesFor(".article-body", printContext)).toEqual([]);

    const printSelectors = parsedRules
      .filter((rule) => inContext(rule, printContext))
      .flatMap((rule) => rule.selectors);
    for (const selector of printSelectors) {
      expect(selector).not.toContain(".album-grid");
      expect(selector).not.toContain("main dl");
      expect(selector).not.toContain("break-inside");
    }
    expect(
      parsedRules.some(
        (rule) =>
          inContext(rule, printContext) &&
          rule.declarations.has("backdrop-filter"),
      ),
    ).toBe(false);
    expect(
      mergedDeclarations(".mobile-core-nav", printContext).get("display"),
    ).toBe("none");
  });

  it("print 隐藏首页切城、附近按钮与卡片雨壳/内层，保留 .weather-card 天气正文且恢复 screen 后重现", () => {
    const printContext: RuleContext = { media: "print" };
    for (const selector of [
      ".weather-city-switch",
      ".weather-nearby",
      ".weather-card-rain-shell",
      ".weather-card-rain",
    ]) {
      expect(mergedDeclarations(selector, printContext).get("display")).toBe(
        "none !important",
      );
    }

    const host = document.createElement("div");
    host.innerHTML = `
      <div class="weather-stage">
        <div class="weather-city-switch" role="group" aria-label="切换城市天气">
          <button type="button" class="weather-city-option inline-flex">阿明 · 晴天市</button>
          <button type="button" class="weather-city-option inline-flex">小予 · 雪夜城</button>
        </div>
        <section class="weather-card" aria-label="当前天气">
          <div class="weather-card-heading">
            <div class="weather-card-place">
              <p>附近</p>
              <p><span class="weather-card-copy-frame">强阵雨</span></p>
            </div>
            <strong class="weather-temperature"><span class="weather-temperature-value">17<span>°</span></span></strong>
          </div>
          <div class="weather-card-details"><span>体感 16°</span><span>湿度 96%</span></div>
          <button type="button" class="weather-nearby inline-flex">使用附近天气</button>
          <div class="weather-card-rain-shell" data-animated="true" data-weather-force="3">
            <div class="weather-card-rain">
              <span class="weather-card-rain-impact"></span>
            </div>
          </div>
        </section>
      </div>`;
    document.body.appendChild(host);
    try {
      const q = (selector: string) => host.querySelector(selector)!;
      const citySwitch = q(".weather-city-switch");
      const nearbyButton = q(".weather-nearby");
      const shell = q(".weather-card-rain-shell");
      const cardRain = q(".weather-card-rain");
      const weatherCard = q(".weather-card");
      const weatherCopySelectors = [
        ".weather-card-place",
        ".weather-card-copy-frame",
        ".weather-temperature",
        ".weather-temperature-value",
        ".weather-card-details",
      ];

      const SCREEN: SimEnv = { print: false, reduce: false };
      const PRINT: SimEnv = { print: true, reduce: false };

      // screen 基准：这些控件与卡片雨壳本身处于可显示状态，后续 print 隐藏不是真空断言。
      expect(cascadedValue(citySwitch, "display", SCREEN)).toBe("grid");
      expect(
        cascadedValue(nearbyButton, "display", SCREEN) ?? "",
      ).not.toContain("none");
      expect(cascadedValue(shell, "display", SCREEN) ?? "block").not.toBe(
        "none",
      );
      expect(cascadedValue(cardRain, "display", SCREEN)).toBe("block");

      // print：切城容器、附近按钮、卡片雨壳与内层全部显式 display:none !important。
      for (const el of [citySwitch, nearbyButton, shell, cardRain]) {
        expect(cascadedValue(el, "display", PRINT)).toBe("none !important");
      }

      // print：.weather-card 本体与天气文字/温度/详情正文保留可读，不被按钮或雨层规则连带隐藏。
      expect(cascadedValue(weatherCard, "display", PRINT) ?? "block").not.toBe(
        "none",
      );
      expect(cascadedValue(weatherCard, "visibility", PRINT) ?? "visible").toBe(
        "visible",
      );
      for (const selector of weatherCopySelectors) {
        const el = q(selector);
        expect(
          cascadedValue(el, "display", PRINT) ?? "",
          `${selector} 不应在 print 隐藏`,
        ).not.toContain("none");
        expect(
          cascadedValue(el, "visibility", PRINT) ?? "visible",
          `${selector} visibility`,
        ).toBe("visible");
      }

      // 恢复 screen：切城、附近按钮与卡片雨内层重新回到屏幕显示规则，且 shell 本身未被隐藏。
      expect(cascadedValue(citySwitch, "display", SCREEN)).toBe("grid");
      expect(
        cascadedValue(nearbyButton, "display", SCREEN) ?? "",
      ).not.toContain("none");
      expect(cascadedValue(shell, "display", SCREEN) ?? "block").not.toBe(
        "none",
      );
      expect(cascadedValue(cardRain, "display", SCREEN)).toBe("block");
    } finally {
      host.remove();
    }
  });

  it("移动附近天气入口 44px、避开底栏与 safe-area，桌面断点与底栏隐藏断点一致", () => {
    const exit = mergedDeclarations(".weather-nearby-exit", {
      unlayered: true,
    });
    expect(exit.get("position")).toBe("fixed");
    expect(exit.get("pointer-events")).toBe("auto");
    expect(numberFrom(exit.get("min-height"), "px")).toBeGreaterThanOrEqual(44);
    expect(numberFrom(exit.get("min-width"), "px")).toBeGreaterThanOrEqual(44);
    expect(exit.get("right")).toContain("env(safe-area-inset-right)");
    expect(exit.get("bottom")).toContain("env(safe-area-inset-bottom)");

    const navBase = mergedDeclarations(".mobile-core-nav");
    const navBottom = navBase.get("bottom")!;
    // 入口 bottom 直接以底栏 bottom 公式为基准，再向上抬过底栏自身高度。
    expect(exit.get("bottom")).toContain(navBottom);
    const extraRem = Number(
      /\+\s*([\d.]+)rem\s*\)$/.exec(exit.get("bottom")!)?.[1],
    );
    const itemMinHeightRem = numberFrom(
      mergedDeclarations(".mobile-core-nav > a").get("min-height"),
      "rem",
    );
    const navPadding = navBase.get("padding")!.split(" ");
    const navVerticalPaddingRem = numberFrom(navPadding[0], "rem") * 2;
    expect(extraRem).toBeGreaterThan(itemMinHeightRem + navVerticalPaddingRem);

    const navHideRule = parsedRules.find(
      (rule) =>
        rule.selectors.includes(".mobile-core-nav") &&
        rule.declarations.get("display") === "none" &&
        rule.media.some((m) => m.includes("min-width:")),
    );
    const breakpoint = /min-width:\s*([\d.]+)rem/.exec(
      navHideRule?.media.join(" ") ?? "",
    )?.[1];
    expect(breakpoint).toBeTruthy();

    const desktopExit = mergedDeclarations(".weather-nearby-exit", {
      media: `(min-width: ${breakpoint}rem)`,
    });
    expect(desktopExit.get("bottom")).toBe(
      "max(1rem, env(safe-area-inset-bottom))",
    );
    expect(desktopExit.get("right")).toContain("env(safe-area-inset-right)");
  });

  it("远景按 100vw/100dvh 构图，移动减粒子与全屏大图层去 blur 控制成本", () => {
    for (const name of [
      "weather-rainfall",
      "weather-snowfall",
      "weather-rain-streak-fall",
    ]) {
      const block = blockAfter(`@keyframes ${name}`);
      const dvhValues = [...block.matchAll(/(-?[\d.]+)dvh/g)].map((m) =>
        Number(m[1]),
      );
      expect(Math.min(...dvhValues)).toBeLessThanOrEqual(-15);
      expect(Math.max(...dvhValues)).toBeGreaterThanOrEqual(110);
      expect(block).not.toMatch(/-?\d+rem/);
    }

    for (const layer of ["far", "mid", "near"]) {
      const cloud = mergedDeclarations(
        `.weather-backdrop .weather-cloud-${layer}`,
        { unlayered: true },
      );
      expect(cloud.get("width")).toContain("vw");
      expect(cloud.get("top")).toMatch(/%$/);
      expect(cloud.get("filter")).toBe("none");
    }

    const backdropScale = mergedDeclarations(".weather-backdrop", {
      unlayered: true,
    });
    expect(backdropScale.get("--weather-corona-size")).toContain("vmax");
    const corona = mergedDeclarations(".weather-backdrop .weather-sun-corona", {
      unlayered: true,
    });
    expect(corona.get("width")).toBe("var(--weather-corona-size)");
    expect(corona.get("margin")).toBe(
      "calc(var(--weather-corona-size) / -2) 0 0 calc(var(--weather-corona-size) / -2)",
    );

    for (const selector of [
      ".weather-backdrop .weather-fog-far",
      ".weather-backdrop .weather-fog-mid",
      ".weather-backdrop .weather-fog-near",
      ".weather-backdrop .weather-snow-near::before",
      ".weather-backdrop .weather-distant-glow",
    ]) {
      expect(mergedDeclarations(selector).get("filter"), selector).toBe("none");
    }

    const coarseSelectors = parsedRules
      .filter(
        (rule) =>
          inContext(rule, { media: "(pointer: coarse)" }) &&
          rule.declarations.get("display") === "none",
      )
      .flatMap((rule) => rule.selectors);
    for (const expected of [
      ".weather-backdrop .weather-raindrop:nth-child(even)",
      ".weather-backdrop .weather-snowflake:nth-child(even)",
      ".weather-backdrop .weather-star:nth-child(even)",
      ".weather-backdrop .weather-ripple:nth-child(n + 4)",
    ]) {
      expect(coarseSelectors).toContain(expected);
    }

    // 手机端卡片关掉 backdrop-filter 采样并提高不透明度；桌面保留轻 blur。
    const mobileCard = mergedDeclarations(".weather-stage .weather-card", {
      media: "(max-width: 47.999rem)",
    });
    expect(mobileCard.get("backdrop-filter")).toBe("none");
    expect(
      numberFrom(
        mergedDeclarations("body", {
          media: "(max-width: 47.999rem)",
        }).get("--weather-surface-alpha"),
        "%",
      ),
    ).toBeGreaterThan(90);
    const desktopCard = mergedDeclarations(".weather-stage .weather-card", {
      media: "(min-width: 48rem)",
    });
    expect(desktopCard.get("backdrop-filter")).toContain("blur(10px)");
  });
});

/** 关键帧解析：按花括号配对切出每个百分比停点，避免 var()/calc() 里的逗号与括号干扰。 */
type KeyframeStop = {
  points: number[];
  declarations: Map<string, string>;
};

function keyframeStops(name: string): {
  list: KeyframeStop[];
  byPoint: Map<number, Map<string, string>>;
} {
  const marker = `@keyframes ${name}`;
  const start = css.indexOf(marker);
  expect(start, `缺少 @keyframes ${name}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  const list: KeyframeStop[] = [];
  let cursor = open + 1;
  while (cursor < css.length) {
    while (cursor < css.length && /\s/.test(css[cursor])) cursor += 1;
    if (cursor >= css.length || css[cursor] === "}") break;
    const stopOpen = css.indexOf("{", cursor);
    expect(stopOpen).toBeGreaterThan(cursor);
    const selectorText = css
      .slice(cursor, stopOpen)
      .replace(/\s+/g, " ")
      .trim();
    let depth = 1;
    let close = stopOpen + 1;
    while (close < css.length && depth > 0) {
      if (css[close] === "{") depth += 1;
      else if (css[close] === "}") depth -= 1;
      close += 1;
    }
    const points = selectorText.split(",").map((part) => {
      const p = part.trim();
      if (p === "from") return 0;
      if (p === "to") return 100;
      return Number.parseFloat(p);
    });
    list.push({
      points,
      declarations: parseRuleDeclarations(css.slice(stopOpen + 1, close - 1)),
    });
    cursor = close;
  }
  const byPoint = new Map<number, Map<string, string>>();
  for (const stop of list) {
    for (const point of stop.points) byPoint.set(point, stop.declarations);
  }
  expect(list.length).toBeGreaterThan(0);
  return { list, byPoint };
}

/** 动画简写按 token 切分（var(--duration, 1.6s) 内部空格不拆开），取第 1/2 个时间值为时长与延迟。 */
function animationTiming(value: string | undefined) {
  expect(value).toBeTruthy();
  const tokens = value!.match(/var\([^()]*\)|[^\s]+/g) ?? [];
  const times = tokens
    .slice(1)
    .filter(
      (t) => /^-?[\d.]+m?s$/.test(t) || /^var\(--(duration|delay)\b/.test(t),
    );
  return { name: tokens[0], duration: times[0], delay: times[1] };
}

type SimEnv = {
  reduce?: boolean;
  coarse?: boolean;
  print?: boolean;
  dark?: boolean;
  width?: number;
};

function ruleAppliesInEnv(rule: CssRule, env: SimEnv): boolean {
  const width = env.width ?? 1280;
  for (const raw of rule.media) {
    if (raw.startsWith("@layer")) continue;
    if (!raw.startsWith("@media")) return false;
    const q = raw.replace(/\s+/g, " ");
    if (q.includes("print") && !env.print) return false;
    if (!q.includes("print") && env.print) return false;
    if (q.includes("prefers-reduced-motion: reduce") && !env.reduce)
      return false;
    if (q.includes("prefers-reduced-motion: no-preference") && env.reduce) {
      return false;
    }
    if (q.includes("pointer: coarse") && !env.coarse) return false;
    if (q.includes("prefers-color-scheme: dark") && !env.dark) return false;
    const min = /min-width:\s*([\d.]+)rem/.exec(q);
    const max = /max-width:\s*([\d.]+)rem/.exec(q);
    if (min && width < Number(min[1]) * 16) return false;
    if (max && width > Number(max[1]) * 16) return false;
    if (
      !q.includes("print") &&
      !q.includes("screen") &&
      !q.includes("prefers-") &&
      !q.includes("pointer:") &&
      !min &&
      !max
    ) {
      return false;
    }
  }
  return true;
}

function targetMatches(
  selector: string,
  el: Element,
  pseudo?: "::before" | "::after",
): boolean {
  const m = /::(before|after)$/.exec(selector);
  if (m) {
    if (pseudo !== `::${m[1]}`) return false;
    return el.matches(selector.slice(0, m.index));
  }
  if (pseudo) return false;
  return el.matches(selector);
}

/** 模拟单个元素/伪元素在指定媒体环境下的最终声明（支持 important、layer 内外与特异性）。 */
function cascadedValue(
  el: Element,
  property: string,
  env: SimEnv = {},
  pseudo?: "::before" | "::after",
): string | undefined {
  const candidates: {
    value: string;
    important: boolean;
    layerRank: number;
    spec: Specificity;
    index: number;
  }[] = [];
  for (const rule of parsedRules) {
    if (!ruleAppliesInEnv(rule, env)) continue;
    const value = rule.declarations.get(property);
    if (value === undefined) continue;
    const matched = rule.selectors.filter((s) => targetMatches(s, el, pseudo));
    if (matched.length === 0) continue;
    const bestSpec = matched
      .map(specificity)
      .sort((a, b) => compareSpecificity(b, a))[0]!;
    const important = /!important\s*$/.test(value);
    const layered = rule.media.some((m) => m.startsWith("@layer"));
    const layerRank = important ? (layered ? 1 : 0) : layered ? 0 : 1;
    candidates.push({
      value,
      important,
      layerRank,
      spec: bestSpec,
      index: rule.index,
    });
  }
  candidates.sort((a, b) => {
    if (a.important !== b.important) return a.important ? 1 : -1;
    if (a.layerRank !== b.layerRank) return a.layerRank - b.layerRank;
    const bySpec = compareSpecificity(a.spec, b.spec);
    return bySpec !== 0 ? bySpec : a.index - b.index;
  });
  return candidates.at(-1)?.value;
}

/** 构造与并行组件一致的 DOM（18 雨滴、6 涟漪、14 雨丝、8 撞击、8 玻璃水滴）。 */
function buildRainDom(
  options: {
    force?: number;
    intensity?: string;
    day?: boolean;
    animated?: boolean;
    paused?: boolean;
  } = {},
) {
  const force = String(options.force ?? 2);
  const intensity = options.intensity ?? "standard";
  const day = String(options.day ?? true);
  const animated = String(options.animated ?? true);
  const paused = String(options.paused ?? false);
  const root = document.createElement("div");
  root.innerHTML = `
    <div class="weather-backdrop">
      <div class="weather-scene" data-weather-scene="rain" data-weather-force="${force}" data-day="${day}" data-intensity="${intensity}" data-animated="${animated}" data-paused="${paused}">
        <div class="weather-scene-frame" data-weather-force="${force}" data-intensity="${intensity}">
          <div class="weather-scene-content">
            <span class="weather-rain-veil"></span>
            <div class="weather-rain-near">${'<span class="weather-particle weather-raindrop"></span>'.repeat(18)}</div>
            <div class="weather-ripples">${'<span class="weather-ripple"></span>'.repeat(6)}</div>
            <div class="weather-rain-streaks">${'<span class="weather-rain-streak"></span>'.repeat(14)}</div>
          </div>
        </div>
      </div>
      <div class="weather-rain-glass" data-animated="${animated}" data-paused="${paused}" data-weather-force="${force}" data-day="${day}" data-intensity="${intensity}">
        <span class="weather-rain-glass-condensation"></span>
        <div class="weather-rain-glass-drops">${'<span class="weather-glass-drop"></span>'.repeat(8)}</div>
      </div>
    </div>`;
  const backdrop = root.firstElementChild as HTMLElement;
  const q = <T extends Element = HTMLElement>(selector: string) =>
    backdrop.querySelector(selector) as T;
  const qa = (selector: string) => [...backdrop.querySelectorAll(selector)];
  const glass = q(".weather-rain-glass");
  const scene = q(".weather-scene");
  return {
    backdrop,
    scene,
    frame: q(".weather-scene-frame"),
    raindrops: qa(".weather-raindrop"),
    ripples: qa(".weather-ripple"),
    veil: q(".weather-rain-veil"),
    streaksBox: q(".weather-rain-streaks"),
    streaks: qa(".weather-rain-streak"),
    glass,
    condensation: q(".weather-rain-glass-condensation"),
    dropsBox: q(".weather-rain-glass-drops"),
    drops: qa(".weather-glass-drop"),
  };
}

function visibleCount(
  elements: Element[],
  container: Element,
  env: SimEnv,
): number {
  if (cascadedValue(container, "display", env) === "none") return 0;
  return elements.filter((el) => cascadedValue(el, "display", env) !== "none")
    .length;
}

describe("天气落到内容上：闪电同步、雪檐、页头滴水、底栏淌水、晨昏光边、晴天眩光", () => {
  const motion = (rule: CssRule) =>
    rule.media.some((m) => m.includes("prefers-reduced-motion: no-preference"));
  const screenMotion = (rule: CssRule) =>
    rule.media.some(
      (m) =>
        m.startsWith("@media screen") &&
        m.includes("prefers-reduced-motion: no-preference"),
    );
  const bodyRulesWith = (marker: string) =>
    parsedRules.filter(
      (rule) =>
        rule.media.length === 0 &&
        rule.selectors.some(
          (s) => s.startsWith("body:has(") && s.includes(marker),
        ),
    );

  it("全局时钟：三个数字属性已注册，只由 body 驱动，受 no-preference + data-animated 门控", () => {
    for (const [name, initial] of [
      ["--weather-lightning-sheet", "0"],
      ["--weather-lightning-core", "0"],
      ["--weather-snow-cap", "1"],
    ] as const) {
      const block = blockAfter(new RegExp(`@property\\s+${name}\\s*\\{`));
      expect(block).toContain('syntax: "<number>"');
      expect(block).toContain("inherits: true");
      expect(block).toContain(`initial-value: ${initial}`);
    }

    // 带 animation 的 body 规则只有两条：雷暴闪电、雪檐堆积。都只在 no-preference 里，选择器都带 data-animated。
    const bodyClocks = parsedRules.filter(
      (rule) =>
        rule.declarations.has("animation") &&
        rule.selectors.every(
          (s) =>
            s.startsWith("body:has(") && s.endsWith('[data-animated="true"])'),
        ),
    );
    expect(bodyClocks).toHaveLength(2);
    // 全局时钟只在「精确指针」设备上跑：继承属性每帧变化要重算整棵文档，手机上太贵。
    for (const rule of bodyClocks) {
      expect(motion(rule), rule.selectors.join(", ")).toBe(true);
      expect(screenMotion(rule), rule.selectors.join(", ")).toBe(true);
      expect(
        rule.media.some(
          (m) => m.includes("(hover: hover)") && m.includes("(pointer: fine)"),
        ),
        rule.selectors.join(", "),
      ).toBe(true);
      for (const selector of rule.selectors) {
        expect(selector).toContain('[data-animated="true"]');
        expect(selector).not.toContain(".site-weather-content");
      }
    }
    // 触控设备的回退：远光伪元素自己用合成器动画闪（同节奏、同双脉冲），只动 opacity / transform。
    const flashRules = parsedRules.filter(
      (rule) =>
        (rule.declarations.get("animation") ?? "").includes(
          "weather-lightning-",
        ) && (rule.declarations.get("animation") ?? "").includes("-flash"),
    );
    expect(flashRules).toHaveLength(2);
    for (const rule of flashRules) {
      expect(motion(rule)).toBe(true);
      expect(
        rule.media.some(
          (m) => m.includes("hover: none") || m.includes("pointer: coarse"),
        ),
      ).toBe(true);
      for (const selector of rule.selectors) {
        expect(selector).toContain('[data-animated="true"]');
        expect(selector).toContain(".weather-distant-glow::");
      }
    }
    for (const [name, duration] of [
      ["weather-lightning-sheet-flash", "12s"],
      ["weather-lightning-core-flash", "17s"],
    ] as const) {
      const { list, byPoint } = keyframeStops(name);
      for (const stop of list) {
        for (const prop of stop.declarations.keys()) {
          expect(["transform", "opacity"], `${name}: ${prop}`).toContain(prop);
        }
      }
      expect(byPoint.get(0)?.get("opacity")).toBe("0");
      expect(byPoint.get(100)?.get("opacity")).toBe("0");
      expect(
        flashRules.some((rule) =>
          rule.declarations.get("animation")?.includes(`${name} ${duration}`),
        ),
      ).toBe(true);
    }
    const storm = bodyClocks.find((rule) =>
      rule.selectors.some((s) => s.includes('"thunderstorm"')),
    )!;
    const snow = bodyClocks.find((rule) =>
      rule.selectors.some((s) => s.includes('"snow"')),
    )!;
    expect(storm.declarations.get("animation")).toMatch(
      /weather-lightning-sheet 12s linear infinite,\s*weather-lightning-core 17s linear -6s infinite/,
    );
    expect(snow.declarations.get("animation")).toContain(
      "weather-snow-cap-settle 3.4s",
    );

    // 雪檐进度：0 → 略微堆过头（> 1）→ 压实回 1。
    const { list } = keyframeStops("weather-snow-cap-settle");
    const levels = list.map((stop) =>
      Number(stop.declarations.get("--weather-snow-cap")),
    );
    expect(levels[0]).toBe(0);
    expect(Math.max(...levels)).toBeGreaterThan(1);
    expect(levels[levels.length - 1]).toBe(1);
    for (const stop of list) {
      expect([...stop.declarations.keys()]).toEqual(["--weather-snow-cap"]);
    }

    // 默认（SSR / 无 JS / reduce / 非雷暴非雪）三个值都是静止的：时钟 0、雪檐满。
    const body = mergedDeclarations("body", { unlayered: true });
    expect(body.get("--weather-snow-cap")).toBe("1");
    expect(body.get("--weather-lightning-light")).toContain(
      "var(--weather-lightning-core)",
    );
    expect(body.get("--weather-lightning-light")).toContain(
      "var(--weather-lightning-sheet)",
    );
    expect(body.get("--weather-sun-rim")).toMatch(/rgb\(255 255 255 \/ 0\)/);
    expect(body.get("--weather-hero-light")).toMatch(/rgb\(255 255 255 \/ 0\)/);
    expect(body.get("--weather-surface-top")).toContain("rgb(0 0 0 / 0)");
    expect(body.get("--weather-snow-cap-height")).toBe("7px");
  });

  it("雪檐：下雪时卡片与底栏背景的最上一层换成雪团瓦片，厚度随雪势", () => {
    // 按条件的 body 规则仍然只有一条；雪檐层声明在表面自己身上（var() 在声明处代入，放 body 上卡片本地覆盖会失效）。
    const snow = bodyRulesWith('[data-weather-scene="snow"]');
    expect(snow).toHaveLength(1);
    expect(snow[0]!.declarations.has("--weather-surface-top")).toBe(false);
    const capRules = parsedRules.filter(
      (rule) =>
        rule.declarations.has("--weather-surface-top") &&
        rule !== undefined &&
        rule.declarations
          .get("--weather-surface-top")!
          .includes("var(--weather-snow-cap-tile)"),
    );
    expect(capRules).toHaveLength(1);
    const cap = capRules[0]!;
    for (const selector of cap.selectors) {
      expect(selector.startsWith("body:has(.weather-scene-snow)")).toBe(true);
      expect(selector).not.toContain(".weather-backdrop");
      expect(selector).toContain(".site-weather-content");
      expect(selector).toContain(".mobile-core-nav");
      // 不碰胶囊（rounded-full）、按钮、表单与正文。
      expect(selector).toContain('[class*="rounded-full"]');
      expect(selector).not.toMatch(
        /(^|[\s,>(])(form|article|input|textarea)([\s.#:[>+~,)]|$)/,
      );
    }
    const top = cap.declarations.get("--weather-surface-top")!;
    expect(top).toContain("var(--weather-snow-cap-tile)");
    expect(cap.declarations.get("--weather-snow-cap-tile")).toContain(
      "var(--weather-snow-cap) * var(--weather-snow-cap-height)",
    );
    expect(top).toContain(
      "var(--weather-snow-cap) * var(--weather-snow-cap-height)",
    );
    expect(top).toContain("var(--weather-snow-cap-tone)");
    expect(top).toContain("var(--weather-snow-cap-shade)");
    expect(top.match(/repeat-x/g)?.length).toBeGreaterThanOrEqual(4);

    // 悬停 / 聚焦把雪碰掉，离开再积回来：只动已注册的 --weather-snow-cap，用 animation 不接管卡片的 transition。
    const hoverRules = parsedRules.filter(
      (rule) =>
        (rule.declarations.get("animation") ?? "").includes(
          "weather-snow-cap-",
        ) && rule.selectors.some((s) => s.includes(":hover")),
    );
    expect(hoverRules).toHaveLength(2);
    for (const rule of hoverRules) {
      expect(screenMotion(rule)).toBe(true);
      expect(
        rule.media.some(
          (m) => m.includes("hover: hover") && m.includes("pointer: fine"),
        ),
      ).toBe(true);
      for (const selector of rule.selectors) {
        expect(selector.startsWith("body:has(.weather-scene-snow")).toBe(true);
        expect(selector).not.toContain(".weather-backdrop");
      }
    }
    expect(hoverRules.map((r) => r.declarations.get("animation"))).toEqual([
      "weather-snow-cap-off 0.45s ease-in forwards",
      "weather-snow-cap-on 2.4s ease-out both",
    ]);
    for (const [name, from, to] of [
      ["weather-snow-cap-off", "1", "0"],
      ["weather-snow-cap-on", "0", "1"],
    ] as const) {
      const { list } = keyframeStops(name);
      expect(list[0]?.declarations.get("--weather-snow-cap")).toBe(from);
      expect(
        list[list.length - 1]?.declarations.get("--weather-snow-cap"),
      ).toBe(to);
      for (const stop of list) {
        expect([...stop.declarations.keys()]).toEqual(["--weather-snow-cap"]);
      }
    }

    const height = (force: string) =>
      mergedDeclarations(
        `body:has(.weather-backdrop .weather-scene[data-weather-force="${force}"])`,
        { unlayered: true },
      ).get("--weather-snow-cap-height");
    expect(height("2")).toBe("9px");
    expect(height("3")).toBe("11px");

    // 通用卡、天气卡、底栏都把这一层放在背景最上面；没下雪时它是全透明渐变，什么都不画。
    const glass =
      '.site-weather-content :where([class~="bg-card"]):not(:where([class*="rounded-full"], [data-slot="button"]))';
    for (const selector of [
      glass,
      '.site-weather-content :where([data-slot="card"])',
      ".weather-stage .weather-card",
    ]) {
      const background = mergedDeclarations(selector).get("background")!;
      expect(background, selector).toMatch(
        /^var\(\s*--weather-surface-top,\s*linear-gradient\(rgb\(0 0 0 \/ 0\), rgb\(0 0 0 \/ 0\)\)\s*\)/,
      );
    }
    const nav = mergedDeclarations(".site-weather-content .mobile-core-nav");
    expect(nav.get("background-image")).toMatch(
      /^var\(\s*--weather-surface-top,/,
    );
  });

  it("表面光边：卡片 / 页头 / 底栏接闪电与晨昏 / 月光，小胶囊只接闪电，hero 接侧光", () => {
    const glass = '.site-weather-content :where([data-slot="card"])';
    const card = mergedDeclarations(glass).get("box-shadow");
    // 最后那层是可点卡片悬停 / 聚焦时的环境影（见「微交互细节」），默认透明。
    expect(card).toBe(
      "var(--weather-lightning-light), var(--weather-sun-rim), var(--weather-specular), var(--weather-surface-shadow), var(--surface-lift, 0 0 0 rgb(0 0 0 / 0))",
    );
    expect(
      mergedDeclarations(".weather-stage .weather-card").get("box-shadow"),
    ).toBe(
      "var(--weather-lightning-light), var(--weather-sun-rim), var(--weather-specular)",
    );
    const nav = mergedDeclarations(
      ".site-weather-content .mobile-core-nav",
    ).get("box-shadow");
    expect(nav).toContain("var(--weather-lightning-light)");
    expect(nav).toContain("var(--weather-sun-rim)");
    expect(nav).toContain("var(--weather-specular)");
    const header = mergedDeclarations(
      '.site-weather-content header[class~="bg-background/80"]',
    ).get("box-shadow");
    expect(header).toBe(
      "var(--weather-lightning-light), var(--weather-sun-rim), var(--weather-specular)",
    );
    // 小胶囊只接闪电，不接侧向光边。
    const pill = mergedDeclarations(".stat-pill").get("box-shadow");
    expect(pill).toBe(
      "var(--weather-lightning-light), var(--weather-surface-shadow)",
    );
    expect(
      mergedDeclarations(".site-weather-content .home-weather-hero", {
        screenOnly: true,
      }).get("box-shadow"),
    ).toBe("var(--weather-hero-light)");

    // 晨昏：dawn 光从左（偏移为正），dusk 光从右（偏移为负），都带顶缘一线；夜晚是顶上的月光边。
    const dawn = bodyRulesWith('[data-scene-phase="dawn"]');
    const dusk = bodyRulesWith('[data-scene-phase="dusk"]');
    expect(dawn).toHaveLength(1);
    expect(dusk).toHaveLength(1);
    expect(dawn[0]!.declarations.get("--weather-sun-rim")).toMatch(
      /^inset 1.75rem /,
    );
    expect(dusk[0]!.declarations.get("--weather-sun-rim")).toMatch(
      /^inset -1.75rem /,
    );
    expect(dawn[0]!.declarations.get("--weather-hero-light")).toMatch(
      /^inset 16rem /,
    );
    expect(dusk[0]!.declarations.get("--weather-hero-light")).toMatch(
      /^inset -16rem /,
    );
    const night = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene[data-day="false"], .weather-backdrop .weather-scene[data-day="night"], .weather-backdrop .weather-scene-frame[data-scene-day="night"])',
      { unlayered: true },
    );
    expect(night.get("--weather-sun-rim")).toMatch(/^inset 0 1px 0/);
    // 光边都走 light-dark()：深浅两套站点各有一份。
    for (const value of [
      dawn[0]!.declarations.get("--weather-sun-rim"),
      night.get("--weather-sun-rim"),
    ]) {
      expect(value).toBeTruthy();
    }

    // 表面规则不改文字色、不动卡片自身不透明度，也不给页头 / 底栏加 position / z-index / bottom。
    for (const selector of [
      glass,
      ".weather-stage .weather-card",
      ".site-weather-content .mobile-core-nav",
      '.site-weather-content header[class~="bg-background/80"]',
      ".stat-pill",
    ]) {
      const surface = mergedDeclarations(selector);
      expect(surface.get("opacity"), selector).toBeUndefined();
      expect(surface.get("color"), selector).not.toBe("transparent");
      expect(surface.has("position"), selector).toBe(false);
      expect(surface.has("z-index"), selector).toBe(false);
    }
  });

  it("页头下沿 / 底栏上沿的水流：外层裁切、内层平移一个瓦片周期，只在雨 / 雷暴 + no-preference + data-animated 时出现", () => {
    const ledge = mergedDeclarations(".weather-ledge");
    expect(ledge.get("display")).toBe("none");
    expect(ledge.get("overflow")).toBe("hidden");
    expect(ledge.get("pointer-events")).toBe("none");
    expect(ledge.get("position")).toBe("absolute");
    expect(mergedDeclarations(".weather-ledge-header").get("top")).toBe("100%");
    expect(mergedDeclarations(".weather-ledge-nav").get("top")).toBe("0");
    expect(mergedDeclarations(".weather-ledge-nav").get("border-radius")).toBe(
      "1.25rem 1.25rem 0 0",
    );
    const flow = mergedDeclarations(".weather-ledge-flow");
    expect(flow.get("top")).toBe("calc(-1 * var(--ledge-period))");
    expect(flow.get("height")).toBe("calc(2 * var(--ledge-period))");
    expect(flow.get("background-repeat")).toBe("repeat");
    expect(flow.get("pointer-events")).toBeUndefined(); // 由外层 .weather-ledge 统一声明

    // 每层的瓦片纵向周期就是 --ledge-period，关键帧位移也正好是它：循环无缝。
    const flowKeyframes = blockAfter("@keyframes weather-ledge-flow");
    expect(flowKeyframes).toContain("translate3d(0, 0, 0)");
    expect(flowKeyframes).toContain("translate3d(0, var(--ledge-period), 0)");
    for (const layer of [
      "weather-ledge-drip",
      "weather-ledge-sheet",
      "weather-ledge-runoff",
    ]) {
      const rule = mergedDeclarations(`.${layer}`);
      const period = rule.get("--ledge-period");
      expect(period, layer).toMatch(/^[\d.]+rem$/);
      const sizes = /([\d.]+rem) ([\d.]+rem)/.exec(
        rule.get("background-size") ?? "",
      );
      expect(sizes, layer).toBeTruthy();
      expect(sizes![2], `${layer} 的瓦片高度`).toBe(period);
      expect(rule.get("background-image")).toContain("radial-gradient(");
      expect(rule.get("background-image")).toContain("var(--ledge-drop");
      expect(rule.get("--ledge-speed")).toMatch(/^[\d.]+s$/);
    }

    // display 与 animation 只在 screen + no-preference 块里，选择器同时带雨 / 雷暴与 data-animated。
    const ledgeRules = parsedRules.filter((rule) =>
      rule.selectors.some((s) => s.includes(".weather-ledge")),
    );
    const opening = ledgeRules.filter((rule) =>
      [...rule.declarations].some(
        ([name, value]) => name === "display" && value !== "none",
      ),
    );
    expect(opening).toHaveLength(1);
    expect(screenMotion(opening[0]!)).toBe(true);
    expect(opening[0]!.declarations.get("display")).toBe("block");
    const animated = ledgeRules.filter((rule) =>
      rule.declarations.has("animation"),
    );
    expect(animated).toHaveLength(1);
    expect(screenMotion(animated[0]!)).toBe(true);
    expect(animated[0]!.declarations.get("animation")).toBe(
      "weather-ledge-flow var(--ledge-speed) linear infinite",
    );
    for (const rule of [...opening, ...animated]) {
      for (const selector of rule.selectors) {
        expect(selector).toContain(".weather-scene-rain");
        expect(selector).toContain(".weather-scene-thunderstorm");
        expect(selector).toContain('[data-animated="true"]');
        expect(selector.startsWith("body:has(")).toBe(true);
        expect(selector).not.toContain(".weather-backdrop");
      }
    }
    // 标记在 site-shell.tsx 里：页头下沿与底栏上沿各一个 aria-hidden 容器。
    const shell = readFileSync(
      path.join(process.cwd(), "src", "components", "layout", "site-shell.tsx"),
      "utf8",
    );
    expect(shell).toContain(
      'className="weather-ledge weather-ledge-header" aria-hidden="true"',
    );
    expect(shell).toContain(
      'className="weather-ledge weather-ledge-nav" aria-hidden="true"',
    );
    expect(shell).toContain(
      'className="weather-ledge-flow weather-ledge-drip"',
    );
    expect(shell).toContain(
      'className="weather-ledge-flow weather-ledge-sheet"',
    );
    expect(shell).toContain(
      'className="weather-ledge-flow weather-ledge-runoff"',
    );
  });

  it("晴天眩光：开关挂在 body 变量上，带子挂在内容层与天气卡上（规则不引用场景），与日轮呼吸同周期，关键帧只动 transform/opacity", () => {
    const glareSwitch = parsedRules.filter((rule) =>
      rule.declarations.has("--weather-glare-content"),
    );
    expect(glareSwitch).toHaveLength(1);
    expect(screenMotion(glareSwitch[0]!)).toBe(true);
    for (const selector of glareSwitch[0]!.selectors) {
      expect(selector).toContain(".weather-scene-clear");
      expect(selector).toContain('[data-day="true"]');
      expect(selector).toContain('[data-animated="true"]');
    }
    expect(glareSwitch[0]!.declarations.get("--weather-glare-content")).toBe(
      '""',
    );

    // 第 18 轮：整页带子 fixed 在内容层最底下（天空之上、所有卡片与文字之下），周期 32s = 日轮呼吸 16s 的一个来回，
    // 延迟 -7.04s 让带子正好在日轮最亮时（16s、48s…）扫到画面中央。
    const page = mergedDeclarations(".site-weather-content::after");
    expect(page.get("content")).toBe("var(--weather-glare-content, none)");
    expect(page.get("position")).toBe("fixed");
    expect(page.get("inset")).toBe("0");
    expect(page.get("z-index")).toBe("-1");
    expect(page.get("pointer-events")).toBe("none");
    expect(page.get("animation")).toBe(
      "weather-glare-sweep 32s ease-in-out -7.04s infinite",
    );
    const corona = mergedDeclarations(
      '.weather-scene[data-animated="true"] .weather-sun-corona',
      { media: "prefers-reduced-motion: no-preference" },
    ).get("animation")!;
    const coronaPeriod = Number(/([\d.]+)s/.exec(corona)![1]);
    expect(32).toBe(coronaPeriod * 2);
    expect(-7.04 + 0.72 * 32).toBeCloseTo(coronaPeriod, 1);
    // 深色档的整页带子必须完全透明：底色没有余量给浅色文字（0.2 时实测扫过 hero 文字掉到 4.19，0.08 也会压到 4.37）。
    const pageBg = page.get("background")!;
    expect(pageBg.match(/light-dark\([^,]*,\s*transparent\)/g)).toHaveLength(3);
    expect(pageBg.match(/light-dark\(/g)).toHaveLength(3);
    // 天气卡自己那层带子平时不出场（opacity 0、无动画），只在碰到 / 聚焦时掠过一次；深色档只留一丝（≤ 0.06）。
    const glareCard = mergedDeclarations(".weather-stage .weather-card::after");
    expect(glareCard.get("content")).toBe("var(--weather-glare-content, none)");
    expect(glareCard.get("pointer-events")).toBe("none");
    expect(glareCard.get("position")).toBe("absolute");
    expect(glareCard.get("z-index")).toBe("-1");
    expect(glareCard.get("opacity")).toBe("0");
    expect(glareCard.has("animation")).toBe(false);
    const cardDark = [
      ...glareCard
        .get("background")!
        .matchAll(/light-dark\([^,]*,\s*rgb\(\d+ \d+ \d+ \/ ([\d.]+)\)/g),
    ].map((match) => Number(match[1]));
    expect(cardDark).toHaveLength(3);
    for (const alpha of cardDark) expect(alpha).toBeLessThanOrEqual(0.06);
    for (const trigger of [
      ".weather-stage .weather-card:focus-within::after",
      ".weather-stage .weather-card:hover::after",
    ]) {
      expect(
        mergedDeclarations(trigger, {
          media: "prefers-reduced-motion: no-preference",
        }).get("animation"),
        trigger,
      ).toBe("weather-glare-hover 0.9s ease-out");
    }
    // 悬停那条只在精确指针设备上。
    expect(
      rulesFor(".weather-stage .weather-card:hover::after").every((rule) =>
        rule.media.some((m) =>
          m.includes("(hover: hover) and (pointer: fine)"),
        ),
      ),
    ).toBe(true);
    // 舞台与内容层的规则不引用场景 / 背板（开关在 body 上），且只在 no-preference 里。
    const glareRules = parsedRules.filter(
      (rule) =>
        !rule.declarations.has("animation-play-state") &&
        rule.selectors.some(
          (s) =>
            s.includes(".site-weather-content::after") ||
            s.includes(".weather-card::after"),
        ),
    );
    expect(glareRules.length).toBeGreaterThan(0);
    for (const rule of glareRules) {
      expect(screenMotion(rule), rule.selectors.join(", ")).toBe(true);
      for (const selector of rule.selectors) {
        expect(selector).not.toContain(".weather-scene");
        expect(selector).not.toContain(".weather-backdrop");
      }
    }
    for (const name of ["weather-glare-sweep", "weather-glare-hover"]) {
      for (const stop of keyframeStops(name).list) {
        for (const prop of stop.declarations.keys()) {
          expect(["transform", "opacity"], `${name} ${prop}`).toContain(prop);
        }
      }
    }
    expect(keyframeStops("weather-ledge-flow").list).toHaveLength(2);
  });

  it("弹窗 / 抽屉 / 图片查看器打开时，body 时钟、页头滴水、底栏淌水、晴天眩光一并暂停", () => {
    const paused = parsedRules.filter(
      (rule) =>
        rule.declarations.get("animation-play-state") === "paused !important",
    );
    const selectors = paused.flatMap((rule) => rule.selectors);
    const modal =
      'body:has([data-slot="dialog-content"], [data-slot="drawer-content"], .yarl__portal)';
    expect(selectors).toContain(modal);
    expect(selectors).toContain(`${modal} .weather-ledge-flow`);
    expect(
      selectors.some((s) => s === `${modal} .site-weather-content::after`),
    ).toBe(true);
    expect(
      selectors.some(
        (s) => s === `${modal} .weather-stage .weather-card::after`,
      ),
    ).toBe(true);
    // 云影层与面上雨滴也在同一套弹层暂停里。
    expect(
      selectors.some(
        (s) =>
          s === `${modal} .weather-cloud-shadow .weather-cloud-shadow-belt`,
      ),
    ).toBe(true);
    expect(selectors).toContain(`${modal} .weather-rain-face`);
    expect(selectors).toContain(`${modal} .weather-rain-face *`);
    expect(selectors).toContain(`${modal} .weather-rain-face *::before`);
    expect(selectors).toContain(`${modal} .weather-rain-face *::after`);
  });

  it("内容侧新规则不混用 .site-weather-content 与 .weather-backdrop，不碰 card-rain / ground / glass 命名空间，打印与 reduce 下不出现", () => {
    expect(
      parsedRules.some((rule) =>
        rule.selectors.some(
          (s) =>
            s.includes(".site-weather-content") &&
            s.includes(".weather-backdrop"),
        ),
      ),
    ).toBe(false);
    const newRules = parsedRules.filter((rule) =>
      rule.selectors.some(
        (s) =>
          s.includes(".weather-ledge") ||
          s.includes("--weather-glare") ||
          s.includes(".home-weather-hero::after"),
      ),
    );
    for (const rule of newRules) {
      for (const selector of rule.selectors) {
        for (const forbidden of [
          "weather-card-rain",
          "weather-ground-",
          "weather-glass",
          "form",
          "article",
          "input",
          "textarea",
        ]) {
          expect(selector, `${selector} 不应包含 ${forbidden}`).not.toContain(
            forbidden,
          );
        }
      }
      // 眩光伪元素是唯一允许的 z-index：-1 让它贴在表面、压在文字之下；其余新规则不碰层级与滤镜。
      const isGlare = (rule.declarations.get("animation") ?? "").includes(
        "weather-glare-sweep",
      );
      for (const prop of [
        "filter",
        "backdrop-filter",
        "-webkit-backdrop-filter",
      ]) {
        expect(rule.declarations.has(prop), `${rule.selectors} ${prop}`).toBe(
          false,
        );
      }
      expect(rule.declarations.has("z-index"), rule.selectors.join(", ")).toBe(
        isGlare,
      );
      if (isGlare) expect(rule.declarations.get("z-index")).toBe("-1");
    }
    // print 块里没有打开水流 / 眩光的规则：它们的 display / content 只在 screen + no-preference 里。
    const printBlock = blockAfter("@media print");
    expect(printBlock).not.toContain(".weather-ledge");
    expect(printBlock).not.toContain("weather-glare");
    const reduceBlock = blockAfter("@media (prefers-reduced-motion: reduce)");
    expect(reduceBlock).not.toContain(".weather-ledge");
  });
});

describe("拟真雨天：景深雨丝、水花与窗玻璃层", () => {
  const SCENE_MOTION = {
    media: "@media (prefers-reduced-motion: no-preference)",
  } as const;
  const NO_PREF: SimEnv = { reduce: false };
  const REDUCE: SimEnv = { reduce: true };
  const COARSE: SimEnv = { coarse: true, reduce: false };

  it("所有 weather-* 关键帧只声明 transform/opacity 与已注册的数字属性（全局时钟）", () => {
    const names = [
      ...new Set(
        [...css.matchAll(/@keyframes\s+(weather-[\w-]+)/g)].map((m) => m[1]!),
      ),
    ];
    for (const required of [
      "weather-rain-streak-fall",
      "weather-rain-impact-ring",
      "weather-rain-impact-spray",
      "weather-rain-impact-jet",
      "weather-glass-drop-slide",
      "weather-glass-drop-trail",
    ]) {
      expect(names).toContain(required);
    }
    // 只有注册成 <number> 的自定义属性才能平滑插值；它们只作为「全局时钟」（闪电亮度、积雪进度）由 body 驱动，
    // 不触碰布局、滤镜与绘制属性，和 transform/opacity 一样不引起重排。
    const registered = new Set(
      [
        ...css.matchAll(
          /@property\s+(--[\w-]+)\s*\{[^}]*?syntax:\s*"<number>"/g,
        ),
      ].map((m) => m[1]!),
    );
    expect([...registered].sort()).toEqual([
      "--weather-lightning-core",
      "--weather-lightning-sheet",
      "--weather-snow-cap",
    ]);
    for (const name of names) {
      const { list } = keyframeStops(name);
      for (const stop of list) {
        for (const prop of stop.declarations.keys()) {
          expect(
            ["transform", "opacity", ...registered],
            `${name}: ${prop}`,
          ).toContain(prop);
        }
      }
    }
  });

  it("场景雨丝容器横向加宽、首尾透明、景深分层且动画门控完整", () => {
    const box = mergedDeclarations(".weather-rain-streaks");
    expect(box.get("position")).toBe("absolute");
    expect(box.get("left")).toBe("-14%");
    expect(box.get("right")).toBe("-14%");
    expect(box.get("pointer-events")).toBe("none");

    const streak = mergedDeclarations(".weather-rain-streak");
    expect(streak.get("width")).toBe("var(--width, 1px)");
    expect(streak.get("height")).toBe("var(--length, 56px)");
    expect(streak.get("left")).toBe("var(--x, 50%)");
    expect(streak.get("opacity")).toBe("0");
    expect(streak.get("filter")).toBeUndefined();
    const bg = streak.get("background-image")!;
    expect(bg).toContain("var(--rain-streak)");
    expect(bg).toContain("var(--rain-streak-far)");
    expect(bg).toMatch(/^linear-gradient\(\s*180deg,\s*transparent 0%,/);
    expect(bg).toMatch(/,\s*transparent 100%\s*\)$/);

    const depthRules = parsedRules.filter(
      (r) =>
        r.selectors.some((s) =>
          s.includes(".weather-rain-streak:nth-child("),
        ) && r.declarations.has("--streak-depth"),
    );
    expect(depthRules.length).toBeGreaterThanOrEqual(2);

    const anim = animationTiming(
      mergedDeclarations(
        '.weather-scene[data-animated="true"] .weather-rain-streak',
        SCENE_MOTION,
      ).get("animation"),
    );
    expect(anim.name).toBe("weather-rain-streak-fall");
    expect(anim.duration).toBe("var(--duration, 1.6s)");
    expect(anim.delay).toBe("var(--delay, 0s)");

    const fall = keyframeStops("weather-rain-streak-fall");
    expect(fall.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(fall.byPoint.get(100)!.get("opacity")).toBe("0");
    expect(fall.byPoint.get(0)!.get("transform")).toContain(
      "rotate(var(--rain-angle, 12deg)) translate3d(",
    );
    const dom = buildRainDom({ animated: false });
    expect(
      cascadedValue(dom.streaks[0]!, "animation", NO_PREF),
    ).toBeUndefined();
  });

  it("共享撞击基础样式与 ring/spray/jet keyframes 保留供地面/卡片使用，地面动画与雨丝同周期且力分档递增", () => {
    const base = mergedDeclarations(".weather-rain-impact");
    expect(base.get("border-radius")).toBe("50%");
    expect(base.get("border")).toContain("var(--rain-ripple)");
    expect(base.get("width")).toBe("var(--size, 24px)");
    expect(base.get("opacity")).toBe("0");
    const before = mergedDeclarations(".weather-rain-impact::before");
    const after = mergedDeclarations(".weather-rain-impact::after");
    expect(before.get("background-image")).toContain("radial-gradient");
    expect(after.get("background-image")).toContain("linear-gradient");
    expect(after.get("transform-origin")).toBe("50% 100%");

    const sAnim = animationTiming(
      mergedDeclarations(
        '.weather-scene[data-animated="true"] .weather-rain-streak',
        SCENE_MOTION,
      ).get("animation"),
    );
    const targets: [
      string,
      string,
      string,
      "::before" | "::after" | undefined,
    ][] = [
      [
        ".weather-rain-impact",
        '.weather-ground-impacts[data-animated="true"] .weather-ground-impact',
        "weather-rain-impact-ring",
        undefined,
      ],
      [
        ".weather-rain-impact::before",
        '.weather-ground-impacts[data-animated="true"] .weather-ground-impact::before',
        "weather-rain-impact-spray",
        "::before",
      ],
      [
        ".weather-rain-impact::after",
        '.weather-ground-impacts[data-animated="true"] .weather-ground-impact::after',
        "weather-rain-impact-jet",
        "::after",
      ],
    ];
    for (const [, sel, name] of targets) {
      const timing = animationTiming(
        mergedDeclarations(sel, SCENE_MOTION).get("animation"),
      );
      expect(timing.name).toBe(name);
      expect(timing.duration).toBe(sAnim.duration);
      expect(timing.delay).toBe(sAnim.delay);

      const kf = keyframeStops(name);
      expect(kf.byPoint.get(0)!.get("opacity")).toBe("0");
      expect(kf.byPoint.get(100)!.get("opacity")).toBe("0");
      const zeroPoints = [...kf.byPoint.entries()]
        .filter(([, d]) => d.get("opacity") === "0")
        .map(([p]) => p);
      const cutoff = Math.min(...zeroPoints.filter((p) => p > 0 && p <= 20));
      expect(cutoff).toBeLessThanOrEqual(20);
      // cutoff 到 100% 之间没有任何非 0 停点 => 其余 80% 周期恒为 opacity 0。
      expect(
        [...kf.byPoint.keys()].filter((p) => p > cutoff && p < 100),
      ).toEqual([]);
      const peaks = [...kf.byPoint.entries()].filter(
        ([p, d]) => p > 0 && p < cutoff && d.get("opacity") !== "0",
      );
      expect(peaks.length).toBeGreaterThan(0);
      for (const [, d] of peaks) {
        expect(d.get("opacity")).toContain("var(--impact-strength");
      }
    }

    const strengths = [1, 2, 3].map((force) =>
      Number(
        cascadedValue(
          buildCardGroundDom({ force }).ground,
          "--impact-strength",
        ),
      ),
    );
    expect(strengths[0]!).toBeGreaterThan(0);
    expect(strengths[0]!).toBeLessThan(strengths[1]!);
    expect(strengths[1]!).toBeLessThan(strengths[2]!);
    expect(strengths[2]!).toBeLessThanOrEqual(1.2);

    // 地面力分档（0/2/5/7）由 ground 层统一承担，scene 内不再有撞击。
    const expectedGround: Record<number, number> = { 0: 0, 1: 2, 2: 5, 3: 7 };
    for (const force of [0, 1, 2, 3]) {
      const dom = buildCardGroundDom({ force });
      const rootDisplay = cascadedValue(dom.ground, "display", NO_PREF);
      const count =
        rootDisplay === "none"
          ? 0
          : visibleCount(dom.groundImpacts, dom.ground, NO_PREF);
      expect(count, `ground force=${force}`).toBe(expectedGround[force]);
      expect(dom.scene.querySelectorAll(".weather-rain-impact")).toHaveLength(
        0,
      );
    }
  });

  it("scene 专属 impact 容器、force 隐藏、场景动画绑定与 subtle/coarse 死规则全部移除，共享样式/keyframes/地面与卡片规则保留", () => {
    // scene 内 impact 容器类选择器不再出现在任何 CSS 规则里；
    // 也不再有针对 scene 内部 .weather-rain-impact 的显示/动画绑定（card-rain / ground 不受影响）。
    for (const rule of parsedRules) {
      for (const selector of rule.selectors) {
        expect(selector, selector).not.toContain(".weather-rain-impacts");
        const targetsSceneImpact =
          selector.includes(".weather-scene") &&
          !selector.includes(".weather-ground-") &&
          /(^|[\s>+~(,])\.weather-rain-impact(?![-\w])/.test(selector);
        expect(targetsSceneImpact, selector).toBe(false);
      }
    }

    // subtle :is(...) 不再包含 .weather-rain-impact。
    const subtleRules = parsedRules.filter((rule) =>
      rule.selectors.some(
        (s) =>
          s.includes('[data-intensity="subtle"]') &&
          s.includes(".weather-raindrop") &&
          s.includes(".weather-rain-streak"),
      ),
    );
    expect(subtleRules.length).toBeGreaterThan(0);
    for (const rule of subtleRules) {
      for (const selector of rule.selectors) {
        expect(selector).not.toContain(".weather-rain-impact");
      }
    }

    // coarse 中不再有 .weather-backdrop .weather-rain-impact 死减量规则；地面自身 coarse 减量保留。
    const coarseSelectors = parsedRules
      .filter((rule) => inContext(rule, { media: "(pointer: coarse)" }))
      .flatMap((rule) => rule.selectors);
    expect(coarseSelectors).not.toContain(
      ".weather-backdrop .weather-rain-impact:nth-child(n + 4)",
    );
    expect(
      coarseSelectors.some((s) => s.includes(".weather-rain-impacts")),
    ).toBe(false);
    expect(
      coarseSelectors.some((s) =>
        s.includes(".weather-ground-impacts .weather-ground-impact"),
      ),
    ).toBe(true);
    expect(
      coarseSelectors.some((s) => s.includes(".weather-card-rain-impact")),
    ).toBe(true);

    // 共享 keyframes 与地面/卡片动画绑定仍在。
    for (const name of [
      "weather-rain-impact-ring",
      "weather-rain-impact-spray",
      "weather-rain-impact-jet",
    ]) {
      expect(css).toContain(`@keyframes ${name}`);
    }
    // 卡片 impacts fixture 仍带共享 .weather-rain-impact 类并能复用材质与 reduce 保护。
    expect(
      mergedDeclarations(".weather-rain-impact").get("border-radius"),
    ).toBe("50%");
    expect(
      mergedDeclarations(".weather-rain-impact", {
        media: "(prefers-reduced-motion: reduce)",
      }).get("animation"),
    ).toBe("none !important");
  });

  it("玻璃层分层与指针契约正确，不是 .weather-scene 也不是新 fixed 层", () => {
    const glass = mergedDeclarations(
      ".weather-backdrop > .weather-rain-glass",
      {
        unlayered: true,
      },
    );
    expect(glass.get("position")).toBe("absolute");
    expect(glass.get("inset")).toBe("0");
    expect(glass.get("z-index")).toBe("3");
    expect(glass.get("pointer-events")).toBe("none");
    expect(glass.get("overflow")).toBe("hidden");

    const veilZ = Number(
      mergedDeclarations(".weather-backdrop::after", { unlayered: true }).get(
        "z-index",
      ),
    );
    const backdropZ = Number(
      mergedDeclarations(".weather-backdrop", { unlayered: true }).get(
        "z-index",
      ),
    );
    const contentZ = Number(
      mergedDeclarations(".site-weather-content", { unlayered: true }).get(
        "z-index",
      ),
    );
    expect(Number(glass.get("z-index"))).toBeGreaterThan(veilZ);
    expect(backdropZ).toBeLessThan(contentZ);

    const glassRules = parsedRules.filter((r) =>
      r.selectors.some((s) => s.includes("weather-glass")),
    );
    for (const rule of glassRules) {
      for (const selector of rule.selectors) {
        expect(selector).not.toContain(".weather-scene");
      }
      expect(rule.declarations.get("position")).not.toBe("fixed");
    }
  });

  it("玻璃材质：静态凝结 radial 底纹、水滴不规则轮廓/多高光/细内阴影/渐隐水痕，完全无 filter/backdrop-filter/blur", () => {
    const condensation = mergedDeclarations(
      ".weather-backdrop > .weather-rain-glass .weather-rain-glass-condensation",
    );
    expect(condensation.get("position")).toBe("absolute");
    expect(condensation.get("background-image")).toContain("radial-gradient");
    expect(
      condensation.get("background-image")!.split("radial-gradient").length - 1,
    ).toBeGreaterThanOrEqual(3);

    const dropSel =
      ".weather-backdrop > .weather-rain-glass .weather-glass-drop";
    const drop = mergedDeclarations(dropSel);
    expect(drop.get("width")).toBe("var(--size, 12px)");
    expect(drop.get("border-radius")).toContain("/");
    expect(
      drop.get("background-image")!.split("radial-gradient").length - 1,
    ).toBeGreaterThanOrEqual(3);
    for (const v of ["--rain-streak-far", "--rain-streak"]) {
      expect(drop.get("background-image")).toContain(v);
    }
    expect(drop.get("box-shadow")).toContain("inset");
    const trail = mergedDeclarations(`${dropSel}::before`);
    expect(trail.get("height")).toBe("var(--trail, 48px)");
    expect(trail.get("background-image")).toContain("linear-gradient");
    expect(trail.get("background-image")).toContain("var(--rain-ripple)");
    expect(trail.get("background-image")).toContain("transparent 100%");

    const glassScopedRules = parsedRules.filter((r) =>
      r.selectors.some(
        (s) =>
          s.includes("weather-rain-glass") || s.includes("weather-glass-drop"),
      ),
    );
    expect(glassScopedRules.length).toBeGreaterThan(10);
    for (const rule of glassScopedRules) {
      for (const prop of [
        "filter",
        "backdrop-filter",
        "-webkit-backdrop-filter",
      ]) {
        expect(rule.declarations.has(prop), `${rule.selectors} ${prop}`).toBe(
          false,
        );
      }
      for (const value of rule.declarations.values()) {
        expect(value).not.toMatch(/blur\(|url\(/);
      }
      const shadow = rule.declarations.get("box-shadow");
      if (shadow) {
        for (const px of shadow.matchAll(/([\d.]+)px/g)) {
          expect(Number(px[1])).toBeLessThanOrEqual(2);
        }
      }
    }

    // 凝结层不参与任何循环动画。
    expect(
      parsedRules.some(
        (r) =>
          r.declarations.has("animation") &&
          r.selectors.some((s) =>
            s.includes("weather-rain-glass-condensation"),
          ),
      ),
    ).toBe(false);

    // 日夜/深浅色高光与雨色区分且不刺眼。
    const domDay = buildRainDom({ day: true });
    const domNight = buildRainDom({ day: false });
    expect(cascadedValue(domDay.glass, "--glass-highlight")).not.toBe(
      cascadedValue(domNight.glass, "--glass-highlight"),
    );
    expect(cascadedValue(domDay.glass, "--rain-streak")).not.toBe(
      cascadedValue(domNight.glass, "--rain-streak"),
    );
    const highlight = cascadedValue(domDay.glass, "--glass-highlight")!;
    for (const m of highlight.matchAll(/\/\s*([\d.]+)\)/g)) {
      expect(Number(m[1])).toBeLessThan(0.5);
    }
  });

  it("玻璃动画 0–55% 悬停微变形、之后拉伸加速滑落 --slide 并淡出，水痕同周期同步且受 intensity 倍率约束", () => {
    const dropSel =
      '.weather-rain-glass[data-animated="true"] .weather-glass-drop';
    const dropDecl = mergedDeclarations(dropSel, SCENE_MOTION);
    const trailDecl = mergedDeclarations(`${dropSel}::before`, SCENE_MOTION);
    const dropAnim = animationTiming(dropDecl.get("animation"));
    const trailAnim = animationTiming(trailDecl.get("animation"));
    expect(dropAnim.name).toBe("weather-glass-drop-slide");
    expect(trailAnim.name).toBe("weather-glass-drop-trail");
    expect(dropAnim.duration).toBe(trailAnim.duration);
    expect(dropAnim.delay).toBe(trailAnim.delay);

    const kf = keyframeStops("weather-glass-drop-slide");
    const points = [...kf.byPoint.keys()].sort((a, b) => a - b);
    const factorAt = (p: number) => {
      const tr = kf.byPoint.get(p)!.get("transform")!;
      const m =
        /calc\(var\(--slide, 96px\) \* var\(--glass-motion, 1\) \* ([\d.]+)\)/.exec(
          tr,
        );
      expect(m, `停点 ${p}% 缺少 --slide 系数`).toBeTruthy();
      return Number(m![1]);
    };
    for (const p of points.filter((p) => p <= 55)) {
      expect(factorAt(p)).toBe(0);
    }
    const hangOpacity = kf.byPoint.get(4)!.get("opacity");
    expect(hangOpacity).toContain("var(--opacity");
    for (const p of points.filter((p) => p >= 4 && p <= 55)) {
      expect(kf.byPoint.get(p)!.get("opacity")).toBe(hangOpacity);
    }
    expect(factorAt(55)).toBe(0);
    const slidePoints = points.filter((p) => p >= 55);
    for (let i = 1; i < slidePoints.length; i++) {
      expect(factorAt(slidePoints[i]!)).toBeGreaterThan(
        factorAt(slidePoints[i - 1]!),
      );
    }
    expect(factorAt(100)).toBe(1);
    // 55→65→77→89 单位百分比位移速率递增 = 加速下滑，最后一段淡出在 100% 归零。
    const speed = (a: number, b: number) =>
      (factorAt(b) - factorAt(a)) / (b - a);
    expect(speed(55, 65)).toBeLessThan(speed(65, 77));
    expect(speed(65, 77)).toBeLessThan(speed(77, 89));
    expect(kf.byPoint.get(100)!.get("opacity")).toBe("0");
    const scaleY = (p: number) =>
      Number(
        /scale\([\d.]+,\s*([\d.]+)\)/.exec(
          kf.byPoint.get(p)!.get("transform")!,
        )![1],
      );
    expect(scaleY(65)).toBeGreaterThan(1.1);

    const trail = keyframeStops("weather-glass-drop-trail");
    expect(trail.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(trail.byPoint.get(53)!.get("opacity")).toBe("0");
    expect(trail.byPoint.get(100)!.get("opacity")).toBe("0");
    expect([...trail.byPoint.keys()].filter((p) => p > 0 && p < 53)).toEqual(
      [],
    );
    expect(trail.byPoint.get(63)!.get("opacity")).toContain("var(--opacity");

    // subtle 与 standard 只改变 --glass-motion 倍率，不改变水滴数量。
    for (const force of [1, 2, 3]) {
      const std = buildRainDom({ force, intensity: "standard" });
      const sub = buildRainDom({ force, intensity: "subtle" });
      expect(Number(cascadedValue(sub.glass, "--glass-motion"))).toBeLessThan(
        Number(cascadedValue(std.glass, "--glass-motion")),
      );
      expect(visibleCount(sub.drops, sub.dropsBox, NO_PREF)).toBe(
        visibleCount(std.drops, std.dropsBox, NO_PREF),
      );
    }
  });

  it("force 分档控制玻璃密度（0/3/5/8），ambient=false（data-animated=false）无动画", () => {
    const expected: Record<number, number> = { 0: 0, 1: 3, 2: 5, 3: 8 };
    for (const force of [0, 1, 2, 3]) {
      const dom = buildRainDom({ force });
      const rootDisplay =
        cascadedValue(dom.glass, "display", NO_PREF) ?? "block";
      if (force === 0) expect(rootDisplay).toBe("none");
      const visible =
        rootDisplay === "none"
          ? 0
          : visibleCount(dom.drops, dom.dropsBox, NO_PREF);
      expect(visible, `force=${force}`).toBe(expected[force]);
      // 旧 18 滴与 6 涟漪数量不受新规则影响。
      expect(dom.raindrops).toHaveLength(18);
      expect(dom.ripples).toHaveLength(6);
      expect(
        visibleCount(dom.raindrops, dom.scene, NO_PREF),
      ).toBeGreaterThanOrEqual(9);
    }
    const ambientOff = buildRainDom({ force: 3, animated: false });
    expect(
      cascadedValue(ambientOff.drops[0]!, "animation", NO_PREF),
    ).toBeUndefined();
    expect(
      cascadedValue(ambientOff.drops[0]!, "animation", NO_PREF, "::before"),
    ).toBeUndefined();
  });

  it("document.hidden 暂停玻璃根/子元素/伪元素，场景新动画由现有 paused 规则覆盖，modal 由 .weather-backdrop * 覆盖", () => {
    const dom = buildRainDom({ paused: true, force: 3 });
    expect(cascadedValue(dom.glass, "animation-play-state", NO_PREF)).toBe(
      "paused !important",
    );
    expect(
      cascadedValue(dom.glass, "animation-play-state", NO_PREF, "::before"),
    ).toBe("paused !important");
    for (const el of [
      dom.condensation,
      dom.dropsBox,
      ...dom.drops,
      ...dom.streaks,
    ]) {
      expect(cascadedValue(el, "animation-play-state", NO_PREF)).toBe(
        "paused !important",
      );
    }
    for (const el of dom.drops) {
      expect(
        cascadedValue(el, "animation-play-state", NO_PREF, "::before"),
      ).toBe("paused !important");
      expect(
        cascadedValue(el, "animation-play-state", NO_PREF, "::after"),
      ).toBe("paused !important");
    }
    // 根级场景暂停选择器保持原有类名，没有改坏。
    expect(css).toContain(
      '.weather-scene[data-paused="true"] .weather-scene-content *::after',
    );

    // modal：玻璃是 .weather-backdrop 直系子节点，水滴/伪元素都是其后代，直接命中现有 modal 规则。
    expect(dom.glass.parentElement).toBe(dom.backdrop);
    expect(dom.glass.matches(".weather-backdrop *")).toBe(true);
    expect(dom.drops[0]!.matches(".weather-backdrop *")).toBe(true);
    const modalHas =
      'body:has([data-slot="dialog-content"], [data-slot="drawer-content"], .yarl__portal)';
    for (const suffix of [
      ".weather-backdrop",
      ".weather-backdrop *",
      ".weather-backdrop *::before",
      ".weather-backdrop *::after",
    ]) {
      expect(
        mergedDeclarations(`${modalHas} ${suffix}`, { unlayered: true }).get(
          "animation-play-state",
        ),
      ).toBe("paused !important");
    }
  });

  it("reduce 隐藏玻璃并禁用全部新旧动画；print 由父背板隐藏；旧白纱/纸面/页脚/输入框可读性不变", () => {
    const reduceCtx: RuleContext = {
      media: "(prefers-reduced-motion: reduce)",
    };
    expect(
      mergedDeclarations(
        ".weather-backdrop > .weather-rain-glass",
        reduceCtx,
      ).get("display"),
    ).toBe("none !important");
    const dom = buildRainDom({ force: 3 });
    expect(cascadedValue(dom.glass, "display", REDUCE)).toBe("none !important");
    for (const el of [...dom.streaks, ...dom.drops]) {
      expect(cascadedValue(el, "animation", REDUCE)).toBe("none !important");
    }
    for (const el of dom.drops) {
      expect(cascadedValue(el, "animation", REDUCE, "::before")).toBe(
        "none !important",
      );
    }

    const printCtx: RuleContext = { media: "print" };
    expect(
      mergedDeclarations(".weather-backdrop", printCtx).get("display"),
    ).toBe("none !important");
    expect(dom.glass.matches(".weather-backdrop > .weather-rain-glass")).toBe(
      true,
    );
    expect(cascadedValue(dom.glass, "position", { print: true })).toBe(
      "absolute",
    );
    expect(
      rulesFor(".weather-backdrop > .weather-rain-glass", printCtx),
    ).toEqual([]);

    // 白纱与纸面契约不变。
    const bodyVars = mergedDeclarations("body", { unlayered: true });
    expect(
      numberFrom(bodyVars.get("--weather-paper-alpha"), "%"),
    ).toBeGreaterThanOrEqual(90);
    expect(bodyVars.get("--weather-paper-alpha")).toBe("95%");
    // 雨幕本体是远层瓦片（渐细雨丝的 radial-gradient），近/中景在伪元素里；三层都用雨色变量。
    const veil = mergedDeclarations(".weather-rain-veil");
    expect(veil.get("background-image")).toContain("radial-gradient");
    expect(veil.get("background-image")).toContain("--rain-streak-far");
    for (const pseudo of ["::before", "::after"]) {
      expect(
        mergedDeclarations(`.weather-rain-veil${pseudo}`).get(
          "background-image",
        ),
      ).toContain("var(--rain-streak)");
    }
    const paper = mergedDeclarations(
      ".site-weather-content main > article:has(> .article-body)",
      { screenOnly: true },
    );
    expect(paper.get("background")).toBe("var(--weather-paper-bg)");
    expect(paper.get("backdrop-filter")).toBe("none");
    expect(
      mergedDeclarations(
        '.site-weather-content footer[class~="bg-surface-soft"]',
        {
          screenOnly: true,
        },
      ).get("background"),
    ).toBe("var(--surface-soft)");
  });

  it("coarse pointer 雨丝减半、地面撞击少量、玻璃水滴 2–3 颗、凝结更淡且不增加横向溢出", () => {
    const dom = buildRainDom({ force: 3 });
    expect(visibleCount(dom.streaks, dom.streaksBox, NO_PREF)).toBe(14);
    expect(visibleCount(dom.streaks, dom.streaksBox, COARSE)).toBe(7);
    const groundDom = buildCardGroundDom({ force: 3 });
    expect(
      visibleCount(groundDom.groundImpacts, groundDom.ground, COARSE),
    ).toBe(3);
    expect(visibleCount(dom.drops, dom.dropsBox, COARSE)).toBe(3);
    // force1 与 coarse 的 display:none 取交集而不是互相覆盖。
    const domF1 = buildRainDom({ force: 1 });
    expect(visibleCount(domF1.drops, domF1.dropsBox, COARSE)).toBe(3);

    const normalOpacity = cascadedValue(dom.condensation, "opacity", NO_PREF)!;
    const coarseOpacity = cascadedValue(dom.condensation, "opacity", COARSE)!;
    expect(normalOpacity).toBe("var(--condensation-opacity)");
    expect(coarseOpacity).toBe("0.28");
    expect(
      numberFrom(cascadedValue(dom.glass, "--condensation-opacity"), ""),
    ).toBeGreaterThan(Number(coarseOpacity));

    // 不新增横向溢出：背板 overflow hidden + contain paint，玻璃内部裁剪，雨丝容器仅百分比偏移。
    const backdrop = mergedDeclarations(".weather-backdrop", {
      unlayered: true,
    });
    expect(backdrop.get("overflow")).toBe("hidden");
    expect(backdrop.get("contain")).toContain("paint");
    expect(cascadedValue(dom.dropsBox, "overflow", NO_PREF)).toBe("hidden");
  });
});

const mountedCardGroundHosts: HTMLElement[] = [];

afterEach(() => {
  for (const host of mountedCardGroundHosts.splice(0)) host.remove();
  for (const node of document.querySelectorAll("[data-test-modal-overlay]")) {
    node.remove();
  }
});

/** 构造与组件契约一致的 DOM：backdrop 内 scene→ground→glass（scene 内无撞击层），卡片内嵌 shell > card-rain。 */
function buildCardGroundDom(
  options: {
    force?: number;
    animated?: boolean;
    day?: boolean;
    paused?: boolean;
    scenePaused?: boolean;
    withGround?: boolean;
    cardForce?: number;
    cardAnimated?: boolean;
    cardDay?: boolean;
    cardPaused?: boolean;
    cardIntensity?: string;
    cardHovered?: boolean;
    cardFast?: boolean;
  } = {},
) {
  const force = String(options.force ?? 3);
  const animated = String(options.animated ?? true);
  const day = String(options.day ?? true);
  const paused = String(options.paused ?? false);
  const scenePaused = String(options.scenePaused ?? options.paused ?? false);
  const withGround = options.withGround ?? true;
  const cardForce = String(options.cardForce ?? options.force ?? 3);
  const cardAnimated = String(options.cardAnimated ?? options.animated ?? true);
  const cardDay = String(options.cardDay ?? options.day ?? true);
  const cardPaused = String(options.cardPaused ?? options.paused ?? false);
  const cardIntensity = options.cardIntensity ?? "standard";
  const cardHovered = String(options.cardHovered ?? false);
  const cardFast = options.cardFast ?? false;

  const cardImpactCoords: [number, number, number][] = [
    [15, 10, 11],
    [29, 11, 13],
    [43, 9.5, 10],
    [57, 11.5, 14],
    [71, 10.5, 12],
    [84, 9, 11],
  ];
  const cardFaceCoords: [number, number, number, number][] = [
    [22, 34, 10, 96],
    [58, 22, 12, 140],
    [80, 48, 9, 70],
    [38, 62, 11, 120],
  ];
  const faceMarkup = `<div class="weather-rain-face" aria-hidden="true">${cardFaceCoords
    .map(
      ([x, y, size, slide], i) =>
        `<span class="weather-rain-face-drop"${cardFast ? ' data-fast="true"' : ""} style="--x:${x}%;--y:${y}%;--size:${size}px;--slide:${slide}px;--duration:${(2.9 + i * 0.4).toFixed(1)}s;--delay:-${(0.6 + i * 0.8).toFixed(1)}s;--opacity:${(0.52 + i * 0.06).toFixed(2)}"><span class="weather-rain-striker weather-rain-face-striker"></span><span class="weather-rain-impact weather-rain-face-impact"></span><span class="weather-rain-face-bead"></span></span>`,
    )
    .join("")}</div>`;
  const cardRainMarkup = `
    <div class="weather-card-rain-shell" aria-hidden="true" data-weather-force="${cardForce}" data-day="${cardDay}" data-intensity="${cardIntensity}" data-animated="${cardAnimated}" data-paused="${cardPaused}" data-hovered="${cardHovered}">
      <div class="weather-card-rain" aria-hidden="true">
        <span class="weather-card-rain-wetness"></span>
        <div class="weather-card-rain-strikers">${cardImpactCoords
          .map(
            ([x, rimY], i) =>
              `<span class="weather-rain-striker weather-card-rain-striker" style="--x:${x}%;--rim-y:${rimY}px;--duration:${(1.12 + i * 0.12).toFixed(2)}s;--delay:-${(0.16 + i * 0.19).toFixed(2)}s;--opacity:${(0.52 + i * 0.04).toFixed(2)}"></span>`,
          )
          .join("")}</div>
        <div class="weather-card-rain-impacts">${cardImpactCoords
          .map(
            ([x, rimY, size], i) =>
              `<span class="weather-rain-impact weather-card-rain-impact" style="--x:${x}%;--rim-y:${rimY}px;--size:${size}px;--duration:${(1.12 + i * 0.12).toFixed(2)}s;--delay:-${(0.16 + i * 0.19).toFixed(2)}s;--opacity:${(0.52 + i * 0.04).toFixed(2)}"></span>`,
          )
          .join("")}</div>
        <div class="weather-card-rain-runoffs">${[
          [24, 11, 5.6],
          [68, 14, 7.2],
        ]
          .map(
            ([x, length, duration], i) =>
              `<span class="weather-card-rain-runoff" style="--x:${x}%;--length:${length}px;--duration:${duration}s;--delay:-${(1.7 + i * 3.2).toFixed(2)}s;--opacity:${i === 0 ? 0.42 : 0.36}"></span>`,
          )
          .join("")}</div>
      </div>
      ${faceMarkup}
    </div>`;

  const groundY = [89.2, 91.6, 88.6, 92.4, 90.3, 91.2, 89.7];
  const groundSize = [14, 19, 15, 21, 13, 17, 20];
  const groundX = [11, 24, 35, 49, 62, 76, 89];

  const host = document.createElement("div");
  host.innerHTML = `
    <div class="weather-backdrop">
      <div class="weather-scene" data-weather-scene="rain" data-weather-force="${force}" data-day="${day}" data-intensity="standard" data-animated="${animated}" data-paused="${scenePaused}">
        <div class="weather-scene-frame" data-weather-force="${force}">
          <div class="weather-scene-content"></div>
        </div>
      </div>
      ${
        withGround
          ? `<div class="weather-ground-impacts" aria-hidden="true" data-animated="${animated}" data-paused="${paused}" data-weather-force="${force}" data-day="${day}" data-intensity="standard">
              <span class="weather-ground-wetness"></span>
              <div class="weather-ground-impact-drops">${groundX
                .map(
                  (x, i) =>
                    `<span class="weather-rain-impact weather-ground-impact" style="--x:${x}%;--y:${groundY[i]}%;--size:${groundSize[i]}px;--duration:${(1.08 + i * 0.09).toFixed(2)}s;--delay:-${(0.26 + i * 0.15).toFixed(2)}s;--opacity:${(0.48 + i * 0.05).toFixed(2)}"></span>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }
      <div class="weather-rain-glass" data-animated="${animated}" data-paused="${paused}" data-weather-force="${force}" data-day="${day}" data-intensity="standard">
        <div class="weather-rain-glass-drops"><span class="weather-glass-drop"></span></div>
      </div>
    </div>
    <main class="site-weather-content">
      <div class="weather-card">${cardRainMarkup}<p class="card-copy">正文内容</p></div>
      <a href="#moment" class="moment-tile">${cardRainMarkup}</a>
      <article class="moment-card">${cardRainMarkup}</article>
      <form class="settings-form bg-card"><input type="text" /></form>
    </main>`;
  // 同一页面只有一个全站 .weather-backdrop；body:has 是全局门控，挂载新场景前先卸载上一份 fixture。
  for (const prev of mountedCardGroundHosts.splice(0)) prev.remove();
  document.body.appendChild(host);
  mountedCardGroundHosts.push(host);

  const q = <T extends Element = HTMLElement>(selector: string) =>
    host.querySelector(selector) as T;
  const qa = (selector: string) => [...host.querySelectorAll(selector)];
  const backdrop = q(".weather-backdrop");
  const scene = q(".weather-scene");
  const ground = q(".weather-ground-impacts");
  const glass = q(".weather-rain-glass");
  const cards = qa(".weather-card-rain");
  const cardRain = cards[0]!;
  const shells = qa(".weather-card-rain-shell");
  return {
    host,
    backdrop,
    scene,
    ground,
    groundWetness: q(".weather-ground-wetness"),
    groundImpactsBox: q(".weather-ground-impact-drops"),
    groundImpacts: qa(".weather-ground-impact"),
    glass,
    cardContainers: qa(
      "[data-card-host], .weather-card, .moment-tile, .moment-card",
    ),
    shells,
    cardShell: shells[0]!,
    cards,
    cardRain,
    wetness: q(".weather-card-rain-wetness"),
    strikersBoxes: qa(".weather-card-rain-strikers"),
    impactsBoxes: qa(".weather-card-rain-impacts"),
    runoffsBoxes: qa(".weather-card-rain-runoffs"),
    strikers: qa(".weather-card-rain-striker").slice(0, 6),
    impacts: qa(".weather-card-rain-impact").slice(0, 6),
    runoffs: qa(".weather-card-rain-runoff").slice(0, 2),
    allCardStrikers: qa(".weather-card-rain-striker"),
    allCardImpacts: qa(".weather-card-rain-impact"),
    allRunoffs: qa(".weather-card-rain-runoff"),
    faces: qa(".weather-rain-face"),
    faceDrops: qa(".weather-rain-face-drop").slice(0, 4),
    faceStrikers: qa(".weather-rain-face-striker").slice(0, 4),
    faceImpacts: qa(".weather-rain-face-impact").slice(0, 4),
    faceBeads: qa(".weather-rain-face-bead").slice(0, 4),
    allFaceDrops: qa(".weather-rain-face-drop"),
    cardCopy: q(".card-copy"),
    paperForm: q("form.settings-form"),
    paperArticle: q("article.moment-card"),
  };
}

describe("雨天卡片顶缘与地面撞击层", () => {
  const SCENE_MOTION = {
    media: "@media (prefers-reduced-motion: no-preference)",
  } as const;
  const REDUCE_CTX = { media: "(prefers-reduced-motion: reduce)" } as const;
  const NO_PREF: SimEnv = { reduce: false };
  const REDUCE: SimEnv = { reduce: true };
  const COARSE: SimEnv = { coarse: true, reduce: false };

  const CARD_GATE =
    '.weather-card-rain-shell[data-animated="true"]:not([data-weather-force="0"])';
  const CARD_GATE_DISPLAY = `${CARD_GATE} .weather-card-rain`;
  const CARD_IMPACT_ANIM = `${CARD_GATE} .weather-card-rain .weather-card-rain-impact`;
  const GROUND_IMPACT_ANIM =
    '.weather-ground-impacts[data-animated="true"] .weather-ground-impact';

  const countCardImpacts = (
    dom: ReturnType<typeof buildCardGroundDom>,
    env: SimEnv,
  ) =>
    cascadedValue(dom.cardRain, "display", env) === "none"
      ? 0
      : visibleCount(dom.impacts, dom.cardRain, env);
  const countCardStrikers = (
    dom: ReturnType<typeof buildCardGroundDom>,
    env: SimEnv,
  ) =>
    cascadedValue(dom.cardRain, "display", env) === "none"
      ? 0
      : visibleCount(dom.strikers, dom.cardRain, env);
  const countGroundImpacts = (
    dom: ReturnType<typeof buildCardGroundDom>,
    env: SimEnv,
  ) =>
    cascadedValue(dom.ground, "display", env) === "none"
      ? 0
      : visibleCount(dom.groundImpacts, dom.ground, env);

  it("Shell 铺满整张卡片裁切（面上雨滴需要整卡）；Card 顶带默认 display:none，仅按壳局部 [data-animated]/force 在 screen 显示，不靠 body:has(ground/scene)", () => {
    const shellBase = mergedDeclarations(".weather-card-rain-shell", {
      unlayered: true,
    });
    expect(shellBase.get("position")).toBe("absolute");
    expect(shellBase.get("inset")).toBe("0");
    expect(shellBase.has("height")).toBe(false);
    expect(shellBase.has("max-height")).toBe(false);
    expect(shellBase.get("overflow")).toBe("hidden");
    expect(shellBase.get("pointer-events")).toBe("none");
    expect(shellBase.get("z-index")).toBe("1");

    const base = mergedDeclarations(".weather-card-rain", { unlayered: true });
    expect(base.get("display")).toBe("none");
    expect(base.get("position")).toBe("absolute");
    expect(base.get("height")).toBe("20px");
    expect(base.get("overflow")).toBe("hidden");
    expect(base.get("opacity")).toBe("1");
    expect(base.get("pointer-events")).toBe("none");

    // 壳局部后代显示门控只在 @media screen 内。
    expect(
      mergedDeclarations(CARD_GATE_DISPLAY, { screenOnly: true }).get(
        "display",
      ),
    ).toBe("block");
    expect(rulesFor(CARD_GATE_DISPLAY, { unlayered: true })).toEqual([]);
    const displayBlockRules = parsedRules.filter(
      (r) =>
        r.declarations.get("display") === "block" &&
        r.selectors.some((s) =>
          /(^|[\s>+~])\.weather-card-rain(?![-\w])/.test(s),
        ),
    );
    expect(displayBlockRules).toHaveLength(1);
    for (const rule of displayBlockRules) {
      expect(rule.media).toEqual(["@media screen"]);
      for (const selector of rule.selectors) {
        expect(selector).toContain(".weather-card-rain-shell");
        expect(selector).not.toContain(":has(");
      }
    }

    // 卡片雨的任何 CSS 选择器都不再引用 .weather-ground 或 .weather-scene 祖先/兄弟状态；
    // 唯一允许的 :has 是 modal/drawer/lightbox 打开时的暂停规则。
    const modalHas = `body:has([data-slot="dialog-content"], [data-slot="drawer-content"], .yarl__portal)`;
    for (const rule of parsedRules) {
      for (const selector of rule.selectors) {
        if (!selector.includes(".weather-card-rain")) continue;
        expect(selector).not.toContain(".weather-ground");
        expect(selector).not.toContain(".weather-scene");
        expect(selector).not.toContain(":hover");
        if (selector.includes(":has(")) {
          expect(selector.startsWith(`${modalHas} `)).toBe(true);
          expect(rule.declarations.get("animation-play-state")).toBe(
            "paused !important",
          );
        }
      }
    }

    // 自身壳 data-animated=true 且 force!=0 时：三种真实宿主卡片里的实例都显示。
    const dom = buildCardGroundDom({ force: 2, animated: true });
    expect(dom.cards).toHaveLength(3);
    for (const card of dom.cards) {
      expect(cascadedValue(card, "display", NO_PREF)).toBe("block");
    }

    // 没有 ground（如背景层未挂载 ground）也不影响卡片壳自身门控：卡片雨照常显示。
    const noGround = buildCardGroundDom({
      force: 2,
      animated: true,
      withGround: false,
    });
    expect(noGround.ground).toBeNull();
    for (const card of noGround.cards) {
      expect(cascadedValue(card, "display", NO_PREF)).toBe("block");
    }

    // 壳自身 force=0 或 data-animated=false 时：即使地面仍在下雨，该卡片回到 display:none。
    for (const makeOff of [
      () => buildCardGroundDom({ force: 3, cardForce: 0, cardAnimated: true }),
      () => buildCardGroundDom({ force: 3, cardForce: 2, cardAnimated: false }),
    ]) {
      const off = makeOff();
      for (const card of off.cards) {
        expect(cascadedValue(card, "display", NO_PREF)).toBe("none");
        expect(cascadedValue(card, "animation", NO_PREF)).toBeUndefined();
      }
    }
  });

  it("Card 顶带限高 20px 内裁切：1px 湿光、rim-y 压扁椭圆 12–18px 与 8–16px 短水痕，自带 light-dark 雨色", () => {
    const root = mergedDeclarations(".weather-card-rain");
    expect(numberFrom(root.get("height"), "px")).toBe(20);
    expect(root.get("max-height")).toBe("20px");
    expect(root.get("overflow")).toBe("hidden");

    for (const name of [
      "--rain-streak",
      "--rain-streak-far",
      "--rain-ripple",
    ]) {
      const value = root.get(name)!;
      const m =
        /light-dark\(\s*rgb\((\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\)\s*,\s*rgb\((\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\)\s*\)/.exec(
          value,
        );
      expect(m, `${name} 应为 light-dark(rgb(...))`).toBeTruthy();
      // 浅色用较暗雨色形成暗边（R 更低、alpha 更高），深色用柔和亮色且 alpha 不刺眼。
      expect(Number(m![1])).toBeLessThan(Number(m![5]));
      expect(Number(m![4])).toBeGreaterThan(Number(m![8]));
      expect(Number(m![8])).toBeLessThan(0.5);
    }
    expect(root.get("--impact-strength")).toBeTruthy();
    expect(root.get("--card-rain-alpha")).toBeTruthy();

    const wet = mergedDeclarations(".weather-card-rain-wetness");
    expect(wet.get("position")).toBe("absolute");
    expect(wet.get("top")).toBe("0");
    expect(wet.get("height")).toBe("1px");
    expect(wet.get("background-image")).toContain("linear-gradient");
    expect(wet.get("background-image")).toContain("--rain-ripple");

    const impact = mergedDeclarations(".weather-card-rain-impact");
    expect(impact.get("top")).toContain("var(--rim-y");
    expect(impact.get("width")).toBe(
      "clamp(12px, calc(var(--size, 12px) * 1.25), 18px)",
    );
    // 高度比例 0.32 小于基础 0.36：更压扁的椭圆环，仍复用 50% 圆角。
    expect(impact.get("height")).toContain("0.32");
    expect(
      mergedDeclarations(".weather-rain-impact").get("border-radius"),
    ).toBe("50%");
    const after = mergedDeclarations(".weather-card-rain-impact::after");
    expect(after.get("height")).toContain("0.48");
    expect(
      mergedDeclarations(".weather-rain-impact::before").get(
        "background-image",
      ),
    ).toContain("radial-gradient");
    expect(
      mergedDeclarations(".weather-rain-impact::after").get("background-image"),
    ).toContain("linear-gradient");

    const runoff = mergedDeclarations(".weather-card-rain-runoff");
    expect(runoff.get("position")).toBe("absolute");
    expect(numberFrom(runoff.get("top"), "px")).toBeLessThanOrEqual(1);
    expect(runoff.get("height")).toContain("var(--length");
    expect(runoff.get("height")).toContain("8px");
    expect(runoff.get("height")).toContain("16px");
    expect(runoff.get("background-image")).toContain("linear-gradient");
    expect(runoff.get("background-image")).toContain("transparent 100%");
    expect(runoff.get("opacity")).toBe("0");

    const dom = buildCardGroundDom({ force: 3 });
    expect(dom.cardRain.contains(dom.cardCopy)).toBe(false);
    for (const el of [...dom.impacts, ...dom.runoffs]) {
      expect(dom.cardRain.contains(el)).toBe(true);
    }
    for (const runoff of dom.runoffs) {
      const length = Number.parseFloat(
        (runoff as HTMLElement).style.getPropertyValue("--length"),
      );
      expect(length).toBeGreaterThanOrEqual(8);
      expect(length).toBeLessThanOrEqual(16);
    }

    // day=false 降低亮度：--card-rain-alpha 与根 opacity 同步下调。
    const dayDom = buildCardGroundDom({ day: true });
    const dayAlpha = Number(
      cascadedValue(dayDom.cardRain, "--card-rain-alpha", NO_PREF),
    );
    const dayOpacity = Number(
      cascadedValue(dayDom.cardRain, "opacity", NO_PREF),
    );
    const nightDom = buildCardGroundDom({ day: false });
    const nightAlpha = Number(
      cascadedValue(nightDom.cardRain, "--card-rain-alpha", NO_PREF),
    );
    const nightOpacity = Number(
      cascadedValue(nightDom.cardRain, "opacity", NO_PREF),
    );
    expect(nightAlpha).toBeLessThan(dayAlpha);
    expect(nightOpacity).toBeLessThan(dayOpacity);

    // intensity 同样由壳局部 data-intensity 控制内层变量，不受地面 intensity 影响。
    const subtleCard = buildCardGroundDom({ cardIntensity: "subtle" });
    expect(
      cascadedValue(subtleCard.cardRain, "--card-intensity-alpha", NO_PREF),
    ).toBe("0.85");
    const standardCard = buildCardGroundDom({ cardIntensity: "standard" });
    expect(
      cascadedValue(standardCard.cardRain, "--card-intensity-alpha", NO_PREF),
    ).toBe("1");
  });

  it("Card 力分档（0/2/5/6）与地面力分档（0/2/5/7）及 coarse 只 display:none 减量取交集，striker 与 impact 对称且互不借用地面 force", () => {
    const expectedCard: Record<number, number> = { 0: 0, 1: 2, 2: 5, 3: 6 };
    const expectedGround: Record<number, number> = { 0: 0, 1: 2, 2: 5, 3: 7 };
    for (const force of [0, 1, 2, 3]) {
      const dom = buildCardGroundDom({ force });
      expect(countCardImpacts(dom, NO_PREF), `card force=${force}`).toBe(
        expectedCard[force],
      );
      expect(
        countCardStrikers(dom, NO_PREF),
        `card striker force=${force}`,
      ).toBe(expectedCard[force]);
      expect(countGroundImpacts(dom, NO_PREF), `ground force=${force}`).toBe(
        expectedGround[force],
      );
      // force1 在 coarse 下不反向恢复（卡 2、地 2）；force2/3 在 coarse 下收敛到 3。
      expect(countCardImpacts(dom, COARSE), `card coarse force=${force}`).toBe(
        Math.min(expectedCard[force]!, 3),
      );
      expect(
        countCardStrikers(dom, COARSE),
        `card striker coarse force=${force}`,
      ).toBe(Math.min(expectedCard[force]!, 3));
      expect(
        countGroundImpacts(dom, COARSE),
        `ground coarse force=${force}`,
      ).toBe(Math.min(expectedGround[force]!, 3));
      // runoff 共 2 条：coarse 最多 1，窄屏手机同样最多 1。
      expect(
        visibleCount(dom.allRunoffs.slice(0, 2), dom.cardRain, COARSE),
        `coarse runoffs force=${force}`,
      ).toBe(force === 0 ? 0 : 1);
      expect(
        visibleCount(dom.allRunoffs.slice(0, 2), dom.cardRain, {
          width: 390,
          reduce: false,
        }),
      ).toBe(force === 0 ? 0 : 1);
      // 宽屏非 coarse 时 force!=0 两条 runoff 都在。
      if (force !== 0) {
        expect(visibleCount(dom.runoffs, dom.cardRain, NO_PREF)).toBe(2);
      }
    }

    // 壳 force 与地面 force 解耦：壳按自己的 data-weather-force 减量，地面按自己的。
    const mixed = buildCardGroundDom({ force: 3, cardForce: 1 });
    expect(countCardImpacts(mixed, NO_PREF)).toBe(2);
    expect(countCardStrikers(mixed, NO_PREF)).toBe(2);
    expect(countGroundImpacts(mixed, NO_PREF)).toBe(7);

    // coarse 与窄屏减量规则只写 display:none，绝不写 display:block 恢复。
    const reductionRules = parsedRules.filter(
      (r) =>
        (inContext(r, { media: "(pointer: coarse)" }) ||
          r.media.some((m) => m.includes("max-width: 47.999rem"))) &&
        r.selectors.some(
          (s) =>
            s.includes("weather-card-rain-impact") ||
            s.includes("weather-card-rain-runoff") ||
            s.includes("weather-ground-impact"),
        ),
    );
    expect(reductionRules.length).toBeGreaterThanOrEqual(3);
    for (const rule of reductionRules) {
      for (const [prop, value] of rule.declarations) {
        expect(prop).toBe("display");
        expect(value).toBe("none");
      }
    }
  });

  it("Card 与 Ground 撞击复用 ring/spray/jet，runoff 新 keyframes 只 transform/opacity 且全部受 no-preference+data-animated 门控", () => {
    const animRules = parsedRules.filter(
      (r) =>
        r.declarations.has("animation") &&
        !r.declarations.get("animation")!.startsWith("none") &&
        r.selectors.some(
          (s) =>
            s.includes("weather-card-rain") || s.includes("weather-ground-"),
        ),
    );
    expect(animRules.length).toBeGreaterThanOrEqual(7);
    for (const rule of animRules) {
      expect(
        rule.media.some((m) =>
          m.includes("prefers-reduced-motion: no-preference"),
        ),
        rule.selectors.join(", "),
      ).toBe(true);
      for (const selector of rule.selectors) {
        expect(selector).toContain('[data-animated="true"]');
        if (selector.includes(".weather-card-rain")) {
          expect(
            selector.startsWith(
              '.weather-card-rain-shell[data-animated="true"]',
            ),
          ).toBe(true);
        }
      }
    }

    for (const [suffix, name] of [
      ["", "weather-rain-impact-ring"],
      ["::before", "weather-rain-impact-spray"],
      ["::after", "weather-rain-impact-jet"],
    ] as const) {
      const cardAnim = animationTiming(
        mergedDeclarations(`${CARD_IMPACT_ANIM}${suffix}`, SCENE_MOTION).get(
          "animation",
        ),
      );
      expect(cardAnim.name).toBe(
        suffix === "" ? "weather-card-impact-ring" : name,
      );
      expect(cardAnim.duration).toBe("var(--duration, 1.6s)");
      expect(cardAnim.delay).toBe("var(--delay, 0s)");

      const groundAnim = animationTiming(
        mergedDeclarations(`${GROUND_IMPACT_ANIM}${suffix}`, SCENE_MOTION).get(
          "animation",
        ),
      );
      expect(groundAnim.name).toBe(name);
      expect(groundAnim.duration).toBe("var(--duration, 1.6s)");
      expect(groundAnim.delay).toBe("var(--delay, 0s)");
    }

    const runoffAnim = animationTiming(
      mergedDeclarations(
        `${CARD_GATE} .weather-card-rain .weather-card-rain-runoff`,
        SCENE_MOTION,
      ).get("animation"),
    );
    expect(runoffAnim.name).toBe("weather-card-runoff");
    expect(runoffAnim.duration).toBe("var(--duration, 5.6s)");
    expect(runoffAnim.delay).toBe("var(--delay, 0s)");

    // runoff 关键帧：首尾为 0，向下渗落距离递增且幅度 <=3px（1+16+3=20px 不越顶带），36% 后恒透明。
    const runoffKf = keyframeStops("weather-card-runoff");
    for (const stop of runoffKf.list) {
      expect([...stop.declarations.keys()].sort()).toEqual(
        expect.arrayContaining(["transform", "opacity"]),
      );
      for (const prop of stop.declarations.keys()) {
        expect(["transform", "opacity"]).toContain(prop);
      }
    }
    expect(runoffKf.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(runoffKf.byPoint.get(36)!.get("opacity")).toBe("0");
    expect(runoffKf.byPoint.get(100)!.get("opacity")).toBe("0");
    expect(
      [...runoffKf.byPoint.keys()].filter((p) => p > 36 && p < 100),
    ).toEqual([]);
    const travel = (p: number) =>
      Number(
        /translate3d\(\s*0,\s*(-?[\d.]+)(?:px)?\s*,/.exec(
          runoffKf.byPoint.get(p)!.get("transform")!,
        )![1],
      );
    expect(travel(6)).toBeGreaterThan(travel(0));
    expect(travel(22)).toBeGreaterThan(travel(6));
    expect(travel(36)).toBeGreaterThan(travel(22));
    expect(1 + 16 + travel(36)).toBeLessThanOrEqual(20);

    // ambient=false 与 reduce 之外的静态湿光层均不挂动画；动效开启时真实元素挂上对应动画。
    const on = buildCardGroundDom({ animated: true, force: 3 });
    expect(cascadedValue(on.impacts[0]!, "animation", NO_PREF)).toContain(
      "weather-card-impact-ring",
    );
    expect(cascadedValue(on.strikers[0]!, "animation", NO_PREF)).toContain(
      "weather-rain-striker-fall",
    );
    expect(cascadedValue(on.runoffs[0]!, "animation", NO_PREF)).toContain(
      "weather-card-runoff",
    );
    expect(cascadedValue(on.groundImpacts[0]!, "animation", NO_PREF)).toContain(
      "weather-rain-impact-ring",
    );
    expect(cascadedValue(on.wetness, "animation", NO_PREF)).toBeUndefined();
    expect(
      cascadedValue(on.groundWetness, "animation", NO_PREF),
    ).toBeUndefined();

    const off = buildCardGroundDom({ animated: false, force: 3 });
    for (const el of [...off.impacts, ...off.runoffs, ...off.groundImpacts]) {
      expect(cascadedValue(el, "animation", NO_PREF)).toBeUndefined();
      expect(
        cascadedValue(el, "animation", NO_PREF, "::before"),
      ).toBeUndefined();
      expect(
        cascadedValue(el, "animation", NO_PREF, "::after"),
      ).toBeUndefined();
    }
  });

  it("Card 水花有可见停留与平滑淡出，不频闪且只使用 transform/opacity", () => {
    const frames = keyframeStops("weather-card-impact-ring");
    for (const stop of frames.list) {
      for (const property of stop.declarations.keys()) {
        expect(["transform", "opacity"]).toContain(property);
      }
    }
    expect(frames.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(frames.byPoint.get(6)!.get("opacity")).not.toBe("0");
    expect(frames.byPoint.get(22)!.get("opacity")).not.toBe("0");
    expect(frames.byPoint.get(36)!.get("opacity")).toBe("0");
    expect(frames.byPoint.get(100)!.get("opacity")).toBe("0");
    expect(frames.byPoint.get(36)!.get("transform")).toBe(
      frames.byPoint.get(100)!.get("transform"),
    );
  });

  it("面上雨滴：根铺满壳、默认 display:none，只在 screen + 壳门控下显示；与顶带共用雨色/力度/昼夜变量；force/coarse 成对减量", () => {
    const face = mergedDeclarations(".weather-rain-face", {
      unlayered: true,
    });
    expect(face.get("position")).toBe("absolute");
    expect(face.get("inset")).toBe("0");
    expect(face.get("display")).toBe("none");
    expect(face.get("overflow")).toBe("hidden");
    expect(face.get("pointer-events")).toBe("none");
    const band = mergedDeclarations(".weather-card-rain", { unlayered: true });
    for (const name of [
      "--rain-streak",
      "--rain-streak-far",
      "--rain-ripple",
      "--impact-strength",
      "--card-rain-alpha",
      "--card-intensity-alpha",
      "--card-wet-light",
    ]) {
      expect(face.get(name), name).toBe(band.get(name));
    }
    // 昼夜 / 力度 / 整体强度也同时落在面上雨滴根上。
    for (const selector of [
      '.weather-card-rain-shell[data-weather-force="2"] .weather-rain-face',
      '.weather-card-rain-shell[data-day="false"] .weather-rain-face',
      '.weather-card-rain-shell[data-intensity="subtle"] .weather-rain-face',
    ]) {
      expect(mergedDeclarations(selector).size).toBeGreaterThan(0);
    }
    expect(
      mergedDeclarations(
        '.weather-card-rain-shell[data-day="false"] .weather-rain-face',
      ).get("opacity"),
    ).toBe("0.78");

    // display:block 门控：仅 @media screen，且选择器以壳门控开头、不用 :has。
    const displayRules = parsedRules.filter(
      (r) =>
        r.declarations.get("display") === "block" &&
        r.selectors.some((s) =>
          /(^|[\s>+~])\.weather-rain-face(?![-\w])/.test(s),
        ),
    );
    expect(displayRules).toHaveLength(1);
    expect(displayRules[0]!.media).toEqual(["@media screen"]);
    for (const selector of displayRules[0]!.selectors) {
      expect(selector.startsWith(CARD_GATE)).toBe(true);
      expect(selector).not.toContain(":has(");
    }

    // 落点包装：0×0，定位在 --x/--y；来滴从上方 180px 落下；水花环压扁；水珠与水痕平时透明、无 filter。
    const drop = mergedDeclarations(".weather-rain-face-drop", {
      unlayered: true,
    });
    expect(drop.get("position")).toBe("absolute");
    expect(drop.get("top")).toBe("var(--y, 30%)");
    expect(drop.get("left")).toBe("var(--x, 50%)");
    expect(drop.get("width")).toBe("0");
    expect(drop.get("height")).toBe("0");
    const striker = mergedDeclarations(".weather-rain-face-striker", {
      unlayered: true,
    });
    expect(striker.get("--striker-fall")).toBe("180px");
    expect(striker.get("top")).toBe("0");
    const impact = mergedDeclarations(".weather-rain-face-impact", {
      unlayered: true,
    });
    expect(impact.get("top")).toBe("0");
    expect(impact.get("left")).toBe("0");
    expect(impact.get("width")).toBe("clamp(10px, var(--size, 12px), 16px)");
    const bead = mergedDeclarations(".weather-rain-face-bead", {
      unlayered: true,
    });
    expect(bead.get("opacity")).toBe("0");
    expect(bead.get("pointer-events")).toBe("none");
    expect(bead.has("filter")).toBe(false);
    expect(bead.has("backdrop-filter")).toBe(false);
    expect(bead.get("transform")).toBe("translate(-50%, -50%)");
    const trail = mergedDeclarations(".weather-rain-face-bead::before", {
      unlayered: true,
    });
    expect(trail.get("opacity")).toBe("0");
    expect(trail.get("transform-origin")).toBe("50% 100%");
    expect(trail.has("filter")).toBe(false);

    // 动态激活时显示，未激活 / force 0 时隐藏（与顶带同步）。
    for (const animated of [true, false]) {
      const dom = buildCardGroundDom({ force: 2, animated });
      for (const el of dom.faces) {
        expect(cascadedValue(el, "display", NO_PREF)).toBe(
          animated ? "block" : "none",
        );
      }
    }
    const zero = buildCardGroundDom({ force: 3, cardForce: 0 });
    expect(cascadedValue(zero.faces[0]!, "display", NO_PREF)).toBe("none");

    // force 减量成对：force 1 → 1 滴，2 → 2 滴，3 → 4 滴，0 → 0；触控 / 窄屏最多 2 滴。
    const visibleDrops = (force: number, env: SimEnv = NO_PREF) =>
      buildCardGroundDom({ force }).faceDrops.filter(
        (el) => cascadedValue(el, "display", env) !== "none",
      ).length;
    expect(visibleDrops(1)).toBe(1);
    expect(visibleDrops(2)).toBe(2);
    expect(visibleDrops(3)).toBe(4);
    expect(visibleDrops(0)).toBe(0);
    expect(visibleDrops(3, COARSE)).toBe(2);
    for (const rule of parsedRules.filter((r) =>
      r.selectors.some(
        (s) =>
          s.includes("weather-rain-face-drop") &&
          (r.media.some((m) => m.includes("pointer: coarse")) ||
            r.media.some((m) => m.includes("max-width"))),
      ),
    )) {
      expect([...rule.declarations.keys()]).toEqual(["display"]);
      expect(rule.declarations.get("display")).toBe("none");
    }

    // 命名空间守护：面上雨滴的选择器不引用场景 / 地面 / 宿主卡片，不含 :hover。
    for (const rule of parsedRules) {
      for (const selector of rule.selectors) {
        if (!selector.includes("weather-rain-face")) continue;
        expect(selector).not.toContain(".weather-scene");
        expect(selector).not.toContain(".weather-ground");
        expect(selector).not.toContain(".weather-backdrop");
        expect(selector).not.toContain(".weather-card ");
        expect(selector).not.toContain(".weather-card,");
        expect(selector).not.toContain(".weather-card:");
        expect(selector).not.toContain(":hover");
        for (const prop of rule.declarations.keys()) {
          expect(["filter", "backdrop-filter"]).not.toContain(prop);
        }
      }
    }

    // print / reduce 下整层隐藏。
    expect(
      mergedDeclarations(".weather-rain-face", { media: "print" }).get(
        "display",
      ),
    ).toBe("none !important");
    expect(
      mergedDeclarations(".weather-rain-face", {
        media: "(prefers-reduced-motion: reduce)",
      }).get("display"),
    ).toBe("none !important");
  });

  it("面上雨滴时序：来滴按雨向倾斜、92–98% 快速落到落点，下一周期开头水花绽开、水珠出现，粘滑着加速滑落并淡出；水痕从落点画到水珠；全部只用 transform/opacity", () => {
    const FACE_ANIM = `${CARD_GATE} .weather-rain-face`;
    for (const [suffix, name] of [
      [" .weather-rain-face-striker", "weather-rain-face-fall"],
      [" .weather-rain-face-impact", "weather-rain-face-ring"],
      [" .weather-rain-face-impact::before", "weather-rain-impact-spray"],
      [" .weather-rain-face-impact::after", "weather-rain-impact-jet"],
      [" .weather-rain-face-bead", "weather-rain-face-bead"],
      [" .weather-rain-face-bead::before", "weather-rain-face-trail"],
    ] as const) {
      const timing = animationTiming(
        mergedDeclarations(`${FACE_ANIM}${suffix}`, SCENE_MOTION).get(
          "animation",
        ),
      );
      expect(timing.name).toBe(name);
      expect(timing.duration).toBe("var(--duration, 3.4s)");
      expect(timing.delay).toBe("var(--delay, 0s)");
    }

    const ring = keyframeStops("weather-rain-face-ring");
    expect(ring.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(ring.byPoint.get(6)!.get("opacity")).not.toBe("0");
    expect(ring.byPoint.get(22)!.get("opacity")).not.toBe("0");
    expect(ring.byPoint.get(34)!.get("opacity")).toBe("0");
    expect(ring.byPoint.get(34)!.get("transform")).toBe(
      ring.byPoint.get(100)!.get("transform"),
    );

    const bead = keyframeStops("weather-rain-face-bead");
    expect(bead.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(bead.byPoint.get(6)!.get("opacity")).not.toBe("0");
    expect(bead.byPoint.get(84)!.get("opacity")).toBe("0");
    expect(bead.byPoint.get(84)!.get("transform")).toBe(
      bead.byPoint.get(100)!.get("transform"),
    );

    const trail = keyframeStops("weather-rain-face-trail");
    expect(trail.byPoint.get(20)!.get("opacity")).toBe("0");
    expect(trail.byPoint.get(30)!.get("opacity")).not.toBe("0");
    expect(trail.byPoint.get(84)!.get("opacity")).toBe("0");

    // 面上来滴：按 --rain-angle 倾斜，92–98% 快速落完 180px，落点与水花的 0% 相接。
    const fall = keyframeStops("weather-rain-face-fall");
    for (const stop of fall.list) {
      for (const property of stop.declarations.keys()) {
        expect(["transform", "opacity"]).toContain(property);
      }
    }
    expect(fall.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(fall.byPoint.get(92)!.get("opacity")).toBe("0");
    expect(fall.byPoint.get(94.5)!.get("opacity")).not.toBe("0");
    expect(fall.byPoint.get(98)!.get("opacity")).not.toBe("0");
    expect(fall.byPoint.get(100)!.get("opacity")).toBe("0");
    expect(fall.byPoint.get(92)!.get("transform")).toContain(
      "rotate(var(--rain-angle, 0deg))",
    );
    expect(fall.byPoint.get(92)!.get("transform")).toContain(
      "calc(-1 * var(--striker-fall, 180px))",
    );
    expect(fall.byPoint.get(98)!.get("transform")).toBe(
      fall.byPoint.get(100)!.get("transform"),
    );
    expect(fall.byPoint.get(98)!.get("transform")).not.toContain(
      "striker-fall",
    );

    const fastBead = keyframeStops("weather-rain-face-bead-fast");
    const fastTrail = keyframeStops("weather-rain-face-trail-fast");
    const slide = keyframeStops("weather-card-runoff-slide");
    for (const frames of [ring, bead, trail, fastBead, fastTrail, slide]) {
      for (const stop of frames.list) {
        for (const property of stop.declarations.keys()) {
          expect(["transform", "opacity"]).toContain(property);
        }
      }
    }

    // 滑落位移：按 --slide 的倍数单调递增，末段拉到 1.1 倍后透明。
    const slideFactor = (
      frames: ReturnType<typeof keyframeStops>,
      p: number,
    ) => {
      const transform = frames.byPoint.get(p)!.get("transform")!;
      const m =
        /translate3d\(\s*-?[\d.]+(?:px)?,\s*(?:calc\()?\s*var\(--slide, (?:100|120)px\)(?:\s*\*\s*([\d.]+))?\s*\)?,\s*0\s*\)/.exec(
          transform,
        );
      return m ? Number(m[1] ?? 1) : 0;
    };
    // 常态：聚水停顿 → 打滑 → 粘住（42–48% 几乎不动）→ 加速 → 1.12 倍处透明。
    const beadPoints = [20, 30, 42, 48, 60, 74, 84];
    const beadFactors = beadPoints.map((p) => slideFactor(bead, p));
    expect(beadFactors).toEqual([0, 0.08, 0.22, 0.24, 0.6, 1, 1.12]);
    for (let i = 1; i < beadFactors.length; i += 1) {
      expect(beadFactors[i]!).toBeGreaterThanOrEqual(beadFactors[i - 1]!);
    }
    // 粘住段比打滑段慢得多：42→48% 的位移远小于 30→42%。
    expect(beadFactors[3]! - beadFactors[2]!).toBeLessThan(
      (beadFactors[2]! - beadFactors[1]!) / 2,
    );
    // 悬停版：同样的落点，滑落段压缩到 10–64%，中途只有一次短暂放慢。
    expect(
      [10, 30, 40, 52, 64, 74].map((p) => slideFactor(fastBead, p)),
    ).toEqual([0, 0.3, 0.5, 0.74, 1, 1.1]);
    expect(slideFactor(fastBead, 30)).toBeGreaterThan(beadFactors[1]!);
    // 水痕长度与水珠位移同比例：上端始终停在落点。
    const trailScale = (frames: ReturnType<typeof keyframeStops>, p: number) =>
      Number(
        /scaleY\(([\d.]+)\)/.exec(frames.byPoint.get(p)!.get("transform")!)![1],
      );
    // 水痕在聚水阶段几乎为 0，随后与位移同比例长出来，到 1 倍后不再变长（水珠最后 12% 的冲出段只淡出）。
    expect(beadPoints.map((p) => trailScale(trail, p))).toEqual([
      0.02, 0.08, 0.22, 0.24, 0.6, 1, 1,
    ]);
    expect([10, 30, 52, 64, 74].map((p) => trailScale(fastTrail, p))).toEqual([
      0.02, 0.3, 0.74, 1, 1,
    ]);
    expect(
      mergedDeclarations(".weather-rain-face-bead::before").get("height"),
    ).toBe("var(--slide, 100px)");
    // 悬停版滑落更早完成（64% vs 74%）。
    const fadePoint = (
      frames: ReturnType<typeof keyframeStops>,
      marker: string,
    ) =>
      frames.list.find((stop) =>
        stop.declarations.get("opacity")?.includes(marker),
      )!.points[0]!;
    expect(fadePoint(fastBead, "* 0.4")).toBe(64);
    expect(fadePoint(bead, "* 0.45")).toBe(74);
    const runoffFactors = [18, 60, 72].map((p) => slideFactor(slide, p));
    expect(runoffFactors).toEqual([0, 0.8, 1]);
    expect(slide.byPoint.get(72)!.get("opacity")).toBe("0");
    expect(slide.byPoint.get(6)!.get("opacity")).not.toBe("0");

    // 真实元素挂上对应动画；未激活时不挂。
    const on = buildCardGroundDom({ force: 3, animated: true });
    expect(cascadedValue(on.faceStrikers[0]!, "animation", NO_PREF)).toContain(
      "weather-rain-face-fall",
    );
    expect(cascadedValue(on.faceImpacts[0]!, "animation", NO_PREF)).toContain(
      "weather-rain-face-ring",
    );
    expect(
      cascadedValue(on.faceImpacts[0]!, "animation", NO_PREF, "::before"),
    ).toContain("weather-rain-impact-spray");
    expect(cascadedValue(on.faceBeads[0]!, "animation", NO_PREF)).toContain(
      "weather-rain-face-bead",
    );
    expect(
      cascadedValue(on.faceBeads[0]!, "animation", NO_PREF, "::before"),
    ).toContain("weather-rain-face-trail");
    const off = buildCardGroundDom({ force: 3, animated: false });
    for (const el of [
      ...off.faceStrikers,
      ...off.faceImpacts,
      ...off.faceBeads,
    ]) {
      expect(cascadedValue(el, "animation", NO_PREF)).toBeUndefined();
    }
  });

  it("悬停 / 聚焦加速：顶带与水痕随 data-hovered 即时切换，面上水珠逐滴在自己的循环边界切 [data-fast]（不瞬移、与撞击同周期）；选择器仍以壳门控开头、不含 :hover/:has，且只在 no-preference 内", () => {
    const HOVER_GATE =
      '.weather-card-rain-shell[data-animated="true"][data-hovered="true"]:not([data-weather-force="0"])';
    const bandHover = mergedDeclarations(`${HOVER_GATE} .weather-card-rain`, {
      media: "prefers-reduced-motion: no-preference",
    });
    expect(bandHover.get("height")).toBe("100%");
    expect(bandHover.get("max-height")).toBe("none");

    const runoffHover = mergedDeclarations(
      `${HOVER_GATE} .weather-card-rain .weather-card-rain-runoff`,
      SCENE_MOTION,
    );
    expect(runoffHover.get("animation-name")).toBe("weather-card-runoff-slide");
    expect(runoffHover.get("animation-duration")).toBe(
      "calc(var(--duration, 5.6s) * 0.45)",
    );
    // 面上水珠走逐滴的 [data-fast]（每滴在自己的循环边界切换），不是即时的 data-hovered。
    const FAST_DROP = `${CARD_GATE} .weather-rain-face-drop[data-fast="true"]`;
    expect(
      mergedDeclarations(
        `${FAST_DROP} .weather-rain-face-bead`,
        SCENE_MOTION,
      ).get("animation-name"),
    ).toBe("weather-rain-face-bead-fast");
    expect(
      mergedDeclarations(
        `${FAST_DROP} .weather-rain-face-bead::before`,
        SCENE_MOTION,
      ).get("animation-name"),
    ).toBe("weather-rain-face-trail-fast");
    expect(
      rulesFor(`${HOVER_GATE} .weather-rain-face .weather-rain-face-bead`, {
        media: "prefers-reduced-motion: no-preference",
      }),
    ).toEqual([]);

    // 悬停规则只存在于 no-preference 媒体条件内。
    expect(
      rulesFor(`${HOVER_GATE} .weather-card-rain`, { unlayered: true }),
    ).toEqual([]);
    expect(
      rulesFor(`${HOVER_GATE} .weather-card-rain`, { screenOnly: true }),
    ).toEqual([]);
    const idle = buildCardGroundDom({ force: 2, animated: true });
    expect(cascadedValue(idle.cards[0]!, "height", NO_PREF)).toBe("20px");
    expect(cascadedValue(idle.cards[0]!, "max-height", NO_PREF)).toBe("20px");
    const idleRunoff = cascadedValue(idle.runoffs[0]!, "animation", NO_PREF)!;
    expect(idleRunoff).toContain("weather-card-runoff");
    expect(idleRunoff).not.toContain("slide");
    expect(idleRunoff).toContain("var(--duration, 5.6s)");
    expect(cascadedValue(idle.faceBeads[0]!, "animation", NO_PREF)).toContain(
      "weather-rain-face-bead ",
    );

    // 即时悬停（尚未到循环边界）：顶带与水痕已加速，水珠仍按常态滑完这一滴。
    const hovering = buildCardGroundDom({
      force: 2,
      animated: true,
      cardHovered: true,
      cardFast: false,
    });
    expect(
      cascadedValue(hovering.faceBeads[0]!, "animation", NO_PREF),
    ).toContain("weather-rain-face-bead ");
    expect(cascadedValue(hovering.runoffs[0]!, "animation-name", NO_PREF)).toBe(
      "weather-card-runoff-slide",
    );

    const hovered = buildCardGroundDom({
      force: 2,
      animated: true,
      cardHovered: true,
      cardFast: true,
    });
    for (const card of hovered.cards) {
      expect(cascadedValue(card, "height", NO_PREF)).toBe("100%");
      expect(cascadedValue(card, "max-height", NO_PREF)).toBe("none");
    }
    expect(cascadedValue(hovered.runoffs[0]!, "animation-name", NO_PREF)).toBe(
      "weather-card-runoff-slide",
    );
    expect(
      cascadedValue(hovered.faceBeads[0]!, "animation-name", NO_PREF),
    ).toBe("weather-rain-face-bead-fast");
    expect(
      cascadedValue(
        hovered.faceBeads[0]!,
        "animation-name",
        NO_PREF,
        "::before",
      ),
    ).toBe("weather-rain-face-trail-fast");
    // 悬停只加快滑落：来滴 / 水花周期不变。
    expect(
      cascadedValue(hovered.faceStrikers[0]!, "animation", NO_PREF),
    ).toContain("weather-rain-face-fall");
    expect(
      cascadedValue(hovered.faceImpacts[0]!, "animation", NO_PREF),
    ).toContain("weather-rain-face-ring");

    // 未激活时即使 hovered 也不展开。
    const offHover = buildCardGroundDom({
      force: 2,
      animated: false,
      cardHovered: true,
    });
    expect(cascadedValue(offHover.cards[0]!, "height", NO_PREF)).toBe("20px");

    // 循环边界两侧两种关键帧都不可见：切换不会跳帧。
    for (const name of [
      "weather-rain-face-bead",
      "weather-rain-face-bead-fast",
      "weather-rain-face-trail",
      "weather-rain-face-trail-fast",
    ]) {
      const frames = keyframeStops(name);
      expect(frames.byPoint.get(0)!.get("opacity"), name).toBe("0");
      expect(frames.byPoint.get(100)!.get("opacity"), name).toBe("0");
    }

    // 逐滴加速的选择器同样只在 no-preference、以壳门控开头、不含 :hover/:has。
    const fastRules = parsedRules.filter((r) =>
      r.selectors.some((s) => s.includes('[data-fast="true"]')),
    );
    expect(fastRules).toHaveLength(2);
    for (const rule of fastRules) {
      expect(
        rule.media.some((m) =>
          m.includes("prefers-reduced-motion: no-preference"),
        ),
      ).toBe(true);
      for (const selector of rule.selectors) {
        expect(
          selector.startsWith('.weather-card-rain-shell[data-animated="true"]'),
        ).toBe(true);
        expect(selector).not.toContain(":hover");
        expect(selector).not.toContain(":has(");
        expect(selector).not.toContain(".weather-scene");
      }
      for (const prop of rule.declarations.keys()) {
        expect(prop).toBe("animation-name");
      }
    }

    const hoverRules = parsedRules.filter((r) =>
      r.selectors.some((s) => s.includes("[data-hovered")),
    );
    expect(hoverRules.length).toBeGreaterThanOrEqual(2);
    for (const rule of hoverRules) {
      expect(
        rule.media.some((m) =>
          m.includes("prefers-reduced-motion: no-preference"),
        ),
        rule.selectors.join(", "),
      ).toBe(true);
      for (const selector of rule.selectors) {
        expect(
          selector.startsWith('.weather-card-rain-shell[data-animated="true"]'),
        ).toBe(true);
        expect(selector).toMatch(/\[data-hovered(-sync)?="true"\]/);
        expect(selector).not.toContain(":hover");
        expect(selector).not.toContain(":has(");
        expect(selector).not.toContain(".weather-scene");
      }
      for (const prop of rule.declarations.keys()) {
        expect([
          "height",
          "max-height",
          "animation-name",
          "animation-duration",
        ]).toContain(prop);
      }
    }
    // 没有任何卡片雨选择器使用 :hover（悬停状态全部经 data-hovered 属性）。
    for (const rule of parsedRules) {
      for (const selector of rule.selectors) {
        if (!selector.includes("weather-rain-face")) continue;
        expect(selector).not.toContain(":hover");
      }
    }
  });

  it("incoming striker 与水花同周期门控，末段落入同一表面且 force/coarse 成对减量", () => {
    for (const selector of [
      `${CARD_GATE} .weather-card-rain .weather-card-rain-striker`,
      '.weather-ground-impacts[data-animated="true"] .weather-ground-striker',
    ]) {
      const timing = animationTiming(
        mergedDeclarations(selector, SCENE_MOTION).get("animation"),
      );
      expect(timing.name).toBe("weather-rain-striker-fall");
      expect(timing.duration).toBe("var(--duration, 1.6s)");
      expect(timing.delay).toBe("var(--delay, 0s)");
    }

    const frames = keyframeStops("weather-rain-striker-fall");
    for (const stop of frames.list) {
      for (const property of stop.declarations.keys()) {
        expect(["transform", "opacity"]).toContain(property);
      }
    }
    // 来滴沿雨向倾斜、在周期末 90–98% 快速落完（1.6s 周期约 0.13s），落点与水花 0% 相接。
    expect(frames.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(frames.byPoint.get(90)!.get("opacity")).toBe("0");
    expect(frames.byPoint.get(93)!.get("opacity")).not.toBe("0");
    expect(frames.byPoint.get(98)!.get("opacity")).not.toBe("0");
    expect(frames.byPoint.get(100)!.get("opacity")).toBe("0");
    expect(frames.byPoint.get(98)!.get("transform")).toBe(
      frames.byPoint.get(100)!.get("transform"),
    );
    expect(frames.byPoint.get(90)!.get("transform")).toContain(
      "rotate(var(--rain-angle, 0deg))",
    );
    expect(frames.byPoint.get(90)!.get("transform")).toContain(
      "calc(-1 * var(--striker-fall, 16px))",
    );
    const strikerBase = mergedDeclarations(".weather-rain-striker");
    expect(strikerBase.get("transform-origin")).toBe("50% 100%");
    expect(strikerBase.get("transform")).toBe(
      "translate(-50%, -100%) rotate(var(--rain-angle, 0deg))",
    );
    expect(
      mergedDeclarations(".weather-ground-striker").get("--striker-fall"),
    ).toBe("72px");
    expect(
      mergedDeclarations(".weather-rain-face-striker").get("--striker-fall"),
    ).toBe("180px");

    const reductions = parsedRules.flatMap((rule) =>
      rule.selectors
        .filter(
          (selector) =>
            selector.includes("striker") &&
            rule.declarations.get("display") === "none",
        )
        .map((selector) => ({ selector, media: rule.media })),
    );
    for (const token of [
      'data-weather-force="1"',
      'data-weather-force="2"',
      ":nth-child(n + 3)",
      ":nth-child(n + 6)",
    ]) {
      expect(reductions.some((rule) => rule.selector.includes(token))).toBe(
        true,
      );
    }
    expect(
      reductions.filter((rule) =>
        rule.media.some((media) => media.includes("pointer: coarse")),
      ).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("Ground absolute inset0 z3 在 veil z2 之上且 backdrop 低于内容，底部 4–10% 极淡静态湿带与 88–93% 椭圆撞击", () => {
    const ground = mergedDeclarations(
      ".weather-backdrop > .weather-ground-impacts",
      { unlayered: true },
    );
    expect(ground.get("position")).toBe("absolute");
    expect(ground.get("inset")).toBe("0");
    expect(ground.get("z-index")).toBe("3");
    expect(ground.get("pointer-events")).toBe("none");
    expect(ground.get("overflow")).toBe("hidden");

    const veilZ = Number(
      mergedDeclarations(".weather-backdrop::after", { unlayered: true }).get(
        "z-index",
      ),
    );
    const backdropZ = Number(
      mergedDeclarations(".weather-backdrop", { unlayered: true }).get(
        "z-index",
      ),
    );
    const contentZ = Number(
      mergedDeclarations(".site-weather-content", { unlayered: true }).get(
        "z-index",
      ),
    );
    expect(Number(ground.get("z-index"))).toBeGreaterThan(veilZ);
    expect(backdropZ).toBeLessThan(contentZ);

    const wet = mergedDeclarations(".weather-ground-wetness");
    expect(wet.get("position")).toBe("absolute");
    const bottom = numberFrom(wet.get("bottom"), "%");
    const height = numberFrom(wet.get("height"), "%");
    expect(bottom).toBeGreaterThanOrEqual(4);
    expect(bottom).toBeLessThanOrEqual(10);
    expect(bottom + height).toBeLessThanOrEqual(10.5);
    expect(wet.get("background-image")).toContain("linear-gradient");
    expect(wet.get("background-image")).toContain("transparent");
    expect(wet.get("pointer-events")).toBe("none");
    for (const m of wet.get("background-image")!.matchAll(/\/\s*([\d.]+)\)/g)) {
      expect(Number(m[1])).toBeLessThanOrEqual(0.2);
    }

    const impact = mergedDeclarations(".weather-ground-impact");
    expect(impact.get("top")).toContain("var(--y");
    expect(impact.get("width")).toContain("var(--size");
    expect(impact.get("height")).toContain("0.34");
    expect(impact.get("opacity")).toBe("0");

    const dom = buildCardGroundDom({ day: true, force: 3 });
    // 契约顺序：scene 之后、glass 之前，且 ground 自身不是 .weather-scene。
    expect(dom.ground.parentElement).toBe(dom.backdrop);
    expect(dom.scene.nextElementSibling).toBe(dom.ground);
    expect(dom.ground.nextElementSibling).toBe(dom.glass);
    expect(dom.ground.matches(".weather-scene")).toBe(false);
    expect(dom.groundImpacts).toHaveLength(7);
    for (const el of dom.groundImpacts) {
      const y = Number.parseFloat(
        (el as HTMLElement).style.getPropertyValue("--y"),
      );
      expect(y).toBeGreaterThanOrEqual(88);
      expect(y).toBeLessThanOrEqual(93);
      expect(cascadedValue(el, "top", NO_PREF)).toBe("var(--y, 90%)");
    }
    const dayGroundAlpha = Number(
      cascadedValue(dom.ground, "--ground-day-alpha", NO_PREF),
    );
    const night = buildCardGroundDom({ day: false, force: 3 });
    const nightGroundAlpha = Number(
      cascadedValue(night.ground, "--ground-day-alpha", NO_PREF),
    );
    expect(nightGroundAlpha).toBeLessThan(dayGroundAlpha);
  });

  it("data-paused：ground 与 card shell 各自按自身 data-paused 暂停内层根/子/伪元素，不 display:none、不靠 body:has(scene/ground)", () => {
    // 只 ground 自身 paused=true、卡片壳未暂停：ground 全子树暂停，card-rain 不被误暂停。
    const groundPaused = buildCardGroundDom({
      paused: true,
      cardPaused: false,
      scenePaused: false,
      force: 3,
    });
    const groundTargets: Element[] = [
      groundPaused.ground,
      groundPaused.groundWetness,
      groundPaused.groundImpactsBox,
      ...groundPaused.groundImpacts,
    ];
    for (const el of groundTargets) {
      expect(cascadedValue(el, "animation-play-state", NO_PREF)).toBe(
        "paused !important",
      );
      expect(
        cascadedValue(el, "animation-play-state", NO_PREF, "::before"),
      ).toBe("paused !important");
      expect(
        cascadedValue(el, "animation-play-state", NO_PREF, "::after"),
      ).toBe("paused !important");
    }
    expect(
      cascadedValue(groundPaused.impacts[0]!, "animation-play-state", NO_PREF),
    ).toBeUndefined();

    // 壳 data-paused=true（context.paused || offscreen）且 data-animated 仍 true：内层根/子/伪元素全 paused!important。
    const shellPaused = buildCardGroundDom({
      paused: false,
      scenePaused: false,
      cardPaused: true,
      force: 3,
    });
    const cardTargets: Element[] = [
      ...shellPaused.cards,
      shellPaused.wetness,
      ...shellPaused.strikersBoxes,
      ...shellPaused.impactsBoxes,
      ...shellPaused.runoffsBoxes,
      ...shellPaused.allCardImpacts,
      ...shellPaused.allCardStrikers,
      ...shellPaused.allRunoffs,
      ...shellPaused.faces,
      ...shellPaused.allFaceDrops,
      ...shellPaused.faceStrikers,
      ...shellPaused.faceImpacts,
      ...shellPaused.faceBeads,
    ];
    for (const el of cardTargets) {
      expect(
        cascadedValue(el, "animation-play-state", NO_PREF),
        `element ${el.className}`,
      ).toBe("paused !important");
      expect(
        cascadedValue(el, "animation-play-state", NO_PREF, "::before"),
      ).toBe("paused !important");
      expect(
        cascadedValue(el, "animation-play-state", NO_PREF, "::after"),
      ).toBe("paused !important");
    }
    // 保持 DOM/相位：不 display:none、不改 data-animated，地面也不被卡片壳暂停波及。
    expect(cascadedValue(shellPaused.cardRain, "display", NO_PREF)).toBe(
      "block",
    );
    expect(shellPaused.cardShell.getAttribute("data-animated")).toBe("true");
    expect(
      cascadedValue(
        shellPaused.groundImpacts[0]!,
        "animation-play-state",
        NO_PREF,
      ),
    ).toBeUndefined();

    // 恢复壳 data-paused=false 后不残留 paused。
    shellPaused.cardShell.setAttribute("data-paused", "false");
    expect(
      cascadedValue(shellPaused.impacts[0]!, "animation-play-state", NO_PREF),
    ).toBeUndefined();

    // scene[data-paused=true] 不再通过 body:has 暂停卡片雨；卡片壳只随自身 context/offscreen 汇总的 data-paused。
    const sceneOnlyPaused = buildCardGroundDom({
      cardPaused: false,
      scenePaused: true,
      force: 3,
    });
    expect(
      cascadedValue(
        sceneOnlyPaused.impacts[0]!,
        "animation-play-state",
        NO_PREF,
      ),
    ).toBeUndefined();

    // 保留背景层旧选择器字符串。
    for (const legacy of [
      '.weather-scene[data-paused="true"] .weather-scene-content *::before',
      '.weather-scene[data-paused="true"] .weather-scene-content *::after',
      '.weather-rain-glass[data-paused="true"] *::after',
      ".weather-backdrop *::before",
    ]) {
      expect(css).toContain(legacy);
    }
  });

  it("modal/drawer/lightbox 对 card-rain 根/子/伪元素补暂停，ground 继续由 backdrop 旧规则覆盖", () => {
    const modalHas =
      'body:has([data-slot="dialog-content"], [data-slot="drawer-content"], .yarl__portal)';
    for (const suffix of [
      ".weather-card-rain",
      ".weather-card-rain::before",
      ".weather-card-rain::after",
      ".weather-card-rain *",
      ".weather-card-rain *::before",
      ".weather-card-rain *::after",
    ]) {
      expect(
        mergedDeclarations(`${modalHas} ${suffix}`, { unlayered: true }).get(
          "animation-play-state",
        ),
      ).toBe("paused !important");
    }

    const dom = buildCardGroundDom({ force: 3, animated: true });
    expect(
      cascadedValue(dom.impacts[0]!, "animation-play-state", NO_PREF),
    ).toBeUndefined();
    for (const makeOverlay of [
      () => {
        const el = document.createElement("div");
        el.setAttribute("data-slot", "dialog-content");
        return el;
      },
      () => {
        const el = document.createElement("div");
        el.setAttribute("data-slot", "drawer-content");
        return el;
      },
      () => {
        const el = document.createElement("div");
        el.className = "yarl__portal";
        return el;
      },
    ]) {
      const overlay = makeOverlay();
      overlay.setAttribute("data-test-modal-overlay", "true");
      document.body.appendChild(overlay);
      for (const el of [
        ...dom.cards,
        ...dom.impacts,
        ...dom.runoffs,
        dom.wetness,
      ]) {
        expect(cascadedValue(el, "animation-play-state", NO_PREF)).toBe(
          "paused !important",
        );
        expect(
          cascadedValue(el, "animation-play-state", NO_PREF, "::before"),
        ).toBe("paused !important");
        expect(
          cascadedValue(el, "animation-play-state", NO_PREF, "::after"),
        ).toBe("paused !important");
      }
      expect(
        cascadedValue(dom.groundImpacts[0]!, "animation-play-state", NO_PREF),
      ).toBe("paused !important");
      overlay.remove();
    }
  });

  it("reduce 两层 display:none!important 且禁用所有新动画；print card-rain 显式隐藏而 ground 随 backdrop 隐藏", () => {
    const dom = buildCardGroundDom({ force: 3, animated: true });
    expect(cascadedValue(dom.cardRain, "display", REDUCE)).toBe(
      "none !important",
    );
    expect(cascadedValue(dom.ground, "display", REDUCE)).toBe(
      "none !important",
    );
    for (const selector of [".weather-card-rain", ".weather-ground-impacts"]) {
      expect(
        rulesFor(selector, REDUCE_CTX).some(
          (r) => r.declarations.get("display") === "none !important",
        ),
      ).toBe(true);
    }
    for (const el of [
      ...dom.cards,
      dom.wetness,
      dom.groundWetness,
      ...dom.impacts,
      ...dom.runoffs,
      ...dom.groundImpacts,
    ]) {
      for (const pseudo of [undefined, "::before", "::after"] as const) {
        expect(cascadedValue(el, "animation", REDUCE, pseudo)).toBe(
          "none !important",
        );
        expect(cascadedValue(el, "transition", REDUCE, pseudo)).toBe(
          "none !important",
        );
      }
    }

    // print：card-rain 有显式 display:none !important，ground 自身不写 display:none 而是随 backdrop 隐藏。
    const PRINT: SimEnv = { print: true };
    expect(cascadedValue(dom.cardRain, "display", PRINT)).toBe(
      "none !important",
    );
    expect(
      mergedDeclarations(".weather-card-rain", { media: "print" }).get(
        "display",
      ),
    ).toBe("none !important");
    expect(cascadedValue(dom.ground, "position", PRINT)).toBe("absolute");
    expect(cascadedValue(dom.ground, "display", PRINT)).not.toBe("none");
    expect(cascadedValue(dom.backdrop, "display", PRINT)).toBe(
      "none !important",
    );
    expect(rulesFor(".weather-ground-impacts", { media: "print" })).toEqual([]);
  });

  it("守护：新选择器不碰 form/settings/article/bg-card/通用卡/正文，不改纸面 alpha 与 scene 层级且无 filter/blur", () => {
    const newRules = parsedRules.filter((r) =>
      r.selectors.some(
        (s) => s.includes("weather-card-rain") || s.includes("weather-ground-"),
      ),
    );
    expect(newRules.length).toBeGreaterThan(20);
    for (const rule of newRules) {
      for (const selector of rule.selectors) {
        expect(selector).not.toMatch(/(^|[\s>+~,(])form([\s.#:[>+~,)]|$)/);
        for (const forbidden of [
          "settings",
          "article",
          "bg-card",
          '[data-slot="card"]',
          ":hover",
        ]) {
          expect(selector, `${selector} 不应包含 ${forbidden}`).not.toContain(
            forbidden,
          );
        }
        // 只允许 .weather-card-rain，绝不允许命中通用 .weather-card 本身。
        expect(selector).not.toMatch(/\.weather-card(?!-rain)/);
        if (rule.declarations.has("z-index")) {
          expect(
            selector.includes(".weather-card-rain") ||
              selector.includes(".weather-ground-impacts"),
          ).toBe(true);
        }
      }
      for (const prop of [
        "filter",
        "backdrop-filter",
        "-webkit-backdrop-filter",
      ]) {
        expect(rule.declarations.has(prop), `${rule.selectors} ${prop}`).toBe(
          false,
        );
      }
      for (const value of rule.declarations.values()) {
        expect(value).not.toMatch(/blur\(/);
      }
    }

    // 纸面与通用卡 alpha、唯一 scene 层级保持原值。
    const bodyVars = mergedDeclarations("body", { unlayered: true });
    expect(bodyVars.get("--weather-paper-alpha")).toBe("95%");
    expect(bodyVars.get("--weather-card-alpha")).toBe("83%");
    expect(mergedDeclarations(".weather-scene").get("z-index")).toBe("0");

    // DOM 中并存的 form / article 不被 card-rain 的显示或定位规则波及。
    const dom = buildCardGroundDom({ force: 3 });
    expect(cascadedValue(dom.paperForm, "display", NO_PREF)).toBeUndefined();
    expect(cascadedValue(dom.paperForm, "position", NO_PREF)).toBeUndefined();
    expect(
      cascadedValue(dom.paperArticle, "position", NO_PREF),
    ).toBeUndefined();
    expect(cascadedValue(dom.cardCopy, "position", NO_PREF)).toBeUndefined();
  });
});

describe("移动核心导航", () => {
  it("标签至少 12px，底栏避开 Home Indicator", () => {
    const nav = blockAfter(".mobile-core-nav {");
    const items = blockAfter(".mobile-core-nav > a,");

    expect(nav).toContain("bottom: max(0.75rem, env(safe-area-inset-bottom))");
    expect(items).toContain("font-size: 0.75rem");
    expect(items).toContain("min-height: 3rem");
  });
});

describe("正文宽表", () => {
  it("表格自己横向滚动，不把整篇文章撑宽", () => {
    const table = blockAfter(".article-body table {");

    expect(table).toContain("display: block");
    expect(table).toContain("max-width: 100%");
    expect(table).toContain("overflow-x: auto");
    expect(table).not.toContain("white-space: nowrap");
  });

  it("单元格保留可读的最低宽度，不强制整行不换行", () => {
    const cells = blockAfter(".article-body th,");

    expect(cells).toContain("min-width: 4.5rem");
    expect(cells).not.toContain("white-space: nowrap");
  });
});

describe("阴天云影层", () => {
  it("fixed、z-index 0（与背板同级、在 DOM 里排其后，内容之下）、不接收指针；两条带按风档定周期，瓦片内云影不越界", () => {
    const layer = mergedDeclarations(".weather-cloud-shadow", {
      screenOnly: true,
    });
    expect(layer.get("position")).toBe("fixed");
    expect(layer.get("inset")).toBe("0");
    expect(layer.get("z-index")).toBe("0");
    expect(layer.get("pointer-events")).toBe("none");
    expect(layer.get("overflow")).toBe("hidden");
    expect(rulesFor(".weather-cloud-shadow", { unlayered: true })).toEqual([]);
    const backdrop = mergedDeclarations(".weather-backdrop", {
      unlayered: true,
    });
    const content = mergedDeclarations(".site-weather-content", {
      unlayered: true,
    });
    expect(Number(layer.get("z-index"))).toBe(Number(backdrop.get("z-index")));
    expect(Number(layer.get("z-index"))).toBeLessThan(
      Number(content.get("z-index")),
    );

    const belt = mergedDeclarations(".weather-cloud-shadow-belt", {
      screenOnly: true,
    });
    expect(belt.get("position")).toBe("absolute");
    expect(belt.get("left")).toBe("calc(-1 * var(--belt-tile))");
    expect(belt.get("width")).toBe("calc(100% + 2 * var(--belt-tile))");
    expect(belt.get("background-repeat")).toBe("repeat-x");
    expect(belt.get("background-size")).toBe("var(--belt-tile) 100%");
    expect(belt.has("filter")).toBe(false);

    // 远带瓦片大、走得慢；近带瓦片小、走得快；周期随 --cloud-drift 缩放。
    const belts = [
      ["far", "72rem", "130s"],
      ["near", "52rem", "72s"],
    ] as const;
    for (const [name, tile, base] of belts) {
      const b = mergedDeclarations(`.weather-cloud-shadow-${name}`, {
        screenOnly: true,
      });
      expect(b.get("--belt-tile")).toBe(tile);
      expect(b.get("--belt-speed")).toBe(
        `calc(${base} * 1rem / var(--cloud-drift, 2rem))`,
      );
      const image = b.get("background-image")!;
      expect(image.match(/radial-gradient/g)).toHaveLength(3);
      // 每团云影的可见半径（72% 处已透明）都收在瓦片内：瓦片拼接处没有切口。
      for (const m of image.matchAll(
        /ellipse ([\d.]+)rem [\d.]+rem at (\d+)% (\d+)%/g,
      )) {
        const reach = (Number(m[1]) * 0.72 * 100) / parseFloat(tile);
        expect(Number(m[2]) - reach).toBeGreaterThanOrEqual(0);
        expect(Number(m[2]) + reach).toBeLessThanOrEqual(100);
      }
    }
  });

  it("云影只在 no-preference + [data-animated=true] 下做 transform 循环，位移恰好一个瓦片（无缝）；data-paused 与弹层暂停；print / reduce 隐藏", () => {
    const selector =
      '.weather-cloud-shadow[data-animated="true"] .weather-cloud-shadow-belt';
    expect(
      mergedDeclarations(selector, {
        media: "prefers-reduced-motion: no-preference",
      }).get("animation"),
    ).toBe(
      "weather-cloud-shadow-drift var(--belt-speed) linear infinite, weather-cloudy-shadow-breathe var(--cloud-breathe-speed, 47.5s) ease-in-out infinite",
    );
    expect(rulesFor(selector, { screenOnly: true })).toEqual([]);
    expect(rulesFor(selector, { unlayered: true })).toEqual([]);

    const kf = keyframeStops("weather-cloud-shadow-drift");
    expect(kf.byPoint.get(0)!.get("transform")).toBe("translate3d(0, 0, 0)");
    // 与云同向往左：位移恰好一个瓦片宽。
    expect(kf.byPoint.get(100)!.get("transform")).toBe(
      "translate3d(calc(var(--belt-tile) * -1), 0, 0)",
    );
    for (const stop of kf.list) {
      for (const property of stop.declarations.keys()) {
        expect(["transform", "opacity"]).toContain(property);
      }
    }
    // 两条带负延迟错相。
    expect(
      mergedDeclarations(
        '.weather-cloud-shadow[data-animated="true"] .weather-cloud-shadow-far',
        { media: "prefers-reduced-motion: no-preference" },
      ).get("animation-delay"),
    ).toBe("-61s");
    expect(
      mergedDeclarations(
        '.weather-cloud-shadow[data-animated="true"] .weather-cloud-shadow-near',
        { media: "prefers-reduced-motion: no-preference" },
      ).get("animation-delay"),
    ).toBe("-19s");

    expect(
      mergedDeclarations(
        '.weather-cloud-shadow[data-paused="true"] .weather-cloud-shadow-belt',
        { screenOnly: true },
      ).get("animation-play-state"),
    ).toBe("paused !important");
    const modal =
      'body:has([data-slot="dialog-content"], [data-slot="drawer-content"], .yarl__portal)';
    expect(
      mergedDeclarations(
        `${modal} .weather-cloud-shadow .weather-cloud-shadow-belt`,
        { unlayered: true },
      ).get("animation-play-state"),
    ).toBe("paused !important");
    expect(
      mergedDeclarations(".weather-cloud-shadow", { media: "print" }).get(
        "display",
      ),
    ).toBe("none !important");
    expect(
      mergedDeclarations(".weather-cloud-shadow", {
        media: "(prefers-reduced-motion: reduce)",
      }).get("display"),
    ).toBe("none !important");

    // 命名空间：云影层不引用背板 / 内容 / 场景 / 卡片，也不与任何卡片雨选择器混写。
    for (const rule of parsedRules) {
      for (const selector of rule.selectors) {
        if (!selector.includes("weather-cloud-shadow")) continue;
        expect(selector).not.toContain(".weather-backdrop");
        expect(selector).not.toContain(".site-weather-content");
        expect(selector).not.toContain(".weather-scene");
        expect(selector).not.toContain(".weather-card");
        expect(selector).not.toContain(":hover");
        if (selector.includes(":has(")) {
          expect(selector.startsWith(`${modal} `)).toBe(true);
          expect(rule.declarations.get("animation-play-state")).toBe(
            "paused !important",
          );
        }
        for (const prop of rule.declarations.keys()) {
          expect(["filter", "backdrop-filter"]).not.toContain(prop);
          if (prop === "z-index") {
            expect(selector).toBe(".weather-cloud-shadow");
            expect(rule.declarations.get("z-index")).toBe("0");
          }
        }
      }
    }
  });

  it("对比度预算：浅色主题两带峰值相加 ≤ 0.16、深色 ≤ 0.2（力度 1/2/3 都成立），深色用蓝灰薄纱而非纯黑", () => {
    const alpha = (rgb: string) => Number(/\/\s*([\d.]+)\s*$/.exec(rgb)![1]!);
    const parse = (value: string) => {
      const m = /light-dark\(\s*rgb\(([^)]+)\),\s*rgb\(([^)]+)\)\s*\)/.exec(
        value,
      )!;
      expect(m, value).toBeTruthy();
      return { light: alpha(m[1]!), dark: alpha(m[2]!) };
    };
    const variants: [string, Parameters<typeof mergedDeclarations>[1]][] = [
      [".weather-cloud-shadow", { screenOnly: true }],
      ['.weather-cloud-shadow[data-weather-force="3"]', { screenOnly: true }],
    ];
    for (const [selector, context] of variants) {
      const layer = mergedDeclarations(selector, context);
      const far = parse(layer.get("--cloud-shadow-far")!);
      const near = parse(layer.get("--cloud-shadow-near")!);
      expect(far.light + near.light).toBeLessThanOrEqual(0.16 + 1e-9);
      expect(far.dark + near.dark).toBeLessThanOrEqual(0.2 + 1e-9);
      expect(far.light).toBeGreaterThan(0.05);
      expect(near.light).toBeGreaterThan(0.05);
    }
    // 浅色是压暗的冷蓝灰，深色是偏亮的蓝灰薄纱。
    const base = mergedDeclarations(".weather-cloud-shadow", {
      screenOnly: true,
    });
    expect(base.get("--cloud-shadow-far")).toContain("rgb(38 66 118");
    expect(base.get("--cloud-shadow-far")).toContain("rgb(70 92 140");
  });
});

describe("天气氛围与质感（调色、体积光、表面高光、滚动视差与 settle）", () => {
  it("调色层 .weather-grade：铺满 frame 的静态层，天光位置柔光晕 + 角落暗角；浅色暗角 ≤ 0.10 且阴天让位给云影，深色 ≤ 0.22；不引用内容层", () => {
    const grade = mergedDeclarations(".weather-grade");
    expect(grade.get("position")).toBe("absolute");
    expect(grade.get("inset")).toBe("0");
    expect(grade.get("pointer-events")).toBe("none");
    expect(grade.has("animation")).toBe(false);
    expect(grade.has("filter")).toBe(false);
    const image = grade.get("background")!;
    expect(image).toContain("ellipse 130% 105% at 50% 34%");
    expect(image).toContain("at var(--celestial-x) var(--celestial-y)");
    const alpha = (rgb: string) => Number(/\/\s*([\d.]+)\s*$/.exec(rgb)![1]!);
    const parse = (value: string) => {
      const m = /light-dark\(\s*rgb\(([^)]+)\),\s*rgb\(([^)]+)\)\s*\)/.exec(
        value,
      )!;
      expect(m, value).toBeTruthy();
      return { light: alpha(m[1]!), dark: alpha(m[2]!) };
    };
    const base = parse(grade.get("--grade-vignette")!);
    expect(base.light).toBeLessThanOrEqual(0.1);
    expect(base.light).toBeGreaterThan(0);
    expect(base.dark).toBeLessThanOrEqual(0.22);
    // 阴天：暗角 0.04 与云影 0.12 共享同一笔预算，相加不超过 0.16。
    const cloudy = mergedDeclarations(
      '.weather-scene-frame[data-scene-condition="cloudy"]',
    );
    const cloudyVignette = parse(cloudy.get("--grade-vignette")!).light;
    expect(cloudyVignette).toBe(0.04);
    const belts = mergedDeclarations(".weather-cloud-shadow", {
      screenOnly: true,
    });
    const beltFar = parse(belts.get("--cloud-shadow-far")!).light;
    const beltNear = parse(belts.get("--cloud-shadow-near")!).light;
    expect(cloudyVignette + beltFar + beltNear).toBeLessThanOrEqual(
      0.16 + 1e-9,
    );
    expect(parse(cloudy.get("--grade-vignette")!).dark).toBeLessThanOrEqual(
      0.22,
    );
    // 雨 / 雷暴的底色文字更接近 AA，浅色暗角收到 0.05；雾天 0.08。
    for (const condition of ["rain", "thunderstorm"]) {
      expect(
        parse(
          mergedDeclarations(
            `.weather-scene-frame[data-scene-condition="${condition}"]`,
          ).get("--grade-vignette")!,
        ).light,
      ).toBeLessThanOrEqual(0.05);
    }
    expect(
      parse(
        mergedDeclarations(
          '.weather-scene-frame[data-scene-condition="fog"]',
        ).get("--grade-vignette")!,
      ).light,
    ).toBeLessThanOrEqual(0.08);
    // 光晕按时段分色：晨暖、昏暖、夜冷；深色主题光晕很小。
    for (const [selector, warm] of [
      ['.weather-scene-frame[data-scene-phase="dawn"]', true],
      ['.weather-scene-frame[data-scene-phase="dusk"]', true],
      ['.weather-scene-frame[data-scene-day="night"]', false],
    ] as const) {
      const bloom = parse(mergedDeclarations(selector).get("--grade-bloom")!);
      expect(bloom.dark).toBeLessThanOrEqual(0.06);
      if (warm) expect(bloom.light).toBeGreaterThanOrEqual(0.24);
    }
    // 命名空间：调色层不引用内容层 / 卡片。
    for (const rule of parsedRules) {
      for (const selector of rule.selectors) {
        if (!selector.includes("weather-grade")) continue;
        expect(selector).not.toContain(".site-weather-content");
        expect(selector).not.toContain(".weather-card");
      }
    }
  });

  it("晴天体积光：两条光带共用一组关键帧、各自角度 / 偏移走变量，缓慢漂移；只在 no-preference + animated 下动，深色主题几乎不可见", () => {
    const shafts = mergedDeclarations(".weather-light-shafts");
    expect(shafts.get("position")).toBe("absolute");
    expect(shafts.get("inset")).toBe("0");
    expect(shafts.get("overflow")).toBe("hidden");
    expect(shafts.get("pointer-events")).toBe("none");
    for (const pseudo of ["::before", "::after"]) {
      const beam = mergedDeclarations(`.weather-light-shafts${pseudo}`);
      expect(beam.get("transform-origin")).toBe("50% 0");
      expect(beam.get("background-image")).toContain("var(--shaft-color)");
      expect(beam.get("background-image")).toContain("radial-gradient");
      // 不用 blur / mask：与云影同款的渐变软带，移动端也只是便宜的合成层。
      expect(beam.has("mask-image")).toBe(false);
      expect(beam.has("filter")).toBe(false);
      expect(beam.get("transform")).toContain(
        "rotate(var(--shaft-rotate, 22deg))",
      );
    }
    const after = mergedDeclarations(".weather-light-shafts::after");
    expect(after.get("--shaft-rotate")).toBe("30deg");
    expect(after.get("--shaft-offset")).toBe("9rem");
    // 深色主题光带极淡：不会把深色站点的文字对比度压下去。
    const colour = mergedDeclarations(".weather-light-shafts").get(
      "--shaft-color",
    )!;
    const dark = /light-dark\(\s*rgb\([^)]+\),\s*rgb\(([^)]+)\)\s*\)/.exec(
      colour,
    )![1]!;
    expect(Number(/\/\s*([\d.]+)\s*$/.exec(dark)![1]!)).toBeLessThanOrEqual(
      0.06,
    );

    const kf = keyframeStops("weather-shaft-drift");
    for (const stop of kf.list) {
      for (const property of stop.declarations.keys()) {
        expect(["transform", "opacity"]).toContain(property);
      }
    }
    expect(kf.byPoint.get(0)!.get("transform")).toContain(
      "rotate(var(--shaft-rotate, 22deg))",
    );
    expect(kf.byPoint.get(100)!.get("transform")).toContain(
      "calc(var(--shaft-rotate, 22deg) + 2.5deg)",
    );
    for (const [pseudo, period] of [
      ["::before", "34s"],
      ["::after", "47s"],
    ] as const) {
      const selector = `.weather-scene[data-animated="true"] .weather-light-shafts${pseudo}`;
      const value = mergedDeclarations(selector, {
        media: "prefers-reduced-motion: no-preference",
      }).get("animation")!;
      expect(value).toContain("weather-shaft-drift");
      expect(value).toContain(period);
      expect(rulesFor(selector, { unlayered: true })).toEqual([]);
    }
  });

  it("settle 与滚动微视差：1.8s ease-out 的 1.025→1 推近只在 animated + no-preference；视差在 @supports 内、滚动时间轴、位移 4dvh，两者都只用 transform", () => {
    const selector =
      '.weather-scene[data-animated="true"] .weather-scene-content';
    const value = mergedDeclarations(selector, {
      media: "prefers-reduced-motion: no-preference",
    }).get("animation")!;
    expect(value).toContain("weather-scene-settle");
    expect(value).toContain("1.8s");
    expect(value).toContain("both");
    const settle = keyframeStops("weather-scene-settle");
    expect(settle.byPoint.get(0)!.get("transform")).toBe("scale(1.025)");
    expect(settle.byPoint.get(100)!.get("transform")).toBe("scale(1)");
    for (const stop of settle.list) {
      expect([...stop.declarations.keys()]).toEqual(["transform"]);
    }
    // 静态 / 未激活场景不推近。
    expect(rulesFor(selector, { unlayered: true })).toEqual([]);

    const parallaxSelector =
      '.weather-scene[data-animated="true"] .weather-clouds';
    const parallaxRules = parsedRules.filter((r) =>
      r.selectors.includes(parallaxSelector),
    );
    expect(parallaxRules).toHaveLength(1);
    const rule = parallaxRules[0]!;
    expect(
      rule.media.some((m) => m.startsWith("@supports")),
      "滚动视差必须是 @supports 渐进增强",
    ).toBe(true);
    expect(
      rule.media.some((m) =>
        m.includes("prefers-reduced-motion: no-preference"),
      ),
    ).toBe(true);
    expect(rule.declarations.get("animation")).toBe(
      "weather-sky-parallax auto linear both",
    );
    expect(rule.declarations.get("animation-timeline")).toBe("scroll(root)");
    const parallax = keyframeStops("weather-sky-parallax");
    expect(parallax.byPoint.get(0)!.get("transform")).toBe(
      "translate3d(0, 0, 0)",
    );
    expect(parallax.byPoint.get(100)!.get("transform")).toBe(
      "translate3d(0, 4dvh, 0)",
    );
    for (const stop of parallax.list) {
      expect([...stop.declarations.keys()]).toEqual(["transform"]);
    }
  });

  it("玻璃定向高光：body 默认顶缘 1px light-dark 高光，晨昏暖、夜冷；卡片 / 页头 / 底栏都接上，小胶囊不接；全部静态", () => {
    const body = mergedDeclarations("body", { unlayered: true });
    const specular = body.get("--weather-specular")!;
    expect(specular).toContain("inset 0 1px 0");
    expect(specular).toContain("light-dark(");
    const dawn = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene-frame[data-scene-phase="dawn"])',
      { unlayered: true },
    );
    const dusk = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene-frame[data-scene-phase="dusk"])',
      { unlayered: true },
    );
    expect(dawn.get("--weather-specular")).toContain("rgb(255 226 186");
    expect(dusk.get("--weather-specular")).toContain("rgb(255 216 178");
    const night = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene[data-day="false"], .weather-backdrop .weather-scene[data-day="night"], .weather-backdrop .weather-scene-frame[data-scene-day="night"])',
      { unlayered: true },
    );
    expect(night.get("--weather-specular")).toContain("light-dark(");
    for (const selector of [
      '.site-weather-content :where([data-slot="card"])',
      ".weather-stage .weather-card",
      ".site-weather-content .mobile-core-nav",
      '.site-weather-content header[class~="bg-background/80"]',
    ]) {
      expect(
        mergedDeclarations(selector).get("box-shadow"),
        selector,
      ).toContain("var(--weather-specular)");
    }
    expect(mergedDeclarations(".stat-pill").get("box-shadow")).not.toContain(
      "specular",
    );
    // 高光只是静态变量：没有任何动画规则写 --weather-specular。
    for (const rule of parsedRules) {
      if (rule.declarations.has("animation")) {
        expect(rule.declarations.get("animation")).not.toContain("specular");
      }
    }
  });
});

describe("天光晕的慢呼吸", () => {
  it("只在 animated + no-preference 下以 26s 往返，opacity-only；静态 / reduce 下不呼吸", () => {
    const selector = '.weather-scene[data-animated="true"] .weather-grade';
    const value = mergedDeclarations(selector, {
      media: "prefers-reduced-motion: no-preference",
    }).get("animation")!;
    expect(value).toContain("weather-grade-breathe");
    expect(value).toContain("26s");
    expect(rulesFor(selector, { unlayered: true })).toEqual([]);
    const kf = keyframeStops("weather-grade-breathe");
    expect(kf.byPoint.get(0)!.get("opacity")).toBe("0.82");
    expect(kf.byPoint.get(100)!.get("opacity")).toBe("1");
    for (const stop of kf.list) {
      expect([...stop.declarations.keys()]).toEqual(["opacity"]);
    }
    // 呼吸下限也保持暗角不超过预算（下限只会更浅）。
    expect(Number(kf.byPoint.get(0)!.get("opacity"))).toBeLessThan(1);
  });
});

describe("材质与微交互（天气之外）", () => {
  it("卡片基础材质：顶缘高光 + 接触影 + 环境影三层，light-dark 分主题；不碰文字与不透明度", () => {
    const rules = parsedRules.filter(
      (r) =>
        r.selectors.includes('[data-slot="card"]') &&
        r.declarations.has("box-shadow"),
    );
    expect(rules).toHaveLength(1);
    const shadow = rules[0]!.declarations.get("box-shadow")!;
    expect(shadow.match(/light-dark\(/g)).toHaveLength(3);
    expect(shadow).toContain("inset 0 1px 0");
    expect(shadow).toContain("0 1px 2px");
    expect(shadow).toContain("0 12px 28px -16px");
    expect(rules[0]!.declarations.has("color")).toBe(false);
    expect(rules[0]!.declarations.has("opacity")).toBe(false);
    // 天气表面仍然可以覆盖它：基础规则在分层里。
    expect(rules[0]!.media.some((m) => m.includes("print"))).toBe(false);
  });

  it("记录卡片悬停：抬起 2px、封面 0.6s expo 放大 1.04，键盘聚焦同样生效；全部只在 no-preference", () => {
    for (const selector of [
      ".moment-tile",
      ".moment-tile:hover",
      ".moment-tile img",
      ".moment-tile:hover img",
      ".moment-tile:focus-visible img",
    ]) {
      const rules = parsedRules.filter((r) => r.selectors.includes(selector));
      expect(rules.length, selector).toBeGreaterThan(0);
      for (const rule of rules) {
        expect(
          rule.media.some((m) =>
            m.includes("prefers-reduced-motion: no-preference"),
          ),
          selector,
        ).toBe(true);
      }
    }
    const lift = mergedDeclarations(".moment-tile:hover", {
      media: "prefers-reduced-motion: no-preference",
    });
    expect(lift.get("transform")).toBe("translateY(-2px)");
    const zoom = mergedDeclarations(".moment-tile:hover img", {
      media: "prefers-reduced-motion: no-preference",
    });
    expect(zoom.get("transform")).toBe("scale(1.04)");
    const image = mergedDeclarations(".moment-tile img", {
      media: "prefers-reduced-motion: no-preference",
    });
    expect(image.get("transition")).toBe(
      "transform 0.6s cubic-bezier(0.16, 1, 0.3, 1)",
    );
    const tile = mergedDeclarations(".moment-tile", {
      media: "prefers-reduced-motion: no-preference",
    });
    expect(tile.get("transition")).toContain("transform 0.3s");
    expect(tile.get("transition")).toContain("box-shadow 0.3s");
    // reduce 下没有任何静态的位移 / 缩放规则。
    for (const rule of parsedRules) {
      if (!rule.selectors.some((s) => s.includes("moment-tile"))) continue;
      if (rule.media.some((m) => m.includes("no-preference"))) continue;
      expect(rule.declarations.has("transform")).toBe(false);
    }
  });
});

describe("首页天气卡宽屏停靠", () => {
  it("只在 ≥80rem 时绝对定位到 hero 右上角，右缘对齐内容列、宽度固定；窄屏保持文档流，不使用 fixed", () => {
    const selector = ".home-weather-slot";
    const rules = parsedRules.filter((r) => r.selectors.includes(selector));
    expect(rules).toHaveLength(1);
    const rule = rules[0]!;
    expect(rule.media.some((m) => m.includes("min-width: 80rem"))).toBe(true);
    expect(rule.declarations.get("position")).toBe("absolute");
    expect(rule.declarations.get("position")).not.toBe("fixed");
    expect(rule.declarations.get("top")).toBe("clamp(0.5rem, 2vh, 1.25rem)");
    // max-w-7xl 是 80rem、容器左右内边距 1.5rem：卡片右缘 = 内容列右内缘，各个宽度下都和顶栏对齐。
    expect(rule.declarations.get("right")).toBe(
      "calc((100% - 80rem) / 2 + 1.5rem)",
    );
    // 宽度不随视口变：署名在 1280 宽不再换行，卡高在各个停靠宽度下一致；百分比按 hero 宽度算，不用含滚动条的 vw。
    expect(rule.declarations.get("width")).toBe("20.5rem");
    expect(rule.declarations.get("right")).not.toContain("vw");
    expect(rule.declarations.get("width")).not.toContain("vw");
    // 窄屏没有任何定位：保持 hero 内居中排列。
    expect(rulesFor(selector, { unlayered: true })).toEqual([]);
    expect(rulesFor(selector, { screenOnly: true })).toEqual([]);
    const stage = mergedDeclarations(`${selector} .weather-stage`, {
      media: "min-width: 80rem",
    });
    expect(stage.get("width")).toBe("100%");
    expect(stage.get("margin-top")).toBe("0");
    // 停靠只动布局：不改天气卡的配色 / 不透明度。
    expect(rule.declarations.has("opacity")).toBe(false);
    expect(rule.declarations.has("background")).toBe(false);
  });

  it("页脚不强制不换行：署名变长（「较早更新」）时宁可多一行，也不让它挤出卡外", () => {
    // 停靠规则里没有碰页脚；页脚自己的 flex-wrap 保持 wrap。
    expect(
      parsedRules.some(
        (r) =>
          r.selectors.some((s) => s.includes("home-weather-slot")) &&
          r.selectors.some((s) => s.includes("weather-card-footer")),
      ),
    ).toBe(false);
    const footer = mergedDeclarations(".weather-card-footer");
    expect(footer.get("flex-wrap")).toBe("wrap");
  });

  it("Open-Meteo 署名：借上下空白把命中区凑到 44px，深色站点里亮一级", () => {
    const source = mergedDeclarations(".weather-source");
    expect(source.get("position")).toBe("relative");
    // 浅色沿用 --pink-dark；深色混 18% 白、下划线从 35% 提到 55%（解析器会吃掉一部分空格，按记号比对）。
    expect(source.get("color")).toMatch(
      /^light-dark\(\s*var\(--pink-dark\),\s*color-mix\(\s*in\s*srgb,\s*var\(--pink-dark\)\s*82%,\s*white\)\s*\)$/,
    );
    expect(source.get("text-decoration-color")).toMatch(
      /^light-dark\(\s*color-mix\(\s*in\s*srgb,\s*var\(--pink\)\s*35%,\s*transparent\),\s*color-mix\(\s*in\s*srgb,\s*var\(--pink-dark\)\s*55%,\s*transparent\)\s*\)$/,
    );
    // 页脚一行 1.08rem（0.72rem × 1.5），上下各借 1.1rem / 0.6rem → 2.78rem ≈ 44.5px；左右只各借 0.5rem，不碰到左边的「更新于」。
    const before = mergedDeclarations(".weather-source::before");
    expect(before.get("content")).toBe('""');
    expect(before.get("position")).toBe("absolute");
    expect(before.get("inset")).toBe("-1.1rem -0.5rem -0.6rem");
    // 借来的区域透明，不改文字和下划线的样子。
    expect(before.has("background")).toBe(false);
  });

  it("停靠以后首页宽屏的天体挪到 hero 左侧留白（右上角会被卡片整个盖住）：只改 x、断点与停靠一致、不碰晨昏、不在 @layer 里", () => {
    const selector =
      'body:has(.home-weather-slot) .weather-backdrop .weather-scene-frame:not([data-scene-phase="dawn"]):not([data-scene-phase="dusk"])';
    const rules = parsedRules.filter((rule) =>
      rule.selectors.includes(selector),
    );
    expect(rules).toHaveLength(1);
    const rule = rules[0]!;
    expect(rule.media).toContain("@media screen and (min-width: 80rem)");
    // 不在 @layer 里：组件层里白天 78% / 夜晚 76% 各自设置的 --celestial-x 都要被压过。
    expect(rule.media.some((m) => m.startsWith("@layer"))).toBe(false);
    const x = Number(
      /([\d.]+)%/.exec(rule.declarations.get("--celestial-x")!)![1],
    );
    // 1280 宽时卡片左缘约在 75%：日轮（≈8% 宽）连同光晕都要整个露在卡片左侧。
    expect(x).toBeLessThanOrEqual(30);
    // 只改 x：高度仍是白天 24% / 夜晚 26%（月亮略低一点）。
    expect(rule.declarations.has("--celestial-y")).toBe(false);
    // 晨昏的低太阳（左 16% / 右 84%，y≈52%）本来就露在卡片外，不能被挪走。
    expect(selector).toContain(':not([data-scene-phase="dawn"])');
    expect(selector).toContain(':not([data-scene-phase="dusk"])');
    // 非首页（没有 .home-weather-slot）的天体位置不变。
    expect(
      mergedDeclarations(".weather-scene-frame").get("--celestial-x"),
    ).toBe("78%");
    expect(
      mergedDeclarations('.weather-scene-frame[data-scene-day="night"]').get(
        "--celestial-x",
      ),
    ).toBe("76%");
  });
});

describe("阴天的层状云带与质感", () => {
  it("两条云带各自由瓦片横向平铺、向左平移恰好一个瓦片宽，周期按风档缩放；不用 blur / mask，动画只在 no-preference + animated", () => {
    const stratus = mergedDeclarations(".weather-stratus");
    expect(stratus.get("position")).toBe("absolute");
    expect(stratus.get("inset")).toBe("0");
    expect(stratus.get("overflow")).toBe("hidden");
    expect(stratus.get("pointer-events")).toBe("none");
    for (const [pseudo, tile, base] of [
      ["::before", "64rem", "150s"],
      ["::after", "128rem", "253s"],
    ] as const) {
      const band = mergedDeclarations(`.weather-stratus${pseudo}`);
      expect(band.get("--stratus-tile")).toBe(tile);
      expect(band.get("--stratus-speed")).toBe(
        `calc(${base} * 1rem / var(--cloud-drift, 2rem))`,
      );
      expect(band.get("left")).toBe("calc(-1 * var(--stratus-tile))");
      expect(band.get("width")).toBe("calc(100% + 2 * var(--stratus-tile))");
      expect(band.get("background-repeat")).toBe("repeat-x");
      expect(band.get("background-size")).toBe("var(--stratus-tile) 100%");
      expect(band.has("filter")).toBe(false);
      expect(band.has("mask-image")).toBe(false);
      // 云带同时有暗的云体与亮的银边（::after 的云团簇纹理挂在容器的 --deck-puffs / --deck-shades 上，与鼓胀层共用）。
      const own = band.get("background-image")!;
      const image = own
        .replace("var(--deck-puffs)", stratus.get("--deck-puffs")!)
        .replace("var(--deck-shades)", stratus.get("--deck-shades")!);
      expect(image).toContain("var(--stratus-base)");
      expect(image).toContain("var(--stratus-hi)");
      const selector = `.weather-scene[data-animated="true"] .weather-stratus${pseudo}`;
      const value = mergedDeclarations(selector, {
        media: "prefers-reduced-motion: no-preference",
      }).get("animation")!;
      expect(value).toContain("weather-stratus-drift var(--stratus-speed)");
      expect(value).toContain("linear");
      expect(rulesFor(selector, { unlayered: true })).toEqual([]);
    }
    const kf = keyframeStops("weather-stratus-drift");
    expect(kf.byPoint.get(0)!.get("transform")).toBe("translate3d(0, 0, 0)");
    expect(kf.byPoint.get(100)!.get("transform")).toBe(
      "translate3d(calc(var(--stratus-tile) * -1), 0, 0)",
    );
    for (const stop of kf.list) {
      expect([...stop.declarations.keys()]).toEqual(["transform"]);
    }
    // 云带色调只挂在阴天帧上，其它天气不受影响。
    const cloudy = mergedDeclarations(
      '.weather-scene-frame[data-scene-condition="cloudy"]',
    );
    expect(cloudy.get("--stratus-base")).toContain("light-dark(");
    expect(cloudy.get("--stratus-hi")).toContain("light-dark(");
    // 颗粒只在阴天、在内容之下，且不改变文字颜色。
    const grain = mergedDeclarations(
      '.weather-scene-frame[data-scene-condition="cloudy"] .weather-grade::after',
    );
    expect(grain.get("mix-blend-mode")).toBe("soft-light");
    expect(Number(grain.get("opacity"))).toBeLessThanOrEqual(0.07);
    expect(grain.get("pointer-events")).toBe("none");
  });
});

describe("阴天的云光同步与云隙透光", () => {
  it("云影浓度随层云周期起伏、峰值不超过预算；天光与云影错相；都只用 transform/opacity 且在 no-preference 内", () => {
    const belt = mergedDeclarations(
      '.weather-cloud-shadow[data-animated="true"] .weather-cloud-shadow-belt',
      { media: "prefers-reduced-motion: no-preference" },
    );
    const animation = belt.get("animation")!;
    expect(animation).toContain("weather-cloud-shadow-drift var(--belt-speed)");
    expect(animation).toContain("weather-cloudy-shadow-breathe");
    const breathe = keyframeStops("weather-cloudy-shadow-breathe");
    expect(breathe.byPoint.get(0)!.get("opacity")).toBe("0.55");
    expect(breathe.byPoint.get(50)!.get("opacity")).toBe("1");
    for (const stop of breathe.list) {
      expect([...stop.declarations.keys()]).toEqual(["opacity"]);
    }
    const light = keyframeStops("weather-cloudy-light");
    expect(light.byPoint.get(0)!.get("opacity")).toBe("0.78");
    expect(light.byPoint.get(45)!.get("opacity")).toBe("1");
    for (const stop of light.list) {
      expect([...stop.declarations.keys()]).toEqual(["opacity"]);
    }
    const cloudyGrade = mergedDeclarations(
      '.weather-scene.weather-scene-cloudy[data-animated="true"] .weather-grade',
      { media: "prefers-reduced-motion: no-preference" },
    );
    expect(cloudyGrade.get("animation")).toContain("weather-cloudy-light");
    // 呼吸只调透明度：最亮不超过 1，暗角预算不变。
    for (const kf of [breathe, light]) {
      for (const stop of kf.list) {
        expect(Number(stop.declarations.get("opacity"))).toBeLessThanOrEqual(1);
      }
    }
    // 周期随档缩放：云影的呼吸基准来自 --cloud-drift。
    expect(
      mergedDeclarations(".weather-cloud-shadow", { screenOnly: true }).get(
        "--cloud-breathe-speed",
      ),
    ).toBe("calc(47.5s * 1rem / var(--cloud-drift, 2rem))");
  });

  it("云隙透光：长周期大部分时间为 0，峰值只提亮背板；深色主题极淡；不用 blur / mask；近带云影压扁成层云形状", () => {
    const kf = keyframeStops("weather-cloud-break");
    expect(kf.byPoint.get(0)!.get("opacity")).toBe("0");
    expect(kf.byPoint.get(30)!.get("opacity")).toBe("0");
    expect(kf.byPoint.get(64)!.get("opacity")).toBe("0");
    expect(Number(kf.byPoint.get(52)!.get("opacity"))).toBeGreaterThan(0.8);
    for (const stop of kf.list) {
      for (const prop of stop.declarations.keys()) {
        expect(["transform", "opacity"]).toContain(prop);
      }
    }
    const beam = mergedDeclarations(".weather-cloud-break::before");
    expect(beam.has("filter")).toBe(false);
    expect(beam.has("mask-image")).toBe(false);
    expect(beam.get("background-image")).toContain("radial-gradient");
    expect(beam.get("background-image")).toContain("rgb(190 210 250 / 0.05)");
    const selector =
      '.weather-scene[data-animated="true"] .weather-cloud-break::before';
    const value = mergedDeclarations(selector, {
      media: "prefers-reduced-motion: no-preference",
    }).get("animation")!;
    expect(value).toContain("56s");
    expect(rulesFor(selector, { unlayered: true })).toEqual([]);
    // 近带云影：更扁更长，像层云投下的影子。
    const near = mergedDeclarations(".weather-cloud-shadow-near", {
      screenOnly: true,
    });
    expect(near.get("background-image")).toContain("ellipse 26rem 7rem");
    // 阴天表面的银色高光挂在阴天 body 规则上，且是静态 inset 1px。
    const body = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene[data-weather-scene="cloudy"]:not([data-day="false"]))',
      { unlayered: true },
    );
    expect(body.get("--weather-specular")).toContain("inset 0 1px 0");
    expect(body.get("--weather-specular")).toContain("rgb(240 246 252");
  });
});

describe("阴天云幕拟真（第 14 轮）", () => {
  type Ellipse = { rx: number; ry: number; cx: number; cy: number; dy: number };
  /** 解析 ellipse RXrem RYrem at CX% CY% / at CX% calc(CY% ± Nrem)。 */
  const ellipses = (image: string): Ellipse[] =>
    [
      ...image.matchAll(
        /ellipse ([\d.]+)(rem|%) ([\d.]+)(?:rem|%) at ([\d.-]+)% (?:calc\()?([\d.]+)%(?: ([+-]) ([\d.]+)rem\))?\)?/g,
      ),
    ].map(([, rx, , ry, cx, cy, sign, dy]) => ({
      rx: Number(rx),
      ry: Number(ry),
      cx: Number(cx),
      cy: Number(cy),
      dy: (sign === "-" ? -1 : 1) * Number(dy ?? 0),
    }));
  const cloudyRule = (head: string) => {
    const rule = parsedRules.find((r) =>
      r.selectors.some(
        (s) =>
          s.startsWith(head) && s.includes('[data-scene-condition="cloudy"]'),
      ),
    );
    expect(rule, `找不到以「${head}」开头的阴天规则`).toBeDefined();
    return rule!;
  };
  const bodyRule = () =>
    cloudyRule(
      ':is(.weather-scene-frame[data-scene-condition="cloudy"] .weather-cloud,',
    );
  const channel = (hex: string, offset: number) =>
    Number.parseInt(hex.slice(offset, offset + 2), 16);
  /** #rrggbb 或 rgb(r g b) 的相对亮度。 */
  const relativeLuminance = (color: string) => {
    const [r, g, b] = color.startsWith("#")
      ? [channel(color, 1), channel(color, 3), channel(color, 5)]
      : color.match(/\d+/g)!.slice(0, 3).map(Number);
    const linear = (v: number) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
  };

  it("云堤本体：各瓣同色不透明（交叠零接缝），每瓣渐隐终点都收在盒子内（不会被盒子边切成硬直角）；柔边不靠 blur / mask", () => {
    const body = bodyRule();
    expect(body.declarations.get("border-radius")).toBe("0");
    const image = body.declarations.get("background")!;
    const lobes = ellipses(image);
    expect(lobes.length).toBeGreaterThanOrEqual(6);
    // 每瓣都是「实心到 60% 半径 → 98% 处完全透明」，实心段颜色完全一致，交叠处看不出接缝。
    expect(image.match(/var\(--cloud-body\) 0 60%,/g)).toHaveLength(
      lobes.length,
    );
    expect(image).not.toMatch(/transparent [0-8]\d(\.\d+)?%/);
    // 渐隐终点（98% 半径）必须留在盒子内：否则被盒子边切断，整朵云会露出一个硬直角矩形。
    for (const lobe of lobes) {
      expect(lobe.cx - lobe.rx * 0.98).toBeGreaterThanOrEqual(1);
      expect(lobe.cx + lobe.rx * 0.98).toBeLessThanOrEqual(99);
      expect(lobe.cy - lobe.ry * 0.98).toBeGreaterThanOrEqual(1);
      expect(lobe.cy + lobe.ry * 0.98).toBeLessThanOrEqual(99);
    }
    expect(body.declarations.has("filter")).toBe(false);
    expect(body.declarations.has("mask-image")).toBe(false);
    // 分层里给阴天云加 blur 是无效的：全站背板（未分层）会把云的 filter 清零，所以柔边只能来自渐变。
    for (const lane of ["far", "mid", "near"]) {
      expect(
        mergedDeclarations(`.weather-backdrop .weather-cloud-${lane}`, {
          unlayered: true,
        }).get("filter"),
      ).toBe("none");
    }
    const blurred = parsedRules.filter(
      (rule) =>
        !inContext(rule, { unlayered: true }) &&
        rule.declarations.has("filter") &&
        rule.declarations.get("filter") !== "none" &&
        rule.selectors.some(
          (s) =>
            s.includes('[data-scene-condition="cloudy"]') &&
            /\.weather-cloud(?:-(?:far|mid|near))?(?:::[a-z]+)?$/.test(s),
        ),
    );
    expect(blurred).toEqual([]);
    // 同一套云堤也用在静态剪影上（无 JS / reduce），并按远 / 中 / 近错开。
    expect(
      body.selectors.some((s) =>
        s.includes(".weather-static-cloudy .weather-static-cloud"),
      ),
    ).toBe(true);
    for (const lane of ["far", "mid", "near"]) {
      expect(
        mergedDeclarations(
          `.weather-static-cloudy .weather-static-cloud-${lane}`,
        ).get("top"),
      ).toBeTruthy();
    }
  });

  it("受光云顶与云底阴影画在本体同一个盒子里（inset 0），阴影椭圆不出本体的实心区——没有探出轮廓的白团和暗碟", () => {
    const lit = cloudyRule(
      '.weather-scene-frame[data-scene-condition="cloudy"] .weather-cloud::before',
    );
    const shade = cloudyRule(
      '.weather-scene-frame[data-scene-condition="cloudy"] .weather-cloud::after',
    );
    for (const [rule, colour] of [
      [lit, "var(--cloud-hi)"],
      [shade, "var(--cloud-shade)"],
    ] as const) {
      expect(rule.declarations.get("inset")).toBe("0");
      expect(rule.declarations.get("background")).toContain(colour);
      expect(rule.declarations.has("filter")).toBe(false);
      expect(rule.declarations.has("mask-image")).toBe(false);
    }
    // 云底阴影：沿椭圆边界采样 24 点，每一点都要落在某一瓣本体 76% 半径之内（本体至少 72% 不透明），
    // 否则阴影会晕到云外，读成一圈垫在云下的暗碟。
    const lobes = ellipses(bodyRule().declarations.get("background")!);
    const nearestLobe = (x: number, y: number) =>
      Math.min(
        ...lobes.map((lobe) =>
          Math.hypot((x - lobe.cx) / lobe.rx, (y - lobe.cy) / lobe.ry),
        ),
      );
    for (const blob of ellipses(shade.declarations.get("background")!)) {
      for (let step = 0; step < 24; step += 1) {
        const angle = (step / 24) * Math.PI * 2;
        expect(
          nearestLobe(
            blob.cx + blob.rx * Math.cos(angle),
            blob.cy + blob.ry * Math.sin(angle),
          ),
        ).toBeLessThanOrEqual(0.76);
      }
    }
    // 动态时阴影还会缓慢挪位（第 16 轮）：按关键帧里的最大位移推到两个极限，
    // 仍有浓度的部分（≤ 50% 半径）留在 76% 实心区内，已渐隐透明的外缘也不出 88%（本体还剩 30% 不透明）。
    const drift = keyframeStops("weather-cloud-shade-drift");
    expect([...drift.byPoint.get(100)!.keys()]).toEqual(["transform"]);
    const [, dx, dy] = /translate3d\(([\d.]+)%, ([\d.]+)%, 0\)/.exec(
      drift.byPoint.get(100)!.get("transform")!,
    )!;
    expect(Number(dx)).toBeLessThanOrEqual(2);
    expect(Number(dy)).toBeLessThanOrEqual(0.6);
    for (const blob of ellipses(shade.declarations.get("background")!)) {
      for (const [sign, radius, limit] of [
        [1, 0.5, 0.76],
        [-1, 0.5, 0.76],
        [1, 1, 0.88],
        [-1, 1, 0.88],
      ] as const) {
        for (let step = 0; step < 24; step += 1) {
          const angle = (step / 24) * Math.PI * 2;
          expect(
            nearestLobe(
              blob.cx + sign * Number(dx) + blob.rx * radius * Math.cos(angle),
              blob.cy + sign * Number(dy) + blob.ry * radius * Math.sin(angle),
            ),
          ).toBeLessThanOrEqual(limit);
        }
      }
    }
    // 云顶大尺度起伏不再是「顶部压暗」的线性渐变（那和阴天天顶最亮的分布相反），也不用 blur。
    const ceiling = mergedDeclarations(
      '.weather-scene-frame[data-scene-condition="cloudy"] .weather-clouds::before',
    );
    expect(ceiling.get("filter")).toBe("none");
    expect(ceiling.get("background")).toContain("radial-gradient");
    expect(ceiling.get("background")).not.toContain("180deg");
    expect(
      Number(
        mergedDeclarations(
          '.weather-scene-frame[data-scene-condition="cloudy"]',
        ).get("--cloud-cover"),
      ),
    ).toBeGreaterThan(0);
    const grain = mergedDeclarations(
      '.weather-scene-frame[data-scene-condition="cloudy"] .weather-grade::after',
    );
    expect(Number(grain.get("opacity"))).toBeLessThanOrEqual(0.07);
  });

  it("云幕瓦片无缝：云团簇的可见半径都收在 128rem 瓦片内（比常见视口宽，一屏看不到重复）；帷幕带跨界的大团成对出现在 x% 与 x±100%", () => {
    // ::after 与鼓胀层的纹理都来自容器的 --deck-puffs / --deck-shades，解析时顺着引用取回来。
    const bandImage = (selector: string) => {
      const stratus = mergedDeclarations(".weather-stratus");
      return mergedDeclarations(selector)
        .get("background-image")!
        .replace("var(--deck-puffs)", stratus.get("--deck-puffs")!)
        .replace("var(--deck-shades)", stratus.get("--deck-shades")!);
    };
    for (const [selector, tileRem] of [
      [".weather-stratus::before", 64],
      [".weather-stratus::after", 128],
      [".weather-stratus-swell::before", 128],
    ] as const) {
      const band = mergedDeclarations(selector);
      const tile = tileRem * 16;
      const blobs = ellipses(bandImage(selector));
      expect(blobs.length).toBeGreaterThan(3);
      const overlaps = (blob: Ellipse, other: Ellipse) =>
        Math.abs(blob.cy - other.cy) < 0.01 &&
        Math.abs(blob.dy - other.dy) < 0.01 &&
        Math.abs(blob.rx - other.rx) < 0.01 &&
        Math.abs(blob.ry - other.ry) < 0.01 &&
        Math.abs(blob.cx - other.cx) < 0.01;
      for (const blob of blobs) {
        const centre = (blob.cx / 100) * tile;
        const crossesLeft = centre - blob.rx * 16 < -0.5;
        const crossesRight = centre + blob.rx * 16 > tile + 0.5;
        if (crossesLeft || crossesRight) {
          // 跨界的团必须在另一侧有一个同样的伙伴，repeat-x 裁掉的部分由伙伴补回。
          const shift = crossesLeft ? 100 : -100;
          expect(
            blobs.some((other) =>
              overlaps(other, { ...blob, cx: blob.cx + shift }),
            ),
          ).toBe(true);
        }
        if (selector !== ".weather-stratus::before") {
          // 云团簇带：全部收在瓦片内，不靠伙伴拼接。
          expect(centre - blob.rx * 16).toBeGreaterThanOrEqual(0);
          expect(centre + blob.rx * 16).toBeLessThanOrEqual(tile);
        }
      }
      expect(band.get("background-repeat")).toBe("repeat-x");
    }
  });

  it("云团簇是四色调子塑出的体积：云谷暗影 + 偏蓝灰的云底 + 多瓣云体 + 受光云顶，云顶比云体小、圆心更高，云底 / 云谷比云体宽、圆心更低；越往下（越远）的簇越淡", () => {
    const stratus = mergedDeclarations(".weather-stratus");
    const image = `${stratus.get("--deck-puffs")}, ${stratus.get("--deck-shades")}`;
    const tonesInOrder = ["base", "under", "body", "hi"] as const;
    for (const name of tonesInOrder) {
      expect(image).toContain(`var(--stratus-${name})`);
    }
    const toneOf = (layer: string) =>
      tonesInOrder.find((name) => layer.includes(`var(--stratus-${name})`));
    const puffLayers = stratus
      .get("--deck-puffs")!
      .split("radial-gradient(")
      .slice(1);
    const shadeLayers = stratus
      .get("--deck-shades")!
      .split("radial-gradient(")
      .slice(1);
    // 云团 6 层一簇：云顶 ×2、云体 ×4；暗影 2 层一簇：云底 ×1、云谷 ×1；都按簇连续排列。
    expect(puffLayers.length % 6).toBe(0);
    expect(shadeLayers.length % 2).toBe(0);
    expect(puffLayers.length / 6).toBe(shadeLayers.length / 2);
    const clusters = [];
    for (let index = 0; index < puffLayers.length; index += 6) {
      const shadeIndex = (index / 6) * 2;
      expect(puffLayers.slice(index, index + 6).map(toneOf)).toEqual([
        "hi",
        "hi",
        "body",
        "body",
        "body",
        "body",
      ]);
      expect(shadeLayers.slice(shadeIndex, shadeIndex + 2).map(toneOf)).toEqual(
        ["under", "base"],
      );
      const layers = [
        ...puffLayers.slice(index, index + 6),
        ...shadeLayers.slice(shadeIndex, shadeIndex + 2),
      ];
      clusters.push(layers);
      const cluster = ellipses(
        layers.map((layer) => `radial-gradient(${layer}`).join(","),
      );
      const [crownA, crownB, , , central, , under, shadow] = cluster;
      // 受光云顶比中瓣小、位置更高；云底比中瓣宽、位置更低；云谷暗影比云底还宽、还低——由亮到暗一层比一层宽。
      expect(crownA!.rx).toBeLessThan(central!.rx);
      expect(crownB!.rx).toBeLessThan(central!.rx);
      expect(crownA!.cy + crownA!.dy).toBeLessThan(central!.cy + central!.dy);
      expect(under!.rx).toBeGreaterThan(central!.rx);
      expect(under!.cy + under!.dy).toBeGreaterThan(central!.cy + central!.dy);
      expect(shadow!.rx).toBeGreaterThan(under!.rx);
      expect(shadow!.cy + shadow!.dy).toBeGreaterThan(under!.cy + under!.dy);
    }
    // 第一簇（最靠近头顶）用足四色，最后一簇（地平线附近）云体压到 35%，暗部（云底 / 云谷两层叠放）淡得更快：
    // 远处小簇的暗部不能比云体还重，否则读成几粒深色小斑点。
    expect(clusters[0]![0]).toContain("var(--stratus-hi) 0%");
    expect(clusters.at(-1)!.at(-1)).toContain(
      "var(--stratus-base) 15%, transparent) 0%",
    );
    const strength = (layer: string, name: string) =>
      Number(
        new RegExp(
          `var\\(--stratus-${name}\\) ([\\d.]+)%?, transparent\\) 0(?: 32)?%`,
        ).exec(layer)?.[1] ?? 100,
      );
    const cloudy = mergedDeclarations(
      '.weather-scene-frame[data-scene-condition="cloudy"]',
    );
    const alpha = (name: string) =>
      Number(/\/ ([\d.]+)\)/.exec(cloudy.get(`--stratus-${name}`)!)![1]);
    for (const layers of clusters) {
      const [, , , , central, , under, shadow] = layers;
      const body = (strength(central!, "body") / 100) * alpha("body");
      // 云底与云谷两层叠放：按「两层透明度叠加」算出暗部合成的有效不透明度，再和云体比。
      const underAlpha = (strength(under!, "under") / 100) * alpha("under");
      const baseAlpha = (strength(shadow!, "base") / 100) * alpha("base");
      const dark = 1 - (1 - underAlpha) * (1 - baseAlpha);
      if (strength(central!, "body") >= 100) continue;
      // 中景：暗部与云体大致相当（暗部可略重，读出云底）；最远一排：暗部必须比云体轻。
      expect(dark).toBeLessThanOrEqual(body * 1.3);
      if (strength(central!, "body") <= 40) expect(dark).toBeLessThan(body);
    }
    // 四档由亮到暗：受光云顶 > 云体 > 云底 > 云谷（浅色与深色各取第一档 / 第二档）。
    const lightness = (name: string, dark = false) => {
      const parts = cloudy.get(`--stratus-${name}`)!.split("rgb(").slice(1);
      const [r, g, b] = (dark ? parts.at(-1)! : parts[0]!)
        .match(/\d+/g)!
        .map(Number);
      return relativeLuminance(`rgb(${r} ${g} ${b})`);
    };
    for (const dark of [false, true]) {
      expect(lightness("hi", dark)).toBeGreaterThan(lightness("body", dark));
      expect(lightness("body", dark)).toBeGreaterThan(lightness("under", dark));
      expect(lightness("under", dark)).toBeGreaterThan(lightness("base", dark));
    }
    expect(
      Number(/\/ ([\d.]+)\)/.exec(cloudy.get("--stratus-hi")!)![1]),
    ).toBeGreaterThan(
      Number(/\/ ([\d.]+)\)/.exec(cloudy.get("--stratus-body")!)![1]),
    );
  });

  it("鼓胀层（参照 Apple Weather 的活云）：与主带共用纹理、同样瓦片无缝、速度更慢（视差）、浓度缓慢起伏；只在 no-preference + animated 挂动画，关键帧只动 opacity", () => {
    const stratus = mergedDeclarations(".weather-stratus");
    const band = mergedDeclarations(".weather-stratus::after");
    const swell = mergedDeclarations(".weather-stratus-swell");
    const texture = mergedDeclarations(".weather-stratus-swell::before");
    // 主带：云团 + 暗影（云团画在上面）；鼓胀层：只带云团，不带暗影——它只露出鼓出来的部分，
    // 两层暗影错位叠在一起会读成几粒深色小斑点。
    expect(band.get("background-image")).toBe(
      "var(--deck-puffs), var(--deck-shades)",
    );
    expect(swell.has("background-image")).toBe(false);
    expect(texture.get("content")).toBe(`""`);
    expect(texture.get("inset")).toBe("0");
    expect(texture.get("background-image")).toBe("var(--deck-puffs)");
    expect(stratus.get("--deck-puffs")).not.toContain("--stratus-under");
    expect(stratus.get("--deck-puffs")).not.toContain("--stratus-base");
    for (const [rule, tiled] of [
      [band, true],
      [swell, false],
      [texture, true],
    ] as const) {
      if (tiled) {
        expect(rule.get("background-size")).toBe("var(--stratus-tile) 100%");
        expect(rule.get("background-repeat")).toBe("repeat-x");
      }
      expect(rule.has("filter")).toBe(false);
      expect(rule.has("mask-image")).toBe(false);
    }
    for (const rule of [band, swell]) {
      expect(rule.get("--stratus-tile")).toBe("128rem");
      expect(rule.get("left")).toBe("calc(-1 * var(--stratus-tile))");
      expect(rule.get("width")).toBe("calc(100% + 2 * var(--stratus-tile))");
    }
    // 深色站点的浅色小字余量很小：鼓胀层只会提亮背板，整层系数压到 0.42（浅色 1）。
    expect(swell.get("opacity")).toBe("light-dark(1, 0.42)");
    expect(
      stratus.get("--deck-puffs")!.split("radial-gradient(").length -
        1 +
        stratus.get("--deck-shades")!.split("radial-gradient(").length -
        1,
    ).toBe(120);
    expect(swell.get("position")).toBe("absolute");
    expect(swell.get("pointer-events")).toBe("none");
    const baseSeconds = (rule: Map<string, string>) =>
      Number(/calc\(([\d.]+)s/.exec(rule.get("--stratus-speed")!)![1]);
    expect(baseSeconds(band)).toBe(253);
    // 更高更远的云幕走得慢：两层速度不同才会相互穿插（云团轮廓随时间变化），而不是一张贴图叠两遍；
    // 但也不能快到读成两层各自在飘。
    expect(baseSeconds(swell)).toBeGreaterThan(baseSeconds(band) * 1.3);
    expect(baseSeconds(swell)).toBeLessThan(baseSeconds(band) * 2);
    const animated = (selector: string) =>
      mergedDeclarations(selector, {
        media: "prefers-reduced-motion: no-preference",
      }).get("animation")!;
    const selector =
      '.weather-scene[data-animated="true"] .weather-stratus-swell';
    const drift = animated(selector);
    expect(drift).toContain("weather-stratus-drift var(--stratus-speed)");
    expect(drift).toContain("linear");
    expect(drift).toContain("infinite");
    expect(drift).not.toContain("swell-breathe");
    const breatheAnimation = animated(`${selector}::before`);
    expect(breatheAnimation).toContain("weather-stratus-swell-breathe");
    expect(breatheAnimation).toContain("alternate");
    expect(rulesFor(selector, { unlayered: true })).toEqual([]);
    expect(rulesFor(`${selector}::before`, { unlayered: true })).toEqual([]);
    const breathe = keyframeStops("weather-stratus-swell-breathe");
    for (const stop of breathe.list) {
      expect([...stop.declarations.keys()]).toEqual(["opacity"]);
    }
    const low = Number(breathe.byPoint.get(0)!.get("opacity"));
    const high = Number(breathe.byPoint.get(100)!.get("opacity"));
    expect(low).toBeGreaterThanOrEqual(0.3);
    expect(high).toBeLessThanOrEqual(0.75);
    // 深色站点的整层系数乘上起伏上限后仍不超过 0.45。
    const darkScale = Number(/, ([\d.]+)\)/.exec(swell.get("opacity")!)![1]);
    expect(darkScale).toBeGreaterThan(0.2);
    expect(darkScale * high).toBeLessThanOrEqual(0.45);
  });

  it("云堤上的光在走：受光云顶只动 opacity、云底阴影只动很小的位移；三条车道周期错开；只在 no-preference + animated + 阴天挂载，静态剪影不动", () => {
    const animated = (selector: string) =>
      mergedDeclarations(selector, {
        media: "prefers-reduced-motion: no-preference",
      });
    const scene = '.weather-scene.weather-scene-cloudy[data-animated="true"]';
    const crown = animated(`${scene} .weather-cloud::before`).get("animation")!;
    expect(crown).toContain("weather-cloud-crown-light");
    expect(crown).toContain("alternate");
    const shade = animated(`${scene} .weather-cloud::after`).get("animation")!;
    expect(shade).toContain("weather-cloud-shade-drift");
    for (const [name, property] of [
      ["weather-cloud-crown-light", "opacity"],
      ["weather-cloud-shade-drift", "transform"],
    ] as const) {
      for (const stop of keyframeStops(name).list) {
        expect([...stop.declarations.keys()]).toEqual([property]);
      }
    }
    // 三个车道的周期互不相同（远 37/29、中 43/31、近 31/23），不会一起明暗、一起挪位。
    // 远车道沿用通用规则，中 / 近车道各自覆盖 animation-duration。
    for (const [pseudo, expected] of [
      ["::before", ["37s", "43s", "31s"]],
      ["::after", ["29s", "31s", "23s"]],
    ] as const) {
      const durations = ["far", "mid", "near"].map((lane) => {
        const rule = animated(
          lane === "far"
            ? `${scene} .weather-cloud${pseudo}`
            : `${scene} .weather-cloud-${lane}${pseudo}`,
        );
        return (
          rule.get("animation-duration") ??
          `${/([\d.]+)s/.exec(rule.get("animation")!)![1]}s`
        );
      });
      expect(durations).toEqual(expected);
      expect(new Set(durations).size).toBe(3);
    }
    // 动画规则不写在未分层的背板规则里；凡是用到这两组关键帧的规则都在 no-preference 内、
    // 都带 data-animated="true" 门控，且不指向静态剪影（无 JS / reduce）。
    for (const pseudo of ["::before", "::after"]) {
      expect(
        rulesFor(`${scene} .weather-cloud${pseudo}`, { unlayered: true }),
      ).toEqual([]);
    }
    const users = parsedRules.filter((rule) =>
      /weather-cloud-(?:crown-light|shade-drift)/.test(
        rule.declarations.get("animation") ?? "",
      ),
    );
    expect(users.length).toBeGreaterThan(0);
    for (const rule of users) {
      expect(
        inContext(rule, { media: "prefers-reduced-motion: no-preference" }),
      ).toBe(true);
      for (const selector of rule.selectors) {
        expect(selector).toContain('[data-animated="true"]');
        expect(selector).not.toContain("weather-static-cloud");
      }
    }
  });

  it("阴天亮度分布是天顶最亮、地平线最暗（云幕底面被上方日光照亮，与晴天相反）；多云比阴更蓝、云更白，阴是中性灰", () => {
    const frame = (selector: string) => mergedDeclarations(selector);
    for (const selector of [
      '.weather-scene-frame[data-scene-condition="cloudy"]',
      '.weather-scene-frame[data-wmo-code="3"][data-scene-day="day"]',
    ]) {
      const sky = frame(selector);
      expect(
        relativeLuminance(sky.get("--sky-top")!),
        selector,
      ).toBeGreaterThan(relativeLuminance(sky.get("--sky-mid")!));
      expect(
        relativeLuminance(sky.get("--sky-mid")!),
        selector,
      ).toBeGreaterThan(relativeLuminance(sky.get("--sky-horizon")!));
    }
    const overcast = frame(
      '.weather-scene-frame[data-wmo-code="3"][data-scene-day="day"]',
    );
    const partly = frame(
      '.weather-scene-frame[data-wmo-code="2"][data-scene-day="day"]',
    );
    // 阴：天顶接近中性灰（蓝只比红多一点点）；多云：天顶明显偏蓝。
    expect(
      channel(overcast.get("--sky-top")!, 5) -
        channel(overcast.get("--sky-top")!, 1),
    ).toBeLessThanOrEqual(14);
    expect(
      channel(partly.get("--sky-top")!, 5) -
        channel(partly.get("--sky-top")!, 1),
    ).toBeGreaterThanOrEqual(60);
    expect(relativeLuminance(partly.get("--cloud-body")!)).toBeGreaterThan(
      relativeLuminance(overcast.get("--cloud-body")!),
    );
    // 阴天（基础色板）的云幕质地最实、多云最淡（暗团调制的透明度）。
    const alpha = (value: string | undefined) =>
      Number(/\/ ([\d.]+)\)/.exec(value!)![1]);
    expect(alpha(partly.get("--stratus-base"))).toBeLessThan(
      alpha(
        frame('.weather-scene-frame[data-scene-condition="cloudy"]').get(
          "--stratus-base",
        ),
      ),
    );
  });

  it("阴天的晨昏是灰云幕 + 太阳一侧地平线一抹暖色，压过通用晨昏色板与 WMO 白天色板", () => {
    const wmoDay = specificity(
      '.weather-scene-frame[data-wmo-code="3"][data-scene-day="day"]',
    );
    for (const phase of ["dawn", "dusk"]) {
      const selector = `.weather-scene-frame[data-scene-day="day"][data-scene-condition="cloudy"][data-scene-phase="${phase}"]`;
      const rule = mergedDeclarations(selector);
      expect(compareSpecificity(specificity(selector), wmoDay)).toBeGreaterThan(
        0,
      );
      expect(
        compareSpecificity(
          specificity(selector),
          specificity(
            `.weather-scene-frame[data-scene-day="day"][data-scene-phase="${phase}"]`,
          ),
        ),
      ).toBeGreaterThan(0);
      for (const name of [
        "--sky-top",
        "--sky-mid",
        "--sky-horizon",
        "--sky-glow",
      ]) {
        expect(rule.get(name)).toContain("light-dark(");
      }
      // 浅色：天顶是灰的（蓝不比红少多少），地平线偏暖（红明显多于蓝）。
      const light = (hex: string) =>
        /light-dark\((#[0-9a-f]{6}),/.exec(hex)![1]!;
      const top = light(rule.get("--sky-top")!);
      const horizon = light(rule.get("--sky-horizon")!);
      expect(Math.abs(channel(top, 5) - channel(top, 1))).toBeLessThanOrEqual(
        16,
      );
      expect(channel(horizon, 1) - channel(horizon, 5)).toBeGreaterThanOrEqual(
        24,
      );
    }
    // 阴天不混进雨雪雾雷暴那两条收敛晨昏里（那边仍恰好两条）。
    expect(
      css.match(
        /:is\(\s*\[data-scene-condition="rain"\],[\s\S]*?\)\s*\[data-scene-phase="(?:dawn|dusk)"\]/g,
      ),
    ).toHaveLength(2);
  });

  it("深色站点的阴天云堤不透明、只比天色略亮，且显式深色与系统深色回退一致", () => {
    for (const prefix of ['[data-theme="dark"] ', "html:not([data-theme]) "]) {
      const rule = mergedDeclarations(
        `${prefix}.weather-scene-frame[data-scene-condition="cloudy"]`,
      );
      for (const name of ["--cloud-body", "--cloud-hi", "--cloud-shade"]) {
        expect(rule.get(name), `${prefix}${name}`).toMatch(
          /^(rgb\(\d+ \d+ \d+\)|rgb\(\d+ \d+ \d+ \/ [\d.]+\))$/,
        );
      }
      expect(rule.get("--cloud-body")).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
      expect(
        Number(/rgb\((\d+)/.exec(rule.get("--cloud-body")!)![1]),
      ).toBeLessThan(
        Number(
          /rgb\((\d+)/.exec(
            mergedDeclarations('[data-theme="dark"] .weather-scene-frame').get(
              "--cloud-body",
            )!,
          )![1],
        ),
      );
      expect(Number(rule.get("--cloud-density")!)).toBeLessThan(0.72);
    }
  });

  it("云的形态呼吸：位移小于 1rem、缩放只几个百分点，只用 transform 且只在阴天 + no-preference + animated", () => {
    const kf = keyframeStops("weather-cloud-bob");
    expect(kf.byPoint.get(0)!.get("transform")).toBe(
      "translate3d(0, -0.4rem, 0) scale(1, 1)",
    );
    expect(kf.byPoint.get(100)!.get("transform")).toBe(
      "translate3d(0, 0.5rem, 0) scale(1.03, 1.06)",
    );
    for (const stop of kf.list) {
      expect([...stop.declarations.keys()]).toEqual(["transform"]);
    }
    for (const lane of ["far", "mid", "near"]) {
      const selector = `.weather-scene.weather-scene-cloudy[data-animated="true"] .weather-cloud${lane === "far" ? "" : `-${lane}`}`;
      const rules = parsedRules.filter(
        (r) =>
          r.declarations.get("animation")?.includes("weather-cloud-bob") &&
          r.selectors.some((s) => s.includes(".weather-cloud")),
      );
      expect(rules.length).toBeGreaterThan(0);
      for (const rule of rules) {
        expect(
          rule.media.some((m) =>
            m.includes("prefers-reduced-motion: no-preference"),
          ),
        ).toBe(true);
        expect(rule.selectors[0]).toContain(".weather-scene-cloudy");
      }
      expect(rulesFor(selector, { unlayered: true })).toEqual([]);
    }
  });
});

describe("晴天质感（第 17 轮，参照 Apple Weather）", () => {
  const frame = (selector: string) => mergedDeclarations(selector);
  const hueSat = (hex: string) => {
    const [r, g, b] = parseHexChannels(hex).map((v) => v / 255);
    const max = Math.max(r!, g!, b!);
    const min = Math.min(r!, g!, b!);
    const delta = max - min;
    const hue =
      delta === 0
        ? 0
        : max === r
          ? ((g! - b!) / delta) % 6
          : max === g
            ? (b! - r!) / delta + 2
            : (r! - g!) / delta + 4;
    return { h: (hue * 60 + 360) % 360, s: max === 0 ? 0 : delta / max };
  };
  const lum = (hex: string) => relativeLuminance(parseHexChannels(hex));

  it("晴空是「上深下亮」：天顶是饱和的天蓝（与阴天天顶最亮相反），地平线是接近灰白的霾；中段 50% 处就转到地平线色", () => {
    const clear = frame(
      '.weather-scene-frame[data-scene-condition="clear"][data-scene-phase="day"]',
    );
    const top = clear.get("--sky-top")!;
    const mid = clear.get("--sky-mid")!;
    const horizon = clear.get("--sky-horizon")!;
    expect(lum(top)).toBeLessThan(lum(mid));
    expect(lum(mid)).toBeLessThan(lum(horizon));
    // 天顶：蓝（200–220°）、饱和度 ≥ 0.5；地平线：饱和度 ≤ 0.12。
    expect(hueSat(top).h).toBeGreaterThanOrEqual(200);
    expect(hueSat(top).h).toBeLessThanOrEqual(220);
    expect(hueSat(top).s).toBeGreaterThanOrEqual(0.5);
    expect(hueSat(horizon).s).toBeLessThanOrEqual(0.12);
    // 天顶仍要留给深色文字：亮度不低于 0.38（面纱再提亮一档后 ≥ 0.45）。
    expect(lum(top)).toBeGreaterThanOrEqual(0.38);
    const sky = clear.get("--weather-sky")!;
    expect(sky).toContain("var(--sky-top) 0%");
    // 第 18 轮：按散射曲线分 6 段——天顶附近过渡快（20% 处已走到一半）、中段 46%、地平线 92%、最后 8% 是霾带；
    // 中间两段从相邻两色 color-mix 出来，深色站点换三个变量就得到同一条曲线。
    expect(sky).toContain(
      "color-mix(in srgb, var(--sky-top), var(--sky-mid) 45%) 20%",
    );
    expect(sky).toContain("var(--sky-mid) 46%");
    expect(sky).toContain(
      "color-mix(in srgb, var(--sky-mid), var(--sky-horizon) 55%) 70%",
    );
    expect(sky).toContain("var(--sky-horizon) 92%");
    expect(sky).toContain("var(--sky-haze) 100%");
    // 霾带：略带暖调（红 > 蓝）、比地平线更亮一点点；深色站点两个块都给出自己的霾带（只亮一线、仍是蓝的）。
    const haze = parseHexChannels(clear.get("--sky-haze")!);
    expect(haze[0]).toBeGreaterThan(haze[2]);
    expect(lum(clear.get("--sky-haze")!)).toBeGreaterThan(lum(horizon));
    for (const selector of [
      '[data-theme="dark"] .weather-scene-frame[data-scene-condition="clear"][data-scene-phase="day"]',
      'html:not([data-theme]) .weather-scene-frame[data-scene-condition="clear"][data-scene-phase="day"]',
    ]) {
      const darkHaze = frame(selector).get("--sky-haze");
      expect(darkHaze, selector).toBeTruthy();
      const [r, , b] = parseHexChannels(darkHaze!);
      expect(b).toBeGreaterThan(r);
      expect(lum(darkHaze!)).toBeGreaterThanOrEqual(lum("#3d5f8c"));
      expect(lum(darkHaze!)).toBeLessThanOrEqual(lum("#4a6c96"));
      // 第 18 轮：深色晴空的天顶 / 中段与光晕各压一档——点点滴滴页副标题右端靠近太阳光晕，原本只有 4.56。
      const darkFrame = frame(selector);
      expect(lum(darkFrame.get("--sky-top")!)).toBeLessThanOrEqual(
        lum("#16294a"),
      );
      expect(lum(darkFrame.get("--sky-mid")!)).toBeLessThanOrEqual(
        lum("#223d64"),
      );
      expect(
        Number(/\/ ([\d.]+)\)/.exec(darkFrame.get("--sky-glow")!)![1]),
      ).toBeLessThanOrEqual(0.16);
    }
    // 深色站点有自己的晴天规则（天顶红通道 < 40 已由深色测试覆盖），且不继承浅色的 --weather-sky 以外的值。
    const dark = frame(
      '[data-theme="dark"] .weather-scene-frame[data-scene-condition="clear"][data-scene-phase="day"]',
    );
    expect(dark.has("--sky-top")).toBe(true);
    expect(dark.get("--sky-top")).not.toBe(top);
  });

  it("太阳：暖核收成一小团、日轮是实心白核 + 很快收掉的暖边；深色站点的太阳用偏橙的暖色，被面纱压暗后仍是暖的", () => {
    const base = frame(".weather-scene-frame");
    for (const name of ["--light-warm", "--light-halo", "--light-ray"]) {
      expect(base.get(name)).toContain("light-dark(");
    }
    // 深色档：偏橙（红明显大于蓝）。
    const darkWarm = base
      .get("--light-warm")!
      .split("rgb(")
      .at(-1)!
      .match(/\d+/g)!
      .slice(0, 3)
      .map(Number);
    const [r, , b] = darkWarm;
    expect(r! - b!).toBeGreaterThanOrEqual(60);
    const corona = frame(".weather-sun-corona").get("background")!;
    expect(corona).toContain("var(--light-warm) 0%");
    const haloStop = Number(/var\(--light-halo\) (\d+)%/.exec(corona)![1]);
    expect(haloStop).toBeLessThanOrEqual(20);
    const fadeStop = Number(/transparent (\d+)%/.exec(corona)!.at(-1)![1]);
    expect(fadeStop).toBeLessThanOrEqual(62);
    // 日轮：三处（分层规则、背板未分层规则、静态日轮）都是「白核到 48%，84% 处收干净」；
    // 深色站点是金色日轮（象牙 → 琥珀），被深色面纱压过仍是暖的，而不是一枚灰币。
    const coreGradient = (value: string) => {
      expect(value).toContain("light-dark(#ffffff, #fff1cf) 0%");
      expect(value).toContain("light-dark(#ffffff, #ffe6ae) 48%");
      expect(value).toContain("transparent 84%");
    };
    coreGradient(frame(".weather-sun-core").get("background")!);
    coreGradient(
      mergedDeclarations(".weather-backdrop .weather-sun-core", {
        unlayered: true,
      }).get("background")!,
    );
    coreGradient(
      mergedDeclarations(".weather-static-sun::after").get("background")!,
    );
    // 太阳一侧的暖光纱盖在日轮上面：浅色晴天 ≤ 0.25，否则白核会被染成米黄。
    const veil = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene[data-weather-scene="clear"]:not([data-day="false"]))',
      { unlayered: true },
    );
    expect(
      Number(/\/ ([\d.]+)\)/.exec(veil.get("--weather-veil-glow")!)![1]),
    ).toBeLessThanOrEqual(0.25);
  });

  it("日轮不再被呼吸动画压暗：日轮关键帧透明度 ≥ 0.9，光晕 0.62–0.86，两层分开挂、相位错开；都只在 no-preference + animated", () => {
    const animated = (selector: string) =>
      mergedDeclarations(selector, {
        media: "prefers-reduced-motion: no-preference",
      });
    const core = animated(
      '.weather-scene[data-animated="true"] .weather-sun-core',
    ).get("animation")!;
    expect(core).toContain("weather-sun-core-breathe");
    const corona = animated(
      '.weather-scene[data-animated="true"] .weather-sun-corona',
    ).get("animation")!;
    expect(corona).toContain("weather-light-breathe");
    expect(corona).not.toContain("weather-sun-core-breathe");
    const coreKf = keyframeStops("weather-sun-core-breathe");
    for (const stop of coreKf.list) {
      expect([...stop.declarations.keys()].sort()).toEqual([
        "opacity",
        "transform",
      ]);
      expect(
        Number(/([\d.]+)\)$/.exec(stop.declarations.get("opacity")!)![1]),
      ).toBeGreaterThanOrEqual(0.9);
    }
    const haloKf = keyframeStops("weather-light-breathe");
    const lows = haloKf.list.map((stop) =>
      Number(/([\d.]+)\)$/.exec(stop.declarations.get("opacity")!)![1]),
    );
    expect(Math.min(...lows)).toBeGreaterThanOrEqual(0.6);
    expect(Math.max(...lows)).toBeLessThanOrEqual(0.9);
    for (const stop of haloKf.list) {
      expect(stop.declarations.has("translate")).toBe(false);
      expect([...stop.declarations.keys()]).toEqual(
        expect.arrayContaining(["transform"]),
      );
      expect(
        [...stop.declarations.keys()].every((k) =>
          ["transform", "opacity"].includes(k),
        ),
      ).toBe(true);
    }
  });

  it("晴天的云是两丝高卷云：扁长、不用 blur、积云的亮团（::before 的花椰菜）与阴影伪元素都关掉；:is() 里不写伪元素（浏览器会整条丢弃）", () => {
    const wisp = mergedDeclarations(
      ":is(.weather-cloud-clear, .weather-static-clear-day .weather-static-cloud)",
    );
    expect(wisp.get("filter")).toBe("none");
    expect(wisp.get("border-radius")).toBe("0");
    expect(wisp.get("background")).toContain("radial-gradient");
    expect(wisp.get("background")).toContain("var(--cloud-hi)");
    const height = Number(/([\d.]+)rem/.exec(wisp.get("height")!)![1]);
    const width = Number(/([\d.]+)rem/.exec(wisp.get("width")!)![1]);
    expect(width / height).toBeGreaterThanOrEqual(3);
    // 积云的云底阴影（::after）必须真的关掉；::before 从第 18 轮起换成第二丝更高更淡的卷云。
    expect(
      mergedDeclarations(".weather-cloud-clear::after").get("content"),
    ).toBe("none");
    expect(
      mergedDeclarations(
        ".weather-static-clear-day .weather-static-cloud::after",
      ).get("content"),
    ).toBe("none");
    for (const selector of [
      ".weather-cloud-clear::before",
      ".weather-static-clear-day .weather-static-cloud::before",
    ]) {
      const far = mergedDeclarations(selector);
      expect(far.get("content")).toBe('""');
      expect(far.get("filter") ?? "none").toBe("none");
      expect(far.get("border-radius")).toBe("0");
      expect(far.get("pointer-events")).toBe("none");
      expect(far.get("background")).toContain("radial-gradient");
      // 第二丝坐在第一丝的右上后方（负 top、更大的 left），不盖住第一丝。
      expect(Number(/-([\d.]+)%/.exec(far.get("top")!)![1])).toBeGreaterThan(0);
    }
    // 第二丝的漂移只动 transform、更慢更反向，且只在 no-preference + animated 下。
    const farDrift = mergedDeclarations(
      '.weather-scene.weather-scene-clear[data-animated="true"] .weather-cloud-clear::before',
      { media: "prefers-reduced-motion: no-preference" },
    ).get("animation")!;
    expect(farDrift).toContain("weather-cirrus-drift-far");
    expect(Number(/([\d.]+)s/.exec(farDrift)![1])).toBeGreaterThan(
      Number(
        /([\d.]+)s/.exec(
          mergedDeclarations(
            '.weather-scene.weather-scene-clear[data-animated="true"] .weather-cloud-clear',
            { media: "prefers-reduced-motion: no-preference" },
          ).get("animation")!,
        )![1],
      ),
    );
    expect(
      rulesFor(".weather-cloud-clear::before", { unlayered: true }),
    ).toEqual([]);
    for (const stop of keyframeStops("weather-cirrus-drift-far").list) {
      expect([...stop.declarations.keys()]).toEqual(["transform"]);
    }
    // 两丝的起点方向相反（第一丝从 +5rem 往左漂，第二丝从 -2.5rem 往右漂），才读出前后错落。
    const [nearFrom, nearTo] = keyframeStops("weather-cirrus-drift").list;
    const [farFrom, farTo] = keyframeStops("weather-cirrus-drift-far").list;
    const x = (stop: { declarations: Map<string, string> }) =>
      Number(
        /translate3d\((-?[\d.]+)rem/.exec(
          stop.declarations.get("transform")!,
        )![1],
      );
    expect(x(nearFrom!) - x(nearTo!)).toBeGreaterThan(0);
    expect(x(farFrom!) - x(farTo!)).toBeLessThan(0);
    // 背板里卷云也按视口缩放且没有 blur。
    const backdrop = mergedDeclarations(
      ".weather-backdrop .weather-cloud-clear",
      { unlayered: true },
    );
    expect(backdrop.get("filter")).toBe("none");
    expect(backdrop.get("width")).toContain("vw");
    // 回归护栏：:is() / :where() 的参数里出现伪元素，浏览器会把整条选择器丢掉（第 17 轮踩过）。
    const pseudoInIs = parsedRules.flatMap((rule) =>
      rule.selectors.filter(
        (s) => /:is\([^)]*::/.test(s) || /:where\([^)]*::/.test(s),
      ),
    );
    expect(pseudoInIs).toEqual([]);
    // 高卷云的漂移只动 transform，且只在 no-preference + animated 下。
    const drift = mergedDeclarations(
      '.weather-scene.weather-scene-clear[data-animated="true"] .weather-cloud-clear',
      { media: "prefers-reduced-motion: no-preference" },
    ).get("animation")!;
    expect(drift).toContain("weather-cirrus-drift");
    for (const stop of keyframeStops("weather-cirrus-drift").list) {
      expect([...stop.declarations.keys()]).toEqual(["transform"]);
    }
  });

  it("夜空更蓝但亮度不变（夜纱托住深色文字）；远处星场 ≥ 14 颗、近星有光晕；星场与月晕的动画只动 opacity / transform", () => {
    const night = frame('.weather-scene-frame[data-scene-day="night"]');
    const top = night.get("--sky-top")!;
    const mid = night.get("--sky-mid")!;
    const horizon = night.get("--sky-horizon")!;
    expect(lum(top)).toBeLessThan(lum(mid));
    expect(lum(mid)).toBeLessThan(lum(horizon));
    for (const hex of [top, mid, horizon]) {
      const [r, , b] = parseHexChannels(hex);
      expect(b - r).toBeGreaterThanOrEqual(30);
      expect(hueSat(hex).h).toBeGreaterThanOrEqual(215);
      expect(hueSat(hex).h).toBeLessThanOrEqual(225);
    }
    // 亮度预算：三档都在以前的 ±0.004 内。
    expect(
      Math.abs(lum(top) - relativeLuminance([20, 35, 62])),
    ).toBeLessThanOrEqual(0.004);
    expect(
      Math.abs(lum(mid) - relativeLuminance([32, 55, 87])),
    ).toBeLessThanOrEqual(0.004);
    expect(
      Math.abs(lum(horizon) - relativeLuminance([54, 80, 112])),
    ).toBeLessThanOrEqual(0.005);
    const stars = frame(".weather-stars-far").get("background-image")!;
    expect(stars.split("radial-gradient(").length - 1).toBeGreaterThanOrEqual(
      14,
    );
    expect(frame(".weather-star").get("box-shadow")).toContain("8px");
    for (const [name, keys] of [
      ["weather-starlight-far", ["opacity"]],
      ["weather-moon-halo", ["opacity", "transform"]],
    ] as Array<[string, string[]]>) {
      for (const stop of keyframeStops(name).list) {
        expect(
          [...stop.declarations.keys()].every((k) => keys.includes(k)),
        ).toBe(true);
      }
    }
  });

  it("晨昏：渐变中点提前（浅色 38% / 深色 50%），黄昏天顶与中段都更亮（浅色）/ 中段更暗（深色）", () => {
    for (const phase of ["dawn", "dusk"]) {
      const sky = frame(
        `.weather-scene-frame[data-scene-day="day"][data-scene-phase="${phase}"]`,
      ).get("--weather-sky")!;
      expect(sky).toContain("var(--sky-mid) light-dark(38%, 50%)");
    }
    const dusk = frame(
      '.weather-scene-frame[data-scene-day="day"][data-scene-phase="dusk"]',
    );
    const [lightTop, darkTop] = dusk.get("--sky-top")!.match(/#[0-9a-f]{6}/g)!;
    const [lightMid, darkMid] = dusk.get("--sky-mid")!.match(/#[0-9a-f]{6}/g)!;
    // 浅色：天顶 / 中段都提亮（基线 #5c6a98 / #b48fa4）。
    expect(lum(lightTop!)).toBeGreaterThan(lum("#5c6a98"));
    expect(lum(lightMid!)).toBeGreaterThan(lum("#b48fa4"));
    // 深色：中段更暗（基线 #6a5078），天顶不动。
    expect(lum(darkMid!)).toBeLessThan(lum("#6a5078"));
    expect(darkTop).toBe("#2b2f58");
    // 深色晨昏的地平线也要压暗一档：视口最底部（纪念日日历副标题）落在地平线色上，
    // 以前的 #b6806c / #a8807e 经深色面纱压过仍有 4.4:1。
    const horizonOf = (phase: string) =>
      frame(
        `.weather-scene-frame[data-scene-day="day"][data-scene-phase="${phase}"]`,
      )
        .get("--sky-horizon")!
        .match(/#[0-9a-f]{6}/g)!;
    expect(lum(horizonOf("dusk").at(-1)!)).toBeLessThan(lum("#b6806c"));
    expect(lum(horizonOf("dawn").at(-1)!)).toBeLessThan(lum("#a8807e"));
    // 深色黎明的上段 / 中段也要压暗：hero 副标题落在 y≈29%，正处在天顶→中段的过渡里，
    // 中点提前到 50% 以后旧的 #26395a / #4d5a82 只剩 4.37:1。
    const dawn = frame(
      '.weather-scene-frame[data-scene-day="day"][data-scene-phase="dawn"]',
    );
    const [, dawnDarkTop] = dawn.get("--sky-top")!.match(/#[0-9a-f]{6}/g)!;
    const [, dawnDarkMid] = dawn.get("--sky-mid")!.match(/#[0-9a-f]{6}/g)!;
    expect(lum(dawnDarkTop!)).toBeLessThan(lum("#26395a"));
    expect(lum(dawnDarkMid!)).toBeLessThan(lum("#4d5a82"));
  });
});

describe("晴天落到卡片上（第 18 轮）：太阳一侧的光边、受光角、迎光", () => {
  const dayRule =
    'body:has(.weather-backdrop .weather-scene-frame[data-scene-condition="clear"][data-scene-phase="day"])';
  const nightRule =
    'body:has(.weather-backdrop .weather-scene-frame[data-scene-condition="clear"][data-scene-day="night"])';
  const firstAlpha = (value: string) => Number(/\/ ([\d.]+)\)/.exec(value)![1]);
  const rgba = (value: string, index: number) => {
    const match = /rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/g;
    let m = match.exec(value);
    for (let i = 0; i < index; i += 1) m = match.exec(value);
    return m!.slice(1).map(Number) as [number, number, number, number];
  };

  it("晴天白天：卡片 / 页头 / 底栏的光边是「太阳一侧（右）的暖边 + 顶缘一线」，受光角 225deg（右上）；晴夜的月光同理但是冷色；晨昏的光边不被动", () => {
    const day = mergedDeclarations(dayRule, { unlayered: true });
    // 右侧暖边：负的 x 偏移（阴影往左移，露在右边缘），顶缘一线；两个档（平时 / 迎光）都给。
    for (const name of ["--weather-sun-rim", "--weather-sun-rim-lit"]) {
      const rim = day.get(name)!;
      expect(rim).toMatch(/^inset -1\.25rem 0\.25rem 1\.25rem -1\.25rem/);
      expect(rim).toContain("inset 0 1px 0");
      expect(rim.match(/light-dark\(/g)).toHaveLength(2);
    }
    // 暖色：红明显大于蓝；迎光档比平时更实。
    const [r, , b, alpha] = rgba(day.get("--weather-sun-rim")!, 0);
    expect(r - b).toBeGreaterThanOrEqual(40);
    expect(firstAlpha(day.get("--weather-sun-rim-lit")!)).toBeGreaterThan(
      alpha,
    );
    expect(day.get("--weather-specular")).toContain("inset 0 1px 0");
    expect(day.get("--weather-specular-lit")).toContain("inset 0 1px 0");
    // 受光角：右上；渐变从受光角铺一层薄日光，深色档只敢给一丝（卡片上的品牌粉小字余量很小）。
    expect(day.get("--weather-lit-corner")).toBe("225deg");
    const top = day.get("--weather-surface-top")!;
    expect(top).toContain("var(--weather-lit-corner)");
    expect(firstAlpha(top)).toBeLessThanOrEqual(0.3);
    expect(
      Number(/,\s*rgb\(\d+ \d+ \d+ \/ ([\d.]+)\)/.exec(top)![1]),
    ).toBeLessThanOrEqual(0.04);
    // 晴夜：月亮在右（76%），同一侧的冷色光边。
    const night = mergedDeclarations(nightRule, { unlayered: true });
    for (const name of ["--weather-sun-rim", "--weather-sun-rim-lit"]) {
      expect(night.get(name)!).toMatch(
        /^inset -1\.25rem 0\.25rem 1\.25rem -1\.25rem/,
      );
    }
    const [nr, , nb] = rgba(night.get("--weather-sun-rim")!, 0);
    expect(nb).toBeGreaterThan(nr);
    expect(night.get("--weather-lit-corner")).toBe("225deg");
    // 晨昏的低太阳有自己的光边，保持原样。
    const dawn = mergedDeclarations(
      'body:has(.weather-backdrop .weather-scene-frame[data-scene-phase="dawn"])',
    );
    expect(dawn.get("--weather-sun-rim")).toMatch(
      /^inset 1\.75rem 0\.25rem 1\.5rem -1\.75rem/,
    );
    expect(dawn.has("--weather-lit-corner")).toBe(false);
    // 这两条规则按 frame 的 condition + phase 认场景，与天色规则同源；不带 .site-weather-content（只设变量）。
    for (const rule of parsedRules.filter((r) =>
      r.selectors.some((s) => s === dayRule || s === nightRule),
    )) {
      expect(rule.media).toEqual([]);
      for (const selector of rule.selectors) {
        expect(selector).not.toContain(".site-weather-content");
      }
    }
  });

  it("首页 ≥80rem：天体挪到左侧后光边镜像到左侧、受光角换成 135deg，并连受光角的渐变一起重写（变量在声明处解析）", () => {
    const mirror = parsedRules.filter(
      (rule) =>
        rule.media.some((m) => m.includes("min-width: 80rem")) &&
        rule.selectors.some(
          (s) =>
            s.startsWith("body:has(.home-weather-slot):has(") &&
            s.includes('[data-scene-condition="clear"]'),
        ),
    );
    expect(mirror.length).toBeGreaterThanOrEqual(2);
    const merged = new Map<string, string>();
    for (const rule of mirror) {
      for (const [name, value] of rule.declarations) merged.set(name, value);
    }
    expect(merged.get("--weather-lit-corner")).toBe("135deg");
    expect(merged.get("--weather-sun-rim")).toMatch(
      /^inset 1\.25rem 0\.25rem 1\.25rem -1\.25rem/,
    );
    expect(merged.get("--weather-sun-rim-lit")).toMatch(
      /^inset 1\.25rem 0\.25rem 1\.25rem -1\.25rem/,
    );
    // 白天与夜晚的受光角渐变都重写了，且仍引用 --weather-lit-corner。
    const tops = mirror.flatMap((rule) =>
      rule.declarations.has("--weather-surface-top")
        ? [rule.declarations.get("--weather-surface-top")!]
        : [],
    );
    expect(tops).toHaveLength(2);
    for (const top of tops) expect(top).toContain("var(--weather-lit-corner)");
    // 镜像规则特异性高于基础规则（两个 :has 叠加），且晨昏的天体不挪、光边也不镜像。
    for (const rule of mirror) {
      for (const selector of rule.selectors) {
        expect(selector).not.toContain('data-scene-phase="dawn"');
        expect(selector).not.toContain('data-scene-phase="dusk"');
      }
    }
  });

  it("迎光：碰到 / 聚焦卡片时只把两个光边换成 -lit 档；悬停只在精确指针设备上、聚焦不分；胶囊、表单、纸面不在选择器里", () => {
    const lit = parsedRules.filter(
      (rule) =>
        rule.declarations.get("--weather-sun-rim") ===
        "var(--weather-sun-rim-lit)",
    );
    expect(lit).toHaveLength(2);
    for (const rule of lit) {
      expect([...rule.declarations.keys()]).toEqual([
        "--weather-sun-rim",
        "--weather-specular",
      ]);
      expect(rule.declarations.get("--weather-specular")).toBe(
        "var(--weather-specular-lit)",
      );
      for (const selector of rule.selectors) {
        expect(selector).toContain(".site-weather-content");
        expect(selector).toContain(":where(");
        expect(selector).not.toContain(".weather-backdrop");
        expect(selector).toMatch(/:(focus-within|hover)$/);
        for (const forbidden of [
          "stat-pill",
          "form",
          "input",
          "textarea",
          "select",
        ]) {
          expect(selector).not.toContain(forbidden);
        }
      }
      const hoverOnly = rule.selectors.every((s) => s.includes(":hover"));
      const coarseOk = rule.media.some((m) =>
        m.includes("(hover: hover) and (pointer: fine)"),
      );
      expect(coarseOk, rule.selectors.join(", ")).toBe(hoverOnly);
    }
    // 只在晴天白天 / 晴夜生效（选择器里认 frame 的 condition）。
    for (const rule of lit) {
      for (const selector of rule.selectors) {
        expect(selector).toContain('[data-scene-condition="clear"]');
      }
    }
  });
});

describe("雾天质感（第 19 轮）：分层雾幕、漫射的太阳、隐没的地平线", () => {
  const frame = '.weather-scene-frame[data-scene-condition="fog"]';
  const alphaOf = (value: string) => Number(/\/ ([\d.]+)\)/.exec(value)![1]);
  const rgbOf = (value: string, index = 0) => {
    const match = /rgb\((\d+) (\d+) (\d+)/g;
    let m = match.exec(value);
    for (let i = 0; i < index; i += 1) m = match.exec(value);
    return m!.slice(1).map(Number) as [number, number, number];
  };
  const hexOf = (value: string, index = 0) => {
    const match = /#[0-9a-f]{6}/g;
    let m = match.exec(value);
    for (let i = 0; i < index; i += 1) m = match.exec(value);
    return m![0];
  };
  const lum = (hex: string) => relativeLuminance(parseHexChannels(hex));
  // 解析「ellipse 横半径% 竖半径% at 横位置% 竖位置%」。
  const lobes = (value: string) =>
    [
      ...value.matchAll(
        /ellipse ([\d.]+)% ([\d.]+)% at ([\d.]+)% ([\d.]+)%([\s\S]*?)(?=radial-gradient|linear-gradient|$)/g,
      ),
    ].map((m) => {
      const [rx, ry, px, py] = m.slice(1, 5).map(Number);
      return {
        rx,
        ry,
        px,
        py,
        color: /var\(--(fog-soft|fog-color)\)/.exec(m[5])![1],
        // 亮团有中间站（color-mix … N%），不是实心一团直接淡到透明。
        falloff: /color-mix\([^)]*\) \d+%/.test(m[5]),
      };
    });

  it("天色：灰蓝的天顶 → 近白的地平线，最底下一道霾带；太阳只是一团跟着天体位置走的暖色光斑", () => {
    const rule = mergedDeclarations(frame);
    const sky = rule.get("--weather-sky")!;
    // 第一层：太阳的漫射光斑——半径 10rem，位置跟随 --celestial-x / --celestial-y（默认右上 78% / 24%）。
    expect(sky).toMatch(
      /^radial-gradient\( circle 10rem at var\(--celestial-x, 78%\) var\(--celestial-y, 24%\), var\(--fog-sun\) 0%, /,
    );
    // 到一半半径已经淡到 35%：雾里的太阳没有轮廓，只是一团更亮。
    expect(sky).toContain(
      "color-mix(in srgb, var(--fog-sun) 35%, transparent) 48%",
    );
    // 第二层：四段竖直渐变，由暗到亮，最后一站是雾霾（天顶到地平线差三个色阶）。
    expect(sky).toMatch(
      /linear-gradient\( 180deg, var\(--sky-top\) 0%, var\(--sky-mid\) 44%, var\(--sky-horizon\) 88%, var\(--fog-haze\) 100% \)$/,
    );
    expect(lum(rule.get("--sky-top")!)).toBeLessThan(
      lum(rule.get("--sky-mid")!),
    );
    expect(lum(rule.get("--sky-mid")!)).toBeLessThan(
      lum(rule.get("--sky-horizon")!),
    );
    expect(lum(rule.get("--sky-horizon")!)).toBeLessThan(
      lum(hexOf(rule.get("--fog-haze")!)),
    );
    // 浅色站点：光斑是暖的、给得足；深色站点：光斑是冷的、几乎看不见（深色没有亮度余量）。
    const sun = rule.get("--fog-sun")!;
    const [r, , b] = rgbOf(sun, 0);
    expect(r - b).toBeGreaterThanOrEqual(10);
    expect(alphaOf(sun)).toBeGreaterThanOrEqual(0.7);
    const [dr, , db] = rgbOf(sun, 1);
    expect(db - dr).toBeGreaterThanOrEqual(20);
    expect(Number(/, [^/]*\/ ([\d.]+)\)/.exec(sun)![1])).toBeLessThanOrEqual(
      0.12,
    );
    // 雾霾带两套主题各给一个颜色。
    expect(rule.get("--fog-haze")).toMatch(/^light-dark\(#/);
  });

  it("深色白天：天顶 / 中段 / 地平线都压到暗灰蓝，光晕不超过 0.12；系统深色回退同一套雾色", () => {
    const dark = mergedDeclarations(
      `[data-theme="dark"] ${frame}[data-scene-phase="day"]`,
    );
    expect(dark.get("--sky-top")).toBe("#171d27");
    expect(dark.get("--sky-mid")).toBe("#212a36");
    expect(dark.get("--sky-horizon")).toBe("#36404e");
    expect(lum(dark.get("--sky-top")!)).toBeLessThan(
      lum(hexOf(mergedDeclarations(frame).get("--sky-top")!)),
    );
    expect(alphaOf(dark.get("--sky-glow")!)).toBeLessThanOrEqual(0.12);
    expect(alphaOf(dark.get("--fog-sun")!)).toBeLessThanOrEqual(0.12);
    const fallback = mergedDeclarations(
      `html:not([data-theme]) ${frame}[data-scene-phase="day"]`,
      { media: "prefers-color-scheme: dark" },
    );
    for (const name of [
      "--sky-top",
      "--sky-mid",
      "--sky-horizon",
      "--sky-glow",
      "--fog-sun",
    ]) {
      expect(fallback.get(name), name).toBe(dark.get(name));
    }
  });

  it("三层雾带：远层高而薄、中层是主体、近层贴地最厚；高度按视口给，全都不靠 blur 羽化", () => {
    const far = mergedDeclarations(".weather-backdrop .weather-fog-far", {
      unlayered: true,
    });
    const mid = mergedDeclarations(".weather-backdrop .weather-fog-mid", {
      unlayered: true,
    });
    const near = mergedDeclarations(".weather-backdrop .weather-fog-near", {
      unlayered: true,
    });
    for (const layer of [far, mid, near]) {
      expect(layer.get("filter")).toBe("none");
      expect(layer.get("height")).toMatch(/^clamp\(/);
    }
    expect(far.get("top")).toBe("4%");
    expect(mid.get("top")).toBe("26%");
    expect(near.get("bottom")).toBe("-6%");
    // 远层 24vh、中层 32vh、近层 36vh：越近越厚。
    expect(far.get("height")).toContain("24vh");
    expect(mid.get("height")).toContain("32vh");
    expect(near.get("height")).toContain("36vh");
    // 远层只留一点影子（0.55）；近层最实（浅色 0.9），深色站点压到 0.4——它正盖在视口底部的小字上。
    expect(far.get("opacity")).toBe("calc(var(--weather-opacity) * 0.55)");
    expect(near.get("opacity")).toBe(
      "calc(var(--weather-opacity) * light-dark(0.9, 0.4))",
    );
  });

  it("雾团：至少三团亮雾 + 两团暗雾 + 雾体垫底，亮团带中间过渡、宽窄各不相同；每团竖直方向都收在雾带之内，不会在雾带上下边切出直线", () => {
    const fog = blockAfter(".weather-fog {");
    // 雾带比画面宽，横向上伸出画面外，所以左右两端不需要羽化。
    expect(fog).toContain("left: -20%;");
    expect(fog).toContain("width: 140%;");
    expect(fog).not.toMatch(/mask-image/);
    expect(fog).not.toMatch(/filter:/);
    const all = lobes(fog);
    const lit = all.filter((lobe) => lobe.color === "fog-soft");
    const shade = all.filter((lobe) => lobe.color === "fog-color");
    expect(lit.length).toBeGreaterThanOrEqual(3);
    expect(shade.length).toBeGreaterThanOrEqual(2);
    // 最后一团是铺满整条雾带的雾体（横半径 70%）。
    expect(all.at(-1)!.rx).toBeGreaterThanOrEqual(60);
    for (const lobe of lit) expect(lobe.falloff).toBe(true);
    expect(new Set(lit.map((lobe) => lobe.rx)).size).toBe(lit.length);
    expect(new Set(lit.map((lobe) => lobe.px)).size).toBe(lit.length);
    for (const lobe of all) {
      expect(
        lobe.py - lobe.ry,
        `${lobe.px}% ${lobe.py}%`,
      ).toBeGreaterThanOrEqual(0);
      expect(lobe.py + lobe.ry, `${lobe.px}% ${lobe.py}%`).toBeLessThanOrEqual(
        100,
      );
    }
  });

  it("动效：三层雾各走各的（70 / 90 / 110s，负延迟错开），中层同时慢慢呼吸能见度；只动 transform / opacity，且只在「不减少动态」时开", () => {
    const noPref = { media: "prefers-reduced-motion: no-preference" };
    const base = '.weather-scene[data-animated="true"] .weather-fog';
    const midSelector = `${base}-mid`;
    const nearSelector = `${base}-near`;
    for (const selector of [base, midSelector, nearSelector]) {
      for (const rule of rulesFor(selector)) {
        expect(rule.media.join(" ")).toContain(
          "prefers-reduced-motion: no-preference",
        );
      }
    }
    expect(
      animationTiming(mergedDeclarations(base, noPref).get("animation")),
    ).toMatchObject({ name: "weather-fog-drift", duration: "90s" });
    const mid = mergedDeclarations(midSelector, noPref).get("animation")!;
    expect(mid).toMatch(
      /weather-fog-drift 110s ease-in-out -30s infinite alternate/,
    );
    expect(mid).toMatch(
      /weather-fog-breathe 41s ease-in-out -12s infinite alternate/,
    );
    const near = mergedDeclarations(nearSelector, noPref);
    expect(near.get("animation-duration")).toBe("70s");
    expect(near.get("animation-delay")).toBe("-18s");
    // 横漂 ±9% 只动 transform；呼吸最淡 0.62、最实 0.95，只动 opacity。
    const drift = keyframeStops("weather-fog-drift");
    expect(drift.byPoint.get(0)!.get("transform")).toBe(
      "translate3d(-9%, 0, 0)",
    );
    expect(drift.byPoint.get(100)!.get("transform")).toBe(
      "translate3d(9%, 0.3rem, 0)",
    );
    const breathe = keyframeStops("weather-fog-breathe");
    for (const point of [0, 100]) {
      expect([...breathe.byPoint.get(point)!.keys()]).toEqual(["opacity"]);
      expect([...drift.byPoint.get(point)!.keys()]).toEqual(["transform"]);
    }
    expect(breathe.byPoint.get(0)!.get("opacity")).toBe(
      "calc(var(--weather-opacity) * 0.62)",
    );
    expect(breathe.byPoint.get(100)!.get("opacity")).toBe(
      "calc(var(--weather-opacity) * 0.95)",
    );
  });

  it("贴地积雾：浅色从 30%、深色从 42% 起雾，越往下越浓，和近层连成一片；深色站点的雾团与积雾都比浅色淡一档", () => {
    const ground = blockAfter(`${frame} .weather-scene-wash::before`);
    expect(ground).toContain("transparent light-dark(30%, 42%)");
    expect(ground).toContain("var(--fog-soft) light-dark(62%, 68%)");
    expect(ground).toContain("var(--fog-color) 100%");
    const dark = mergedDeclarations(`[data-theme="dark"] ${frame}`);
    expect(dark.get("--fog-color")).toBe("rgb(150 164 184 / 0.36)");
    expect(dark.get("--fog-soft")).toBe("rgb(176 190 210 / 0.18)");
    const fallback = mergedDeclarations(`html:not([data-theme]) ${frame}`, {
      media: "prefers-color-scheme: dark",
    });
    expect(fallback.get("--fog-color")).toBe(dark.get("--fog-color"));
    expect(fallback.get("--fog-soft")).toBe(dark.get("--fog-soft"));
    // 浅色站点雾更浓；深色不能比基础变量里深色那一档还厚。
    const base = mergedDeclarations(".weather-scene-frame");
    expect(alphaOf(dark.get("--fog-color")!)).toBeLessThan(
      alphaOf(/, [^)]*\)/.exec(base.get("--fog-color")!)![0]),
    );
    expect(alphaOf(dark.get("--fog-soft")!)).toBeLessThan(
      alphaOf(/, [^)]*\)/.exec(base.get("--fog-soft")!)![0]),
    );
  });

  it("静态雾（无 JS / reduce）：铺满整幅画面（不在缩进盒子的边上切出直线），同一副雾团构图——7 团雾 + 贴地渐变，不模糊、不裁切", () => {
    const still = mergedDeclarations(".weather-static-detail-fog");
    expect(still.get("inset")).toBe("0");
    expect(still.get("opacity")).toBe("0.9");
    for (const name of ["filter", "mask-image", "-webkit-mask-image"]) {
      expect(still.has(name), name).toBe(false);
    }
    const background = still.get("background")!;
    expect(background.match(/radial-gradient\(/g)).toHaveLength(7);
    expect(background).toContain("linear-gradient(");
    expect(background).toContain("var(--fog-color) 100%");
    const all = lobes(background);
    expect(all.filter((lobe) => lobe.color === "fog-soft").length).toBe(5);
    expect(all.filter((lobe) => lobe.color === "fog-color").length).toBe(2);
  });
});

describe("塔罗占卜：牌、牌堆、翻牌", () => {
  it("单张牌不是卡片：不挂 data-slot=card、不用 bg-card，所以不接天气光边和雨层", () => {
    const card = mergedDeclarations(".tarot-card");
    expect(card.has("--tarot-radius")).toBe(true);
    expect(card.get("aspect-ratio")).toBe("7 / 12");
    expect(card.get("container-type")).toBe("inline-size");
    // 选择器里没有任何一条把 .tarot-card 和卡片材质绑在一起
    for (const rule of parsedRules) {
      for (const selector of rule.selectors) {
        if (!selector.includes(".tarot-")) continue;
        expect(selector).not.toContain('[data-slot="card"]');
        expect(selector).not.toContain("bg-card");
      }
    }
  });

  it("翻开只是转 180°；翻牌的过渡和错开延迟只在 no-preference 里，reduce 下直接是翻开的", () => {
    const flipped = mergedDeclarations(
      ".tarot-card[data-flipped] .tarot-card-inner",
    );
    expect(flipped.get("transform")).toBe("rotateY(180deg)");
    const front = mergedDeclarations(".tarot-card-front");
    expect(front.get("transform")).toBe("rotateY(180deg)");
    expect(
      mergedDeclarations(".tarot-card-side").get("backface-visibility"),
    ).toBe("hidden");

    const transitions = parsedRules.filter(
      (r) =>
        r.selectors.includes(".tarot-card-inner") &&
        r.declarations.has("transition"),
    );
    expect(transitions.length).toBeGreaterThan(0);
    for (const rule of transitions) {
      expect(
        rule.media.some((m) =>
          m.includes("prefers-reduced-motion: no-preference"),
        ),
      ).toBe(true);
      expect(rule.declarations.get("transition")).toContain("transform 0.6s");
      expect(rule.declarations.get("transition-delay")).toBe(
        "var(--tarot-delay, 0ms)",
      );
    }
    // reduce 下没有任何残留的过渡
    for (const rule of parsedRules) {
      if (!rule.selectors.some((s) => s.startsWith(".tarot-"))) continue;
      if (rule.media.some((m) => m.includes("no-preference"))) continue;
      expect(
        rule.declarations.has("transition"),
        rule.selectors.join(", "),
      ).toBe(false);
    }
  });

  it("有图的牌面：插画外留一圈纸边（纸色底 + 细线），不铺满整张牌", () => {
    const front = mergedDeclarations(".tarot-card-front");
    expect(front.get("background")).toBe("var(--tarot-paper)");
    const art = mergedDeclarations(".tarot-face-art");
    expect(art.get("inset")).toBe("5.5%");
    expect(art.get("object-fit")).toBe("cover");
    // 宽高和 inset 对得上：89% = 100% − 2 × 5.5%，不然图会被拉伸或裁掉一条
    expect(art.get("width")).toBe("89%");
    expect(art.get("height")).toBe("89%");
    expect(art.get("box-shadow")).toContain("var(--tarot-rose)");
  });

  it("逆位：牌面那一层转 180°，标签不转、翻开前不出现", () => {
    const rotated = mergedDeclarations(
      ".tarot-card[data-reversed] .tarot-card-art",
    );
    expect(rotated.get("transform")).toBe("rotate(180deg)");
    const tag = mergedDeclarations(".tarot-reversed-tag");
    expect(tag.get("opacity")).toBe("0");
    expect(tag.get("transform")).toBeUndefined();
    expect(
      mergedDeclarations(".tarot-card[data-flipped] .tarot-reversed-tag").get(
        "opacity",
      ),
    ).toBe("1");
  });

  it("牌堆：点走的牌消失；过渡和悬停抬起都只在 no-preference（悬停还要精确指针）", () => {
    expect(
      mergedDeclarations('.tarot-pick[aria-pressed="true"]').get("opacity"),
    ).toBe("0");
    const rules = parsedRules.filter((r) =>
      r.selectors.some((s) => s.startsWith(".tarot-pick")),
    );
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const moving =
        rule.declarations.has("transition") ||
        (rule.declarations.has("transform") &&
          !rule.selectors.includes(".tarot-pick"));
      if (!moving) continue;
      expect(
        rule.media.some((m) =>
          m.includes("prefers-reduced-motion: no-preference"),
        ),
        rule.selectors.join(", "),
      ).toBe(true);
    }
    const hover = rules.filter((r) =>
      r.selectors.some((s) => s.includes(":hover")),
    );
    for (const rule of hover) {
      expect(rule.media.some((m) => m.includes("(hover: hover)"))).toBe(true);
    }
    // 手机上每张牌露出来的宽度：64px × 0.7 ≈ 45px，够 44px 的手指目标
    const fan = mergedDeclarations(".tarot-fan", { unlayered: true });
    expect(fan.get("--tarot-fan-width")).toBe("4rem");
    expect(fan.get("--tarot-fan-step")).toBe(
      "calc(var(--tarot-fan-width) * 0.7)",
    );
    // ≥48rem：21 步 + 一张牌宽要放得进 max-w-5xl 的牌桌（944px）：
    // 1280 宽时牌宽 84px、步长 35px → 21 × 35 + 84 = 819px，转角摊开后仍在 944 以内
    const wide = mergedDeclarations(".tarot-fan", {
      media: "(min-width: 48rem)",
    });
    expect(wide.get("--tarot-fan-width")).toBe(
      "clamp(3.75rem, 6.6vw, 5.25rem)",
    );
    expect(wide.get("--tarot-fan-step")).toBe(
      "calc(var(--tarot-fan-width) * 0.42)",
    );
    expect(21 * 84 * 0.42 + 84).toBeLessThan(944);
  });

  it("缩略牌面不写英文名；牌意按牌阵张数并排", () => {
    const compact = parsedRules.find((r) =>
      r.selectors.includes(".tarot-card[data-compact] .tarot-face-english"),
    );
    expect(compact?.declarations.get("display")).toBe("none");
    expect(
      mergedDeclarations(".tarot-lines", { media: "(min-width: 48rem)" }).get(
        "grid-template-columns",
      ),
    ).toBe("repeat(var(--tarot-slots, 3), minmax(0, 1fr))");
  });
});

describe("页头与原生下拉框（2027-01-01 UI/UX 第二轮）", () => {
  it("页头的统计和主要操作在所有宽度下都并成一行，不再各占一层", () => {
    // 不带媒体条件：手机、平板、宽屏同一套（只在组件层里）。
    const meta = mergedDeclarations(".page-header-meta");
    expect(
      rulesFor(".page-header-meta").every((r) =>
        r.media.every((m) => !m.startsWith("@media")),
      ),
    ).toBe(true);
    expect(meta.get("display")).toBe("flex");
    expect(meta.get("flex-wrap")).toBe("wrap");
    expect(meta.get("justify-content")).toBe("center");
    expect(meta.get("margin-top")).toBe("1.25rem");
    const extras = mergedDeclarations(
      ".page-header-meta > .page-header-extras",
    );
    const actions = mergedDeclarations(
      ".page-header-meta > .page-header-actions",
    );
    expect(extras.get("margin-top")).toBe("0");
    expect(actions.get("margin-top")).toBe("0");
  });

  it("左对齐的页头：窄屏靠左堆叠，≥40rem 分两栏、操作靠右下和说明对齐", () => {
    const plain = (selector: string) =>
      parsedRules
        .filter(
          (r) =>
            r.selectors.includes(selector) &&
            r.media.every((m) => !m.startsWith("@media")),
        )
        .at(-1)?.declarations;
    // 窄屏（没有宽度媒体条件的那条）：靠左，没有网格。
    expect(
      plain(".page-header-left .page-header-meta")?.get("justify-content"),
    ).toBe("flex-start");
    expect(
      plain(".page-header-left .page-header-meta")?.has(
        "grid-template-columns",
      ),
    ).toBe(false);
    expect(plain(".page-header-left")?.has("display")).toBe(false);

    const wide = mergedDeclarations(".page-header-left", {
      media: "width >= 40rem",
    });
    expect(wide.get("display")).toBe("grid");
    expect(wide.get("grid-template-columns")).toBe("minmax(0, 1fr) auto");
    const meta = mergedDeclarations(".page-header-left > .page-header-meta", {
      media: "width >= 40rem",
    });
    expect(meta.get("grid-column")).toBe("2");
    expect(meta.get("grid-row")).toBe("1 / span 3");
    expect(meta.get("justify-content")).toBe("flex-end");
    expect(meta.get("margin-top")).toBe("0");
    // 小标、标题、说明都在左栏。
    for (const selector of [
      ".page-header-left > .page-kicker",
      ".page-header-left > h1",
      ".page-header-left > .page-description",
    ]) {
      expect(
        mergedDeclarations(selector, { media: "width >= 40rem" }).get(
          "grid-column",
        ),
      ).toBe("1");
    }
  });

  it("原生下拉框统一用自己的细箭头，右侧留出箭头的位置；规则在层外压过工具类的 px", () => {
    const selector = "select:not([multiple]):not([size])";
    const rules = rulesFor(selector, { unlayered: true });
    expect(rules).toHaveLength(1);
    const decl = mergedDeclarations(selector, { unlayered: true });
    expect(decl.get("appearance")).toBe("none");
    expect(decl.get("padding-inline-end")).toBe("2.25rem");
    expect(decl.get("background-repeat")).toBe("no-repeat");
    expect(decl.get("background-position")).toBe("right 0.75rem center");
    expect(decl.get("background-size")).toBe("1rem 1rem");
    // 和 lucide ChevronDown 同一个形状；箭头颜色是固定的中间灰，浅深两套底色上都看得见。
    const image = decl.get("background-image")!;
    expect(image).toContain("data:image/svg+xml");
    expect(image).toContain("m4 6 4 4 4-4");
    expect(image).toContain("%239a8f91");
    // 只加背景图，不改底色：各处自己的 bg-* 继续生效。
    expect(decl.has("background-color")).toBe(false);
  });
});

describe("微交互细节（2027-01-02 动效一轮）", () => {
  /** 这段样式是否落在最近的一个「允许动效」媒体块里：顶层块的结束是顶格的 }，媒体块的开头在其后。 */
  function inNoPreference(needle: string) {
    const at = css.indexOf(needle);
    expect(at, `样式里找不到「${needle}」`).toBeGreaterThan(0);
    const before = css.slice(0, at);
    return (
      before.lastIndexOf("@media (prefers-reduced-motion: no-preference)") >
      before.lastIndexOf("\n}\n")
    );
  }

  it("统一的时间感：transition-* 工具类默认 200ms 标准缓动，另有 out-soft / out-expo 两档，导航呼吸是 1.2s", () => {
    expect(css).toContain("--default-transition-duration: 200ms;");
    expect(css).toContain(
      "--default-transition-timing-function: cubic-bezier(0.22, 0.61, 0.36, 1);",
    );
    expect(css).toContain(
      "--ease-standard: cubic-bezier(0.22, 0.61, 0.36, 1);",
    );
    expect(css).toContain("--ease-out-soft: cubic-bezier(0.22, 1, 0.36, 1);");
    expect(css).toContain("--ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);");
    expect(css).toContain(
      "--animate-nav-pulse: nav-pulse 1.2s ease-in-out infinite;",
    );
    expect(blockAfter("@keyframes nav-pulse")).toContain("opacity: 0.45");
  });

  it("按钮按住的那一刻过渡缩短到 110ms；带 aria-haspopup 的和禁用的不在此列", () => {
    const needle = ':where([data-slot="button"]):active';
    expect(inNoPreference(needle)).toBe(true);
    const rule = blockAfter(needle);
    expect(rule).toContain("transition-duration: 110ms");
    const head = css.slice(
      css.indexOf(needle),
      css.indexOf("{", css.indexOf(needle)),
    );
    for (const excluded of [
      ":disabled",
      "[aria-disabled=",
      "[aria-haspopup]",
    ]) {
      expect(head).toContain(excluded);
    }
  });

  it("可点的卡片：过渡里带上 translate（抬起来才是滑的），抬起只在允许动效且有精确指针时，环境影走 --surface-lift", () => {
    const card = '.site-weather-content main :where(a[class*="shadow-card"])';
    const transition = mergedDeclarations(card).get("transition") ?? "";
    expect(transition).toMatch(/transform\s+0\.3s\s+var\(--ease-standard\)/);
    expect(transition).toMatch(/translate\s+0\.3s\s+var\(--ease-standard\)/);
    expect(transition).toMatch(/box-shadow\s+0\.3s\s+var\(--ease-standard\)/);
    expect(
      inNoPreference(
        '.site-weather-content main :where(a[class*="shadow-card"]:focus-visible)',
      ),
    ).toBe(true);
    expect(
      css.match(
        /@media \(hover: hover\) and \(prefers-reduced-motion: no-preference\) \{\s*\.site-weather-content main :where\(a\[class\*="shadow-card"\]:hover\) \{\s*translate: 0 -2px;/,
      ),
    ).not.toBeNull();
    // 环境影在 reduce 下也保留（纯颜色变化），触屏上被点过的 :hover 不粘住。
    const lift =
      '.site-weather-content main :where(a[class*="shadow-card"]:focus-visible),\n.site-weather-content main :where(a[class*="shadow-card"]:hover)';
    expect(blockAfter(lift)).toContain("--surface-lift: light-dark(");
    expect(css).toMatch(
      /@media \(hover: none\) \{[\s\S]{0,200}--surface-lift: 0 0 0 rgb\(0 0 0 \/ 0\);/,
    );
    // 天气表面规则把这个变量接在卡片阴影的最后，默认透明。
    expect(css).toContain(
      "var(--weather-specular), var(--weather-surface-shadow),\n      var(--surface-lift, 0 0 0 rgb(0 0 0 / 0));",
    );
  });

  it("软导航落位只动 transform：page-enter 在 no-preference 下，关键帧里没有不透明度", () => {
    const needle = ".page-enter > *";
    expect(inNoPreference(needle)).toBe(true);
    expect(blockAfter(needle)).toContain(
      "animation: page-enter 0.32s var(--ease-out-soft) both",
    );
    const frames = blockAfter("@keyframes page-enter");
    expect(frames).toContain("transform: translateY(6px)");
    expect(frames).not.toContain("opacity");
  });

  it("主题交叉淡化用 280ms 标准缓动", () => {
    const needle = "::view-transition-old(root),";
    expect(inNoPreference(needle)).toBe(true);
    const block = blockAfter("::view-transition-new(root)");
    expect(block).toContain("animation-duration: 0.28s");
    expect(block).toContain("animation-timing-function: var(--ease-standard)");
  });

  it("顶栏落影挂在顶栏底边之下、不挡点击，滚过后才出现", () => {
    const shadow = mergedDeclarations(".site-header::after");
    expect(shadow.get("position")).toBe("absolute");
    expect(shadow.get("inset")).toBe("100% 0 auto 0");
    expect(shadow.get("z-index")).toBe("-1");
    expect(shadow.get("opacity")).toBe("0");
    expect(shadow.get("pointer-events")).toBe("none");
    expect(
      mergedDeclarations(".site-header[data-scrolled]::after").get("opacity"),
    ).toBe("1");
  });

  it("<details> 展开有高度过渡：收起时高度为 0 并裁切（留 6px 给聚焦光环），打开时回到 auto", () => {
    const closed = mergedDeclarations("details::details-content");
    expect(closed.get("block-size")).toBe("0");
    expect(closed.get("overflow")).toBe("clip");
    expect(closed.get("overflow-clip-margin")).toBe("6px");
    expect(
      mergedDeclarations("details[open]::details-content").get("block-size"),
    ).toBe("auto");
    expect(inNoPreference("details::details-content {\n    transition")).toBe(
      true,
    );
    expect(
      blockAfter(
        "@media (prefers-reduced-motion: no-preference) {\n  details::details-content {",
      ),
    ).toMatch(
      /block-size 0\.32s var\(--ease-out-soft\),\s*content-visibility 0\.32s allow-discrete/,
    );
    expect(css).toContain("interpolate-size: allow-keywords;");
  });

  it("照片浮现：pending 隐着、ready 播 cover-in（状态属性在 img 上），两条都只在允许动效时生效", () => {
    const pending = '[data-slot="cover"] img[data-cover="pending"]';
    expect(inNoPreference(pending)).toBe(true);
    expect(blockAfter(pending)).toContain("opacity: 0");
    const ready = '[data-slot="cover"] img[data-cover="ready"]';
    expect(inNoPreference(ready)).toBe(true);
    expect(blockAfter(ready)).toContain(
      "animation: cover-in 0.5s var(--ease-out-soft) both",
    );
  });
});
