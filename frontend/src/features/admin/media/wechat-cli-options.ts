import path from "node:path";
import { assertSafeApiBaseUrl } from "./wechat-import-client.ts";

export type WechatImportOrigin = "local" | "production";

export interface WechatCliDefaults {
  sourceDir: string;
  manifestDir: string;
  tempDir: string;
  localUploadsRoot: string;
  localBaseUrl?: string;
  now?: Date;
}

export interface WechatCliOptions {
  command: "scan" | "import";
  origin: WechatImportOrigin;
  sourceDir: string;
  baseUrl: string;
  manifestPath: string;
  tempDir: string;
  uploadsRoot?: string;
  group?: string;
  limit?: number;
  momentDate: string;
  browserChannel: string;
  dryRun: boolean;
  publishDraft: boolean;
  confirmProductionBackup: boolean;
}

export const WECHAT_CLI_HELP = `微信官方导出照片导入（源文件只读）

用法：
  npm run wechat:import -- scan [--dir 目录] [--group 组名]
  npm run wechat:import -- import --publish-draft [--limit 3]

scan 只扫描并预览；import 未指定 --publish-draft 时仍为 dry-run。
--publish-draft 只保存草稿（不是公开发布），并显式关闭评论。
登录名和密码仅在执行时交互输入，不通过命令行参数提供。

参数：
  --dir 目录                  官方导出目录
  --origin local|production  环境，清单彼此隔离
  --base-url 地址             本地 API 或生产 SSH 隧道回环地址
  --manifest 文件             自定义清单路径
  --uploads-root 目录         同机本地驱动的 uploads 根目录
  --temp-dir 目录             HEIC 临时转换目录（不能在导出目录内）
  --group 组名                覆盖自动目录分组
  --limit N                   仅处理排序后的前 N 个候选
  --moment-date YYYY-MM-DD    草稿导入日期，默认中国时区今天
  --browser-channel 名称      浏览器通道，默认 msedge
  --dry-run                   只预览，不写网站
  --publish-draft             实际逐张上传并创建/更新草稿
  --confirm-production-backup 确认生产备份已在执行前验证
`;

export function hasWechatImportFailures(summary: {
  failed: number;
  failedGroups?: number;
}): boolean {
  return summary.failed > 0 || (summary.failedGroups ?? 0) > 0;
}

function todayInShanghai(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

function validMomentDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isLoopback(baseUrl: string): boolean {
  const hostname = new URL(baseUrl).hostname;
  return (
    hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]"
  );
}

