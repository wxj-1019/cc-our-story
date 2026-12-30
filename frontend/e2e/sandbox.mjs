// 端到端测试的三套沙箱环境：
//   couple    双人模式，数据在 .e2e/data，后端 5180、前端 3100。只读的回归用例跑在这里，演示内容从头到尾不变；
//   writer    同样是双人模式，数据在 .e2e/data-writer，后端 5182、前端 3102。会新建、修改、删除记录的用例跑在这里，
//             不然它们发出来的记录会把只读用例断言的「7 个瞬间」这类数字改掉；
//   personal  个人模式，数据在 .e2e/data-personal，后端 5181、前端 3101。
// 数据目录、密钥、端口各自独立，碰不到本机站点（5080）和真实数据；
// 后端的编译产物（.e2e/artifacts）和前端的构建产物（.next）三套共用。
import path from "node:path";
import { fileURLToPath } from "node:url";
import ports from "./ports.json" with { type: "json" };

const frontend = fileURLToPath(new URL("..", import.meta.url));

export const sandboxDir = path.join(frontend, ".e2e");
export const artifactsDir = path.join(sandboxDir, "artifacts");
export const webProject = path.join(frontend, "..", "src", "OurStory.Web");

// sharesBuild：这一套不自己构建，等 couple 那套构建完直接用它的产物。
export const profiles = {
  couple: {
    name: "couple",
    personal: false,
    sharesBuild: false,
    dataDir: path.join(sandboxDir, "data"),
    backendPort: ports.backendPort,
    frontendPort: ports.frontendPort,
  },
  writer: {
    name: "writer",
    personal: false,
    sharesBuild: true,
    dataDir: path.join(sandboxDir, "data-writer"),
    backendPort: ports.writerBackendPort,
    frontendPort: ports.writerFrontendPort,
  },
  personal: {
    name: "personal",
    personal: true,
    sharesBuild: true,
    dataDir: path.join(sandboxDir, "data-personal"),
    backendPort: ports.personalBackendPort,
    frontendPort: ports.personalFrontendPort,
  },
  // 数据副本演练：只启动一次，不能清掉复制来的数据库、配置和密钥。
  rehearsal: {
    name: "rehearsal",
    personal: false,
    sharesBuild: true,
    resetData: false,
    dataDir: path.join(sandboxDir, "data-rehearsal"),
    backendPort: ports.rehearsalBackendPort,
    frontendPort: ports.rehearsalFrontendPort,
  },
};

/** 启动脚本的第一个参数是环境名，不传就是双人模式。 */
export function profileFromArg(argv) {
  const name = argv[2] ?? "couple";
  const profile = profiles[name];
  if (!profile) {
    throw new Error(
      `未知的沙箱环境「${name}」，只有 ${Object.keys(profiles).join("、")} 这几种。`,
    );
  }
  return profile;
}

export function dotnetPath() {
  const root = process.env.DOTNET_ROOT;
  return root
    ? path.join(root, process.platform === "win32" ? "dotnet.exe" : "dotnet")
    : "dotnet";
}
