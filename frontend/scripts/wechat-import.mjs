#!/usr/bin/env node
import path from "node:path";
import process from "node:process";
import { Writable } from "node:stream";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import {
  hasWechatImportFailures,
  parseWechatCliArgs,
  WECHAT_CLI_HELP,
} from "../src/features/admin/media/wechat-cli-options.ts";
import { createBrowserImageDecoder } from "../src/features/admin/media/wechat-image-decoder.ts";
import {
  groupCandidates,
  scanWechatDirectory,
} from "../src/features/admin/media/wechat-import.ts";

const frontendDir = fileURLToPath(new URL("../", import.meta.url));
const projectDir = path.resolve(frontendDir, "..");
const workspaceDir = path.resolve(projectDir, "..");
const defaults = {
  sourceDir: path.join(workspaceDir, "wechat-export"),
  manifestDir: path.join(workspaceDir, ".tmp", "wechat-import"),
  tempDir: path.join(workspaceDir, ".tmp", "wechat-import", "converted"),
  localUploadsRoot: path.join(
    projectDir,
    "src",
    "OurStory.Web",
    "App_Data",
    "uploads",
  ),
};

function errorMessage(error) {
  return error instanceof Error && error.message
    ? error.message
    : String(error);
}

function printablePath(rootDir, filePath) {
  const relative = path.relative(rootDir, filePath);
  return relative && !relative.startsWith("..")
    ? relative
    : path.basename(filePath);
}

function printScan(report, groups) {
  const { stats } = report;
  console.log("\n扫描结果（源文件只读）");
  console.log(`  文件：${stats.total}`);
  console.log(`  可导入：${stats.importable}`);
  console.log(`  重复：${stats.duplicate}`);
  console.log(`  跳过：${stats.skipped}`);
  console.log(
    `  失败：${stats.corrupted}（含 HEIC 转换失败 ${stats.conversionFailed}）`,
  );
  console.log(`  目录读取错误：${stats.directoryErrors}`);
  console.log(
    `  可导入大小：${(stats.importableBytes / 1024 / 1024).toFixed(2)} MiB`,
  );

  const failures = [
    ...report.corrupted.map((item) => ({
      path: printablePath(report.rootDir, item.path),
      message: item.error,
    })),
    ...report.directoryErrors.map((item) => ({
      path: printablePath(report.rootDir, item.path),
      message: item.error,
    })),
  ];
  for (const failure of failures.slice(0, 20)) {
    console.log(`  [失败] ${failure.path}：${failure.message}`);
  }
  if (failures.length > 20) {
    console.log(`  另有 ${failures.length - 20} 条失败未展开。`);
  }

  console.log("\n草稿分组预览");
  if (groups.length === 0) console.log("  （没有可导入图片）");
  for (const group of groups) {
    console.log(`  ${group.title}：${group.items.length} 张`);
  }
}

async function askCredentials() {
  let userName = process.env.OURSTORY_ADMIN_USERNAME?.trim() ?? "";
  let password = process.env.OURSTORY_ADMIN_PASSWORD ?? "";
  if (!process.stdin.isTTY && (!userName || !password)) {
    throw new Error(
      "非交互执行需要仅为本次进程提供管理员环境变量；交互执行可直接输入登录名与口令。",
    );
  }
  if (userName && password) return { userName, password };

  let muted = false;
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (!muted) process.stdout.write(chunk, encoding);
      callback();
    },
  });
  const readline = createInterface({
    input: process.stdin,
    output,
    terminal: true,
  });
  try {
    if (!userName)
      userName = (await readline.question("管理员登录名：")).trim();
    if (!password) {
      process.stdout.write("管理员口令：");
      muted = true;
      password = await readline.question("");
      muted = false;
      process.stdout.write("\n");
    }
  } finally {
    muted = false;
    readline.close();
  }
  if (!userName || !password) throw new Error("管理员登录名和口令不能为空。");
  return { userName, password };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    console.log(WECHAT_CLI_HELP);
    return;
  }
  const options = parseWechatCliArgs(argv, defaults);
  const decoder = await createBrowserImageDecoder({
    channel: options.browserChannel,
    headless: true,
  });
  let report;
  let client;
  let credentials;
  try {
    report = await scanWechatDirectory(options.sourceDir, {
      validate: decoder.validate,
      convertHeic: decoder.convertHeic,
      tempDir: options.tempDir,
      ...(options.group ? { groupName: options.group } : {}),
    });
    const selected = options.limit
      ? report.candidates.slice(0, options.limit)
      : report.candidates;
    const groups = groupCandidates(selected, {
      rootDir: report.rootDir,
      ...(options.group ? { groupName: options.group } : {}),
    });
    printScan(report, groups);
    if (options.dryRun) {
      console.log("\n当前为只读预览，未登录、未上传、未创建草稿。");
      return;
    }

    const { WechatApiClient } =
      await import("../src/features/admin/media/wechat-import-client.ts");
    const { importWechatGroups } =
      await import("../src/features/admin/media/wechat-import-runner.ts");
    credentials = await askCredentials();
    client = await WechatApiClient.create({ baseUrl: options.baseUrl });
    await client.login(credentials.userName, credentials.password);
    credentials.password = "";
    if (process.env.OURSTORY_ADMIN_PASSWORD) {
      process.env.OURSTORY_ADMIN_PASSWORD = "";
    }

    const summary = await importWechatGroups(groups, {
      origin: options.origin,
      manifestPath: options.manifestPath,
      client,
      momentDate: options.momentDate,
      ...(options.uploadsRoot ? { uploadsRoot: options.uploadsRoot } : {}),
      onProgress: (message) => console.log(message),
    });
    console.log("\n导入完成摘要");
    console.log(JSON.stringify(summary, null, 2));
    if (hasWechatImportFailures(summary)) process.exitCode = 2;
  } finally {
    if (credentials) credentials.password = "";
    if (process.env.OURSTORY_ADMIN_PASSWORD) {
      process.env.OURSTORY_ADMIN_PASSWORD = "";
    }
    if (client) await client.dispose();
    if (report) await report.cleanup();
    await decoder.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(`\n微信导入未完成：${errorMessage(error)}`);
  process.exitCode = 1;
}
