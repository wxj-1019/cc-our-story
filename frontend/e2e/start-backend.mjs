// 启动只给端到端测试用的后端。用法：node e2e/start-backend.mjs [couple|writer|personal]
//
// 数据目录、端口、构建产物全部独立，见 e2e/sandbox.mjs：
//   - OURSTORY_DATA_DIR 指向沙箱里的数据目录，数据库、附件、密钥都是一套全新的，碰不到真实数据；
//   - --artifacts-path 把编译产物放到 .e2e/artifacts，本机站点开着也不会锁文件。
//
// 由 playwright.config.ts 的 webServer 启动，进程随测试结束一起被结束。
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import {
  artifactsDir,
  dotnetPath,
  profileFromArg,
  sandboxDir,
  webProject,
} from "./sandbox.mjs";
import ports from "./ports.json" with { type: "json" };

const profile = profileFromArg(process.argv);
const origin = `http://127.0.0.1:${profile.backendPort}`;
const marker = path.join(sandboxDir, "sandbox.json");

// 只清空带标记的沙箱目录：标记不在就说明这个位置不是我们建的，宁可报错也不动。
if (existsSync(sandboxDir) && !existsSync(marker)) {
  throw new Error(
    `${sandboxDir} 已存在但没有沙箱标记，拒绝把它当作测试数据目录。`,
  );
}
if (profile.resetData !== false) {
  rmSync(profile.dataDir, { recursive: true, force: true });
  mkdirSync(profile.dataDir, { recursive: true });

  // 空库首次启动时按这份配置创建两个账号，口令固定，供测试登录。
  const accounts = JSON.parse(
    readFileSync(new URL("./accounts.json", import.meta.url), "utf8"),
  );
  writeFileSync(
    path.join(profile.dataDir, "ourstory.json"),
    JSON.stringify(
      {
        Site: {
          Seed: {
            BoyUserName: accounts.boy.userName,
            BoyPassword: accounts.boy.password,
            GirlUserName: accounts.girl.userName,
            GirlPassword: accounts.girl.password,
          },
          // 空库启动时写入一组演示内容（只在开发环境生效）。首页、列表、详情的测试都看这批数据。
          DemoSeed: true,
        },
        Weather: {
          Enabled: true,
          DefaultCity: profile.personal ? "雪夜城" : "",
          BoyCity: profile.personal ? "" : "晴天市",
          GirlCity: profile.personal ? "" : "雪夜城",
          AmbientEnabled: true,
          NearbyEnabled: true,
          AnimationIntensity: "Subtle",
          ForecastBaseUrl: `http://127.0.0.1:${ports.weatherProviderPort}`,
          GeocodingBaseUrl: `http://127.0.0.1:${ports.weatherProviderPort}`,
        },
      },
      null,
      2,
    ),
  );
} else if (!existsSync(path.join(profile.dataDir, "ourstory.db"))) {
  throw new Error(
    `${profile.dataDir} 里没有复制好的 ourstory.db，拒绝启动空演练环境。`,
  );
}

writeFileSync(
  marker,
  JSON.stringify({ purpose: "playwright-e2e-sandbox" }, null, 2),
);

const dotnet = dotnetPath();

// 先编译（增量），再直接运行编译出来的程序，而不是 dotnet run：
// 这样进程树只有一层，个人模式那套要中途停掉重来时，不会留下一个还占着端口的子进程。
//
// 三套环境是一起启动的，而编译产物共用一份，同时往同一批文件里写会撞上：
// 谁先拿到这把锁谁编译，其余的等它放锁，再做一次增量编译（没有改动时几秒钟）。
const buildLock = path.join(sandboxDir, "backend-build.lock");
const buildStatus = await withBuildLock(
  () =>
    spawnSync(
      dotnet,
      [
        "build",
        webProject,
        "--nologo",
        "--verbosity",
        "quiet",
        "--artifacts-path",
        artifactsDir,
      ],
      { stdio: "inherit" },
    ).status ?? 1,
);
if (buildStatus !== 0) process.exit(buildStatus);

