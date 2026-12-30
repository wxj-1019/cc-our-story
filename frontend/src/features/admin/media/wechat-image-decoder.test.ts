// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { HeicConverter, ValidateImageFn } from "./wechat-import";
import { scanWechatDirectory } from "./wechat-import";
import {
  createBrowserImageDecoder,
  isSafeJpgFileName,
  resolveHeicOutputPath,
  sniffImageFormat,
  type DecodedImageFormat,
  type WechatImageDecoder,
} from "./wechat-image-decoder";

const tempDirs: string[] = [];

async function makeTempDir(prefix = "wechat-decoder-test-"): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

function ascii(text: string): number[] {
  return Array.from(text, (ch) => ch.charCodeAt(0));
}

function bytesOf(...parts: Array<Iterable<number>>): Uint8Array {
  const out: number[] = [];
  for (const part of parts) out.push(...part);
  return new Uint8Array(out);
}

function buildFtyp(
  majorBrand: string,
  compatibleBrands: string[] = [],
  declaredSize?: number,
): Uint8Array {
  const size = declaredSize ?? 16 + compatibleBrands.length * 4;
  const bodyLength = 16 + Math.max(0, compatibleBrands.length) * 4;
  const bytes = new Uint8Array(Math.max(bodyLength, declaredSize ?? 0, 16));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, size >>> 0, false);
  bytes.set(ascii("ftyp"), 4);
  bytes.set(ascii(majorBrand), 8);
  view.setUint32(12, 0, false);
  compatibleBrands.forEach((brand, index) => {
    bytes.set(ascii(brand), 16 + index * 4);
  });
  return bytes;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const ICON_192_PATH = path.resolve(
  process.cwd(),
  "public",
  "assets",
  "icons",
  "icon-192.png",
);

const BROWSER_IT_TIMEOUT = 120_000;

// ---------------------------------------------------------------------------
// 1. sniffImageFormat：纯 magic bytes 识别
// ---------------------------------------------------------------------------