export function parseWechatCliArgs(
  argv: readonly string[],
  defaults: WechatCliDefaults,
): WechatCliOptions {
  const command = argv[0];
  if (command !== "scan" && command !== "import") {
    throw new Error("命令必须是 scan 或 import；--help 可查看用法。");
  }

  let origin: WechatImportOrigin = "local";
  let sourceDir = defaults.sourceDir;
  let rawBaseUrl = "";
  let baseUrlExplicit = false;
  let manifestPath = "";
  let tempDir = defaults.tempDir;
  let uploadsRoot: string | undefined;
  let uploadsRootExplicit = false;
  let group: string | undefined;
  let limit: number | undefined;
  let momentDate = todayInShanghai(defaults.now ?? new Date());
  let browserChannel = "msedge";
  let dryRun = true;
  let publishDraft = false;
  let publishExplicit = false;
  let dryRunExplicit = false;
  let confirmProductionBackup = false;

  const valueAfter = (index: number, flag: string): string => {
    const value = argv[index + 1];
    if (
      value === undefined ||
      value.startsWith("--") ||
      value.trim().length === 0
    ) {
      throw new Error(`${flag} 缺少非空参数值。`);
    }
    return value;
  };

  for (let index = 1; index < argv.length; index += 1) {
    const flag = argv[index];
    switch (flag) {
      case "--origin": {
        const value = valueAfter(index++, flag);
        if (value !== "local" && value !== "production") {
          throw new Error("--origin 只能是 local 或 production。");
        }
        origin = value;
        break;
      }
      case "--dir":
        sourceDir = valueAfter(index++, flag);
        break;
      case "--base-url":
        rawBaseUrl = valueAfter(index++, flag);
        baseUrlExplicit = true;
        break;
      case "--manifest":
        manifestPath = valueAfter(index++, flag);
        break;
      case "--temp-dir":
        tempDir = valueAfter(index++, flag);
        break;
      case "--uploads-root":
        uploadsRoot = valueAfter(index++, flag);
        uploadsRootExplicit = true;
        break;
      case "--group": {
        const value = valueAfter(index++, flag).trim();
        if (!value) throw new Error("--group 不能为空。");
        group = value;
        break;
      }
      case "--limit": {
        const value = Number(valueAfter(index++, flag));
        if (!Number.isSafeInteger(value) || value < 1 || value > 100_000) {
          throw new Error("--limit 必须是 1 到 100000 的整数。");
        }
        limit = value;
        break;
      }
      case "--moment-date": {
        const value = valueAfter(index++, flag);
        if (!validMomentDate(value)) {
          throw new Error("--moment-date 必须是真实的 YYYY-MM-DD 日期。");
        }
        momentDate = value;
        break;
      }
      case "--browser-channel":
        browserChannel = valueAfter(index++, flag).trim();
        if (!browserChannel) throw new Error("--browser-channel 不能为空。");
        break;
      case "--dry-run":
        dryRunExplicit = true;
        dryRun = true;
        break;
      case "--publish-draft":
        publishExplicit = true;
        publishDraft = true;
        dryRun = false;
        break;
      case "--confirm-production-backup":
        confirmProductionBackup = true;
        break;
      default:
        if (flag.startsWith("--")) {
          const flagName = flag.includes("=")
            ? flag.slice(0, flag.indexOf("="))
            : flag;
          throw new Error(`不支持的参数：${flagName}`);
        }
        throw new Error("存在无法识别的位置参数；请使用 --help 查看用法。");
    }
  }

  if (publishExplicit && dryRunExplicit) {
    throw new Error("--publish-draft 与 --dry-run 不能同时使用。");
  }
  if (command === "scan" && publishExplicit) {
    throw new Error("scan 始终只读，不能使用 --publish-draft。");
  }
  if (origin === "production" && uploadsRootExplicit) {
    throw new Error(
      "生产导入不能假定宿主机 uploads 路径，请通过 API 与近期媒体对账。",
    );
  }

  const localBaseUrl = defaults.localBaseUrl ?? "http://127.0.0.1:5080";
  if (!baseUrlExplicit && origin === "local") rawBaseUrl = localBaseUrl;
  let baseUrl = "";
  try {
    baseUrl = rawBaseUrl ? assertSafeApiBaseUrl(rawBaseUrl) : "";
  } catch (error) {
    if (origin === "production" && rawBaseUrl) {
      throw new Error(
        "生产导入仅接受 SSH 隧道的回环地址，不直接连接公网站点。",
      );
    }
    throw error;
  }
  if (origin === "production" && baseUrl && !isLoopback(baseUrl)) {
    throw new Error("生产导入仅接受 SSH 隧道的回环地址，不直接连接公网站点。");
  }
  if (origin === "production" && publishDraft) {
    if (!baseUrl)
      throw new Error("生产实际导入必须显式提供 --base-url SSH 隧道地址。");
    if (!confirmProductionBackup) {
      throw new Error(
        "生产实际导入前必须验证备份并传 --confirm-production-backup。",
      );
    }
  }

  if (
    origin === "local" &&
    !uploadsRootExplicit &&
    baseUrl === assertSafeApiBaseUrl(localBaseUrl)
  ) {
    uploadsRoot = defaults.localUploadsRoot;
  }

  return {
    command,
    origin,
    sourceDir: path.resolve(sourceDir),
    baseUrl,
    manifestPath: path.resolve(
      manifestPath || path.join(defaults.manifestDir, `${origin}.json`),
    ),
    tempDir: path.resolve(tempDir),
    ...(uploadsRoot ? { uploadsRoot: path.resolve(uploadsRoot) } : {}),
    ...(group !== undefined ? { group } : {}),
    ...(limit !== undefined ? { limit } : {}),
    momentDate,
    browserChannel,
    dryRun: command === "scan" ? true : dryRun,
    publishDraft: command === "import" && publishDraft,
    confirmProductionBackup,
  };
}
