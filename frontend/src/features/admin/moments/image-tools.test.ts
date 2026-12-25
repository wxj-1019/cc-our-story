import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatSize,
  insertImage,
  isHeic,
  prepareImage,
  toJpeg,
} from "./image-tools";

const file = (name: string, type = "") =>
  new File(["x"], name, { type: type || undefined });

describe("isHeic", () => {
  it("按扩展名认 iPhone 原图", () => {
    expect(isHeic(file("IMG_0001.HEIC"))).toBe(true);
    expect(isHeic(file("photo.heif"))).toBe(true);
  });

  it("按类型认：有的浏览器把扩展名抹掉了", () => {
    expect(isHeic(file("photo", "image/heic"))).toBe(true);
    expect(isHeic(file("photo", "image/heif"))).toBe(true);
  });

  it("别的图片不算", () => {
    expect(isHeic(file("a.jpg", "image/jpeg"))).toBe(false);
    expect(isHeic(file("a.png", "image/png"))).toBe(false);
    expect(isHeic(file("a.webp"))).toBe(false);
  });
});

describe("prepareImage", () => {
  it("不是 HEIC 就原样交回去", async () => {
    const photo = file("a.jpg", "image/jpeg");
    await expect(prepareImage(photo)).resolves.toBe(photo);
  });

  it("HEIC 在这个环境里转不了时，给的是能照着做的提示，不是一句技术错误", async () => {
    // jsdom 不会解码图片，所以这里一定失败。
    await expect(prepareImage(file("IMG_0001.HEIC"))).rejects.toThrow(
      "这张 iPhone 原图在当前浏览器里无法转换",
    );
  });
});

describe("toJpeg", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("画到画布上导出 JPEG，文件名换成 .jpg，用完的位图顺手释放", async () => {
    const source = file("IMG_0002.HEIC");
    const bitmap = { width: 4, height: 3, close: vi.fn() };
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => bitmap),
    );

    const context = { drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
      (callback) => {
        callback(new Blob(["jpeg-bytes"], { type: "image/jpeg" }));
      },
    );

    const result = await toJpeg(source);

    expect(result.name).toBe("IMG_0002.jpg");
    expect(result.type).toBe("image/jpeg");
    await expect(result.text()).resolves.toBe("jpeg-bytes");
    expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 0);
    expect(bitmap.close).toHaveBeenCalled();
    expect(vi.mocked(createImageBitmap)).toHaveBeenCalledWith(source);
  });
});

describe("insertImage", () => {
  const snippet = "![图片](/uploads/a.jpg)";

  it("光标从没落进过正文：接在最后，前面空一行", () => {
    expect(insertImage("第一段\n\n第二段", null, "/uploads/a.jpg")).toEqual({
      content: `第一段\n\n第二段\n\n${snippet}`,
      caret: ("第一段\n\n第二段\n\n" + snippet).length,
    });
  });

  it("正文是空的：直接就是这张图", () => {
    expect(insertImage("", null, "/uploads/a.jpg")).toEqual({
      content: snippet,
      caret: snippet.length,
    });
  });

  it("插在光标所在那一行的末尾，后面的内容另起一段", () => {
    const content = "第一行\n第二行\n第三行";
    // 光标在第二行中间。
    const result = insertImage(content, 6, "/uploads/a.jpg");
    expect(result.content).toBe(`第一行\n第二行\n\n${snippet}\n\n第三行`);
    // 新光标落在图片后面。
    expect(result.content.slice(0, result.caret).endsWith(snippet)).toBe(true);
  });

  it("光标在最后一行的中间：图片接在这一行后面", () => {
    const result = insertImage("只有一行", 2, "/uploads/a.jpg");
    expect(result.content).toBe(`只有一行\n\n${snippet}`);
  });

  it("那一行后面本来就空着行：不再多空", () => {
    const content = "第一行\n\n第二行";
    const result = insertImage(content, 1, "/uploads/a.jpg");
    expect(result.content).toBe(`第一行\n\n${snippet}\n\n第二行`);
  });

  it("光标位置超出范围也不会把正文弄坏", () => {
    const result = insertImage("短", 999, "/uploads/a.jpg");
    expect(result.content).toBe(`短\n\n${snippet}`);
    const negative = insertImage("短", -5, "/uploads/a.jpg");
    expect(negative.content).toBe(`短\n\n${snippet}`);
  });
});

describe("formatSize", () => {
  it("不到 1MB 按整数 KB 说", () => {
    expect(formatSize(0)).toBe("0 KB");
    expect(formatSize(512 * 1024)).toBe("512 KB");
  });

  it("1MB 起保留一位小数", () => {
    expect(formatSize(1024 * 1024)).toBe("1.0 MB");
    expect(formatSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });
});