describe("sniffImageFormat", () => {
  it("识别 JPEG（FF D8 FF）", () => {
    const format: DecodedImageFormat | null = sniffImageFormat(
      bytesOf([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], ascii("JFIF")),
    );
    expect(format).toBe("jpeg");
    expect(sniffImageFormat(new Uint8Array([0xff, 0xd8, 0xff]))).toBe("jpeg");
  });

  it("识别完整 8 字节 PNG 签名", () => {
    expect(sniffImageFormat(new Uint8Array(PNG_SIGNATURE))).toBe("png");
    expect(
      sniffImageFormat(
        bytesOf(PNG_SIGNATURE, [0x00, 0x00, 0x00, 0x0d], ascii("IHDR")),
      ),
    ).toBe("png");
  });

  it("识别 GIF87a 与 GIF89a", () => {
    expect(sniffImageFormat(bytesOf(ascii("GIF87a"), [0, 0]))).toBe("gif");
    expect(sniffImageFormat(bytesOf(ascii("GIF89a"), [1, 2]))).toBe("gif");
  });

  it("识别 RIFF + WEBP 容器", () => {
    expect(
      sniffImageFormat(
        bytesOf(ascii("RIFF"), [0x24, 0, 0, 0], ascii("WEBP"), ascii("VP8 ")),
      ),
    ).toBe("webp");
    expect(
      sniffImageFormat(bytesOf(ascii("RIFF"), [4, 0, 0, 0], ascii("WEBP"))),
    ).toBe("webp");
  });

  it("通过 ftyp major brand 识别 AVIF（avif / avis）", () => {
    expect(sniffImageFormat(buildFtyp("avif", ["avif", "mif1"]))).toBe("avif");
    expect(sniffImageFormat(buildFtyp("avis", ["avis"]))).toBe("avif");
    expect(sniffImageFormat(buildFtyp("avif"))).toBe("avif");
  });

  it("通过 ftyp compatible brand 识别 AVIF（major 为通用 mif1）", () => {
    expect(sniffImageFormat(buildFtyp("mif1", ["mif1", "avif"]))).toBe("avif");
    expect(sniffImageFormat(buildFtyp("mif1", ["mif1", "avis"]))).toBe("avif");
    expect(sniffImageFormat(buildFtyp("iso8", ["iso8", "avif"]))).toBe("avif");
  });

  it("AVIF brand 与 mif1/msf1 同时出现时优先判定 avif", () => {
    expect(sniffImageFormat(buildFtyp("mif1", ["msf1", "mif1", "avif"]))).toBe(
      "avif",
    );
    expect(sniffImageFormat(buildFtyp("heic", ["mif1", "avis"]))).toBe("avif");
  });

  it("识别常见 HEIC/HEIF major brand", () => {
    const brands = [
      "heic",
      "heix",
      "hevc",
      "hevx",
      "heim",
      "heis",
      "hevm",
      "hevs",
      "mif1",
      "msf1",
    ];
    for (const brand of brands) {
      expect(sniffImageFormat(buildFtyp(brand, ["mif1"]))).toBe("heic");
      expect(sniffImageFormat(buildFtyp(brand))).toBe("heic");
    }
  });

  it("识别常见 HEIC/HEIF compatible brand（含非首个位置）", () => {
    expect(sniffImageFormat(buildFtyp("mif1", ["mif1", "heic"]))).toBe("heic");
    expect(sniffImageFormat(buildFtyp("iso8", ["iso8", "heix"]))).toBe("heic");
    expect(sniffImageFormat(buildFtyp("msf1", ["msf1", "hevc"]))).toBe("heic");
    expect(sniffImageFormat(buildFtyp("xxxx", ["yyyy", "zzzz", "hevx"]))).toBe(
      "heic",
    );
  });

  it("拒绝非目标 BMFF brand（如普通 mp4 视频）", () => {
    expect(sniffImageFormat(buildFtyp("mp42", ["mp42", "mp41", "isom"]))).toBe(
      null,
    );
    expect(sniffImageFormat(buildFtyp("isom", ["iso2", "avc1"]))).toBe(null);
    expect(sniffImageFormat(buildFtyp("qt  ", ["qt  "]))).toBe(null);
  });

  it("短输入全部返回 null（各格式逐字节截断）", () => {
    expect(sniffImageFormat(new Uint8Array(0))).toBe(null);
    for (let len = 1; len <= 2; len += 1) {
      expect(
        sniffImageFormat(new Uint8Array([0xff, 0xd8, 0xff]).subarray(0, len)),
      ).toBe(null);
    }
    for (let len = 1; len < 8; len += 1) {
      expect(
        sniffImageFormat(new Uint8Array(PNG_SIGNATURE).subarray(0, len)),
      ).toBe(null);
    }
    for (let len = 1; len < 6; len += 1) {
      expect(sniffImageFormat(bytesOf(ascii("GIF89a")).subarray(0, len))).toBe(
        null,
      );
    }
    for (let len = 1; len < 12; len += 1) {
      expect(
        sniffImageFormat(
          bytesOf(ascii("RIFF"), [4, 0, 0, 0], ascii("WEBP")).subarray(0, len),
        ),
      ).toBe(null);
    }
    const ftyp = buildFtyp("heic", ["mif1"]);
    for (let len = 0; len < 16; len += 1) {
      expect(sniffImageFormat(ftyp.subarray(0, len))).toBe(null);
    }
  });

  it("伪造 magic bytes 返回 null", () => {
    // 差一个字节的伪 PNG / JPEG / GIF
    const badPng = new Uint8Array(PNG_SIGNATURE);
    badPng[7] = 0x00;
    expect(sniffImageFormat(badPng)).toBe(null);
    expect(sniffImageFormat(new Uint8Array([0xff, 0xd8, 0x00]))).toBe(null);
    expect(sniffImageFormat(bytesOf(ascii("GIF87b")))).toBe(null);
    expect(sniffImageFormat(bytesOf(ascii("GIF89")))).toBe(null);

    // RIFF 但子格式为 WAVE / AVI，或 WEBP 出现在偏移 0
    expect(
      sniffImageFormat(bytesOf(ascii("RIFF"), [4, 0, 0, 0], ascii("WAVE"))),
    ).toBe(null);
    expect(
      sniffImageFormat(bytesOf(ascii("RIFF"), [4, 0, 0, 0], ascii("AVI "))),
    ).toBe(null);
    expect(
      sniffImageFormat(bytesOf(ascii("WEBP"), [0, 0, 0, 0], ascii("WEBP"))),
    ).toBe(null);

    // 前缀 Magic 偏移不为 0
    expect(sniffImageFormat(bytesOf([0x00], [0xff, 0xd8, 0xff, 0xe0]))).toBe(
      null,
    );
    expect(sniffImageFormat(bytesOf([0x00, 0x00], PNG_SIGNATURE))).toBe(null);

    // ftyp 伪造 size：太小、0、largesize(1)
    for (const badSize of [0, 1, 8, 12, 15]) {
      expect(sniffImageFormat(buildFtyp("heic", ["mif1"], badSize))).toBe(null);
    }
    // ftyp 未在 offset 4（前面伪造 free box）
    const shifted = new Uint8Array(24);
    new DataView(shifted.buffer).setUint32(0, 8, false);
    shifted.set(ascii("free"), 4);
    shifted.set(buildFtyp("avif"), 8);
    expect(sniffImageFormat(shifted)).toBe(null);

    // 随机文本 / HTML 伪装
    expect(sniffImageFormat(bytesOf(ascii("not an image, plain text")))).toBe(
      null,
    );
    expect(sniffImageFormat(bytesOf(ascii("<html><body>png</body>")))).toBe(
      null,
    );
  });

  it("遵守 ftyp box 边界且只读取完整的 4 字节 brand", () => {
    // 声明 size=16（无 compatible brand），后面紧跟 avif 字样也不能算入
    const noCompatible = buildFtyp("mp42", ["avif"], 16);
    expect(sniffImageFormat(noCompatible)).toBe(null);

    // compatible brand 被截断一半（只有 2 字节）时不能误匹配
    const full = buildFtyp("iso8", ["heic"]);
    expect(sniffImageFormat(full.subarray(0, 18))).toBe(null);

    // 头部只读取了部分字节（box 声明 size 大于当前 buffer）但完整 brand 已在内，可识别
    expect(sniffImageFormat(full.subarray(0, 20))).toBe("heic");
  });

  it("正确处理带 byteOffset 的 Uint8Array 视图", () => {
    const padded = bytesOf([0xde, 0xad, 0xbe, 0xef], PNG_SIGNATURE);
    const view = padded.subarray(4);
    expect(view.byteOffset).toBe(4);
    expect(sniffImageFormat(view)).toBe("png");
  });
});

