// @vitest-environment node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_IMAGE_BYTES,
  ImportLockError,
  ImportLockReleaseError,
  MANIFEST_VERSION,
  MAX_IMAGES_PER_GROUP,
  ManifestCorruptError,
  ManifestOriginMismatchError,
  SUPPORTED_IMAGE_EXTENSIONS,
  UNGROUPED_GROUP_NAME,
  acquireImportLock,
  buildMarkdownImageList,
  createEmptyManifest,
  findGroupMoment,
  findUploadedRecord,
  groupCandidates,
  loadManifest,
  resolveGroupName,
  saveManifest,
  scanWechatDirectory,
  selectReconcileCandidate,
  sha256Bytes,
  sha256File,
  upsertManifestRecord,
  withImportLock,
  type CandidateImage,
  type ManifestRecord,
  type ReconcileCandidate,
  type ScanReport,
} from "./wechat-import";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-import-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  const dirs = tempDirs.splice(0);
  await Promise.all(
    dirs.map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

// 1x1 真实 PNG（两种不同像素）与各格式魔数样本
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const TINY_PNG_ALT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const TINY_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64",
);
const TINY_JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
  Buffer.from("-jpeg-payload", "utf8"),
]);
const TINY_WEBP = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP"),
  Buffer.from("-webp-payload", "utf8"),
]);
const TINY_AVIF = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x20]),
  Buffer.from("ftypavif", "ascii"),
  Buffer.from("-avif-payload", "utf8"),
]);
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const HEIC_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from("ftypheic", "ascii"),
  Buffer.alloc(256, 0x5a),
]);

function detectFormat(buf: Buffer): string {
  if (buf.subarray(0, 8).equals(PNG_MAGIC)) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.subarray(0, 6).toString("ascii") === "GIF89a") return "gif";
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  if (buf.subarray(4, 12).toString("ascii") === "ftypavif") return "avif";
  return "";
}

function tagged(base: Buffer, tag: string): Buffer {
  return Buffer.concat([base, Buffer.from(`:${tag}`, "utf8")]);
}

async function writeFixture(
  rootDir: string,
  relativePath: string,
  data: Buffer | string,
): Promise<string> {
  const fullPath = path.join(rootDir, relativePath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, data);
  return fullPath;
}

function expectedSha256(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

async function sumAllRegularFileBytes(dir: string): Promise<number> {
  let total = 0;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += await sumAllRegularFileBytes(full);
    } else if (entry.isFile()) {
      total += (await fs.stat(full)).size;
    }
  }
  return total;
}

function makeMagicValidate() {
  return vi.fn(async (filePath: string): Promise<string> => {
    return detectFormat(await fs.readFile(filePath));
  });
}

const HEX_A = "a".repeat(64);
const HEX_B = "b".repeat(64);
const HEX_C = "c".repeat(64);
const HEX_D = "d".repeat(64);

function makeRecord(overrides: Partial<ManifestRecord> = {}): ManifestRecord {
  return {
    sourcePath: "/tmp/export/2024-01/a.jpg",
    sourceSha256: HEX_A,
    uploadSha256: HEX_A,
    url: "/uploads/2026/12/a.jpg",
    size: 1234,
    groupKey: "2024-01#1",
    status: "uploaded",
    uploadedAt: "2026-12-30T02:00:00.000Z",
    ...overrides,
  };
}

