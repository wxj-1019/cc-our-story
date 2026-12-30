import { defineConfig, devices } from "@playwright/test";
import ports from "./e2e/ports.json";

// 端到端测试用完全独立的环境：后端和前端各占一个端口，数据在 frontend/.e2e/ 下。
// 不占用本机开发用的 5080 / 3000，也碰不到真实数据。启动方式见 e2e/start-*.mjs。
//
// 有三套环境，见 e2e/sandbox.mjs：
//   couple    双人模式。只读的回归用例跑在这里，演示内容从头到尾不变；
//   writer    也是双人模式。会新建、修改、删除记录的用例跑在这里，
//             不然它们发出来的记录会把只读用例断言的「7 个瞬间」这类数字改掉；
//   personal  个人模式。只跑文件名以 .personal.spec.ts 结尾的测试，项目名以 personal- 开头。
const baseURL = `http://127.0.0.1:${ports.frontendPort}`;
const backendOrigin = `http://127.0.0.1:${ports.backendPort}`;
const writeBaseURL = `http://127.0.0.1:${ports.writerFrontendPort}`;
const writeBackendOrigin = `http://127.0.0.1:${ports.writerBackendPort}`;
const personalBaseURL = `http://127.0.0.1:${ports.personalFrontendPort}`;
const personalBackendOrigin = `http://127.0.0.1:${ports.personalBackendPort}`;

// 默认用 Playwright 自带的 Chromium。机器上没装、又不想再下一份时，
// 可以设 PLAYWRIGHT_CHANNEL=msedge（或 chrome）复用已装的浏览器；CI 上不用设。
const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;

const ci = !!process.env.CI;

// 会往沙箱里写东西的测试：新建、修改、删除记录，留言，心动，答题和出题。
// 新增这类测试时放进这几个文件，或者把文件名加进来；写只读用例时不要往沙箱里写。
const writing =
  /(admin(?:-[a-z]+)?|comments|heartbeat|affinity|cycles|shop)\.spec\.ts$/;
const personal = /personal\.spec\.ts$/;

// 用 --project 只选了其中一套环境的项目时，不必把另外两套也拉起来。
const selected = process.argv.flatMap((argument, index, all) => {
  if (argument === "--project" || argument === "-p") return [all[index + 1]];
  if (argument.startsWith("--project=")) return [argument.slice(10)];
  return [];
});
const wantsAll = selected.length === 0;
const wantsPersonal =
  wantsAll || selected.some((name) => name.includes("personal"));
const wantsWriter = wantsAll || selected.some((name) => name.includes("write"));

const timeout = 300_000;

export default defineConfig({
  testDir: "./e2e",
  // e2e/ 里放的是启动脚本和夹具，不是测试。
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  // 本机开发时并发压到 4 个：默认按逻辑核数的一半开（这台机器是 10 个），
  // 10 个 Edge 实例同时启动会把提交内存吃满，个别实例直接起不来（报 browserType.launch 失败）。CI 上按默认。
  workers: ci ? undefined : 4,
  forbidOnly: ci,
  retries: ci ? 2 : 0,
  reporter: ci
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    trace: "on-first-retry",
  },
  projects: [
    // 鼠标环境；断点行为由各测试自己指定视口宽度。
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"], channel },
      testIgnore: [personal, writing],
    },
    // 触屏环境：抽屉、悬停和触控目标在这一套下才算数。
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"], channel },
      testIgnore: [personal, writing],
    },
    // 写操作的用例：同样的两种环境，指向第三套沙箱。
    {
      name: "write-desktop-chromium",
      use: { ...devices["Desktop Chrome"], channel, baseURL: writeBaseURL },
      testMatch: writing,
    },
    {
      name: "write-mobile-chromium",
      use: { ...devices["Pixel 7"], channel, baseURL: writeBaseURL },
      testMatch: writing,
    },
    // 个人模式：同样的两种环境，指向第二套沙箱。
    {
      name: "personal-desktop-chromium",
      use: { ...devices["Desktop Chrome"], channel, baseURL: personalBaseURL },
      testMatch: personal,
    },
    {
      name: "personal-mobile-chromium",
      use: { ...devices["Pixel 7"], channel, baseURL: personalBaseURL },
      testMatch: personal,
    },
  ],
  webServer: [
    {
      command: "node e2e/fake-weather.mjs",
      url: `http://127.0.0.1:${ports.weatherProviderPort}/healthz`,
      reuseExistingServer: !ci,
      timeout: 30_000,
    },
    {
      command: "node e2e/start-backend.mjs couple",
      url: `${backendOrigin}/healthz`,
      reuseExistingServer: !ci,
      // 第一次要把后端完整编译一遍，给足时间。
      timeout,
    },
    {
      // 每次都重新构建，再以线上的方式启动 standalone 产物：没有开发态遮罩，首屏也不用现编译。
      command: "node e2e/start-frontend.mjs couple",
      url: baseURL,
      reuseExistingServer: !ci,
      timeout,
    },
    // 另外两套排在后面：它们复用上面构建好的前后端产物。
    ...(wantsWriter
      ? [
          {
            command: "node e2e/start-backend.mjs writer",
            url: `${writeBackendOrigin}/healthz`,
            reuseExistingServer: !ci,
            timeout,
          },
          {
            command: "node e2e/start-frontend.mjs writer",
            url: writeBaseURL,
            reuseExistingServer: !ci,
            timeout,
          },
        ]
      : []),
    ...(wantsPersonal
      ? [
          {
            command: "node e2e/start-backend.mjs personal",
            url: `${personalBackendOrigin}/healthz`,
            reuseExistingServer: !ci,
            timeout,
          },
          {
            command: "node e2e/start-frontend.mjs personal",
            url: personalBaseURL,
            reuseExistingServer: !ci,
            timeout,
          },
        ]
      : []),
  ],
});