// ---------------------------------------------------------------------------
// 2. 输出文件名与输出路径保护（纯逻辑）
// ---------------------------------------------------------------------------

describe("isSafeJpgFileName", () => {
  it("接受安全的 .jpg basename", () => {
    for (const name of [
      "photo.jpg",
      "IMG_1234.jpg",
      "a.jpg",
      "中文文件名.jpg",
      "my photo (1).jpg",
      ".hidden.jpg",
    ]) {
      expect(isSafeJpgFileName(name)).toBe(true);
    }
  });

  it("拒绝非 .jpg 扩展名或空 stem", () => {
    for (const name of [
      "",
      "photo.png",
      "photo.jpeg",
      "photo.JPG",
      "photo.heic",
      "photo.jpg.exe",
      "photo.jpg.png",
      "jpg",
      ".jpg",
    ]) {
      expect(isSafeJpgFileName(name)).toBe(false);
    }
  });

  it("拒绝目录穿越、分隔符、绝对路径与 Windows 盘符", () => {
    for (const name of [
      "../evil.jpg",
      "..\\evil.jpg",
      "sub/evil.jpg",
      "sub\\evil.jpg",
      "./evil.jpg",
      "/abs/evil.jpg",
      "\\\\server\\share\\evil.jpg",
      "C:\\evil.jpg",
      "C:evil.jpg",
      "a:b.jpg",
      "..jpg",
      ".jpg",
      "..",
      ".",
    ]) {
      expect(isSafeJpgFileName(name)).toBe(false);
    }
  });

  it("拒绝 NUL、控制字符与 Windows 非法字符以及非字符串", () => {
    for (const name of [
      "evil\0.jpg",
      "evil\n.jpg",
      "evil\t.jpg",
      "a<b.jpg",
      "a>b.jpg",
      'a"b.jpg',
      "a|b.jpg",
      "a?b.jpg",
      "a*b.jpg",
    ]) {
      expect(isSafeJpgFileName(name)).toBe(false);
    }
    for (const value of [undefined, null, 123, {}, ["a.jpg"]]) {
      expect(isSafeJpgFileName(value)).toBe(false);
    }
  });
});

