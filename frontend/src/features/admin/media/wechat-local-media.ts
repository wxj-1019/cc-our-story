import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  const stream = createReadStream(filePath);
  for await (const chunk of stream) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export interface LocalMediaEntry {
  path: string;
  url: string;
  size: number;
  sha256: string;
}

export interface LocalMediaIndex {
  byHash: Map<string, LocalMediaEntry>;
  byUrl: Map<string, LocalMediaEntry>;
}

export interface LocalMediaQuery {
  url?: string;
  size: number;
  uploadSha256: string;
}

function publicUrl(rootDir: string, filePath: string): string {
  const relative = path.relative(rootDir, filePath);
  const key = relative
    .split(path.sep)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `/uploads/${key}`;
}

async function entryFromFile(
  rootDir: string,
  filePath: string,
): Promise<LocalMediaEntry> {
  const before = await fs.stat(filePath);
  if (!before.isFile()) throw new Error("本地媒体不是普通文件");
  const sha256 = await sha256File(filePath);
  const after = await fs.stat(filePath);
  if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
    throw new Error("建立本地媒体索引时文件发生变化，请重试");
  }
  return {
    path: filePath,
    url: publicUrl(rootDir, filePath),
    size: after.size,
    sha256,
  };
}

async function collectFiles(rootDir: string): Promise<string[]> {
  const files: string[] = [];
  async function visit(directory: string): Promise<void> {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const filePath = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(filePath);
      else if (entry.isFile()) files.push(filePath);
    }
  }
  await visit(rootDir);
  files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return files;
}

export async function buildLocalMediaIndex(
  uploadsRoot: string,
): Promise<LocalMediaIndex> {
  const rootDir = path.resolve(uploadsRoot);
  const index: LocalMediaIndex = { byHash: new Map(), byUrl: new Map() };
  let files: string[];
  try {
    files = await collectFiles(rootDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return index;
    throw error;
  }

  for (const filePath of files) {
    const entry = await entryFromFile(rootDir, filePath);
    index.byUrl.set(entry.url, entry);
    if (!index.byHash.has(entry.sha256)) {
      index.byHash.set(entry.sha256, entry);
    }
  }
  return index;
}

export async function localMediaEntryForUrl(
  uploadsRoot: string,
  url: string,
): Promise<LocalMediaEntry> {
  if (typeof url !== "string" || !url.startsWith("/uploads/")) {
    throw new Error("本地媒体 URL 必须是 /uploads 下的相对路径");
  }
  if (url.includes("?") || url.includes("#") || url.includes("\\")) {
    throw new Error("本地媒体 URL 不能包含查询、片段或反斜杠");
  }
  const parsed = new URL(url, "http://local.invalid");
  if (
    parsed.origin !== "http://local.invalid" ||
    !parsed.pathname.startsWith("/uploads/")
  ) {
    throw new Error("本地媒体 URL 越出了 /uploads");
  }

  const encodedSegments = parsed.pathname.slice("/uploads/".length).split("/");
  const segments = encodedSegments.map((segment) => {
    const decoded = decodeURIComponent(segment);
    if (
      !decoded ||
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("\0")
    ) {
      throw new Error("本地媒体 URL 含不安全路径段");
    }
    return decoded;
  });
  const rootDir = path.resolve(uploadsRoot);
  const filePath = path.resolve(rootDir, ...segments);
  const relative = path.relative(rootDir, filePath);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error("本地媒体 URL 越出了 uploads 根目录");
  }
  return entryFromFile(rootDir, filePath);
}

export async function addLocalMediaUrl(
  index: LocalMediaIndex,
  uploadsRoot: string,
  url: string,
): Promise<LocalMediaEntry> {
  const entry = await localMediaEntryForUrl(uploadsRoot, url);
  index.byUrl.set(entry.url, entry);
  if (!index.byHash.has(entry.sha256)) {
    index.byHash.set(entry.sha256, entry);
  }
  return entry;
}

export function findLocalMedia(
  index: LocalMediaIndex,
  query: LocalMediaQuery,
): LocalMediaEntry | undefined {
  if (
    !/^[0-9a-f]{64}$/i.test(query.uploadSha256) ||
    !Number.isSafeInteger(query.size) ||
    query.size <= 0
  ) {
    return undefined;
  }
  const expectedHash = query.uploadSha256.toLowerCase();
  const matches = (
    entry: LocalMediaEntry | undefined,
  ): entry is LocalMediaEntry =>
    entry !== undefined &&
    entry.size === query.size &&
    entry.sha256.toLowerCase() === expectedHash;

  const byUrl = query.url ? index.byUrl.get(query.url) : undefined;
  if (matches(byUrl)) return byUrl;
  const byHash = index.byHash.get(expectedHash);
  return matches(byHash) ? byHash : undefined;
}
