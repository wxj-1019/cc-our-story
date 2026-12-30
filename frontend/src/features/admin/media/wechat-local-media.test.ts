// @vitest-environment node
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  addLocalMediaUrl,
  buildLocalMediaIndex,
  findLocalMedia,
  localMediaEntryForUrl,
} from "./wechat-local-media";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-local-media-"));
  tempDirs.push(dir);
  return dir;
}

async function fixture(
  root: string,
  relative: string,
  contents: string,
): Promise<string> {
  const filePath = path.join(root, relative);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, contents);
  return filePath;
}

function sha256(contents: string): string {
  return createHash("sha256").update(contents).digest("hex");
}

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe("本地 uploads 哈希索引", () => {
  it("目录不存在时返回空索引，便于全新站点首次导入", async () => {
    const dir = await makeTempDir();
    const index = await buildLocalMediaIndex(path.join(dir, "missing"));
    expect(index.byHash.size).toBe(0);
    expect(index.byUrl.size).toBe(0);
  });

  it("递归索引真实字节，生成编码后的 /uploads URL 与 SHA-256", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "uploads");
    const filePath = await fixture(
      root,
      "ourstory/public/2026/12/a b.png",
      "png-bytes",
    );

    const index = await buildLocalMediaIndex(root);
    const url = "/uploads/ourstory/public/2026/12/a%20b.png";
    const entry = index.byUrl.get(url);

    expect(entry).toEqual({
      path: filePath,
      url,
      size: Buffer.byteLength("png-bytes"),
      sha256: sha256("png-bytes"),
    });
    expect(index.byHash.get(sha256("png-bytes"))).toEqual(entry);
  });

  it("同字节只保留首个哈希候选，但每个 URL 都可独立验证", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "uploads");
    const first = await fixture(root, "z/second.png", "same");
    await fixture(root, "a/first.png", "same");

    const index = await buildLocalMediaIndex(root);
    expect(index.byUrl.size).toBe(2);
    expect(index.byHash.size).toBe(1);
    expect(index.byHash.get(sha256("same"))?.path).not.toBe(first);
    expect(index.byHash.get(sha256("same"))?.url).toBe("/uploads/a/first.png");
  });

  it("清单 URL 失效时回退到同大小同哈希的其它本地对象", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "uploads");
    await fixture(root, "a/good.png", "good");
    const index = await buildLocalMediaIndex(root);

    expect(
      findLocalMedia(index, {
        url: "/uploads/deleted.png",
        size: 4,
        uploadSha256: sha256("good"),
      })?.url,
    ).toBe("/uploads/a/good.png");
    expect(
      findLocalMedia(index, {
        url: "/uploads/a/good.png",
        size: 5,
        uploadSha256: sha256("good"),
      }),
    ).toBeUndefined();
    expect(
      findLocalMedia(index, {
        size: 4,
        uploadSha256: "not-a-sha",
      }),
    ).toBeUndefined();
  });

  it("上传成功后可将新对象加入索引；重复哈希仍沿用首个对象", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "uploads");
    await fixture(root, "a/first.png", "same");
    const index = await buildLocalMediaIndex(root);
    await fixture(root, "b/new.png", "same");

    const added = await addLocalMediaUrl(index, root, "/uploads/b/new.png");
    expect(added.url).toBe("/uploads/b/new.png");
    expect(index.byUrl.get(added.url)).toEqual(added);
    expect(index.byHash.get(sha256("same"))?.url).toBe("/uploads/a/first.png");
  });
});

describe("本地媒体 URL 防穿越", () => {
  it("只接受 /uploads 下的相对路径并读取真实文件", async () => {
    const dir = await makeTempDir();
    const root = path.join(dir, "uploads");
    await fixture(root, "nested/photo.jpg", "jpeg");

    await expect(
      localMediaEntryForUrl(root, "/uploads/nested/photo.jpg"),
    ).resolves.toMatchObject({
      url: "/uploads/nested/photo.jpg",
      size: 4,
      sha256: sha256("jpeg"),
    });
  });

  it.each([
    "https://example.com/uploads/a.png",
    "/media/a.png",
    "/uploads/../outside.png",
    "/uploads/%2e%2e/outside.png",
    "/uploads/a%2Fb.png",
    "/uploads/a%5Cb.png",
    "/uploads/a.png?token=secret",
    "/uploads/a.png#fragment",
    "/uploads/%E0%A4%A.png",
  ])("拒绝危险或带附加参数的 URL：%s", async (url) => {
    const dir = await makeTempDir();
    await expect(
      localMediaEntryForUrl(path.join(dir, "uploads"), url),
    ).rejects.toThrow();
  });
});