describe("resolveHeicOutputPath", () => {
  it("将合法 fileName 解析为 tempDir 下的绝对输出路径", () => {
    const tempDir = path.join(os.tmpdir(), "wechat-out-check");
    const out = resolveHeicOutputPath(
      path.join(os.tmpdir(), "src", "IMG_0001.HEIC"),
      tempDir,
      "IMG_0001.jpg",
    );
    expect(out).toBe(path.resolve(tempDir, "IMG_0001.jpg"));
    expect(path.dirname(out)).toBe(path.resolve(tempDir));
  });

  it("对非法 fileName / tempDir 抛错", () => {
    const tempDir = path.join(os.tmpdir(), "wechat-out-check");
    for (const fileName of [
      "../evil.jpg",
      "..\\evil.jpg",
      "sub/evil.jpg",
      "photo.png",
      "",
      ".jpg",
      "C:\\evil.jpg",
      "a\0b.jpg",
    ]) {
      expect(() =>
        resolveHeicOutputPath(
          path.join(tempDir, "src.heic"),
          tempDir,
          fileName,
        ),
      ).toThrow();
    }
    expect(() =>
      resolveHeicOutputPath("/tmp/src.heic", "", "ok.jpg"),
    ).toThrow();
    expect(() =>
      resolveHeicOutputPath("/tmp/src.heic", "   ", "ok.jpg"),
    ).toThrow();
  });

  it("拒绝输出路径与源文件路径相同（含规范化后的相同路径）", () => {
    const dir = path.join(os.tmpdir(), "same-path-check");
    const sourceInDir = path.join(dir, "photo.jpg");
    expect(() => resolveHeicOutputPath(sourceInDir, dir, "photo.jpg")).toThrow(
      /相同|覆盖|源文件/,
    );
    const weirdSource = path.join(dir, "sub", "..", "photo.jpg");
    expect(() =>
      resolveHeicOutputPath(weirdSource, dir, "photo.jpg"),
    ).toThrow();
  });

  it("Windows 下输出与源路径比较不区分大小写", () => {
    if (process.platform !== "win32") return;
    const dir = path.join(os.tmpdir(), "case-check");
    const source = path.join(dir.toUpperCase(), "PHOTO.JPG");
    expect(() => resolveHeicOutputPath(source, dir, "photo.jpg")).toThrow();
  });
});

// ---------------------------------------------------------------------------
// 3. 浏览器集成（仅 RUN_WECHAT_BROWSER_TESTS=1 时运行）
// ---------------------------------------------------------------------------

