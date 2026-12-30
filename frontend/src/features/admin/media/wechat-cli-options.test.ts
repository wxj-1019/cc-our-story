// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  hasWechatImportFailures,
  parseWechatCliArgs,
  WECHAT_CLI_HELP,
} from "./wechat-cli-options";

const defaults = {
  sourceDir: "D:/A_project/wechat-export",
  manifestDir: "D:/A_project/.tmp/wechat-import",
  tempDir: "D:/A_project/.tmp/wechat-import/converted",
  localUploadsRoot:
    "D:/A_project/cc-our-story/src/OurStory.Web/App_Data/uploads",
  now: new Date("2026-12-29T16:30:00.000Z"),
};

describe("微信导入 CLI 参数", () => {
  it("scan 默认只读，使用官方导出目录和本地 origin", () => {
    const options = parseWechatCliArgs(["scan"], defaults);
    expect(options).toMatchObject({
      command: "scan",
      origin: "local",
      dryRun: true,
      publishDraft: false,
      sourceDir: path.resolve(defaults.sourceDir),
      manifestPath: path.join(defaults.manifestDir, "local.json"),
      momentDate: "2026-12-30",
    });
  });

  it("import 默认 dry-run；显式 --publish-draft 才创建草稿", () => {
    expect(parseWechatCliArgs(["import"], defaults)).toMatchObject({
      dryRun: true,
      publishDraft: false,
    });
    expect(
      parseWechatCliArgs(["import", "--publish-draft"], defaults),
    ).toMatchObject({ dryRun: false, publishDraft: true });
  });

  it("解析组、数量、日期、临时目录和上传目录", () => {
    const options = parseWechatCliArgs(
      [
        "import",
        "--group",
        "  官方导出  ",
        "--limit",
        "3",
        "--moment-date",
        "2024-02-29",
        "--temp-dir",
        "./converted",
        "--uploads-root",
        "./sandbox-uploads",
      ],
      defaults,
    );
    expect(options).toMatchObject({
      group: "官方导出",
      limit: 3,
      momentDate: "2024-02-29",
      tempDir: path.resolve("./converted"),
      uploadsRoot: path.resolve("./sandbox-uploads"),
    });
  });

  it("本地默认直连5080才自动使用真实uploads索引；自定义端口不混用", () => {
    expect(parseWechatCliArgs(["import"], defaults).uploadsRoot).toBe(
      path.resolve(defaults.localUploadsRoot),
    );
    expect(
      parseWechatCliArgs(
        ["import", "--base-url", "http://127.0.0.1:5199"],
        defaults,
      ).uploadsRoot,
    ).toBeUndefined();
  });

  it("local 与 production 默认清单严格分开", () => {
    expect(
      parseWechatCliArgs(
        [
          "scan",
          "--origin",
          "production",
          "--base-url",
          "http://127.0.0.1:15080",
        ],
        defaults,
      ).manifestPath,
    ).toBe(path.join(defaults.manifestDir, "production.json"));
  });

  it("生产实际导入要求回环SSH隧道和备份确认", () => {
    expect(
      parseWechatCliArgs(
        [
          "import",
          "--origin",
          "production",
          "--base-url",
          "http://127.0.0.1:15080",
          "--publish-draft",
          "--confirm-production-backup",
        ],
        defaults,
      ),
    ).toMatchObject({ origin: "production", publishDraft: true });
    expect(() =>
      parseWechatCliArgs(
        ["import", "--origin", "production", "--publish-draft"],
        defaults,
      ),
    ).toThrow(/base-url|隧道/);
    expect(() =>
      parseWechatCliArgs(
        [
          "import",
          "--origin",
          "production",
          "--base-url",
          "http://127.0.0.1:15080",
          "--publish-draft",
        ],
        defaults,
      ),
    ).toThrow(/备份/);
  });

  it("生产拒绝公网地址，即使公网明文HTTP也不例外", () => {
    for (const baseUrl of ["http://49.234.190.85", "https://49.234.190.85"]) {
      expect(() =>
        parseWechatCliArgs(
          ["scan", "--origin", "production", "--base-url", baseUrl],
          defaults,
        ),
      ).toThrow(/隧道|回环/);
    }
  });

  it.each([
    ["unknown"],
    ["import", "--limit", "0"],
    ["import", "--limit", "1.5"],
    ["import", "--group", " "],
    ["import", "--moment-date", "2023-02-29"],
    ["import", "--moment-date", "2026-12-30T00:00:00"],
    ["import", "--publish-draft", "--dry-run"],
    ["scan", "--publish-draft"],
    ["import", "--origin", "other"],
    ["import", "--base-url"],
    ["import", "--base-url", ""],
    ["import", "--dir", ""],
    ["import", "--dir", "   "],
    ["import", "--uploads-root", ""],
    [
      "import",
      "--origin",
      "production",
      "--base-url",
      " ",
      "--publish-draft",
      "--confirm-production-backup",
    ],
  ])("拒绝无效参数：%s", (...argv: string[]) => {
    expect(() => parseWechatCliArgs(argv, defaults)).toThrow();
  });

  it("凭据参数不被接受，错误不回显秘密值", () => {
    const run = () =>
      parseWechatCliArgs(
        ["import", "--password", "do-not-echo-this-value"],
        defaults,
      );
    expect(run).toThrow(/--password/);
    expect(run).not.toThrow(/do-not-echo-this-value/);

    const equalsPassword = () =>
      parseWechatCliArgs(
        ["import", "--password=do-not-echo-this-value"],
        defaults,
      );
    expect(equalsPassword).toThrow(/--password/);
    expect(equalsPassword).not.toThrow(/do-not-echo-this-value/);

    const equalsBaseUrl = () =>
      parseWechatCliArgs(
        [
          "import",
          "--base-url=https://user:do-not-echo-this-value@example.com",
        ],
        defaults,
      );
    expect(equalsBaseUrl).toThrow(/--base-url/);
    expect(equalsBaseUrl).not.toThrow(/do-not-echo-this-value/);
  });

  it("图片成功但草稿失败也必须算作导入失败", () => {
    expect(hasWechatImportFailures({ failed: 0, failedGroups: 1 })).toBe(true);
    expect(hasWechatImportFailures({ failed: 2, failedGroups: 0 })).toBe(true);
    expect(hasWechatImportFailures({ failed: 0, failedGroups: 0 })).toBe(false);
  });

  it("帮助明确草稿不是公开发布，凭据只交互输入", () => {
    expect(WECHAT_CLI_HELP).toContain("不是公开发布");
    expect(WECHAT_CLI_HELP).toContain("交互");
    expect(WECHAT_CLI_HELP).not.toContain("--password");
  });
});