describe("基础常量与哈希", () => {
  it("导出支持的扩展名、默认大小上限与分组常量", () => {
    expect(SUPPORTED_IMAGE_EXTENSIONS).toEqual([
      "jpg",
      "jpeg",
      "png",
      "gif",
      "webp",
      "avif",
    ]);
    expect(MAX_IMAGES_PER_GROUP).toBe(50);
    expect(DEFAULT_MAX_IMAGE_BYTES).toBe(20 * 1024 * 1024);
    expect(UNGROUPED_GROUP_NAME).toBe("未分组");
    expect(MANIFEST_VERSION).toBe(1);
  });

  it("sha256Bytes 与 Node crypto 一致，支持 Uint8Array / ArrayBuffer / Buffer", () => {
    const input = Buffer.from("hello 微信照片", "utf8");
    const expected = expectedSha256(input);
    expect(sha256Bytes(input)).toBe(expected);
    expect(sha256Bytes(new Uint8Array(input))).toBe(expected);
    const arrayBuffer = input.buffer.slice(
      input.byteOffset,
      input.byteOffset + input.byteLength,
    );
    expect(sha256Bytes(arrayBuffer)).toBe(expected);
    expect(sha256Bytes(new Uint8Array(0))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("sha256File 流式计算真实文件 SHA-256，文件不存在时拒绝", async () => {
    const dir = await makeTempDir();
    const filePath = await writeFixture(dir, "sub/photo.png", TINY_PNG);
    const digest = await sha256File(filePath);
    expect(digest).toBe(expectedSha256(TINY_PNG));
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    await expect(sha256File(path.join(dir, "missing.png"))).rejects.toThrow();
  });
});

describe("扫描：扩展名与解码格式一致、排除规则、去重与统计", () => {
  it("使用注入 validate 返回的实际格式校验，不依赖 createImageBitmap", async () => {
    expect(
      typeof (globalThis as { createImageBitmap?: unknown }).createImageBitmap,
    ).toBe("undefined");
    const dir = await makeTempDir();
    const p = await writeFixture(dir, "a.png", TINY_PNG);
    const validate = vi.fn(async () => "png");

    const report = await scanWechatDirectory(dir, { validate });
    expect(validate).toHaveBeenCalledWith(p);
    expect(report.candidates).toHaveLength(1);
    expect(report.candidates[0]).toMatchObject({
      path: p,
      sourcePath: p,
      sha256: expectedSha256(TINY_PNG),
      uploadSha256: expectedSha256(TINY_PNG),
      sourceSha256: expectedSha256(TINY_PNG),
      converted: false,
    });
  });

  it("递归扫描支持格式，排除 .dat/视频/非图片/空文件，损坏与格式不符单独列出且统计准确", async () => {
    const dir = await makeTempDir();
    const rootPng = await writeFixture(
      dir,
      "root.png",
      tagged(TINY_PNG, "root"),
    );
    const upperJpg = await writeFixture(
      dir,
      "UPPER.JPG",
      tagged(TINY_JPEG, "up"),
    );
    const subPng = await writeFixture(
      dir,
      "2024-01/a.png",
      tagged(TINY_PNG_ALT, "a"),
    );
    const dupPng = await writeFixture(
      dir,
      "2024-01/b-copy.png",
      tagged(TINY_PNG_ALT, "a"),
    );
    const deepWebp = await writeFixture(
      dir,
      "2024-01/2024-02/deep.webp",
      tagged(TINY_WEBP, "deep"),
    );
    const gifFile = await writeFixture(dir, "2024-02/anim.GIF", TINY_GIF);
    const avifFile = await writeFixture(dir, "2024-02/c.avif", TINY_AVIF);
    const rootCopyPng = await writeFixture(
      dir,
      "zz-later/root-copy.png",
      tagged(TINY_PNG, "root"),
    );

    // 缩略图精确规则：只排除 stem 以 _thumb 结尾和 thumb/thumbs 目录
    const thumbJpg = await writeFixture(
      dir,
      "2024-01/a_thumb.jpg",
      tagged(TINY_JPEG, "t1"),
    );
    const thumbUpper = await writeFixture(
      dir,
      "2024-01/x_THUMB.JPG",
      tagged(TINY_JPEG, "t2"),
    );
    const inThumbsDir = await writeFixture(
      dir,
      "thumbs/in.png",
      tagged(TINY_PNG, "th-in"),
    );
    const inThumbDir = await writeFixture(
      dir,
      "Thumb/in2.png",
      tagged(TINY_PNG, "th-in2"),
    );
    // 不得误杀
    const fooThumbV2 = await writeFixture(
      dir,
      "2024-01/foo_thumb_v2.jpg",
      tagged(TINY_JPEG, "v2"),
    );
    const thumbsUp = await writeFixture(
      dir,
      "thumbs-up.jpg",
      tagged(TINY_JPEG, "up2"),
    );

    // 格式与扩展名不符——即使内容与已有候选相同也不能当重复去重
    const renamedJpg = await writeFixture(
      dir,
      "2024-01/renamed.jpg",
      tagged(TINY_PNG_ALT, "a"),
    );
    const renamedWebp = await writeFixture(dir, "renamed.webp", TINY_PNG);
    const jpegAsPng = await writeFixture(
      dir,
      "2024-02/wrong.png",
      tagged(TINY_JPEG, "up"),
    );

    // 损坏：validate 返回空串或抛错
    const fakeJpg = await writeFixture(
      dir,
      "2024-01/fake.jpg",
      "纯文本伪装成 JPG",
    );
    const throwWebp = await writeFixture(dir, "2024-02/throw.webp", TINY_WEBP);

    // 跳过项
    const datFile = await writeFixture(
      dir,
      "2024-01/enc.dat",
      Buffer.from("ATTA"),
    );
    const mp4File = await writeFixture(
      dir,
      "video.mp4",
      Buffer.from("video-bytes"),
    );
    const movFile = await writeFixture(
      dir,
      "2024-02/clip.MOV",
      Buffer.from("mov"),
    );
    const txtFile = await writeFixture(dir, "note.txt", "hello");
    const noExt = await writeFixture(dir, "README", "no extension");
    const emptyJpg = await writeFixture(dir, "empty.jpg", Buffer.alloc(0));
    // 未提供转换器时 HEIC 进入失败报告而非可导入候选
    const heicWithoutConverter = await writeFixture(
      dir,
      "2024-02/raw.HEIC",
      HEIC_BYTES,
    );

    const validate = vi.fn(async (filePath: string): Promise<string> => {
      if (filePath === throwWebp) {
        throw new Error("浏览器解码失败：unexpected EOF");
      }
      return detectFormat(await fs.readFile(filePath));
    });

    const report = await scanWechatDirectory(dir, { validate });

    const candidatePaths = report.candidates.map((c) => c.path).sort();
    expect(candidatePaths).toEqual(
      [
        rootPng,
        upperJpg,
        subPng,
        deepWebp,
        gifFile,
        avifFile,
        fooThumbV2,
        thumbsUp,
      ].sort(),
    );

    for (const c of report.candidates) {
      expect(c.uploadSha256).toBe(c.sha256);
      expect(c.sourceSha256).toBe(c.sha256);
      expect(c.sourcePath).toBe(c.path);
      expect(c.size).toBeGreaterThan(0);
    }
    expect(report.candidates.find((c) => c.path === rootPng)?.groupName).toBe(
      UNGROUPED_GROUP_NAME,
    );
    expect(report.candidates.find((c) => c.path === subPng)?.groupName).toBe(
      "2024-01",
    );
    expect(report.candidates.find((c) => c.path === deepWebp)?.groupName).toBe(
      "2024-01",
    );

    const dupPaths = report.duplicates.map((d) => d.path).sort();
    expect(dupPaths).toEqual([dupPng, rootCopyPng].sort());
    expect(report.duplicates.find((d) => d.path === dupPng)?.duplicateOf).toBe(
      subPng,
    );
    expect(
      report.duplicates.find((d) => d.path === rootCopyPng)?.duplicateOf,
    ).toBe(rootPng);

    const corruptPaths = report.corrupted.map((c) => c.path).sort();
    expect(corruptPaths).toEqual(
      [
        renamedJpg,
        renamedWebp,
        jpegAsPng,
        fakeJpg,
        throwWebp,
        heicWithoutConverter,
      ].sort(),
    );
    expect(report.duplicates.map((d) => d.path)).not.toContain(renamedJpg);
    expect(report.corrupted.find((c) => c.path === throwWebp)?.error).toContain(
      "unexpected EOF",
    );
    for (const p of [renamedJpg, renamedWebp, jpegAsPng]) {
      expect(report.corrupted.find((c) => c.path === p)?.error).toMatch(
        /不一致|格式/,
      );
    }
    expect(
      report.corrupted.find((c) => c.path === heicWithoutConverter)?.error,
    ).toMatch(/HEIC|HEIF|转换/);

    const skippedByPath = new Map(
      report.skipped.map((s) => [s.path, s.reason]),
    );
    expect(skippedByPath.get(datFile)).toBe("dat");
    expect(skippedByPath.get(mp4File)).toBe("video");
    expect(skippedByPath.get(movFile)).toBe("video");
    expect(skippedByPath.get(txtFile)).toBe("unsupported-extension");
    expect(skippedByPath.get(noExt)).toBe("unsupported-extension");
    expect(skippedByPath.get(thumbJpg)).toBe("thumbnail");
    expect(skippedByPath.get(thumbUpper)).toBe("thumbnail");
    expect(skippedByPath.get(inThumbsDir)).toBe("thumbnail");
    expect(skippedByPath.get(inThumbDir)).toBe("thumbnail");
    expect(skippedByPath.get(emptyJpg)).toBe("empty");

    const validatedPaths = validate.mock.calls.map((args) => args[0]);
    for (const p of [
      emptyJpg,
      thumbJpg,
      datFile,
      mp4File,
      txtFile,
      inThumbsDir,
    ]) {
      expect(validatedPaths).not.toContain(p);
    }

    expect(report.stats.importable).toBe(report.candidates.length);
    expect(report.stats.duplicate).toBe(report.duplicates.length);
    expect(report.stats.corrupted).toBe(report.corrupted.length);
    expect(report.stats.skipped).toBe(report.skipped.length);
    expect(report.stats.total).toBe(
      report.candidates.length +
        report.duplicates.length +
        report.corrupted.length +
        report.skipped.length,
    );
    expect(report.stats.importableBytes).toBe(
      report.candidates.reduce((sum, c) => sum + c.size, 0),
    );
    expect(report.stats.totalBytes).toBe(await sumAllRegularFileBytes(dir));
  });

  it("同大小不同内容不去重，相同内容保留排序首个", async () => {
    const dir = await makeTempDir();
    const contentA = tagged(TINY_PNG, "same-size-A");
    const contentB = tagged(TINY_PNG, "same-size-B");
    const len = Math.max(contentA.length, contentB.length);
    const bufA = Buffer.concat([
      contentA,
      Buffer.alloc(len - contentA.length, 1),
    ]);
    const bufB = Buffer.concat([
      contentB,
      Buffer.alloc(len - contentB.length, 2),
    ]);
    expect(bufA.length).toBe(bufB.length);

    await writeFixture(dir, "z-later.png", bufB);
    await writeFixture(dir, "b-copy.png", bufA);
    await writeFixture(dir, "a-first.png", bufA);

    const report = await scanWechatDirectory(dir, {
      validate: makeMagicValidate(),
    });
    expect(report.candidates.map((c) => c.path)).toEqual([
      path.join(dir, "a-first.png"),
      path.join(dir, "z-later.png"),
    ]);
    expect(report.duplicates).toHaveLength(1);
    expect(report.duplicates[0].duplicateOf).toBe(
      path.join(dir, "a-first.png"),
    );
    expect(report.candidates[0].sha256).not.toBe(report.candidates[1].sha256);
  });

  it("不依赖 mtime 分组或生成标题", async () => {
    const dir = await makeTempDir();
    const oldFile = await writeFixture(dir, "2023-10/old.png", TINY_PNG);
    const newFile = await writeFixture(dir, "2023-10/new.png", TINY_PNG_ALT);
    await fs.utimes(
      oldFile,
      new Date("1999-01-01T00:00:00Z"),
      new Date("1999-01-01T00:00:00Z"),
    );
    await fs.utimes(
      newFile,
      new Date("2038-12-31T00:00:00Z"),
      new Date("2038-12-31T00:00:00Z"),
    );

    const report = await scanWechatDirectory(dir, {
      validate: makeMagicValidate(),
    });
    const groups = groupCandidates(report.candidates, { rootDir: dir });
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("微信照片 · 2023-10 · 第 1 组");
    expect(groups[0].title).not.toContain("1999");
    expect(groups[0].title).not.toContain("2038");
  });

  it("根目录不存在时抛错", async () => {
    const dir = await makeTempDir();
    await expect(
      scanWechatDirectory(path.join(dir, "not-exist"), {
        validate: async () => "png",
      }),
    ).rejects.toThrow();
  });
});

describe("大小上限与目录读取错误", () => {
  it("默认上限 20MiB：恰好等于上限可导入，超过 1 字节跳过为 too-large", async () => {
    const dir = await makeTempDir();
    const limit = 20 * 1024 * 1024;
    const exact = Buffer.alloc(limit, 0x61);
    const over = Buffer.alloc(limit + 1, 0x62);
    const exactPath = await writeFixture(dir, "exact.png", exact);
    const overPath = await writeFixture(dir, "over.png", over);
    const validate = vi.fn(async (filePath: string) => {
      expect(path.basename(filePath)).toBe("exact.png");
      return "png";
    });

    const report = await scanWechatDirectory(dir, { validate });
    expect(report.candidates.map((c) => c.path)).toEqual([exactPath]);
    expect(report.skipped.find((s) => s.path === overPath)?.reason).toBe(
      "too-large",
    );
    expect(validate.mock.calls.map((a) => a[0])).toEqual([exactPath]);
  });

  it("支持注入 maxBytes 并校验参数合法性", async () => {
    const dir = await makeTempDir();
    await writeFixture(dir, "100.png", Buffer.alloc(100, 1));
    await writeFixture(dir, "101.png", Buffer.alloc(101, 2));
    const report = await scanWechatDirectory(dir, {
      validate: async () => "png",
      maxBytes: 100,
    });
    expect(report.candidates.map((c) => c.name)).toEqual(["100.png"]);
    expect(report.skipped).toHaveLength(1);
    expect(report.skipped[0].reason).toBe("too-large");
    expect(report.skipped[0].path).toBe(path.join(dir, "101.png"));
    await expect(
      scanWechatDirectory(dir, { validate: async () => "png", maxBytes: 0 }),
    ).rejects.toThrow();
  });

  it("子目录读取失败记入报告 directoryErrors，不全局崩溃也不影响其它目录", async () => {
    const dir = await makeTempDir();
    const okPng = await writeFixture(dir, "ok/a.png", TINY_PNG);
    const badDir = path.join(dir, "locked");
    await writeFixture(dir, "locked/secret.png", TINY_PNG_ALT);

    const originalReaddir = fs.readdir;
    vi.spyOn(fs, "readdir").mockImplementation((async (
      target: Parameters<typeof fs.readdir>[0],
      options?: unknown,
    ) => {
      if (path.resolve(String(target)) === path.resolve(badDir)) {
        throw Object.assign(new Error("EACCES: permission denied, scandir"), {
          code: "EACCES",
        });
      }
      return (originalReaddir as (p: unknown, o?: unknown) => unknown)(
        target,
        options,
      );
    }) as typeof fs.readdir);

    const report = await scanWechatDirectory(dir, {
      validate: async () => "png",
    });
    expect(report.candidates.map((c) => c.path)).toEqual([okPng]);
    expect(report.directoryErrors).toHaveLength(1);
    expect(report.directoryErrors[0].path).toBe(badDir);
    expect(report.directoryErrors[0].error).toContain("EACCES");
    expect(report.stats.directoryErrors).toBe(1);
  });
});

describe("HEIC/HEIF 注入转换与双哈希", () => {
  it("可转换时返回独立临时 .jpg、实际上传 size/hash 与原 HEIC sourceSha256/sourcePath 分离", async () => {
    const dir = await makeTempDir();
    const tempRoot = path.join(dir, "converted-temp");
    const sourceDir = path.join(dir, "export");
    const heicBytes = tagged(HEIC_BYTES, "photo-one");
    const heicPath = await writeFixture(
      sourceDir,
      "2024-01/photo.HEIC",
      heicBytes,
    );
    const jpegBytes = tagged(TINY_JPEG, "converted-jpeg");

    const convertHeic = vi.fn(
      async (_source: string, ctx: { tempDir: string; fileName: string }) => {
        const out = path.join(ctx.tempDir, "browser-output.bin");
        await fs.writeFile(out, jpegBytes);
        return { path: out };
      },
    );
    const validate = vi.fn(async (p: string) =>
      detectFormat(await fs.readFile(p)),
    );

    const report = await scanWechatDirectory(sourceDir, {
      validate,
      convertHeic,
      tempDir: tempRoot,
    });

    expect(report.candidates).toHaveLength(1);
    expect(report.duplicates).toHaveLength(0);
    expect(report.corrupted).toHaveLength(0);

    const c = report.candidates[0];
    expect(c.sourcePath).toBe(heicPath);
    expect(c.path).not.toBe(heicPath);
    expect(path.resolve(c.path).startsWith(path.resolve(tempRoot))).toBe(true);
    expect(c.name).toBe("photo.jpg");
    expect(path.basename(c.path)).toBe("photo.jpg");
    expect(c.converted).toBe(true);

    const onDisk = await fs.readFile(c.path);
    expect(onDisk.equals(jpegBytes)).toBe(true);
    expect(c.size).toBe(jpegBytes.length);
    expect(c.sha256).toBe(expectedSha256(jpegBytes));
    expect(c.uploadSha256).toBe(expectedSha256(jpegBytes));
    expect(c.sourceSha256).toBe(expectedSha256(heicBytes));
    expect(c.sourceSha256).not.toBe(c.uploadSha256);
    expect(c.groupName).toBe("2024-01");

    expect(validate).toHaveBeenCalledWith(c.path);
    expect(convertHeic).toHaveBeenCalledTimes(1);

    const statePath = path.join(dir, "state.json");
    const rec: ManifestRecord = {
      sourcePath: c.sourcePath,
      sourceSha256: c.sourceSha256,
      uploadSha256: c.uploadSha256,
      url: "/uploads/converted.jpg",
      size: c.size,
      groupKey: "2024-01#1",
      status: "uploaded",
      uploadedAt: "2026-12-30T02:00:00.000Z",
    };
    await saveManifest(statePath, {
      version: MANIFEST_VERSION,
      records: [rec],
    });
    expect((await loadManifest(statePath)).records[0]).toMatchObject({
      sourcePath: heicPath,
      sourceSha256: expectedSha256(heicBytes),
      uploadSha256: expectedSha256(jpegBytes),
    });
  });

  it("相同 HEIC 内容只转换一次；转换器抛错/非独立文件/不存在输出都进入明确失败报告", async () => {
    const dir = await makeTempDir();
    const tempRoot = path.join(dir, "tmp");
    const heicA = await writeFixture(
      dir,
      "src/a.heic",
      tagged(HEIC_BYTES, "dup"),
    );
    const heicDup = await writeFixture(
      dir,
      "src/a-copy.heif",
      tagged(HEIC_BYTES, "dup"),
    );
    const dupSourceHash = expectedSha256(tagged(HEIC_BYTES, "dup"));

    const convertHeic = vi.fn(async () => {
      throw new Error("HEIC 容器损坏，无法解码");
    });
    const failed = await scanWechatDirectory(path.join(dir, "src"), {
      validate: async () => "jpeg",
      convertHeic,
      tempDir: tempRoot,
    });
    expect(failed.candidates).toHaveLength(0);
    expect(convertHeic).toHaveBeenCalledTimes(1);
    expect(failed.corrupted.map((c) => c.path).sort()).toEqual(
      [heicA, heicDup].sort(),
    );
    for (const c of failed.corrupted) {
      expect(c.error).toContain("HEIC 容器损坏");
      expect(c.sha256).toBe(dupSourceHash);
    }

    const samePath = await scanWechatDirectory(path.join(dir, "src"), {
      validate: async () => "jpeg",
      convertHeic: async (src) => src,
      tempDir: tempRoot,
    });
    expect(samePath.candidates).toHaveLength(0);
    expect(samePath.corrupted.length).toBe(2);

    const missingOut = await scanWechatDirectory(path.join(dir, "src"), {
      validate: async () => "jpeg",
      convertHeic: async (src) => `${src}.missing.jpg`,
      tempDir: tempRoot,
    });
    expect(missingOut.candidates).toHaveLength(0);
    expect(missingOut.corrupted.length).toBe(2);
  });

  it("不同 HEIC 转换成相同 JPEG 字节按上传哈希去重；转换结果为 png 则拒绝", async () => {
    const dir = await makeTempDir();
    await writeFixture(dir, "src/1.heic", tagged(HEIC_BYTES, "one"));
    await writeFixture(
      dir,
      "src/2.heic",
      tagged(HEIC_BYTES, "two-diff-source"),
    );
    const sameJpeg = tagged(TINY_JPEG, "identical-output");

    const report = await scanWechatDirectory(path.join(dir, "src"), {
      validate: async () => "jpeg",
      convertHeic: async (_src, ctx) => {
        const out = path.join(ctx.tempDir, ctx.fileName);
        await fs.writeFile(out, sameJpeg);
        return out;
      },
      tempDir: path.join(dir, "tmp"),
    });
    expect(report.candidates).toHaveLength(1);
    expect(report.duplicates).toHaveLength(1);
    expect(report.candidates[0].sourceSha256).not.toBe(
      report.candidates[0].uploadSha256,
    );

    // 转换器产出的文件解码格式不是 jpeg（是 png）-> 拒绝
    const badOut = await scanWechatDirectory(path.join(dir, "src"), {
      validate: makeMagicValidate(),
      convertHeic: async (_src, ctx) => {
        const out = path.join(ctx.tempDir, ctx.fileName);
        await fs.writeFile(out, TINY_PNG);
        return out;
      },
      tempDir: path.join(dir, "tmp2"),
    });
    expect(badOut.candidates).toHaveLength(0);
    expect(badOut.corrupted).toHaveLength(2);
  });
});

describe("分组：保留 groupName、硬上限 50、180 字标题与稳定 groupKey", () => {
  it("resolveGroupName 按第一级子目录，根目录归未分组", () => {
    const dir = path.join(os.tmpdir(), "group-root");
    expect(resolveGroupName(path.join(dir, "a.jpg"), dir)).toBe("未分组");
    expect(resolveGroupName(path.join(dir, "旅行", "05", "a.jpg"), dir)).toBe(
      "旅行",
    );
  });

  it("保留 candidate.groupName（扫描时的显式组名不能丢）", async () => {
    const dir = await makeTempDir();
    await writeFixture(dir, "2024-01/a.png", TINY_PNG);
    const report: ScanReport = await scanWechatDirectory(dir, {
      validate: async () => "png",
      groupName: "显式总组名",
    });
    const groups = groupCandidates(report.candidates, { rootDir: dir });
    expect(groups).toHaveLength(1);
    expect(groups[0].groupName).toBe("显式总组名");
    expect(groups[0].title).toBe("微信照片 · 显式总组名 · 第 1 组");

    const mixed: Array<Pick<CandidateImage, "path" | "groupName">> = [
      { path: path.join(dir, "x", "1.png"), groupName: "手动A" },
      { path: path.join(dir, "x", "2.png"), groupName: "手动A" },
      { path: path.join(dir, "y", "3.png"), groupName: "手动B" },
    ];
    const customGroups = groupCandidates(mixed, { rootDir: dir });
    expect(customGroups.map((g) => g.groupName)).toEqual(["手动A", "手动B"]);
  });

  it("maxPerGroup 硬上限 50：100 非法，每组最多 50 张，组号从 1 开始", () => {
    const rootDir = path.join(os.tmpdir(), "group-hard-cap");
    const items = Array.from({ length: 105 }, (_, i) => ({
      path: path.join(rootDir, "A", `${i}.png`),
      groupName: "A",
    }));

    for (const bad of [100, 51, 0, -1, 1.5]) {
      expect(() =>
        groupCandidates(items, { rootDir, maxPerGroup: bad }),
      ).toThrow();
    }

    const groups50 = groupCandidates(items, { rootDir, maxPerGroup: 50 });
    expect(groups50.map((g) => g.items.length)).toEqual([50, 50, 5]);
    const groupsDefault = groupCandidates(items, { rootDir });
    expect(groupsDefault.every((g) => g.items.length <= 50)).toBe(true);
    expect(groupsDefault.map((g) => g.index)).toEqual([1, 2, 3]);
    expect(groupsDefault.map((g) => g.title)).toEqual([
      "微信照片 · A · 第 1 组",
      "微信照片 · A · 第 2 组",
      "微信照片 · A · 第 3 组",
    ]);
  });

  it("标题最多 180 字且 groupKey 稳定、长前缀不同组 groupKey 不碰撞", () => {
    const rootDir = path.join(os.tmpdir(), "group-long-title");
    const longA = `超长目录名${"甲".repeat(200)}`;
    const longB = `超长目录名${"乙".repeat(200)}`;
    const mk = (g: string, n: number) => ({
      path: path.join(rootDir, g, `${n}.png`),
      groupName: g,
    });

    const items = [
      ...Array.from({ length: 51 }, (_, i) => mk(longA, i)),
      mk(longB, 1),
    ];
    const groups1 = groupCandidates(items, { rootDir });
    const groups2 = groupCandidates(items, { rootDir });

    for (const g of groups1) {
      expect(g.title.length).toBeLessThanOrEqual(180);
      expect(g.title.startsWith("微信照片 · ")).toBe(true);
      expect(g.title).toMatch(/ · 第 \d+ 组$/);
    }
    expect(groups1.map((g) => g.groupKey)).toEqual(
      groups2.map((g) => g.groupKey),
    );
    expect(new Set(groups1.map((g) => g.groupKey)).size).toBe(groups1.length);
    const aKeys = groups1
      .filter((g) => g.groupName === longA)
      .map((g) => g.groupKey);
    const bKeys = groups1
      .filter((g) => g.groupName === longB)
      .map((g) => g.groupKey);
    expect(aKeys.some((k) => bKeys.includes(k))).toBe(false);
  });
});

describe("清单严格校验、原子保护、合并 upsert 与 origin 隔离", () => {
  it("不存在文件返回空状态；origin 传入时返回带 origin 的空状态", async () => {
    const dir = await makeTempDir();
    const p = path.join(dir, "not-yet.json");
    expect(await loadManifest(p)).toEqual({
      version: MANIFEST_VERSION,
      records: [],
    });
    expect(await loadManifest(p, { origin: "local" })).toEqual({
      version: MANIFEST_VERSION,
      records: [],
      origin: "local",
    });
  });

  it("严格拒绝 {}、缺 version/records、缺必填字段、空字段、非法 hash/size/status 与别名", async () => {
    const dir = await makeTempDir();
    const badRoots = [
      {},
      { records: [] },
      { version: 1 },
      { version: 2, records: [] },
      { version: "1", records: [] },
      { version: 1, records: "no" },
      null,
      [],
    ];
    for (let i = 0; i < badRoots.length; i++) {
      const p = path.join(dir, `root-${i}.json`);
      await fs.writeFile(p, JSON.stringify(badRoots[i]), "utf8");
      await expect(loadManifest(p)).rejects.toBeInstanceOf(
        ManifestCorruptError,
      );
    }

    const base = makeRecord();
    const badRecords: unknown[] = [
      {},
      { ...base, status: undefined },
      { ...base, status: "done" },
      { ...base, sourcePath: "" },
      { ...base, groupKey: "  " },
      { ...base, url: undefined },
      { ...base, url: "" },
      { ...base, size: 0 },
      { ...base, size: -5 },
      { ...base, size: 12.5 },
      { ...base, size: "1234" },
      { ...base, sourceSha256: "abc" },
      { ...base, sourceSha256: "" },
      { ...base, uploadSha256: "g".repeat(64) },
      { ...base, uploadSha256: "a".repeat(63) },
      { ...base, momentId: "123" },
      { ...base, momentId: null },
      { ...base, momentId: 1.5 },
      (() => {
        const r: Record<string, unknown> = { ...base };
        delete r.uploadSha256;
        r.sha256 = HEX_B;
        return r;
      })(),
      (() => {
        const r: Record<string, unknown> = { ...base };
        delete r.sourcePath;
        r.path = "/other/a.jpg";
        return r;
      })(),
    ];
    for (let i = 0; i < badRecords.length; i++) {
      const p = path.join(dir, `rec-${i}.json`);
      await fs.writeFile(
        p,
        JSON.stringify({ version: 1, records: [badRecords[i]] }),
        "utf8",
      );
      await expect(loadManifest(p)).rejects.toBeInstanceOf(
        ManifestCorruptError,
      );
      await expect(
        saveManifest(path.join(dir, `out-${i}.json`), {
          version: 1,
          records: [badRecords[i] as ManifestRecord],
        }),
      ).rejects.toThrow();
    }
  });

  it("previousUrl 可选字符串严格校验、落盘往返与 upsert 合并保留/清空", async () => {
    const dir = await makeTempDir();
    const p = path.join(dir, "previous-url.json");

    let state = upsertManifestRecord(
      { version: MANIFEST_VERSION, records: [] },
      {
        sourcePath: makeRecord().sourcePath,
        sourceSha256: HEX_A,
        uploadSha256: HEX_A,
        size: 1234,
        groupKey: "2024-01#1",
        status: "uploaded",
        url: "/uploads/new.jpg",
        uploadedAt: "2026-12-30T02:00:00.000Z",
        previousUrl: "/uploads/old.jpg",
      },
    );
    // 未传 previousUrl 的后续 upsert 必须保留旧值。
    state = upsertManifestRecord(state, {
      sourcePath: makeRecord().sourcePath,
      slug: "draft-slug",
      momentId: 88,
    });
    await saveManifest(p, state);
    const raw = await fs.readFile(p, "utf8");
    expect(raw).toContain('"previousUrl"');
    const loaded = await loadManifest(p);
    expect(loaded.records[0]?.previousUrl).toBe("/uploads/old.jpg");

    // 显式空串表示清除，也可合法往返。
    const cleared = upsertManifestRecord(loaded, {
      sourcePath: makeRecord().sourcePath,
      previousUrl: "",
    });
    await saveManifest(p, cleared);
    expect((await loadManifest(p)).records[0]?.previousUrl).toBe("");

    // 非字符串（含 null/数字）严格拒绝。
    for (const badValue of [null, 123, { url: "x" }]) {
      const bad = makeRecord();
      await fs.writeFile(
        p,
        JSON.stringify({
          version: MANIFEST_VERSION,
          records: [{ ...bad, previousUrl: badValue }],
        }),
        "utf8",
      );
      await expect(loadManifest(p)).rejects.toBeInstanceOf(
        ManifestCorruptError,
      );
      await expect(
        saveManifest(p, {
          version: MANIFEST_VERSION,
          records: [
            { ...bad, previousUrl: badValue } as unknown as ManifestRecord,
          ],
        }),
      ).rejects.toThrow();
    }
  });

  it("合法 momentId number 与 uploadedAt 正常往返；pending 可暂缺 url", async () => {
    const dir = await makeTempDir();
    const p = path.join(dir, "ok.json");
    const rec = makeRecord({
      momentId: 321,
      slug: "s-1",
      uploadedAt: "2026-12-30T02:00:00.000Z",
    });
    const pending = makeRecord({
      sourcePath: "/tmp/b.jpg",
      uploadSha256: HEX_B,
      sourceSha256: HEX_B,
      url: "",
      status: "pending",
      groupKey: "G#1",
    });
    await saveManifest(p, {
      version: MANIFEST_VERSION,
      records: [rec, pending],
    });
    const loaded = await loadManifest(p);
    expect(loaded.records[0]).toMatchObject({
      momentId: 321,
      slug: "s-1",
      uploadedAt: "2026-12-30T02:00:00.000Z",
    });
    expect(typeof loaded.records[0].momentId).toBe("number");
    expect(loaded.records[1].status).toBe("pending");
  });

  it("拒绝损坏 JSON 与损坏文件被后续保存覆盖，原文件与字节保持不变", async () => {
    const dir = await makeTempDir();
    const badPath = path.join(dir, "broken.json");
    const badContent = '{"version":1,"records":[{"sourcePath":"';
    await fs.writeFile(badPath, badContent, "utf8");

    await expect(loadManifest(badPath)).rejects.toMatchObject({
      name: "ManifestCorruptError",
      code: "MANIFEST_CORRUPT",
      statePath: badPath,
    });
    await expect(
      saveManifest(badPath, createEmptyManifest()),
    ).rejects.toBeInstanceOf(ManifestCorruptError);
    expect(await fs.readFile(badPath, "utf8")).toBe(badContent);
    expect(await fs.readdir(dir)).toEqual(["broken.json"]);
  });

  it("临时文件 + 原子 rename；rename 失败保留旧清单并清理临时文件", async () => {
    const dir = await makeTempDir();
    const statePath = path.join(dir, "manifest.json");
    const r1 = makeRecord({ url: "/uploads/first.jpg" });
    const r2 = makeRecord({
      sourcePath: "/b.jpg",
      uploadSha256: HEX_B,
      url: "/uploads/second.jpg",
    });
    await saveManifest(statePath, { version: MANIFEST_VERSION, records: [r1] });

    const renameSpy = vi.spyOn(fs, "rename");
    await saveManifest(statePath, {
      version: MANIFEST_VERSION,
      records: [r1, r2],
    });
    expect(renameSpy).toHaveBeenCalledTimes(1);
    const [tmpArg, destArg] = renameSpy.mock.calls[0];
    expect(String(destArg)).toBe(statePath);
    expect(path.dirname(String(tmpArg))).toBe(dir);
    expect(String(tmpArg).endsWith(".tmp")).toBe(true);
    renameSpy.mockRestore();

    vi.spyOn(fs, "rename").mockRejectedValueOnce(
      Object.assign(new Error("simulated rename failure"), { code: "EACCES" }),
    );
    await expect(
      saveManifest(statePath, {
        version: MANIFEST_VERSION,
        records: [makeRecord({ url: "/nope.jpg" })],
      }),
    ).rejects.toThrow("simulated rename failure");

    expect(await fs.readdir(dir)).toEqual(["manifest.json"]);
    expect((await loadManifest(statePath)).records.map((r) => r.url)).toEqual([
      "/uploads/first.jpg",
      "/uploads/second.jpg",
    ]);
  });

  it("凭据字段一律不写入清单", async () => {
    const dir = await makeTempDir();
    const p = path.join(dir, "no-secret.json");
    const dirty = {
      ...makeRecord(),
      password: "TopSecretPassword!123",
      token: "ghp_secretTokenValue999",
      cookie: "session=superSecretCookie",
      authorization: "Bearer my-secret-bearer",
    } as unknown as ManifestRecord;
    await saveManifest(p, { version: MANIFEST_VERSION, records: [dirty] });
    const raw = await fs.readFile(p, "utf8");
    for (const s of [
      "TopSecretPassword",
      "ghp_secretToken",
      "superSecretCookie",
      "my-secret-bearer",
    ]) {
      expect(raw).not.toContain(s);
    }
    const loaded = await loadManifest(p);
    expect(loaded.records[0]).not.toHaveProperty("token");
  });

  it("upsertManifestRecord 合并且保留已有 url/momentId/uploadedAt", () => {
    let state = createEmptyManifest();
    state = upsertManifestRecord(
      state,
      makeRecord({
        sourcePath: "/a.jpg",
        url: "/uploads/a.jpg",
        uploadSha256: HEX_C,
        sourceSha256: HEX_C,
        momentId: 77,
        uploadedAt: "2026-12-30T01:00:00.000Z",
        groupKey: "G#1",
      }),
    );

    state = upsertManifestRecord(state, {
      sourcePath: "/a.jpg",
      status: "failed",
      error: "moment timeout",
      url: "",
    });
    expect(state.records).toHaveLength(1);
    expect(state.records[0]).toMatchObject({
      url: "/uploads/a.jpg",
      momentId: 77,
      uploadedAt: "2026-12-30T01:00:00.000Z",
      uploadSha256: HEX_C,
      status: "failed",
      error: "moment timeout",
    });

    state = upsertManifestRecord(state, {
      sourcePath: "/a.jpg",
      status: "uploaded",
      momentId: 88,
    });
    expect(state.records[0].momentId).toBe(88);
    expect(state.records[0].uploadedAt).toBe("2026-12-30T01:00:00.000Z");
    expect(state.records[0].error).toBeUndefined();
  });

  it("origin 环境字段隔离本地/生产状态，错配时拒绝读取与覆盖", async () => {
    const dir = await makeTempDir();
    const localPath = path.join(dir, "local.json");
    const prodPath = path.join(dir, "prod.json");
    const rLocal = makeRecord({ url: "/uploads/local.jpg" });
    const rProd = makeRecord({ url: "/uploads/prod.jpg", uploadSha256: HEX_D });

    await saveManifest(localPath, {
      version: MANIFEST_VERSION,
      origin: "local",
      records: [rLocal],
    });
    await saveManifest(prodPath, {
      version: MANIFEST_VERSION,
      origin: "prod",
      records: [rProd],
    });

    expect(
      (await loadManifest(localPath, { origin: "local" })).records[0].url,
    ).toBe("/uploads/local.jpg");
    await expect(
      loadManifest(localPath, { origin: "prod" }),
    ).rejects.toBeInstanceOf(ManifestOriginMismatchError);

    await expect(
      saveManifest(localPath, {
        version: MANIFEST_VERSION,
        origin: "prod",
        records: [rProd],
      }),
    ).rejects.toBeInstanceOf(ManifestOriginMismatchError);
    expect(
      (await loadManifest(localPath, { origin: "local" })).records[0].url,
    ).toBe("/uploads/local.jpg");
    expect(
      (await loadManifest(prodPath, { origin: "prod" })).records[0].url,
    ).toBe("/uploads/prod.jpg");
  });

  it("upsert / 哈希查重 / groupKey 查 Moment 辅助函数", () => {
    let state = createEmptyManifest();
    state = upsertManifestRecord(
      state,
      makeRecord({
        sourcePath: "/a.jpg",
        uploadSha256: HEX_C,
        momentId: 5,
        slug: "s",
      }),
    );
    expect(findUploadedRecord(state, HEX_C.toUpperCase())?.url).toBe(
      "/uploads/2026/12/a.jpg",
    );
    expect(findGroupMoment(state, "2024-01#1")).toEqual({
      momentId: 5,
      slug: "s",
    });
  });
});

describe("单实例锁", () => {
  it("itemC 确定性双恢复者并发：第一名卡在unlink前时第二名不得删除/抢活锁，最终最多一个ImportLock成功", async () => {
    const dir = await makeTempDir();
    const lockPath = path.join(dir, "concurrent-recovery.lock");
    const child = spawnSync(process.execPath, ["-e", "process.exit(0)"], {
      stdio: "ignore",
    });
    const deadPid = Number(child.pid);
    expect(Number.isSafeInteger(deadPid) && deadPid > 0).toBe(true);

    await fs.writeFile(
      lockPath,
      JSON.stringify({
        pid: deadPid,
        token: "stale-race-token",
        createdAt: new Date().toISOString(),
      }),
      "utf8",
    );

    let releaseGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    let signalFirstUnlink: () => void = () => undefined;
    const firstUnlinkReached = new Promise<void>((resolve) => {
      signalFirstUnlink = resolve;
    });

    const realUnlink = fs.unlink.bind(fs);
    let mainUnlinkCalls = 0;
    const unlinkSpy = vi
      .spyOn(fs, "unlink")
      .mockImplementation(async (target) => {
        if (String(target) === lockPath) {
          mainUnlinkCalls += 1;
          if (mainUnlinkCalls === 1) {
            signalFirstUnlink();
            await gate; // R1 卡在真正 unlink 主锁之前，便于确定性交错
          }
        }
        return realUnlink(target);
      });

    const heldLocks: Array<{ close(): Promise<void> }> = [];
    try {
      const wrap = (p: Promise<unknown>) =>
        p.then(
          (lock) => ({
            ok: true as const,
            lock: lock as { close(): Promise<void> },
          }),
          (error: unknown) => ({ ok: false as const, error }),
        );

      const p1 = wrap(acquireImportLock(lockPath));
      await firstUnlinkReached;

      const p2Promise = acquireImportLock(lockPath);
      const p2 = wrap(p2Promise);
      const p2Done = p2.then(
        () => undefined,
        () => undefined,
      );
      // 等新代码 p2 立即因 guard 被拒（或旧代码 p2 走完竞争/抢锁）
      await Promise.race([
        p2Done,
        new Promise<void>((resolve) => setTimeout(resolve, 150)),
      ]);
      releaseGate();

      const results = await Promise.all([p1, p2]);
      for (const r of results) if (r.ok) heldLocks.push(r.lock);

      expect(heldLocks.length).toBeLessThanOrEqual(1); // 旧算法会两个都成功
      expect(mainUnlinkCalls).toBe(1); // 只有持有 guard 的恢复者执行过一次主锁 unlink

      if (heldLocks.length === 1) {
        const ownedBefore = JSON.parse(await fs.readFile(lockPath, "utf8")) as {
          token: string;
        };
        // 成功锁持有期间：第三人不能抢锁也不能把它的锁文件删掉。
        await expect(acquireImportLock(lockPath)).rejects.toBeInstanceOf(
          ImportLockError,
        );
        const ownedAfter = JSON.parse(await fs.readFile(lockPath, "utf8")) as {
          token: string;
        };
        expect(ownedAfter.token).toBe(ownedBefore.token);
        // 恢复 guard 文件在成功持锁前已被 finally 清理，不残留。
        await expect(fs.access(`${lockPath}.recovery`)).rejects.toThrow();
      }
    } finally {
      releaseGate();
      unlinkSpy.mockRestore();
      await Promise.all(heldLocks.map((lock) => lock.close()));
    }
  });

  it("itemC recovery guard 自身残留不自动删除、不动主锁并明确拒绝手动恢复", async () => {
    const dir = await makeTempDir();
    const lockPath = path.join(dir, "guard-leftover.lock");
    const guardPath = `${lockPath}.recovery`;
    const child = spawnSync(process.execPath, ["-e", "process.exit(0)"], {
      stdio: "ignore",
    });
    const deadPid = Number(child.pid);

    const mainRaw = JSON.stringify({
      pid: deadPid,
      token: "stale-main-token",
      createdAt: new Date().toISOString(),
    });
    const guardRaw = JSON.stringify({
      pid: deadPid,
      token: "crashed-guard-token",
      createdAt: new Date().toISOString(),
    });
    await fs.writeFile(lockPath, mainRaw, "utf8");
    await fs.writeFile(guardPath, guardRaw, "utf8");

    await expect(acquireImportLock(lockPath)).rejects.toBeInstanceOf(
      ImportLockError,
    );
    expect(await fs.readFile(lockPath, "utf8")).toBe(mainRaw);
    expect(await fs.readFile(guardPath, "utf8")).toBe(guardRaw);
  });
  it("item10 死PID残留锁经ESRCH确认且token未变后安全清理并重新wx获取", async () => {
    const dir = await makeTempDir();
    const lockPath = path.join(dir, "stale.lock");
    const child = spawnSync(process.execPath, ["-e", "process.exit(0)"], {
      stdio: "ignore",
    });
    const deadPid = Number(child.pid);
    expect(Number.isSafeInteger(deadPid) && deadPid > 0).toBe(true);
    expect(deadPid).not.toBe(process.pid);

    await fs.writeFile(
      lockPath,
      JSON.stringify({
        pid: deadPid,
        token: "stale-dead-token",
        createdAt: new Date().toISOString(),
      }),
      "utf8",
    );

    const lock = await acquireImportLock(lockPath);
    const owned = JSON.parse(await fs.readFile(lockPath, "utf8")) as {
      pid: number;
      token: string;
    };
    expect(owned.pid).toBe(process.pid);
    expect(owned.token).not.toBe("stale-dead-token");
    await lock.close();
    await expect(fs.access(lockPath)).rejects.toThrow();
  });

  it("item10 当前process.pid活锁、EPERM锁、非法JSON锁均不可抢且文件原样保留", async () => {
    const dir = await makeTempDir();
    const lockPath = path.join(dir, "live.lock");

    const aliveRaw = JSON.stringify({
      pid: process.pid,
      token: "alive-owner-token",
    });
    await fs.writeFile(lockPath, aliveRaw, "utf8");
    await expect(acquireImportLock(lockPath)).rejects.toBeInstanceOf(
      ImportLockError,
    );
    expect(await fs.readFile(lockPath, "utf8")).toBe(aliveRaw);

    const badRaw = "{not-valid-json";
    await fs.writeFile(lockPath, badRaw, "utf8");
    await expect(acquireImportLock(lockPath)).rejects.toBeInstanceOf(
      ImportLockError,
    );
    expect(await fs.readFile(lockPath, "utf8")).toBe(badRaw);

    const epermRaw = JSON.stringify({
      pid: 42424242,
      token: "eperm-owner-token",
    });
    await fs.writeFile(lockPath, epermRaw, "utf8");
    const killSpy = vi.spyOn(process, "kill").mockImplementation(((
      ...args: unknown[]
    ) => {
      if (args[1] === 0) {
        throw Object.assign(new Error("EPERM: operation not permitted"), {
          code: "EPERM",
        });
      }
      return true;
    }) as typeof process.kill);
    try {
      await expect(acquireImportLock(lockPath)).rejects.toBeInstanceOf(
        ImportLockError,
      );
      expect(await fs.readFile(lockPath, "utf8")).toBe(epermRaw);
    } finally {
      killSpy.mockRestore();
    }
  });
  it("wx 创建、关闭释放、幂等与 withImportLock", async () => {
    const dir = await makeTempDir();
    const lockPath = path.join(dir, "sub", "import.lock");
    const lock1 = await acquireImportLock(lockPath);
    expect((await fs.stat(lockPath)).isFile()).toBe(true);
    await expect(acquireImportLock(lockPath)).rejects.toBeInstanceOf(
      ImportLockError,
    );
    await lock1.close();
    await lock1.close();
    await expect(fs.access(lockPath)).rejects.toThrow();

    await expect(
      withImportLock(lockPath, async () => {
        throw new Error("inside");
      }),
    ).rejects.toThrow("inside");
    const lock2 = await acquireImportLock(lockPath);
    await lock2.release();
  });

  it("锁文件删除失败不能静默吞掉，close 抛错且恢复后可重试释放", async () => {
    const dir = await makeTempDir();
    const lockPath = path.join(dir, "locked-release.lock");
    const lock = await acquireImportLock(lockPath);

    vi.spyOn(fs, "unlink").mockRejectedValueOnce(
      Object.assign(new Error("EPERM: operation not permitted, unlink"), {
        code: "EPERM",
      }),
    );
    await expect(lock.close()).rejects.toBeInstanceOf(ImportLockReleaseError);
    expect((await fs.stat(lockPath)).isFile()).toBe(true);

    await lock.close();
    await expect(fs.access(lockPath)).rejects.toThrow();
  });
});

describe("Markdown 图片列表与超时对账", () => {
  it("生成 ![图片](url) 空行分隔列表", () => {
    expect(buildMarkdownImageList([])).toBe("");
    expect(buildMarkdownImageList(["/a.jpg", "/b.png"])).toBe(
      "![图片](/a.jpg)\n\n![图片](/b.png)",
    );
    expect(buildMarkdownImageList([{ url: " /c.jpg " }])).toBe(
      "![图片](/c.jpg)",
    );
  });

  it("对账只接受 64 位 hex 且 size + sha256 都一致", () => {
    const candidates: ReconcileCandidate[] = [
      { url: "/u/same-size.jpg", size: 2048, sha256: HEX_A },
      { url: "/u/real.jpg", size: 2048, sha256: HEX_B },
    ];
    expect(
      selectReconcileCandidate({ size: 2048, sha256: HEX_B }, candidates)?.url,
    ).toBe("/u/real.jpg");
    expect(
      selectReconcileCandidate(candidates, {
        size: 2048,
        sha256: HEX_B.toUpperCase(),
      })?.url,
    ).toBe("/u/real.jpg");

    for (const badHash of [
      "abc",
      "g".repeat(64),
      "a".repeat(63),
      "a".repeat(65),
      "",
    ]) {
      expect(
        selectReconcileCandidate({ size: 2048, sha256: badHash }, [
          { url: "/u/fake.jpg", size: 2048, sha256: badHash },
        ]),
      ).toBeUndefined();
    }
    expect(
      selectReconcileCandidate({ size: 1, sha256: HEX_B }, candidates),
    ).toBeUndefined();
  });
});

describe("复核不变量：uploadedAt 与 upsert 字段重置规则", () => {
  const T_OLD = "2026-12-30T01:00:00.000Z";

  it("saveManifest 与 loadManifest 都拒绝 uploaded 状态缺少 uploadedAt", async () => {
    const dir = await makeTempDir();
    const noTime = makeRecord();
    delete (noTime as Partial<ManifestRecord>).uploadedAt;
    const blankTime = makeRecord({ uploadedAt: "" });

    for (const [i, bad] of [noTime, blankTime].entries()) {
      await expect(
        saveManifest(path.join(dir, `save-${i}.json`), {
          version: MANIFEST_VERSION,
          records: [bad],
        }),
      ).rejects.toThrow(/uploadedAt|上传时间/);

      const p = path.join(dir, `load-${i}.json`);
      await fs.writeFile(
        p,
        JSON.stringify({ version: MANIFEST_VERSION, records: [bad] }),
        "utf8",
      );
      await expect(loadManifest(p)).rejects.toBeInstanceOf(
        ManifestCorruptError,
      );
    }

    // pending 状态没有上传时间可以保存/加载
    const pending = makeRecord({
      status: "pending",
      url: "",
      uploadedAt: undefined,
    });
    const okPath = path.join(dir, "pending.json");
    await saveManifest(okPath, {
      version: MANIFEST_VERSION,
      records: [pending],
    });
    expect((await loadManifest(okPath)).records[0].status).toBe("pending");
  });

  it("uploadSha256 变化时不保留旧 url 和旧 uploadedAt；相同 hash 保留", async () => {
    const initial = makeRecord({
      uploadSha256: HEX_A,
      sourceSha256: HEX_A,
      url: "/uploads/old.jpg",
      uploadedAt: T_OLD,
      status: "uploaded",
    });
    const base = upsertManifestRecord(createEmptyManifest(), initial);

    // hash 变化且未传新 url：旧 url 作废，变成空串；状态非 uploaded，旧 uploadedAt 不沿用
    const changedHashFailed = upsertManifestRecord(base, {
      sourcePath: initial.sourcePath,
      uploadSha256: HEX_B,
      status: "failed",
      error: "reupload failed",
    });
    expect(changedHashFailed.records[0].url).toBe("");
    expect(changedHashFailed.records[0].uploadedAt).toBeUndefined();

    // hash 变化但明确传了新 url，并转为 uploaded：允许新 url，uploadedAt 补当前 ISO 而非旧时间
    const before = Date.now();
    const changedHashUploaded = upsertManifestRecord(base, {
      sourcePath: initial.sourcePath,
      uploadSha256: HEX_B,
      url: "/uploads/new.jpg",
      status: "uploaded",
    });
    const rec = changedHashUploaded.records[0];
    expect(rec.url).toBe("/uploads/new.jpg");
    expect(typeof rec.uploadedAt).toBe("string");
    expect(Number.isNaN(Date.parse(rec.uploadedAt ?? ""))).toBe(false);
    expect(Date.parse(rec.uploadedAt ?? "")).toBeGreaterThanOrEqual(
      before - 5000,
    );
    expect(rec.uploadedAt).not.toBe(T_OLD);

    // hash 变化且未给新 url，却直接转 uploaded -> url 为空应拒绝
    expect(() =>
      upsertManifestRecord(base, {
        sourcePath: initial.sourcePath,
        uploadSha256: HEX_C,
        status: "uploaded",
      }),
    ).toThrow();

    // 相同 uploadSha256：保留已有 url 和首次 uploadedAt
    const sameHash = upsertManifestRecord(base, {
      sourcePath: initial.sourcePath,
      status: "uploaded",
      groupKey: "2024-01#1",
    });
    expect(sameHash.records[0].url).toBe("/uploads/old.jpg");
    expect(sameHash.records[0].uploadedAt).toBe(T_OLD);
  });

  it("完整旧记录展开到新哈希 patch 时仍丢弃旧 url 和 uploadedAt", () => {
    const initial = makeRecord({
      uploadSha256: HEX_A,
      sourceSha256: HEX_A,
      url: "/uploads/old-content.jpg",
      uploadedAt: T_OLD,
      status: "uploaded",
    });
    const base = upsertManifestRecord(createEmptyManifest(), initial);

    const changed = upsertManifestRecord(base, {
      ...base.records[0],
      uploadSha256: HEX_B,
      status: "failed",
      error: "new content upload failed",
    });

    expect(changed.records[0].url).toBe("");
    expect(changed.records[0].uploadedAt).toBeUndefined();
    expect(findUploadedRecord(changed, HEX_B)).toBeUndefined();
  });

  it("SHA-256 仅大小写变化不算新内容，保留有效上传关联", () => {
    const initial = makeRecord({
      uploadSha256: HEX_A.toLowerCase(),
      sourceSha256: HEX_A.toLowerCase(),
      url: "/uploads/same-content.jpg",
      uploadedAt: T_OLD,
      status: "uploaded",
    });
    const base = upsertManifestRecord(createEmptyManifest(), initial);

    const sameBytes = upsertManifestRecord(base, {
      sourcePath: base.records[0].sourcePath,
      uploadSha256: HEX_A.toUpperCase(),
      status: "uploaded",
    });

    expect(sameBytes.records[0].url).toBe("/uploads/same-content.jpg");
    expect(sameBytes.records[0].uploadedAt).toBe(T_OLD);
    expect(findUploadedRecord(sameBytes, HEX_A)?.url).toBe(
      "/uploads/same-content.jpg",
    );
  });

  it("新记录直接 upsert 为 uploaded 且未传 uploadedAt 时自动补当前 ISO 时间", () => {
    const state = upsertManifestRecord(createEmptyManifest(), {
      sourcePath: "/new/a.jpg",
      sourceSha256: HEX_A,
      uploadSha256: HEX_A,
      url: "/uploads/new-a.jpg",
      size: 100,
      groupKey: "N#1",
      status: "uploaded",
    });
    expect(typeof state.records[0].uploadedAt).toBe("string");
    expect(Number.isNaN(Date.parse(state.records[0].uploadedAt ?? ""))).toBe(
      false,
    );
    expect(Date.parse(state.records[0].uploadedAt ?? "")).toBeGreaterThan(
      Date.now() - 60_000,
    );
  });

  it("groupKey 变化时不保留旧 momentId 和 slug；未变时保留", () => {
    const initial = makeRecord({
      groupKey: "G#1",
      momentId: 77,
      slug: "old-slug",
    });
    const base = upsertManifestRecord(createEmptyManifest(), initial);

    const moved = upsertManifestRecord(base, {
      sourcePath: initial.sourcePath,
      groupKey: "G#2",
    });
    expect(moved.records[0].groupKey).toBe("G#2");
    expect(moved.records[0].momentId).toBeUndefined();
    expect(moved.records[0].slug).toBeUndefined();

    const movedWithSpread = upsertManifestRecord(base, {
      ...base.records[0],
      groupKey: "G#4",
    });
    expect(movedWithSpread.records[0].momentId).toBeUndefined();
    expect(movedWithSpread.records[0].slug).toBeUndefined();
    expect(findGroupMoment(movedWithSpread, "G#4")).toBeUndefined();

    const movedWithExplicitId = upsertManifestRecord(base, {
      sourcePath: initial.sourcePath,
      groupKey: "G#3",
      momentId: 99,
      slug: "new-slug",
    });
    expect(movedWithExplicitId.records[0].momentId).toBe(99);
    expect(movedWithExplicitId.records[0].slug).toBe("new-slug");

    const sameGroup = upsertManifestRecord(base, {
      sourcePath: initial.sourcePath,
      status: "uploaded",
    });
    expect(sameGroup.records[0].momentId).toBe(77);
    expect(sameGroup.records[0].slug).toBe("old-slug");
  });
});

describe("复核不变量：HEIC 重复产物自洽与转换后大小上限", () => {
  it("相同源、不同源同上传字节及缓存后续命中：duplicateOf 指向保留候选 path，记录与磁盘 jpg 一致", async () => {
    const dir = await makeTempDir();
    const s1 = tagged(HEIC_BYTES, "source-1");
    const s2 = tagged(HEIC_BYTES, "source-2-different");
    const p1 = await writeFixture(dir, "src/a1-main.heic", s1);
    const p2 = await writeFixture(dir, "src/a2-same-src.heic", s1);
    const p3 = await writeFixture(dir, "src/b-diff-src.heic", s2);
    const p4 = await writeFixture(dir, "src/c-same-as-b.heic", s2);
    const jpegBytes = tagged(TINY_JPEG, "common-upload-output");

    const report = await scanWechatDirectory(path.join(dir, "src"), {
      validate: makeMagicValidate(),
      convertHeic: async (_src, ctx) => {
        const out = path.join(ctx.tempDir, ctx.fileName);
        await fs.writeFile(out, jpegBytes);
        return out;
      },
      tempDir: path.join(dir, "tmp"),
    });

    expect(report.candidates).toHaveLength(1);
    expect(report.duplicates).toHaveLength(3);
    expect(report.corrupted).toHaveLength(0);

    const kept = report.candidates[0];
    expect(kept.sourcePath).toBe(p1);
    expect(kept.path.toLowerCase().endsWith(".jpg")).toBe(true);

    for (const d of report.duplicates) {
      expect(d.duplicateOf).toBe(kept.path);
      expect(d.path.toLowerCase().endsWith(".jpg")).toBe(true);
      expect(d.path).not.toBe(d.duplicateOf);
      expect(await sha256File(d.path)).toBe(d.sha256);
      expect((await fs.stat(d.path)).size).toBe(d.size);
      expect(d.sha256).toBe(kept.uploadSha256);
      expect(d.size).toBe(kept.size);
    }

    // 重复记录仍能追溯到各自的源 HEIC 文件，且缓存后续命中不映射到其它重复产物
    expect(report.duplicates.map((d) => d.sourcePath).sort()).toEqual(
      [p2, p3, p4].sort(),
    );
  });

  it("HEIC 大小上限按转换后 uploadSize：源超 20MiB 但 jpg 很小可导入；转换后超限才跳过", async () => {
    const dir = await makeTempDir();
    // 默认 20MiB：源 HEIC 超过 20MiB，但转换后 jpg 很小 -> 可导入
    const bigSource = Buffer.alloc(20 * 1024 * 1024 + 100, 0x77);
    await writeFixture(dir, "default/big-source.heic", bigSource);
    const smallJpeg = tagged(TINY_JPEG, "tiny-after-convert");

    const defaultReport = await scanWechatDirectory(path.join(dir, "default"), {
      validate: async () => "jpeg",
      convertHeic: async (_src, ctx) => {
        const out = path.join(ctx.tempDir, ctx.fileName);
        await fs.writeFile(out, smallJpeg);
        return out;
      },
      tempDir: path.join(dir, "tmp-default"),
    });
    expect(defaultReport.skipped).toHaveLength(0);
    expect(defaultReport.candidates).toHaveLength(1);
    expect(defaultReport.candidates[0].size).toBe(smallJpeg.length);
    expect(defaultReport.candidates[0].sourceSha256).toBe(
      expectedSha256(bigSource),
    );

    // 注入上限 1000：源 5000B -> 转换后恰好 1000B 可导入；源 500B -> 转换后 1001B 超限跳过
    const boundaryDir = path.join(dir, "boundary");
    await writeFixture(boundaryDir, "ok-heic.heic", Buffer.alloc(5000, 0x11));
    await writeFixture(boundaryDir, "over-after.heic", Buffer.alloc(500, 0x22));
    await writeFixture(
      boundaryDir,
      "normal-over.png",
      Buffer.alloc(1001, 0x33),
    );
    const boundaryReport = await scanWechatDirectory(boundaryDir, {
      validate: async (p) => (p.endsWith(".png") ? "png" : "jpeg"),
      maxBytes: 1000,
      convertHeic: async (src, ctx) => {
        const out = path.join(ctx.tempDir, ctx.fileName);
        const outSize = src.endsWith("ok-heic.heic") ? 1000 : 1001;
        const jpg = Buffer.alloc(outSize, 0x44);
        jpg[0] = 0xff;
        jpg[1] = 0xd8;
        jpg[2] = 0xff;
        await fs.writeFile(out, jpg);
        return out;
      },
      tempDir: path.join(dir, "tmp-boundary"),
    });

    expect(boundaryReport.candidates.map((c) => c.sourcePath)).toEqual([
      path.join(boundaryDir, "ok-heic.heic"),
    ]);
    expect(boundaryReport.candidates[0].size).toBe(1000);
    const tooLarge = boundaryReport.skipped.filter(
      (s) => s.reason === "too-large",
    );
    expect(tooLarge).toHaveLength(2);
    for (const s of tooLarge) {
      expect(s.size).toBe(1001);
      if (path.extname(s.path) === ".jpg") {
        await expect(fs.access(s.path)).rejects.toMatchObject({
          code: "ENOENT",
        });
      } else {
        expect((await fs.stat(s.path)).size).toBe(s.size);
      }
    }
  });
});

describe("HEIC 临时文件生命周期与重复缓存故障恢复", () => {
  it("拒绝把转换临时目录放在扫描根目录内，避免重扫导入自己的产物", async () => {
    const dir = await makeTempDir();
    await writeFixture(dir, "export/photo.heic", HEIC_BYTES);

    await expect(
      scanWechatDirectory(path.join(dir, "export"), {
        validate: async () => "jpeg",
        convertHeic: async (_src, ctx) => path.join(ctx.tempDir, ctx.fileName),
        tempDir: path.join(dir, "export", ".tmp"),
      }),
    ).rejects.toThrow("临时目录不能位于扫描根目录内");
  });

  it("失败与超限转换不留中间产物；report.cleanup 幂等且只清临时目录", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "export");
    const tempRoot = path.join(dir, "temp");
    const badSource = await writeFixture(root, "bad.heic", HEIC_BYTES);
    await writeFixture(
      root,
      "large.heic",
      tagged(HEIC_BYTES, "large-conversion"),
    );

    const report = await scanWechatDirectory(root, {
      maxBytes: 1000,
      tempDir: tempRoot,
      validate: async (filePath) => detectFormat(await fs.readFile(filePath)),
      convertHeic: async (sourcePath, ctx) => {
        if (sourcePath === badSource) {
          const intermediate = path.join(ctx.tempDir, "browser-output.bin");
          await fs.writeFile(intermediate, TINY_PNG);
          return intermediate;
        }
        const output = path.join(ctx.tempDir, ctx.fileName);
        const bytes = Buffer.alloc(1001, 0x44);
        bytes[0] = 0xff;
        bytes[1] = 0xd8;
        bytes[2] = 0xff;
        await fs.writeFile(output, bytes);
        return output;
      },
    });

    expect(report.corrupted).toHaveLength(1);
    expect(
      report.skipped.filter((item) => item.reason === "too-large"),
    ).toHaveLength(1);
    expect(
      (await fs.readdir(tempRoot, { recursive: true })).filter((entry) =>
        /\.(?:bin|jpe?g)$/i.test(String(entry)),
      ),
    ).toEqual([]);

    await report.cleanup();
    await report.cleanup();
    expect(await fs.readdir(tempRoot)).toEqual([]);
    expect((await fs.stat(badSource)).isFile()).toBe(true);
  });

  it("成功转换删除中间副本，cleanup 后才删除待上传 JPG 并保留源 HEIC", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "export");
    const source = await writeFixture(root, "photo.heic", HEIC_BYTES);
    const report = await scanWechatDirectory(root, {
      tempDir: path.join(dir, "temp"),
      validate: async () => "jpeg",
      convertHeic: async (_sourcePath, ctx) => {
        const intermediate = path.join(ctx.tempDir, "browser-output.bin");
        await fs.writeFile(intermediate, TINY_JPEG);
        return intermediate;
      },
    });

    const converted = report.candidates[0];
    await expect(
      fs.access(path.join(path.dirname(converted.path), "browser-output.bin")),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect((await fs.stat(converted.path)).isFile()).toBe(true);

    await report.cleanup();
    await expect(fs.access(converted.path)).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect((await fs.stat(source)).isFile()).toBe(true);
  });

  it("缓存产物缺失时恢复原候选并重指全部重复项，所有源仍恰好出现一次", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "export");
    const first = await writeFixture(root, "1-main.heic", HEIC_BYTES);
    const priorDuplicate = await writeFixture(
      root,
      "2-prior-copy.heic",
      HEIC_BYTES,
    );
    const middle = await writeFixture(
      root,
      "3-mid.heic",
      tagged(HEIC_BYTES, "different-source"),
    );
    const current = await writeFixture(root, "4-copy.heic", HEIC_BYTES);
    const convertedBySource = new Map<string, string>();
    let removeFirstAfterMid = false;

    const report = await scanWechatDirectory(root, {
      tempDir: path.join(dir, "temp"),
      validate: async () => {
        if (removeFirstAfterMid) {
          const firstOutput = convertedBySource.get(first);
          if (firstOutput) await fs.rm(firstOutput, { force: true });
          removeFirstAfterMid = false;
        }
        return "jpeg";
      },
      convertHeic: async (sourcePath, ctx) => {
        const output = path.join(ctx.tempDir, ctx.fileName);
        const sourceBytes = await fs.readFile(sourcePath);
        const outputBytes = Buffer.concat([TINY_JPEG, sourceBytes]);
        await fs.writeFile(output, outputBytes);
        convertedBySource.set(sourcePath, output);
        if (sourcePath.includes("3-mid")) removeFirstAfterMid = true;
        return output;
      },
    });

    expect(report.candidates.map((item) => item.sourcePath).sort()).toEqual(
      [first, middle].sort(),
    );
    expect(report.duplicates.map((item) => item.sourcePath).sort()).toEqual(
      [priorDuplicate, current].sort(),
    );
    expect(report.corrupted).toHaveLength(0);
    expect(report.stats.total).toBe(4);
    const candidatePaths = new Set(
      report.candidates.map((candidate) => candidate.path),
    );
    for (const candidate of report.candidates) {
      expect(await sha256File(candidate.path)).toBe(candidate.uploadSha256);
    }
    for (const duplicate of report.duplicates) {
      expect(candidatePaths.has(duplicate.duplicateOf)).toBe(true);
      expect(await sha256File(duplicate.path)).toBe(duplicate.sha256);
      expect(await sha256File(duplicate.duplicateOf)).toBe(duplicate.sha256);
    }
    await report.cleanup();
  });

  it("恢复转换也失败时原候选与当前源都进入失败报告，不漏源也不留悬空关联", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "export");
    const first = await writeFixture(root, "1-main.heic", HEIC_BYTES);
    const middle = await writeFixture(
      root,
      "2-mid.heic",
      tagged(HEIC_BYTES, "different-source"),
    );
    const current = await writeFixture(root, "3-copy.heic", HEIC_BYTES);
    let firstOutput = "";

    const report = await scanWechatDirectory(root, {
      tempDir: path.join(dir, "temp"),
      validate: async (filePath) => {
        if (filePath.includes("2-mid") && firstOutput) {
          await fs.rm(firstOutput, { force: true });
        }
        return "jpeg";
      },
      convertHeic: async (sourcePath, ctx) => {
        if (sourcePath === current) throw new Error("injected retry failure");
        const output = path.join(ctx.tempDir, ctx.fileName);
        const sourceBytes = await fs.readFile(sourcePath);
        await fs.writeFile(output, Buffer.concat([TINY_JPEG, sourceBytes]));
        if (sourcePath === first) firstOutput = output;
        return output;
      },
    });

    expect(report.candidates.map((item) => item.sourcePath)).toEqual([middle]);
    expect(report.duplicates).toHaveLength(0);
    expect(report.corrupted.map((item) => item.path).sort()).toEqual(
      [first, current].sort(),
    );
    expect(report.stats.total).toBe(3);
    await report.cleanup();
  });
});