describe("浏览器图片解码集成", () => {
  it.skipIf(process.env.RUN_WECHAT_BROWSER_TESTS !== "1")(
    "validate 用真实 public/assets/icons/icon-192.png 解码并返回 png",
    async () => {
      const realPng = await fs.readFile(ICON_192_PATH);
      expect(sniffImageFormat(realPng)).toBe("png");

      const decoder: WechatImageDecoder = await createBrowserImageDecoder();
      try {
        const format = await decoder.validate(ICON_192_PATH);
        expect(format).toBe("png");

        // 接口签名与 wechat-import.ts 的注入类型直接兼容
        const validateFn: ValidateImageFn = decoder.validate;
        const convertFn: HeicConverter = decoder.convertHeic;
        expect(typeof validateFn).toBe("function");
        expect(typeof convertFn).toBe("function");
      } finally {
        await decoder.close();
      }
    },
    BROWSER_IT_TIMEOUT,
  );

  it.skipIf(process.env.RUN_WECHAT_BROWSER_TESTS !== "1")(
    "validate 不信任扩展名或 File.type（PNG 改名 .jpg 仍返回 sniff 的 png）",
    async () => {
      const dir = await makeTempDir();
      const mislabeled = path.join(dir, "actually-png.jpg");
      await fs.copyFile(ICON_192_PATH, mislabeled);

      const decoder = await createBrowserImageDecoder({ headless: true });
      try {
        expect(await decoder.validate(mislabeled)).toBe("png");
      } finally {
        await decoder.close();
      }
    },
    BROWSER_IT_TIMEOUT,
  );

  it.skipIf(process.env.RUN_WECHAT_BROWSER_TESTS !== "1")(
    "validate 拒绝伪造 PNG（magic 匹配但 createImageBitmap 解不出）与非图片文件",
    async () => {
      const dir = await makeTempDir();
      // 前 8 字节是合法 PNG 签名，后面全是垃圾，魔数嗅探会当成 png
      const fakePng = path.join(dir, "fake-magic.png");
      await fs.writeFile(
        fakePng,
        bytesOf(
          PNG_SIGNATURE,
          [0x00, 0x00, 0x00, 0x0d],
          ascii("IHDR"),
          [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        ),
      );
      expect(sniffImageFormat(await fs.readFile(fakePng))).toBe("png");

      // 扩展名为 .png 但内容只是文本
      const textPng = path.join(dir, "text-only.png");
      await fs.writeFile(textPng, "this is definitely not a png file");

      const missing = path.join(dir, "does-not-exist.png");

      const decoder = await createBrowserImageDecoder();
      try {
        await expect(decoder.validate(fakePng)).rejects.toThrow(/解码/);
        await expect(decoder.validate(fakePng)).rejects.toThrow();
        await expect(decoder.validate(textPng)).rejects.toThrow();
        await expect(decoder.validate(missing)).rejects.toThrow();
      } finally {
        await decoder.close();
      }
    },
    BROWSER_IT_TIMEOUT,
  );

  it.skipIf(process.env.RUN_WECHAT_BROWSER_TESTS !== "1")(
    "canvas 编码管线以可解码 PNG 验证 JPEG/wx/源只读（不断言本机支持真实 HEIC）",
    async () => {
      const dir = await makeTempDir();
      const tempDir = path.join(dir, "out");
      await fs.mkdir(tempDir, { recursive: true });
      // 仅验证转换与写出机制；真实 HEIC 能否输入取决于浏览器原生编解码器。
      const sourcePath = path.join(dir, "decodable-input.png");
      const sourceBytes = await fs.readFile(ICON_192_PATH);
      await fs.writeFile(sourcePath, sourceBytes);

      const decoder = await createBrowserImageDecoder();
      try {
        const outPath = await decoder.convertHeic(sourcePath, {
          tempDir,
          fileName: "converted.jpg",
        });
        expect(path.resolve(outPath)).toBe(
          path.resolve(tempDir, "converted.jpg"),
        );
        expect(path.resolve(outPath)).not.toBe(path.resolve(sourcePath));

        const outBytes = new Uint8Array(await fs.readFile(outPath));
        expect(outBytes.length).toBeGreaterThan(0);
        expect(sniffImageFormat(outBytes)).toBe("jpeg");
        // 转换产物还能被浏览器真正解码为 jpeg
        expect(await decoder.validate(outPath)).toBe("jpeg");

        // 源文件字节完全未被修改
        const sourceAfter = await fs.readFile(sourcePath);
        expect(Buffer.compare(sourceAfter, sourceBytes)).toBe(0);

        // wx：同名输出已存在时拒绝覆盖，原文件字节不变
        await expect(
          decoder.convertHeic(sourcePath, {
            tempDir,
            fileName: "converted.jpg",
          }),
        ).rejects.toThrow();
        const outAfterConflict = await fs.readFile(outPath);
        expect(Buffer.compare(outAfterConflict, outBytes)).toBe(0);

        // fileName 穿越 / 非 .jpg 拒绝，且不在 tempDir 外写出文件
        await expect(
          decoder.convertHeic(sourcePath, {
            tempDir,
            fileName: "../escaped.jpg",
          }),
        ).rejects.toThrow();
        await expect(fs.stat(path.join(dir, "escaped.jpg"))).rejects.toThrow();
        await expect(
          decoder.convertHeic(sourcePath, {
            tempDir,
            fileName: "bad-name.png",
          }),
        ).rejects.toThrow();

        // 输出路径等于源路径时拒绝且不破坏源文件
        const jpgSource = path.join(tempDir, "self.jpg");
        await fs.copyFile(outPath, jpgSource);
        const selfBefore = await fs.readFile(jpgSource);
        await expect(
          decoder.convertHeic(jpgSource, {
            tempDir,
            fileName: "self.jpg",
          }),
        ).rejects.toThrow();
        expect(Buffer.compare(await fs.readFile(jpgSource), selfBefore)).toBe(
          0,
        );

        // 浏览器解不出的伪 HEIC：抛明确错误且不产出伪 JPG
        const fakeHeic = path.join(dir, "corrupt.heic");
        await fs.writeFile(fakeHeic, buildFtyp("heic", ["mif1"]));
        await expect(
          decoder.convertHeic(fakeHeic, {
            tempDir,
            fileName: "should-not-exist.jpg",
          }),
        ).rejects.toThrow(/HEIC|解码/);
        await expect(
          fs.stat(path.join(tempDir, "should-not-exist.jpg")),
        ).rejects.toThrow();
      } finally {
        await decoder.close();
        await decoder.close();
      }

      // close 之后再调用 validate 应给出明确错误而不是浏览器内部异常
      await expect(decoder.validate(ICON_192_PATH)).rejects.toThrow(/关闭/);
    },
    BROWSER_IT_TIMEOUT,
  );

  it.skipIf(process.env.RUN_WECHAT_BROWSER_TESTS !== "1")(
    "可直接作为 wechat-import scanWechatDirectory 的 validate / convertHeic 使用",
    async () => {
      const rootDir = await makeTempDir("wechat-scan-int-");
      await fs.copyFile(ICON_192_PATH, path.join(rootDir, "photo.png"));
      // 伪装扩展名的 png（扩展名 .jpg 但魔数是 png）会被扫描器按格式不一致标记
      await fs.copyFile(ICON_192_PATH, path.join(rootDir, "wrong-ext.jpg"));

      const decoder = await createBrowserImageDecoder({
        channel: "msedge",
        headless: true,
      });
      try {
        const report = await scanWechatDirectory(rootDir, {
          validate: decoder.validate,
          convertHeic: decoder.convertHeic,
          groupName: "测试组",
        });
        expect(report.candidates).toHaveLength(1);
        expect(report.candidates[0]?.path).toBe(
          path.join(rootDir, "photo.png"),
        );
        expect(report.corrupted).toHaveLength(1);
        expect(report.corrupted[0]?.path).toBe(
          path.join(rootDir, "wrong-ext.jpg"),
        );
      } finally {
        await decoder.close();
      }
    },
    BROWSER_IT_TIMEOUT,
  );
});
