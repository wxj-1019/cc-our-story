// 以生产环境的方式启动前端：Next 的 standalone 产物，而不是 next start。
// 用法：node e2e/start-frontend.mjs [couple|writer|personal]
//
// 和 docker/frontend.Dockerfile 做的是同样的三步：构建、把 static 和 public 放回产物目录、node server.js。
// 这样端到端测试跑的就是线上真正会跑的那个入口。
// 只有 couple 那一套真的构建；其余两套等它起来后，用同一份产物换个端口启动（见 e2e/sandbox.mjs）。
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { profiles, profileFromArg } from "./sandbox.mjs";

const profile = profileFromArg(process.argv);
const frontend = fileURLToPath(new URL("..", import.meta.url));
const nextDir = path.join(frontend, ".next");
const standalone = path.join(nextDir, "standalone");
const baseURL = `http://127.0.0.1:${profile.frontendPort}`;
const backendOrigin = `http://127.0.0.1:${profile.backendPort}`;

if (profile.sharesBuild) {
  // 这一套复用 couple 那套的构建产物：后端地址是启动时才读的（src/proxy.ts）。
  // 要等那边的服务真的起来，不能只等产物文件出现：构建过程中产物目录会被整个重写，
  // 而上一轮留下的旧产物一直都在，照它启动的话，构建一收尾这个服务就找不到自己的代码块了。
  const built = `http://127.0.0.1:${profiles.couple.frontendPort}/`;
  const deadline = Date.now() + 300_000;
  while (!(await isUp(built))) {
    if (Date.now() > deadline)
      throw new Error("等不到 couple 那套的前端起来。");
    await sleep(500);
  }
} else {
  // npm 在 Windows 上是 npm.cmd，必须经由 shell 调用。
  // BACKEND_ORIGIN 在构建时也要给：next.config.ts 里那条兜底转发（还没迁移的旧页面）的目标地址在构建时就定死了，
  // 只在启动时给的话它还指着默认的 5080。
  const build = spawnSync("npm run build", {
    cwd: frontend,
    stdio: "inherit",
    shell: true,
    env: {
      ...process.env,
      BACKEND_ORIGIN: `http://127.0.0.1:${profiles.couple.backendPort}`,
    },
  });
  if (build.status !== 0) process.exit(build.status ?? 1);

  // standalone 产物只带服务端代码；静态资源和 public 要自己放回去。
  // 只有构建的那一套做这件事：几套同时往同一个目录里拷，会删掉对方刚拷进去的文件。
  for (const [from, to] of [
    [path.join(nextDir, "static"), path.join(standalone, ".next", "static")],
    [path.join(frontend, "public"), path.join(standalone, "public")],
  ]) {
    if (!existsSync(from)) continue;
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true });
  }
}

// HOSTNAME 在容器里默认是主机名，不显式设成地址的话服务会监听不到的网卡。
const server = spawn(process.execPath, ["server.js"], {
  cwd: standalone,
  stdio: "inherit",
  env: {
    ...process.env,
    PORT: String(profile.frontendPort),
    HOSTNAME: "127.0.0.1",
    BACKEND_ORIGIN: backendOrigin,
    NEXT_PUBLIC_SITE_ORIGIN: process.env.NEXT_PUBLIC_SITE_ORIGIN ?? baseURL,
  },
});

// 服务进程被结束或自己退出时，这个包装进程跟着退出，Playwright 才知道服务停了。
server.on("exit", (code) => process.exit(code ?? 1));
server.on("error", (error) => {
  console.error("前端启动失败：", error);
  process.exit(1);
});

async function isUp(target) {
  try {
    return (await fetch(target)).ok;
  } catch {
    return false;
  }
}
