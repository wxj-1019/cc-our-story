import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const frontend = process.cwd();
const root = path.resolve(frontend, "..");
const read = (relative: string) =>
  readFileSync(path.join(root, relative), "utf8");
const readme = read("README.md");
const envExample = read(".env.example");
const gateway = read("docker/nginx/gateway.conf.template");
const compose = read("compose.yaml");

const EMPTY_NEXT_ROUTES = "__nothing_migrated_yet__";
type StageKey = "g0" | "g1" | "g2" | "g3" | "g4";
const stageKeys: readonly StageKey[] = ["g0", "g1", "g2", "g3", "g4"];

function nextOwned(routes: string, path: string) {
  if (/^\/(api|media|uploads|assets)\//.test(path) || path === "/healthz")
    return false;
  if (["/sw.js", "/manifest.webmanifest", "/favicon.ico"].includes(path))
    return false;
  if (
    path.startsWith("/_next/") ||
    path.startsWith("/fonts/") ||
    path === "/robots.txt" ||
    path === "/sitemap.xml"
  )
    return true;
  return new RegExp(`^(${routes})(/|$)`).test(path);
}

// 解析 README「迁移到 Next.js 的前端」里唯一的 G0–G4 dotenv 配置块，返回原始 NEXT_ROUTES 字符串。
function parseReadmeStageRoutes(markdown: string): Record<StageKey, string> {
  const dotenvBlocks = [
    ...markdown.matchAll(/```dotenv[^\S\r\n]*\r?\n([\s\S]*?)```/g),
  ].map((match) => match[1]);
  const stageBlocks = dotenvBlocks.filter((block) =>
    /^\s*#\s*G[0-4]\s*[：:]/m.test(block),
  );
  if (stageBlocks.length !== 1) {
    throw new Error(
      `README 应恰好有一个 G0–G4 dotenv 配置块，实际找到 ${stageBlocks.length} 个`,
    );
  }

  const raw: Partial<Record<StageKey, string>> = {};
  let pending: StageKey | undefined;
  for (const line of stageBlocks[0].split(/\r?\n/)) {
    const header = line.match(/^\s*#\s*(G[0-4])\s*[：:]/);
    if (header) {
      pending = header[1].toLowerCase() as StageKey;
      continue;
    }
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const assignment = line.match(/^\s*NEXT_ROUTES=(.*)$/);
    if (!assignment || !pending) {
      throw new Error(`无法解析的 G0–G4 dotenv 行：${line}`);
    }
    if (pending in raw) throw new Error(`阶段 ${pending} 重复配置`);
    raw[pending] = assignment[1].trim();
    pending = undefined;
  }

  const missing = stageKeys.filter((key) => !(key in raw));
  if (missing.length > 0 || pending !== undefined) {
    throw new Error(`README G0–G4 配置不完整：${missing.join(", ")}`);
  }
  return {
    g0: raw.g0 as string,
    g1: raw.g1 as string,
    g2: raw.g2 as string,
    g3: raw.g3 as string,
    g4: raw.g4 as string,
  };
}

// dotenv 里 G0 留空表示不设，compose.yaml 用 ${NEXT_ROUTES:-__nothing_migrated_yet__} 兜底。
function toEffectiveGroups(
  raw: Record<StageKey, string>,
): Record<StageKey, string> {
  return {
    g0: raw.g0 || EMPTY_NEXT_ROUTES,
    g1: raw.g1,
    g2: raw.g2,
    g3: raw.g3,
    g4: raw.g4,
  };
}

const groups: Record<StageKey, string> = {
  g0: "__nothing_migrated_yet__",
  g1: "/|/login|/moments|/album|/search|/review|/anniversaries|/robots\\.txt|/sitemap\\.xml",
  g2: "/|/login|/moments|/album|/search|/review|/anniversaries|/robots\\.txt|/sitemap\\.xml|/admin/moments|/admin/media|/admin/anniversaries|/admin/comments|/admin/settings",
  g3: "/|/login|/moments|/album|/search|/review|/anniversaries|/robots\\.txt|/sitemap\\.xml|/admin/moments|/admin/media|/admin/anniversaries|/admin/comments|/admin/settings|/affinity|/cycles|/shop|/admin/affinity|/admin/cycles|/admin/shop|/admin/atmosphere",
  g4: "/|/login|/moments|/album|/search|/review|/anniversaries|/robots\\.txt|/sitemap\\.xml|/affinity|/cycles|/shop|/tarot|/admin",
};

function sectionBetween(markdown: string, startHeading: string): string {
  const start = markdown.indexOf(startHeading);
  if (start < 0) throw new Error(`README 缺少章节：${startHeading}`);
  const rest = markdown.slice(start + startHeading.length);
  const nextH2 = rest.search(/\r?\n## /);
  return nextH2 >= 0 ? rest.slice(0, nextH2) : rest;
}

function commentLines(content: string): string {
  return content
    .split(/\r?\n/)
    .filter((line) => line.trimStart().startsWith("#"))
    .join("\n");
}

describe("部署与分组切换", () => {
  it("G0 不接管页面，API、媒体和 PWA 始终由 .NET 负责", () => {
    for (const path of ["/", "/moments", "/admin"])
      expect(nextOwned(groups.g0, path)).toBe(false);
    for (const path of [
      "/api/v1/me",
      "/media/thumb/x",
      "/uploads/x",
      "/healthz",
      "/sw.js",
    ]) {
      expect(nextOwned(groups.g4, path)).toBe(false);
    }
  });

  it("G1–G4 逐组扩大，路径边界不会误伤相似前缀", () => {
    expect(nextOwned(groups.g0, "/admin/settings")).toBe(false);
    expect(nextOwned(groups.g1, "/moments/sea")).toBe(true);
    expect(nextOwned(groups.g1, "/admin")).toBe(false);
    expect(nextOwned(groups.g1, "/admin/moments")).toBe(false);
    expect(nextOwned(groups.g1, "/admin/settings")).toBe(false);
    expect(nextOwned(groups.g2, "/admin/moments/edit/3")).toBe(true);
    expect(nextOwned(groups.g2, "/admin/settings")).toBe(true);
    expect(nextOwned(groups.g2, "/admin/settings/security")).toBe(true);
    expect(nextOwned(groups.g3, "/admin/settings")).toBe(true);
    expect(nextOwned(groups.g3, "/shop/warehouse")).toBe(true);
    expect(nextOwned(groups.g3, "/admin/atmosphere/edit")).toBe(true);
    expect(nextOwned(groups.g4, "/admin/settings")).toBe(true);

    // G1–G3 只列出明确的后台子路径，相似前缀不能误命中
    for (const routes of [groups.g1, groups.g2, groups.g3]) {
      for (const similar of [
        "/admin/settings2",
        "/admin/setting",
        "/admin/settings-old",
      ]) {
        expect(nextOwned(routes, similar)).toBe(false);
      }
    }
    // G4 的 /admin 已覆盖 /admin/ 下全部子路径，边界看 /admin 前缀本身
    for (const routes of Object.values(groups)) {
      expect(nextOwned(routes, "/admin-settings")).toBe(false);
      expect(nextOwned(routes, "/admin2")).toBe(false);
    }

    expect(nextOwned(groups.g4, "/shopping")).toBe(false);
    expect(nextOwned(groups.g1, "/shopping")).toBe(false);
    expect(() => new RegExp("^([)(/|$)")).toThrow();
  });

  it("README 的 G0–G4 dotenv 配置块与 groups 防漂移同步，G0 空值映射哨兵正则", () => {
    // parseReadmeStageRoutes 只解析 ```dotenv 围栏块内部的 NEXT_ROUTES 行
    const raw = parseReadmeStageRoutes(readme);
    const expectedFromReadme = toEffectiveGroups(raw);
    expect(groups).toEqual(expectedFromReadme);

    // G0 在 dotenv 中必须是字面空值，由 Compose 默认值兜底成 __nothing_migrated_yet__
    expect(raw.g0).toBe("");
    expect(groups.g0).toBe(EMPTY_NEXT_ROUTES);
    expect(compose).toContain(
      'NEXT_ROUTES: "${NEXT_ROUTES:-__nothing_migrated_yet__}"',
    );
    for (const key of ["g1", "g2", "g3", "g4"] as const) {
      expect(raw[key].startsWith("/")).toBe(true);
    }
  });

  it("README 将 G0 说明为回退基线（页面旧 Razor、robots/sitemap 走 Next），G1–G4 为四步推进", () => {
    const stageSection = sectionBetween(
      readme,
      "### 迁移到 Next.js 的前端（进行中）",
    );
    expect(stageSection).toContain("回退基线");
    expect(stageSection).toContain("四步");
    // G0 注释行说明页面走旧 Razor，同时 robots.txt / sitemap.xml 仍由 Next 提供
    expect(stageSection).toMatch(
      /#\s*G0[^\n]*Razor[^\n]*robots\.txt[^\n]*sitemap\.xml[^\n]*Next/,
    );
  });

  it("README 天气章节写清 Docker 配置入口、分阶段设置页与官方上游默认值", () => {
    const weatherDocs = sectionBetween(readme, "## 🌦️ 全站天气与氛围");

    // 存在数据卷 /data/ourstory.json 的 Weather 节点，不读 Weather__* 环境变量
    expect(weatherDocs).toContain("/data/ourstory.json");
    expect(weatherDocs).toContain("Weather");
    expect(weatherDocs).toContain("Weather__*");
    expect(weatherDocs).toContain("docker compose restart web");

    // 优先在后台保存：Next 设置页在 /admin/settings，G1–G4 阶段均说明是否可用/如何追加
    expect(weatherDocs).toContain("/admin/settings");
    expect(weatherDocs).toContain("|/admin/settings");
    for (const stage of ["G1", "G2", "G3", "G4"]) {
      expect(weatherDocs).toContain(stage);
    }

    // 改网关用 force-recreate，且迁移章节原有命令文本保留
    expect(weatherDocs).toContain(
      "docker compose up -d --force-recreate gateway",
    );
    expect(readme).toContain(
      "docker compose up -d --force-recreate --wait gateway",
    );

    // 只接受受信代理的 X-Forwarded-For / X-Forwarded-Proto，不接收独立 Forwarded 头
    expect(weatherDocs).toContain("X-Forwarded-For");
    expect(weatherDocs).toContain("X-Forwarded-Proto");
    expect(weatherDocs).not.toMatch(/\bForwarded\b(?!-)/);

    // 键名与官方 Open-Meteo 默认地址
    const urlLine =
      weatherDocs
        .split(/\r?\n/)
        .find((line) => line.includes("ForecastBaseUrl")) ?? "";
    expect(urlLine).toContain("ForecastBaseUrl");
    expect(urlLine).toContain("GeocodingBaseUrl");
    expect(urlLine).toContain("https://api.open-meteo.com");
    expect(urlLine).toContain("https://geocoding-api.open-meteo.com");
    expect(urlLine).not.toMatch(/fake-provider|127\.0\.0\.1/);

    // 事实 1：删除/省略键才保留默认；事实 2：空字符串 "" 与 null 都会导致请求报错/失败
    const mentionsOmitOrDelete = (line: string) =>
      /(省略|删除|移除|不写|不填|去掉)/.test(line);
    const keepsDefault =
      mentionsOmitOrDelete(urlLine) && urlLine.includes("默认");
    const failsOnEmptyOrNull = (line: string) =>
      line.includes('""') &&
      line.includes("null") &&
      /报错|失败|错误|异常|error|fail/i.test(line);
    expect(keepsDefault).toBe(true);
    expect(failsOnEmptyOrNull(urlLine)).toBe(true);
  });

  it(".env.example 与网关模板注释同步路由与天气文档提示，网关统一用 force-recreate", () => {
    for (const comments of [commentLines(envExample), commentLines(gateway)]) {
      expect(comments).toContain("/data/ourstory.json");
      expect(comments).toContain("Weather");
      expect(comments).toContain("/admin/settings");
      expect(comments).toContain(
        "docker compose up -d --force-recreate gateway",
      );
    }
    expect(gateway).not.toContain("docker compose up -d gateway");
  });

  it("新旧前台的 PWA 文件保持完全一致", () => {
    for (const name of ["sw.js", "manifest.webmanifest"]) {
      expect(read(`frontend/public/${name}`)).toBe(
        read(`src/OurStory.Web/wwwroot/${name}`),
      );
    }
    for (const name of [
      "icon-16.png",
      "icon-32.png",
      "icon-180.png",
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
    ]) {
      expect(
        readFileSync(
          path.join(frontend, "public", "assets", "icons", name),
        ).equals(
          readFileSync(
            path.join(
              root,
              "src",
              "OurStory.Web",
              "wwwroot",
              "assets",
              "icons",
              name,
            ),
          ),
        ),
      ).toBe(true);
    }
    expect(
      readFileSync(path.join(frontend, "src", "app", "favicon.ico")).equals(
        readFileSync(
          path.join(root, "src", "OurStory.Web", "wwwroot", "favicon.ico"),
        ),
      ),
    ).toBe(true);
  });

  it("Compose 传公开源，Next 不健康时仍能创建网关回退，文档用重建而不是 restart", () => {
    expect(compose).toContain(
      "NEXT_PUBLIC_SITE_ORIGIN: ${NEXT_PUBLIC_SITE_ORIGIN:",
    );
    expect(compose).toMatch(
      /frontend:\r?\n(?:\s*#.*\r?\n)*\s*condition: service_started/,
    );
    expect(read(".env.example")).toContain(
      "docker compose up -d --force-recreate gateway",
    );
    expect(gateway).toContain("~^/robots\\.txt$");
    expect(gateway).toContain("~^/sitemap\\.xml$");
    // 前台自带的字体（public/fonts）必须也走 Next：2026-12-31 上线改名时网关没路由 /fonts/，
    // 印章字体落到后端变成 404，浏览器只能回退到系统宋体。
    expect(gateway).toContain("~^/fonts/");
    expect(nextOwned(EMPTY_NEXT_ROUTES, "/fonts/xinjun-seal-700.woff2")).toBe(
      true,
    );
  });

  it("共享前端构建的就绪检查经过 Next，不再只探后端 healthz", () => {
    // 只读取已入库脚本，不读取 frontend/.e2e/ 下的本地私有文件
    const starter = read("frontend/e2e/start-frontend.mjs");
    expect(starter).toContain("frontendPort}/`");
    expect(starter).not.toContain("frontendPort}/healthz`");
  });

  it("README 手工沙箱使用已入库 start-backend/start-frontend 脚本，不再引用 sandbox-up/down", () => {
    const docs = readme;
    expect(docs).not.toContain("sandbox-up");
    expect(docs).not.toContain("sandbox-down");
    expect(docs).not.toContain(".e2e/sandbox-");
    for (const profile of ["couple", "writer", "personal", "rehearsal"]) {
      expect(docs).toContain(`node e2e/start-backend.mjs ${profile}`);
      expect(docs).toContain(`node e2e/start-frontend.mjs ${profile}`);
    }
    expect(docs).toContain("webServer");
  });
});