async function withBuildLock(work) {
  for (const started = Date.now(); ; await sleep(500)) {
    try {
      writeFileSync(buildLock, String(process.pid), { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (lockIsStale()) {
        rmSync(buildLock, { force: true });
        continue;
      }
      if (Date.now() - started > 300_000) {
        throw new Error("等另一套环境把后端编完，等得太久了。");
      }
      continue;
    }
    try {
      return await work();
    } finally {
      releaseBuildLock();
    }
  }
}

// 放锁时认一下是不是自己那把：万一编译太久，锁被别人当成过期的接手了，别把人家的锁删掉。
function releaseBuildLock() {
  try {
    if (readFileSync(buildLock, "utf8") === String(process.pid)) {
      rmSync(buildLock, { force: true });
    }
  } catch {
    // 锁已经不在了，不用放。
  }
}

// 上一轮没跑完留下的锁：锁里写着拿锁的进程号，那个进程已经不在了，或者锁放了十分钟以上，就是过期的。
function lockIsStale() {
  try {
    if (Date.now() - statSync(buildLock).mtimeMs > 10 * 60_000) return true;
    const owner = Number(readFileSync(buildLock, "utf8"));
    if (!Number.isInteger(owner)) return true;
    process.kill(owner, 0);
    return false;
  } catch {
    // 查不到那个进程 = 过期；锁文件已经被别人拿走或删掉 = 也当过期，回去重新抢。
    return true;
  }
}

const assembly = path.join(
  artifactsDir,
  "bin",
  "OurStory.Web",
  "debug",
  "OurStory.Web.dll",
);

// 和 dotnet run 一样，工作目录是项目目录，静态文件和内容根目录才找得到。
function start() {
  return spawn(dotnet, [assembly], {
    cwd: webProject,
    stdio: "inherit",
    env: {
      ...process.env,
      OURSTORY_DATA_DIR: profile.dataDir,
      ASPNETCORE_ENVIRONMENT: "Development",
      ASPNETCORE_URLS: origin,
    },
  });
}

if (profile.personal) {
  // 站点模式存在数据库里，演示内容又是后端启动时才写进去的，所以分两步：
  // 先用空库启动一次把演示内容写好，停掉，把站点切到个人模式，再正式启动。
  const first = start();
  let exited = false;
  first.on("exit", () => {
    exited = true;
  });
  const deadline = Date.now() + 120_000;
  let healthy = false;
  while (!healthy) {
    if (exited) throw new Error("写入演示内容的后端提前退出了。");
    if (Date.now() > deadline) throw new Error("后端在限定时间内没有起来。");
    try {
      healthy = (await fetch(`${origin}/healthz`)).ok;
    } catch {
      // 还没监听，稍后再试。
    }
    if (!healthy) await sleep(500);
  }
  // 健康检查能通过，说明启动流程（含演示内容）已经走完。
  first.kill();
  while (!exited) await sleep(100);
  while (await isListening(origin)) await sleep(100);

  const database = new DatabaseSync(path.join(profile.dataDir, "ourstory.db"));
  try {
    const { changes } = database
      .prepare(
        "UPDATE settings SET Value = '1' WHERE Key = 'site.personalMode'",
      )
      .run();
    if (changes !== 1) {
      throw new Error(
        `把站点切到个人模式时改动了 ${changes} 行，应当正好是 1 行。`,
      );
    }
  } finally {
    database.close();
  }
  console.log("已把这套沙箱切到个人模式。");
}

const child = start();

// 后端被结束或自己退出时，这个包装进程跟着退出，Playwright 才知道服务停了。
child.on("exit", (code) => process.exit(code ?? 1));
child.on("error", (error) => {
  console.error("后端启动失败：", error);
  process.exit(1);
});

async function isListening(target) {
  try {
    await fetch(`${target}/healthz`);
    return true;
  } catch {
    return false;
  }
}
