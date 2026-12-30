// @vitest-environment node
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AdminMomentEdit,
  WechatApiClient,
} from "./wechat-import-client.ts";
import {
  ImportLockError,
  ManifestOriginMismatchError,
  acquireImportLock,
  buildMarkdownImageList,
  createEmptyManifest,
  groupCandidates,
  loadManifest,
  manifestLockPath,
  saveManifest,
  upsertManifestRecord,
  type CandidateImage,
  type GroupInfo,
} from "./wechat-import.ts";
import {
  buildWechatImportSlug,
  importWechatGroups,
  mergeMarkdownImages,
  sanitizeImportError,
  type ImportWechatGroupsOptions,
  type WechatImportClient,
} from "./wechat-import-runner.ts";

const FIXED_ISO = "2026-12-30T08:00:00.000Z";
const MOMENT_DATE = "2026-12-30";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

function sha256Of(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function makeError(message: string, status?: number, uncertain = false): Error {
  return Object.assign(new Error(message), { status, uncertain });
}

function notFoundError(): Error {
  return makeError("媒体不存在", 404, false);
}

/** 模拟服务端从 Markdown 正文提取首图作为封面（测试内容均为普通图片语法）。 */
function firstMarkdownImageUrl(content: string): string | null {
  const m = /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^)\s]+))/.exec(content);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

interface DraftCreateInput {
  title: string;
  slug: string;
  content: string;
  momentDate: string;
}

interface DraftSaved {
  id: number;
  slug: string;
  url: string;
}

interface MediaPageLike {
  items: { url: string; size: number }[];
  totalPages: number;
  hasNext: boolean;
}

type UploadHook = (
  input: { path: string; name?: string },
  callIndex: number,
) => Promise<string>;
type CreateHook = (
  input: DraftCreateInput,
  callIndex: number,
) => Promise<DraftSaved>;
type UpdateHook = (
  existing: AdminMomentEdit,
  content: string,
  callIndex: number,
  coverUrl?: string | null,
) => Promise<DraftSaved>;

/** 结构类型 fake 客户端：无网络，媒体/草稿全部落在内存与临时目录真实文件中。 */
class FakeClient implements WechatImportClient {
  readonly uploadInputs: { path: string; name?: string }[] = [];
  readonly createInputs: DraftCreateInput[] = [];
  readonly updateInputs: {
    id: number;
    content: string;
    coverUrl?: string | null;
  }[] = [];
  readonly updateExisting: AdminMomentEdit[] = [];
  readonly listPages: number[] = [];
  readonly hashUrls: string[] = [];
  readonly hashArgs: { url: string; maxBytes?: number }[] = [];
  readonly getIds: number[] = [];
  readonly findSlugs: string[] = [];
  readonly moments = new Map<number, AdminMomentEdit>();
  readonly remoteBytes = new Map<string, Buffer>();
  readonly remoteOrder: string[] = [];
  pageSize = 20;
  nextId = 1;
  nextMedia = 1;
  uploadDelayMs = 0;
  maxActiveUploads = 0;
  private activeUploads = 0;
  lockPathToCheck?: string;
  readonly lockSeenDuringWrites: boolean[] = [];

  uploadHook?: UploadHook;
  createHook?: CreateHook;
  updateHook?: UpdateHook;
  listHook?: (page: number) => Promise<MediaPageLike>;
  hashHook?: (
    url: string,
    callIndex: number,
  ) => Promise<{ size: number; sha256: string }>;
  getHook?: (id: number) => Promise<AdminMomentEdit | undefined>;
  findSlugHook?: (slug: string) => Promise<number | undefined>;

  constructor(readonly uploadsRoot?: string) {}

  private async checkLockDuringWrite(): Promise<void> {
    if (!this.lockPathToCheck) return;
    let exists = true;
    try {
      await fs.access(this.lockPathToCheck);
    } catch {
      exists = false;
    }
    this.lockSeenDuringWrites.push(exists);
  }

  seedRemote(url: string, content: string | Buffer, front = true): void {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
    this.remoteBytes.set(url, bytes);
    const existingIndex = this.remoteOrder.indexOf(url);
    if (existingIndex >= 0) this.remoteOrder.splice(existingIndex, 1);
    if (front) this.remoteOrder.unshift(url);
    else this.remoteOrder.push(url);
  }

  async defaultUpload(input: { path: string; name?: string }): Promise<string> {
    const bytes = await fs.readFile(input.path);
    this.nextMedia += 1;
    if (this.uploadsRoot) {
      const relative = `imported/${this.nextMedia}-${path.basename(input.path)}`;
      const fullPath = path.join(this.uploadsRoot, relative);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, bytes);
      const url = `/uploads/${relative.split(path.sep).join("/")}`;
      this.seedRemote(url, bytes);
      return url;
    }
    const url = `https://cdn.example.test/uploads/m${this.nextMedia}.jpg`;
    this.seedRemote(url, bytes);
    return url;
  }

  async uploadImage(input: { path: string; name?: string }): Promise<string> {
    this.uploadInputs.push(input);
    await this.checkLockDuringWrite();
    this.activeUploads += 1;
    this.maxActiveUploads = Math.max(this.maxActiveUploads, this.activeUploads);
    try {
      if (this.uploadDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.uploadDelayMs));
      }
      if (this.uploadHook)
        return await this.uploadHook(input, this.uploadInputs.length);
      return await this.defaultUpload(input);
    } finally {
      this.activeUploads -= 1;
    }
  }

  async listMediaPage(page: number): Promise<MediaPageLike> {
    this.listPages.push(page);
    if (this.listHook) return this.listHook(page);
    const all = this.remoteOrder.map((url) => ({
      url,
      size: this.remoteBytes.get(url)?.byteLength ?? 0,
    }));
    const totalPages = Math.max(1, Math.ceil(all.length / this.pageSize));
    const start = (page - 1) * this.pageSize;
    return {
      items: all.slice(start, start + this.pageSize),
      totalPages,
      hasNext: page < totalPages,
    };
  }

  async mediaHash(
    url: string,
    maxBytes?: number,
  ): Promise<{ size: number; sha256: string }> {
    this.hashUrls.push(url);
    this.hashArgs.push({ url, maxBytes });
    if (this.hashHook) return this.hashHook(url, this.hashUrls.length);
    const bytes = this.remoteBytes.get(url);
    if (!bytes) throw notFoundError();
    if (maxBytes !== undefined && bytes.byteLength > maxBytes) {
      throw makeError("media exceeds maxBytes", 200, false);
    }
    return { size: bytes.byteLength, sha256: sha256Of(bytes) };
  }

  makeMoment(
    partial: Partial<AdminMomentEdit> & { id: number },
  ): AdminMomentEdit {
    return {
      title: "草稿标题",
      slug: `slug-${partial.id}`,
      content: "",
      summary: null,
      coverUrl: null,
      mood: null,
      location: null,
      momentDate: MOMENT_DATE,
      hasPassword: false,
      status: "draft",
      allowComment: false,
      url: `/moments/slug-${partial.id}`,
      ...partial,
    };
  }

  seedMoment(
    partial: Partial<AdminMomentEdit> & { id: number },
  ): AdminMomentEdit {
    const moment = this.makeMoment(partial);
    this.moments.set(moment.id, moment);
    this.nextId = Math.max(this.nextId, moment.id + 1);
    return moment;
  }

  async defaultCreate(input: DraftCreateInput): Promise<DraftSaved> {
    const id = this.nextId++;
    const moment = this.makeMoment({
      id,
      title: input.title,
      slug: input.slug,
      content: input.content,
      momentDate: input.momentDate,
      // 后端 createDraft 固定提交 coverUrl:null，服务端自动回填正文首图 URL。
      coverUrl: firstMarkdownImageUrl(input.content),
      status: "draft",
      allowComment: false,
      url: `/moments/${input.slug}`,
    });
    this.moments.set(id, moment);
    return { id, slug: moment.slug, url: moment.url };
  }

  async createDraft(input: DraftCreateInput): Promise<DraftSaved> {
    this.createInputs.push(input);
    await this.checkLockDuringWrite();
    if (this.createHook)
      return this.createHook(input, this.createInputs.length);
    return this.defaultCreate(input);
  }

  async defaultUpdate(
    existing: AdminMomentEdit,
    content: string,
    coverUrl?: string | null,
  ): Promise<DraftSaved> {
    const current = this.moments.get(existing.id) ?? existing;
    if (current.status !== "draft" || current.allowComment !== false) {
      throw makeError("拒绝更新非草稿", 400, false);
    }
    const submittedCover =
      coverUrl !== undefined ? coverUrl : existing.coverUrl;
    const next: AdminMomentEdit = {
      ...current,
      title: existing.title,
      slug: existing.slug,
      content,
      // 后端在最终封面为空时按正文首图自动回填。
      coverUrl:
        submittedCover === null || submittedCover === ""
          ? firstMarkdownImageUrl(content)
          : submittedCover,
      summary: existing.summary,
      mood: existing.mood,
      location: existing.location,
      momentDate: existing.momentDate,
      status: "draft",
      allowComment: false,
    };
    this.moments.set(next.id, next);
    return { id: next.id, slug: next.slug, url: next.url };
  }

  async updateDraft(
    existing: AdminMomentEdit,
    content: string,
    coverUrl?: string | null,
  ): Promise<DraftSaved> {
    this.updateInputs.push({ id: existing.id, content, coverUrl });
    this.updateExisting.push(existing);
    await this.checkLockDuringWrite();
    if (this.updateHook) {
      return this.updateHook(
        existing,
        content,
        this.updateInputs.length,
        coverUrl,
      );
    }
    return this.defaultUpdate(existing, content, coverUrl);
  }

  async getMoment(id: number): Promise<AdminMomentEdit | undefined> {
    this.getIds.push(id);
    if (this.getHook) return this.getHook(id);
    const found = this.moments.get(id);
    return found ? { ...found } : undefined;
  }

  async findMomentIdBySlug(slug: string): Promise<number | undefined> {
    this.findSlugs.push(slug);
    if (this.findSlugHook) return this.findSlugHook(slug);
    for (const moment of this.moments.values()) {
      if (moment.slug === slug) return moment.id;
    }
    return undefined;
  }
}

async function makeWorkspace(): Promise<{
  dir: string;
  sourceRoot: string;
  uploadsRoot: string;
  manifestPath: string;
}> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-runner-"));
  tempDirs.push(dir);
  const sourceRoot = path.join(dir, "source");
  const uploadsRoot = path.join(dir, "uploads");
  await fs.mkdir(sourceRoot, { recursive: true });
  await fs.mkdir(uploadsRoot, { recursive: true });
  return {
    dir,
    sourceRoot,
    uploadsRoot,
    manifestPath: path.join(dir, "state", "manifest.json"),
  };
}

async function writeCandidate(
  sourceRoot: string,
  relativePath: string,
  contents: string | Buffer,
  groupName = "旅行",
): Promise<CandidateImage> {
  const filePath = path.join(sourceRoot, relativePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const bytes = Buffer.isBuffer(contents) ? contents : Buffer.from(contents);
  await fs.writeFile(filePath, bytes);
  const sha = sha256Of(bytes);
  return {
    path: filePath,
    name: path.basename(filePath),
    size: bytes.byteLength,
    sha256: sha,
    uploadSha256: sha,
    sourceSha256: sha,
    sourcePath: filePath,
    groupName,
    converted: false,
  };
}

function makeGroups(
  items: CandidateImage[],
  rootDir: string,
  overrides?: Partial<GroupInfo<CandidateImage>>,
): GroupInfo<CandidateImage>[] {
  return groupCandidates(items, { rootDir }).map((group) => ({
    ...group,
    ...overrides,
  }));
}

function baseOptions(
  manifestPath: string,
  client: WechatImportClient,
  overrides: Partial<ImportWechatGroupsOptions> = {},
): ImportWechatGroupsOptions {
  return {
    origin: "local",
    manifestPath,
    client,
    momentDate: MOMENT_DATE,
    sleep: vi.fn(async () => undefined),
    now: () => FIXED_ISO,
    ...overrides,
  };
}

async function seedUploadedManifest(
  manifestPath: string,
  origin: string,
  patches: Parameters<typeof upsertManifestRecord>[1][],
): Promise<void> {
  let state = createEmptyManifest(origin);
  for (const patch of patches) state = upsertManifestRecord(state, patch);
  await saveManifest(manifestPath, state);
}

describe("item8 Authorization / Bearer / Basic / JWT 脱敏", () => {
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturePart99";
  const basicCred = "dXNlcjpwYXNzd29yZA==";

  it("Authorization: Bearer/Basic 从冒号到行尾整段遮蔽，裸 Bearer/Basic/JWT 也不外泄", () => {
    const out1 = sanitizeImportError(
      new Error(
        `HTTP 401 Authorization: Bearer ${jwt}\nProxy-Authorization: Basic ${basicCred}`,
      ),
    );
    for (const forbidden of [
      "Bearer",
      "Basic",
      jwt,
      "signaturePart99",
      basicCred,
      "eyJhbGciOi",
    ]) {
      expect(out1).not.toContain(forbidden);
    }

    const out2 = sanitizeImportError(
      `auth failed Basic ${basicCred} and Bearer tokenValue987654 jwt=${jwt}`,
    );
    for (const forbidden of [
      "Basic",
      "Bearer",
      basicCred,
      "tokenValue987654",
      jwt,
    ]) {
      expect(out2).not.toContain(forbidden);
    }
  });

  it("上传 401 失败落盘 manifest 与 onProgress 消息均不含 Bearer/Basic/JWT 凭据", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "auth-fail-img",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.uploadHook = async () => {
      throw makeError(
        `401 Unauthorized Authorization: Bearer ${jwt}\nProxy-Authorization: Basic ${basicCred}`,
        401,
        false,
      );
    };
    const progressMessages: string[] = [];

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, {
        uploadsRoot: ws.uploadsRoot,
        onProgress: (m) => progressMessages.push(m),
      }),
    );

    expect(result.failed).toBe(1);
    expect(progressMessages.length).toBeGreaterThan(0);
    const raw = await fs.readFile(ws.manifestPath, "utf8");
    const joinedProgress = progressMessages.join("\n");
    for (const combined of [raw, joinedProgress]) {
      for (const forbidden of [
        "Bearer",
        "Basic",
        jwt,
        "signaturePart99",
        basicCred,
      ]) {
        expect(combined).not.toContain(forbidden);
      }
    }
  });
});

describe("mergeMarkdownImages 纯函数", () => {
  it("item7 行内代码（单/多反引号）中的图片语法不替换、也不冒充正文已有图导致漏append", () => {
    const OLD = "/uploads/code-old.jpg";
    const NEW = "/uploads/code-new.jpg";
    const line1 = "`![内联示例](" + OLD + ")`";
    const line2 = "普通 `前文 ![内联2](" + OLD + ")` 后文";
    const doubleTick = "``![双反引号](" + OLD + ")``";
    const real = "![真实图片](" + OLD + ")";
    const contentA = [line1, line2, doubleTick, real].join("\n\n");

    const nextA = mergeMarkdownImages(
      contentA,
      [NEW],
      [{ previousUrl: OLD, newUrl: NEW }],
    );
    expect(nextA).toContain(line1);
    expect(nextA).toContain(line2);
    expect(nextA).toContain(doubleTick);
    expect(nextA).toContain("![真实图片](" + NEW + ")");
    expect(nextA).not.toContain("![图片](" + NEW + ")"); // 真实正文已有 NEW，不重复追加

    // 代码里出现了 newUrl 也不能被当成正文已有图而漏掉 append。
    const onlyCode = "`![只在代码里的图](" + NEW + ")`";
    const contentB = "说明文字\n\n" + onlyCode;
    expect(mergeMarkdownImages(contentB, [NEW])).toBe(
      contentB + "\n\n![图片](" + NEW + ")",
    );
  });

  it("item7 反引号与波浪号围栏代码块整段保护：围栏内old/new不替换不算已有", () => {
    const OLD = "/uploads/fence-old.jpg";
    const NEW = "/uploads/fence-new.jpg";
    const fence1 = [
      "```markdown",
      "![围栏旧图](" + OLD + ")",
      "![围栏新图](" + NEW + ")",
      "```",
    ].join("\n");
    const fence2 = ["~~~text", "![波浪旧图](" + OLD + ")", "~~~"].join("\n");
    const content = ["导言", fence1, fence2, "围栏外的结尾正文"].join("\n\n");

    expect(
      mergeMarkdownImages(content, [NEW], [{ previousUrl: OLD, newUrl: NEW }]),
    ).toBe(content + "\n\n![图片](" + NEW + ")");
  });

  it("item7 未闭合围栏代码块延伸至末尾仍整段保护、不误替换不append进代码", () => {
    const OLD = "/uploads/unclosed-old.jpg";
    const NEW = "/uploads/unclosed-new.jpg";
    const content = ["前文\n\n```markdown", "![未闭合旧图](" + OLD + ")"].join(
      "\n",
    );
    expect(
      mergeMarkdownImages(content, [], [{ previousUrl: OLD, newUrl: NEW }]),
    ).toBe(content);

    // 多反引号行内代码内部可含单个反引号，整段仍视为代码保护。
    const multi = "`` `inner` ![图](" + OLD + ") ``";
    expect(
      mergeMarkdownImages(multi, [], [{ previousUrl: OLD, newUrl: NEW }]),
    ).toBe(multi);
  });
  it("真实 WechatApiClient 在编译期满足结构类型（type-only 断言，无运行时网络）", () => {
    const compatible: WechatApiClient extends WechatImportClient
      ? true
      : false = true;
    expect(compatible).toBe(true);
  });

  it("支持 (content, replacements, urls) 参数顺序与 Map 形式", () => {
    const next = mergeMarkdownImages(
      "![a](/uploads/old.jpg)\n\n原文",
      new Map([["/uploads/old.jpg", "/uploads/new.jpg"]]),
      ["/uploads/new.jpg", "/uploads/extra.jpg"],
    );
    expect(next).toBe(
      "![a](/uploads/new.jpg)\n\n原文\n\n![图片](/uploads/extra.jpg)",
    );
  });

  it("只追加缺失图片 URL、保持顺序且不重复，完整保留用户其它 Markdown 与图片", () => {
    const content =
      "# 我们的周末\n\n普通文字 https://x.test/a.jpg 不动。\n\n![自留](https://cdn.test/keep.jpg)\n\n尾注。";
    const next = mergeMarkdownImages(content, [
      "https://cdn.test/keep.jpg",
      "https://cdn.test/new-1.jpg",
      "https://cdn.test/new-2.jpg",
      "https://cdn.test/new-1.jpg",
    ]);

    expect(next).toContain("# 我们的周末");
    expect(next).toContain("普通文字 https://x.test/a.jpg 不动。");
    expect(next).toContain("![自留](https://cdn.test/keep.jpg)");
    expect(next).toContain("尾注。");
    expect(next).toContain("![图片](https://cdn.test/new-1.jpg)");
    expect(next).toContain("![图片](https://cdn.test/new-2.jpg)");
    expect(next.match(/new-1\.jpg/g)).toHaveLength(1);
    expect(next.match(/keep\.jpg/g)).toHaveLength(1);
    expect(
      mergeMarkdownImages(next, [
        "https://cdn.test/keep.jpg",
        "https://cdn.test/new-1.jpg",
        "https://cdn.test/new-2.jpg",
      ]),
    ).toBe(next);
    expect(mergeMarkdownImages(content, [])).toBe(content);
  });

  it("previousUrl→newUrl 只替换 Markdown 图片目的地址，不误改正文/链接/代码，也不重复追加 newUrl", () => {
    const prev = "https://cdn.test/old_(1).jpg";
    const replacement = "https://cdn.test/new.jpg";
    const content = [
      `正文普通地址不要改：${prev}`,
      `[普通链接也不要改](${prev})`,
      `\`代码 ${prev}\``,
      `![图一](${prev} "标题保留")`,
      `![图二](<${prev}>)`,
    ].join("\n\n");

    const next = mergeMarkdownImages(
      content,
      [replacement, replacement],
      [{ previousUrl: prev, newUrl: replacement }],
    );

    expect(next).toContain(`正文普通地址不要改：${prev}`);
    expect(next).toContain(`[普通链接也不要改](${prev})`);
    expect(next).toContain(`\`代码 ${prev}\``);
    expect(next).toContain(`![图一](${replacement} "标题保留")`);
    expect(next).toContain(`![图二](<${replacement}>)`);
    expect(next.match(/!\[[^\]]*\]\([^)]*new\.jpg/g)).toHaveLength(2);

    const viaMap = mergeMarkdownImages(content, {
      replacements: new Map([[prev, replacement]]),
      urls: [replacement],
    });
    expect(viaMap).toContain(`![图一](${replacement} "标题保留")`);
    expect(viaMap).not.toContain(`![图片](${replacement})`);
  });
});

describe("importWechatGroups 本地模式、幂等与清单锁", () => {
  it("逐组逐张串行上传、先落 pending 再上传、状态原子可重载、slug 确定且摘要正确", async () => {
    const ws = await makeWorkspace();
    const a1 = await writeCandidate(
      ws.sourceRoot,
      "春游/a1.jpg",
      "alpha-1",
      "春游",
    );
    const b1 = await writeCandidate(
      ws.sourceRoot,
      "春游/b1.jpg",
      "bravo-1",
      "春游",
    );
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "秋游/c1.jpg",
      "charlie",
      "秋游",
    );
    const groups: GroupInfo<CandidateImage>[] = [
      {
        groupName: "春游",
        groupKey: "春游#1",
        index: 1,
        title: "春游标题",
        items: [a1, b1],
      },
      {
        groupName: "秋游",
        groupKey: "秋游#1",
        index: 1,
        title: "秋游标题",
        items: [c1],
      },
    ];

    const client = new FakeClient(ws.uploadsRoot);
    client.uploadDelayMs = 5;
    client.lockPathToCheck = manifestLockPath(ws.manifestPath);

    const pendingSeenDuringUpload: string[][] = [];
    client.uploadHook = async (input, callIndex) => {
      const manifestOnDisk = await loadManifest(ws.manifestPath, {
        origin: "local",
      });
      const record = manifestOnDisk.records.find(
        (r) =>
          r.sourcePath ===
          groups.flatMap((g) => g.items).find((i) => i.path === input.path)
            ?.sourcePath,
      );
      expect(record).toBeDefined();
      expect(record?.status).toBe("pending");
      expect(record?.uploadedAt).toBeUndefined();
      pendingSeenDuringUpload.push(manifestOnDisk.records.map((r) => r.status));
      if (callIndex === 2) {
        // 验证每张之间也落过 uploaded：第二次上传时磁盘上已有 1 张 uploaded。
        expect(
          manifestOnDisk.records.some((r) => r.status === "uploaded"),
        ).toBe(true);
      }
      return client.defaultUpload(input);
    };

    const options = baseOptions(ws.manifestPath, client, {
      uploadsRoot: ws.uploadsRoot,
    });
    const first = await importWechatGroups(groups, options);

    expect(first).toMatchObject({
      uploaded: 3,
      reused: 0,
      failed: 0,
      skippedGroups: 0,
      momentsCreated: 2,
      momentsUpdated: 0,
    });
    expect(pendingSeenDuringUpload.length).toBe(3);
    expect(client.maxActiveUploads).toBe(1);
    expect(client.createInputs).toHaveLength(2);
    expect(client.lockSeenDuringWrites.length).toBeGreaterThan(0);
    expect(client.lockSeenDuringWrites.every(Boolean)).toBe(true);
    await expect(
      fs.access(manifestLockPath(ws.manifestPath)),
    ).rejects.toThrow();

    const reloaded = await loadManifest(ws.manifestPath, { origin: "local" });
    expect(reloaded.records).toHaveLength(3);
    for (const record of reloaded.records) {
      expect(record.status).toBe("uploaded");
      expect(record.origin).toBe("local");
      expect(record.uploadedAt).toBe(FIXED_ISO);
      expect(record.momentId).toBeGreaterThan(0);
      expect(record.slug).toBeDefined();
      expect(record.url.startsWith("/uploads/")).toBe(true);
    }

    const slugA = buildWechatImportSlug("local", "春游#1");
    const slugB = buildWechatImportSlug("local", "秋游#1");
    expect(slugA).not.toBe(slugB);
    expect(buildWechatImportSlug("production", "春游#1")).not.toBe(slugA);
    for (const slug of [slugA, slugB]) {
      expect(slug).toMatch(/^wechat-import-[0-9a-f]{24,}$/);
      expect(slug.length).toBeLessThanOrEqual(60);
      expect(/^[\x20-\x7e]+$/.test(slug)).toBe(true);
    }

    expect(client.createInputs[0]).toEqual({
      title: "春游标题",
      slug: slugA,
      content: buildMarkdownImageList(
        reloaded.records
          .filter((r) => r.groupKey === "春游#1")
          .map((r) => r.url),
      ),
      momentDate: MOMENT_DATE,
    });
    expect(client.createInputs[1]?.slug).toBe(slugB);

    // 连续第二次运行：upload/create/update 调用数均不增加。
    const uploadsAfterFirst = client.uploadInputs.length;
    const createsAfterFirst = client.createInputs.length;
    const updatesAfterFirst = client.updateInputs.length;
    const second = await importWechatGroups(groups, options);
    expect(client.uploadInputs).toHaveLength(uploadsAfterFirst);
    expect(client.createInputs).toHaveLength(createsAfterFirst);
    expect(client.updateInputs).toHaveLength(updatesAfterFirst);
    expect(second).toMatchObject({
      uploaded: 0,
      reused: 3,
      failed: 0,
      skippedGroups: 0,
      momentsCreated: 0,
      momentsUpdated: 0,
    });
  });

  it("本地预存相同文件按 size+hash 去重；清单 URL 失效时回退同 hash 其它本地对象", async () => {
    const ws = await makeWorkspace();
    await fs.writeFile(path.join(ws.uploadsRoot, "already.jpg"), "same-bytes");
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "same-bytes",
      "g",
    );

    const c2 = await writeCandidate(
      ws.sourceRoot,
      "g/b.jpg",
      "orphan-bytes",
      "g",
    );
    const orphanUrl = "/uploads/stale-old-location.jpg"; // 磁盘不存在
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c2.sourcePath,
        sourceSha256: c2.sourceSha256,
        uploadSha256: c2.uploadSha256,
        size: c2.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: orphanUrl,
        uploadedAt: FIXED_ISO,
      },
    ]);
    await fs.writeFile(
      path.join(ws.uploadsRoot, "other-copy.jpg"),
      "orphan-bytes",
    );

    const client = new FakeClient(ws.uploadsRoot);
    const groups = makeGroups([c1, c2], ws.sourceRoot, { groupKey: "g#1" });
    const result = await importWechatGroups(
      groups,
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.uploadInputs).toHaveLength(0);
    expect(result.reused).toBe(2);
    expect(result.uploaded).toBe(0);
    expect(result.momentsCreated).toBe(1);
    const expectedUrls = ["/uploads/already.jpg", "/uploads/other-copy.jpg"];
    expect(client.createInputs[0]?.content).toBe(
      buildMarkdownImageList(expectedUrls),
    );

    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    const r2 = state.records.find((r) => r.sourcePath === c2.sourcePath);
    expect(r2?.url).toBe("/uploads/other-copy.jpg");
    expect(r2?.status).toBe("uploaded");
  });

  it("status 非 uploaded 或 hash/size 改变的清单记录绝不直接复用，落盘新 hash/url", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "new-content",
      "g",
    );
    const c2 = await writeCandidate(
      ws.sourceRoot,
      "g/b.jpg",
      "failed-old",
      "g",
    );

    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: "0".repeat(64), // 旧 hash 与本次不一致
        size: 3,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: "/uploads/wrong-old.jpg",
        uploadedAt: FIXED_ISO,
      },
      {
        sourcePath: c2.sourcePath,
        sourceSha256: c2.sourceSha256,
        uploadSha256: c2.uploadSha256,
        size: c2.size,
        groupKey: "g#1",
        origin: "local",
        status: "pending", // 上次崩在 pending，不能当 uploaded 复用
        url: "/uploads/never-finished.jpg",
      },
    ]);
    // 磁盘 URL 文件存在但内容 hash 不符、或记录仍是 pending 且索引无匹配 hash，都必须重传。
    await fs.writeFile(path.join(ws.uploadsRoot, "wrong-old.jpg"), "wrong");
    await fs.writeFile(
      path.join(ws.uploadsRoot, "never-finished.jpg"),
      "different-bytes",
    );
    const client = new FakeClient(ws.uploadsRoot);
    const groups = makeGroups([c1, c2], ws.sourceRoot, { groupKey: "g#1" });
    await importWechatGroups(
      groups,
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(
      client.uploadInputs.map((u) => path.basename(u.path)).sort(),
    ).toEqual(["a.jpg", "b.jpg"]);
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    const r1 = state.records.find((r) => r.sourcePath === c1.sourcePath);
    expect(r1?.status).toBe("uploaded");
    expect(r1?.uploadSha256).toBe(c1.uploadSha256);
    expect(r1?.size).toBe(c1.size);
    expect(r1?.url).not.toBe("/uploads/wrong-old.jpg");
  });

  it("磁盘真实字节在候选生成后改变时按实际 hash/size 重新上传，不错误复用旧记录", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "version-one",
      "g",
    );
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: "/uploads/old.jpg",
        uploadedAt: FIXED_ISO,
      },
    ]);
    await fs.writeFile(path.join(ws.uploadsRoot, "old.jpg"), "version-one");
    // 修改源文件内容与大小，但沿用旧 candidate 元数据（例如外部文件被替换）。
    await fs.writeFile(c1.path, "version-two-longer");

    const client = new FakeClient(ws.uploadsRoot);
    await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.uploadInputs).toHaveLength(1);
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    expect(state.records[0]?.size).toBe(
      Buffer.byteLength("version-two-longer"),
    );
    expect(state.records[0]?.uploadSha256).toBe(sha256Of("version-two-longer"));
    expect(state.records[0]?.url).not.toBe("/uploads/old.jpg");
  });

  it("本地 uncertain 上传先重建索引对账：已落盘则命中且绝不重传", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "uncertain-local",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.uploadHook = async (input) => {
      const url = await client.defaultUpload(input); // 服务端实际已写入磁盘
      if (client.uploadInputs.length === 1) {
        throw makeError(
          "socket timeout Cookie: session=secret-cookie csrfToken=tok999",
          500,
          true,
        );
      }
      return url;
    };

    const sleep = vi.fn(async () => undefined);
    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, {
        uploadsRoot: ws.uploadsRoot,
        sleep,
      }),
    );

    expect(client.uploadInputs).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(result.failed).toBe(0);
    expect(result.momentsCreated).toBe(1);
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    expect(state.records[0]?.status).toBe("uploaded");
    expect(state.records[0]?.url.startsWith("/uploads/")).toBe(true);
  });

  it("本地 uncertain 两次均未落盘只重试一次并记 failed，组内其它成功图仍生成草稿", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/bad.jpg",
      "bad-bytes",
      "g",
    );
    const c2 = await writeCandidate(
      ws.sourceRoot,
      "g/good.jpg",
      "good-bytes",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.uploadHook = async (input) => {
      if (input.path === c1.path) {
        throw makeError("timeout without persist", 500, true);
      }
      return client.defaultUpload(input);
    };
    const sleep = vi.fn(async () => undefined);

    const result = await importWechatGroups(
      makeGroups([c1, c2], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, {
        uploadsRoot: ws.uploadsRoot,
        sleep,
      }),
    );

    const badUploads = client.uploadInputs.filter((u) => u.path === c1.path);
    expect(badUploads).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.failed).toBe(1);
    expect(result.failedGroups).toBe(0);
    expect(result.momentsCreated).toBe(1);

    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    const badRecord = state.records.find((r) => r.sourcePath === c1.sourcePath);
    const goodRecord = state.records.find(
      (r) => r.sourcePath === c2.sourcePath,
    );
    expect(badRecord?.status).toBe("failed");
    expect(badRecord?.error).toBeTruthy();
    expect(goodRecord?.status).toBe("uploaded");
    expect(client.createInputs[0]?.content).toBe(
      buildMarkdownImageList([goodRecord?.url ?? ""]),
    );
  });

  it("本地第一次 uncertain 对账未命中后仅重试一次成功则标 uploaded", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(ws.sourceRoot, "g/a.jpg", "retry-ok", "g");
    const client = new FakeClient(ws.uploadsRoot);
    client.uploadHook = async (input) => {
      if (client.uploadInputs.length === 1) {
        throw makeError("network reset", undefined, true);
      }
      return client.defaultUpload(input);
    };
    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.uploadInputs).toHaveLength(2);
    expect(result.failed).toBe(0);
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    expect(state.records[0]?.status).toBe("uploaded");
  });

  it("上传接口返回成功但 URL 实际字节 size/hash 不匹配时不标 uploaded", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "expected-payload",
      "g",
    );
    await fs.writeFile(path.join(ws.uploadsRoot, "corrupted.jpg"), "other");
    const client = new FakeClient(ws.uploadsRoot);
    client.uploadHook = async () => "/uploads/corrupted.jpg";

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.uploadInputs).toHaveLength(1); // 已明确拿到 URL，不因校验失败盲目重传
    expect(result.uploaded).toBe(0);
    expect(result.failed).toBe(1);
    expect(client.createInputs).toHaveLength(0);
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    expect(state.records[0]?.status).toBe("failed");
  });
});

describe("importWechatGroups 生产远端媒体核验与对账", () => {
  it("远端同 size 不同 hash 不误判；先按 size 筛选再 mediaHash；有界页内跨页找到目标", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "target-bytes",
      "g",
    );
    const wrongHashUrl = "https://cdn.test/same-size-wrong.jpg";
    const differentSizeUrl = "https://cdn.test/different-size.jpg";
    const matchUrl = "https://cdn.test/match.jpg";

    const client = new FakeClient();
    client.pageSize = 1;
    const targetBuffer = await fs.readFile(c1.path);
    const sameLengthDifferent = Buffer.alloc(targetBuffer.length);
    for (let i = 0; i < targetBuffer.length; i++) {
      sameLengthDifferent[i] = targetBuffer[i] ^ 0xff;
    }
    // 最新在前：第 1 页等长不同 hash，第 2 页不同 size，第 3 页真匹配（默认最多前 3 页）。
    client.seedRemote(matchUrl, targetBuffer);
    client.seedRemote(
      differentSizeUrl,
      Buffer.concat([targetBuffer, Buffer.from("more")]),
    );
    client.seedRemote(wrongHashUrl, sameLengthDifferent);

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );

    expect(result.reused).toBe(1);
    expect(result.uploaded).toBe(0);
    expect(client.uploadInputs).toHaveLength(0);
    expect(client.hashUrls).not.toContain(differentSizeUrl); // size 不同不下载 hash
    expect(client.hashUrls).toContain(wrongHashUrl);
    expect(client.hashUrls).toContain(matchUrl);
    expect(client.listPages.every((p) => p >= 1 && p <= 3)).toBe(true);
    expect(client.createInputs[0]?.content).toBe(
      buildMarkdownImageList([matchUrl]),
    );
  });

  it("清单 URL 已存在先用 mediaHash 核验 size+hash：一致直接复用，404 才视为不存在", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "manifest-remote",
      "g",
    );
    const manifestUrl = "https://cdn.test/from-manifest.jpg";
    await seedUploadedManifest(ws.manifestPath, "production", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "production",
        status: "uploaded",
        url: manifestUrl,
        uploadedAt: FIXED_ISO,
      },
    ]);
    const client = new FakeClient();
    client.seedRemote(manifestUrl, await fs.readFile(c1.path));

    const hit = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );
    expect(hit.reused).toBe(1);
    expect(client.uploadInputs).toHaveLength(0);
    expect(client.hashUrls[0]).toBe(manifestUrl);
    expect(client.listPages).toHaveLength(0); // manifest URL 已核验成功无需再扫列表

    // 再验证 404：URL 确实不存在时允许走后续流程（重新上传）。
    const ws404 = await makeWorkspace();
    const c2 = await writeCandidate(
      ws404.sourceRoot,
      "g/a.jpg",
      "after-404",
      "g",
    );
    await seedUploadedManifest(ws404.manifestPath, "production", [
      {
        sourcePath: c2.sourcePath,
        sourceSha256: c2.sourceSha256,
        uploadSha256: c2.uploadSha256,
        size: c2.size,
        groupKey: "g#1",
        origin: "production",
        status: "uploaded",
        url: "https://cdn.test/gone-404.jpg",
        uploadedAt: FIXED_ISO,
      },
    ]);
    const client404 = new FakeClient();
    client404.hashHook = async (url) => {
      if (url === "https://cdn.test/gone-404.jpg") throw notFoundError();
      const bytes = client404.remoteBytes.get(url);
      if (!bytes) throw notFoundError();
      return { size: bytes.byteLength, sha256: sha256Of(bytes) };
    };
    await importWechatGroups(
      makeGroups([c2], ws404.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws404.manifestPath, client404, { origin: "production" }),
    );
    expect(client404.uploadInputs).toHaveLength(1);
  });

  it.each([500, 401, 403])(
    "清单 URL mediaHash 返回 %i 等无法核验错误时不直接重传，记 failed 且不泄露凭据",
    async (status) => {
      const ws = await makeWorkspace();
      const c1 = await writeCandidate(
        ws.sourceRoot,
        "g/a.jpg",
        "unverifiable-url",
        "g",
      );
      await seedUploadedManifest(ws.manifestPath, "production", [
        {
          sourcePath: c1.sourcePath,
          sourceSha256: c1.sourceSha256,
          uploadSha256: c1.uploadSha256,
          size: c1.size,
          groupKey: "g#1",
          origin: "production",
          status: "uploaded",
          url: "https://cdn.test/unverifiable.jpg",
          uploadedAt: FIXED_ISO,
        },
      ]);
      const client = new FakeClient();
      client.hashHook = async () => {
        throw makeError(
          `HTTP ${status} password=topsecret Cookie: auth=cookie-secret; csrfToken=csrf-secret`,
          status,
          false,
        );
      };

      const result = await importWechatGroups(
        makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
        baseOptions(ws.manifestPath, client, { origin: "production" }),
      );
      expect(client.uploadInputs).toHaveLength(0);
      expect(result.failed).toBe(1);
      const raw = await fs.readFile(ws.manifestPath, "utf8");
      expect(raw).not.toContain("topsecret");
      expect(raw).not.toContain("cookie-secret");
      expect(raw).not.toContain("csrf-secret");
      const state = JSON.parse(raw) as {
        records: { status: string; error?: string }[];
      };
      expect(state.records[0]?.status).toBe("failed");
      expect(state.records[0]?.error).toBeTruthy();
    },
  );

  it("生产上传成功返回 URL 后仍用 mediaHash 核验实际字节才标 uploaded", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "expected-remote-bytes",
      "g",
    );
    const client = new FakeClient();
    client.uploadHook = async () => {
      client.seedRemote(
        "https://cdn.test/corrupt.jpg",
        "totally-different-content",
      );
      return "https://cdn.test/corrupt.jpg";
    };
    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );
    expect(result.failed).toBe(1);
    expect(client.uploadInputs).toHaveLength(1);
    const state = await loadManifest(ws.manifestPath, { origin: "production" });
    expect(state.records[0]?.status).toBe("failed");
  });

  it("远端超时 uncertain 后必须刷新缓存列表与 hash 对账：命中新上传对象不重传", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/1.jpg",
      "warm-cache",
      "g",
    );
    const c2 = await writeCandidate(
      ws.sourceRoot,
      "g/2.jpg",
      "uncertain-new-remote",
      "g",
    );
    const client = new FakeClient();
    // pageSize=2 保证首次 pre-search 已缓存空列表；第二次 uncertain 后服务端实际多出 c2 对象。
    client.pageSize = 2;
    const warmUrl = "https://cdn.test/warm.jpg";
    client.seedRemote(warmUrl, await fs.readFile(c1.path));

    let c2Attempts = 0;
    client.uploadHook = async (input) => {
      const url = await client.defaultUpload(input);
      if (input.path === c2.path) {
        c2Attempts += 1;
        if (c2Attempts === 1) {
          throw makeError("gateway timeout", 504, true);
        }
      }
      return url;
    };

    const result = await importWechatGroups(
      makeGroups([c1, c2], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );

    expect(client.uploadInputs).toHaveLength(1); // c1 复用 warmUrl，c2 首次 uncertain 后对账命中
    expect(
      client.listPages.filter((p) => p === 1).length,
    ).toBeGreaterThanOrEqual(2);
    expect(result.failed).toBe(0);
    expect(result.momentsCreated).toBe(1);
    const state = await loadManifest(ws.manifestPath, { origin: "production" });
    expect(state.records.every((r) => r.status === "uploaded")).toBe(true);
    const c2Url = state.records.find(
      (r) => r.sourcePath === c2.sourcePath,
    )?.url;
    expect(client.remoteBytes.has(c2Url ?? "")).toBe(true);
  });

  it("远端 uncertain 对账确认没有才等待并重传一次；第二次仍不确定再对账后 failed（最多 2 次上传）", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "never-persisted",
      "g",
    );
    const client = new FakeClient();
    client.uploadHook = async () => {
      throw makeError("timeout", 500, true);
    };
    const sleep = vi.fn(async () => undefined);

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { origin: "production", sleep }),
    );

    expect(client.uploadInputs).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.failed).toBe(1);
    expect(client.listPages.length).toBeGreaterThanOrEqual(2); // 两次 uncertain 后各重新 list 对账
    const state = await loadManifest(ws.manifestPath, { origin: "production" });
    expect(state.records[0]?.status).toBe("failed");
  });

  it("远端 uncertain 对账时 listMediaPage 5xx 无法确认不存在 -> 绝不重传", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "inconclusive-list",
      "g",
    );
    const client = new FakeClient();
    client.uploadHook = async () => {
      throw makeError("upload timed out", undefined, true);
    };
    client.listHook = async (page) => {
      if (client.uploadInputs.length > 0) {
        throw makeError("list failed HTTP 500", 500, false);
      }
      void page;
      return { items: [], totalPages: 1, hasNext: false };
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );
    expect(client.uploadInputs).toHaveLength(1);
    expect(result.failed).toBe(1);
    const state = await loadManifest(ws.manifestPath, { origin: "production" });
    expect(state.records[0]?.status).toBe("failed");
  });

  it("远端其它来源 uploaded 清单记录同 hash/size 经 URL 核验后复用，不触发上传", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "cross-record-hash",
      "g",
    );
    const otherUrl = "https://cdn.test/other-source.jpg";
    await seedUploadedManifest(ws.manifestPath, "production", [
      {
        sourcePath: path.join(ws.sourceRoot, "other-folder", "origin.jpg"),
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "other#1",
        origin: "production",
        status: "uploaded",
        url: otherUrl,
        uploadedAt: FIXED_ISO,
      },
    ]);
    const client = new FakeClient();
    client.seedRemote(otherUrl, await fs.readFile(c1.path));

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );
    expect(client.uploadInputs).toHaveLength(0);
    expect(result.reused).toBe(1);
    expect(client.hashUrls).toContain(otherUrl);
    expect(client.createInputs[0]?.content).toBe(
      buildMarkdownImageList([otherUrl]),
    );
  });

  it("生产同组两张不同来源但上传 hash 相同的图复用同一 URL，Markdown 中 URL 不重复", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "duplicated-payload",
      "g",
    );
    const c2 = await writeCandidate(
      ws.sourceRoot,
      "g/b.jpg",
      "duplicated-payload",
      "g",
    );
    const client = new FakeClient();
    const result = await importWechatGroups(
      makeGroups([c1, c2], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );
    expect(client.uploadInputs).toHaveLength(1);
    expect(result.uploaded + result.reused).toBe(2);
    const urls = [
      ...(client.createInputs[0]?.content ?? "").matchAll(
        /!\[[^\]]*\]\(([^)]+)\)/g,
      ),
    ].map((m) => m[1]);
    expect(urls).toHaveLength(new Set(urls).size);
    expect(urls).toHaveLength(1);
  });
});

it("item10 已知期望size时runner给mediaHash传maxBytes=期望size提前限制", async () => {
  const ws = await makeWorkspace();
  const a = await writeCandidate(
    ws.sourceRoot,
    "g/a.jpg",
    "known-size-alpha",
    "g",
  );
  const b = await writeCandidate(
    ws.sourceRoot,
    "g/b.jpg",
    "known-size-beta-longer-bytes",
    "g",
  );
  const preUrl = "https://cdn.test/pre-known.jpg";
  await seedUploadedManifest(ws.manifestPath, "production", [
    {
      sourcePath: a.sourcePath,
      sourceSha256: a.sourceSha256,
      uploadSha256: a.uploadSha256,
      size: a.size,
      groupKey: "g#1",
      origin: "production",
      status: "uploaded",
      url: preUrl,
      uploadedAt: FIXED_ISO,
    },
  ]);
  const client = new FakeClient();
  client.seedRemote(preUrl, await fs.readFile(a.path));

  await importWechatGroups(
    makeGroups([a, b], ws.sourceRoot, { groupKey: "g#1" }),
    baseOptions(ws.manifestPath, client, { origin: "production" }),
  );

  expect(client.hashArgs.length).toBeGreaterThanOrEqual(2);
  const uploadedBUrl = [...client.remoteOrder].find((u) => u !== preUrl);
  expect(uploadedBUrl).toBeDefined();
  for (const call of client.hashArgs) {
    if (call.url === preUrl) expect(call.maxBytes).toBe(a.size);
    else if (call.url === uploadedBUrl) expect(call.maxBytes).toBe(b.size);
  }
});

it("item9 首候选精确匹配立即返回，第二同size候选500不被hash也不影响reused成功", async () => {
  const ws = await makeWorkspace();
  const c1 = await writeCandidate(
    ws.sourceRoot,
    "g/a.jpg",
    "early-match-exact-bytes",
    "g",
  );
  const matchUrl = "https://cdn.test/first-match.jpg";
  const laterBrokenUrl = "https://cdn.test/later-broken.jpg";
  const client = new FakeClient();
  const targetBytes = await fs.readFile(c1.path);
  client.seedRemote(laterBrokenUrl, Buffer.alloc(targetBytes.length, 0x55));
  client.seedRemote(matchUrl, targetBytes); // 最新在前 -> 第 1 个同 size 候选即精确匹配

  client.hashHook = async (url) => {
    if (url === laterBrokenUrl) {
      throw makeError("HTTP 500 on unrelated later candidate", 500, false);
    }
    const bytes = client.remoteBytes.get(url);
    if (!bytes) throw notFoundError();
    return { size: bytes.byteLength, sha256: sha256Of(bytes) };
  };

  const result = await importWechatGroups(
    makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
    baseOptions(ws.manifestPath, client, { origin: "production" }),
  );

  expect(result.reused).toBe(1);
  expect(result.failed).toBe(0);
  expect(client.uploadInputs).toHaveLength(0);
  expect(client.hashUrls).toContain(matchUrl);
  expect(client.hashUrls).not.toContain(laterBrokenUrl);
  expect(client.createInputs[0]?.content).toBe(
    buildMarkdownImageList([matchUrl]),
  );
});

it("item1 首URL首次hash500：2源同hash最多1次上传，URL立即落manifest且恢复后收敛", async () => {
  const ws = await makeWorkspace();
  const s1 = await writeCandidate(
    ws.sourceRoot,
    "g/s1.jpg",
    "identical-bytes-1",
    "g",
  );
  const s2 = await writeCandidate(
    ws.sourceRoot,
    "g/s2.jpg",
    "identical-bytes-1",
    "g",
  );
  const client = new FakeClient();
  const hashAttempts = new Map<string, number>();
  client.hashHook = async (url) => {
    const n = (hashAttempts.get(url) ?? 0) + 1;
    hashAttempts.set(url, n);
    if (n === 1)
      throw makeError("transient HTTP 500 on fresh URL hash", 500, false);
    const bytes = client.remoteBytes.get(url);
    if (!bytes) throw notFoundError();
    return { size: bytes.byteLength, sha256: sha256Of(bytes) };
  };

  const groups = makeGroups([s1, s2], ws.sourceRoot, { groupKey: "g#1" });
  await importWechatGroups(
    groups,
    baseOptions(ws.manifestPath, client, { origin: "production" }),
  );

  // 首次上传拿到 URL 后即使首次 mediaHash 500，URL 也必须已经写进清单。
  const afterFirst = await loadManifest(ws.manifestPath, {
    origin: "production",
  });
  const urlsOnDisk = afterFirst.records.map((r) => r.url).filter(Boolean);
  expect(urlsOnDisk.length).toBeGreaterThanOrEqual(1);
  const uploadedUrl = urlsOnDisk[0];

  // 再跑一轮收敛：全程最多 1 次实际上传，最终两条记录都 uploaded 且指向同一 URL。
  await importWechatGroups(
    groups,
    baseOptions(ws.manifestPath, client, { origin: "production" }),
  );
  expect(client.uploadInputs.length).toBe(1);
  const converged = await loadManifest(ws.manifestPath, {
    origin: "production",
  });
  expect(converged.records).toHaveLength(2);
  for (const record of converged.records) {
    expect(record.status).toBe("uploaded");
    expect(record.url).toBe(uploadedUrl);
  }
  expect(client.createInputs.length).toBe(1);
  const draftContent =
    client.moments.get([...client.moments.keys()][0] ?? -1)?.content ?? "";
  const draftUrls = [...draftContent.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map(
    (m) => m[1],
  );
  expect(draftUrls).toEqual([uploadedUrl]);
});

it("item1 已知上传URL持续无法核验时后续同hash图也绝不盲传", async () => {
  const ws = await makeWorkspace();
  const s1 = await writeCandidate(
    ws.sourceRoot,
    "g/s1.jpg",
    "unverifiable-same-bytes",
    "g",
  );
  const s2 = await writeCandidate(
    ws.sourceRoot,
    "g/s2.jpg",
    "unverifiable-same-bytes",
    "g",
  );
  const client = new FakeClient();
  client.hashHook = async () => {
    throw makeError("persistent HTTP 500 mediaHash", 500, false);
  };

  await importWechatGroups(
    makeGroups([s1, s2], ws.sourceRoot, { groupKey: "g#1" }),
    baseOptions(ws.manifestPath, client, { origin: "production" }),
  );

  expect(client.uploadInputs.length).toBe(1); // 第二张同 hash 图不能因为第一张核验失败就再传一次
});

describe("importWechatGroups 草稿安全接管、合并与 uncertain 恢复", () => {
  it("item6 gate预检getMoment/findMomentIdBySlug 401/500/network异常 -> failedGroups++、不计skippedGroups、上传前终止且CLI判失败", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "a/a.jpg",
      "gate-get-fails",
      "ga",
    );
    const c2 = await writeCandidate(
      ws.sourceRoot,
      "b/b.jpg",
      "gate-find-fails",
      "gb",
    );
    const g1 = {
      groupName: "ga",
      groupKey: "item6-a#1",
      index: 1,
      title: "预检A",
      items: [c1],
    };
    const g2 = {
      groupName: "gb",
      groupKey: "item6-b#1",
      index: 1,
      title: "预检B",
      items: [c2],
    };

    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: path.join(ws.sourceRoot, "only-link-a.jpg"),
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: g1.groupKey,
        origin: "local",
        status: "failed",
        url: "",
        momentId: 201,
      },
    ]);

    const client = new FakeClient(ws.uploadsRoot);
    client.getHook = async (id) => {
      if (id === 201) throw makeError("getMoment HTTP 500", 500, false);
      return undefined;
    };
    client.findSlugHook = async () => {
      throw makeError("findMomentIdBySlug HTTP 500", 500, false);
    };

    const result = await importWechatGroups(
      [g1, g2],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(result.failedGroups).toBe(2);
    expect(result.skippedGroups).toBe(0); // 异常预检不是明确安全 skip
    expect(client.uploadInputs).toHaveLength(0);
    expect(client.createInputs).toHaveLength(0);
    expect(client.updateInputs).toHaveLength(0);
  });

  it("itemA 两图A/B：B pending URL后hash500且A使组updated:false时保留B.previousUrl，完整三轮收敛", async () => {
    const ws = await makeWorkspace();
    const a = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "img-A-bytes",
      "g",
    );
    const b = await writeCandidate(
      ws.sourceRoot,
      "g/b.jpg",
      "img-B-bytes-different",
      "g",
    );
    const urlA = "https://cdn.test/existing-a.jpg";
    const oldB = "https://cdn.test/old-b.jpg";
    const expectedSlug = buildWechatImportSlug("production", "g#1");
    const group = makeGroups([a, b], ws.sourceRoot, {
      groupKey: "g#1",
      title: "两图A/B组",
    })[0];
    if (!group) throw new Error("expected group");

    await seedUploadedManifest(ws.manifestPath, "production", [
      {
        sourcePath: a.sourcePath,
        sourceSha256: a.sourceSha256,
        uploadSha256: a.uploadSha256,
        size: a.size,
        groupKey: "g#1",
        origin: "production",
        status: "uploaded",
        url: urlA,
        uploadedAt: FIXED_ISO,
        momentId: 130,
        slug: expectedSlug,
      },
      {
        sourcePath: b.sourcePath,
        sourceSha256: b.sourceSha256,
        uploadSha256: b.uploadSha256,
        size: b.size,
        groupKey: "g#1",
        origin: "production",
        status: "uploaded",
        url: oldB,
        uploadedAt: FIXED_ISO,
        momentId: 130,
        slug: expectedSlug,
      },
    ]);

    const client = new FakeClient();
    client.seedRemote(urlA, await fs.readFile(a.path));
    client.seedMoment({
      id: 130,
      title: group.title,
      slug: expectedSlug,
      status: "draft",
      allowComment: false,
      coverUrl: oldB,
      content: `开头文本\n\n![图A](${urlA})\n\n![图B](${oldB})`,
    });

    const hashCounts = new Map<string, number>();
    let uploadedBUrl = "";
    client.hashHook = async (url) => {
      const n = (hashCounts.get(url) ?? 0) + 1;
      hashCounts.set(url, n);
      if (url === uploadedBUrl && n === 1) {
        throw makeError(
          "B first mediaHash HTTP 500 after URL returned",
          500,
          false,
        );
      }
      const bytes = client.remoteBytes.get(url);
      if (!bytes) throw notFoundError();
      return { size: bytes.byteLength, sha256: sha256Of(bytes) };
    };
    client.uploadHook = async (input) => {
      const url = await client.defaultUpload(input);
      uploadedBUrl = url;
      return url;
    };

    const first = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );
    expect(client.uploadInputs).toHaveLength(1);
    expect(first.momentsUpdated).toBe(0);
    expect(first.failedGroups).toBe(0);
    expect(client.updateInputs).toHaveLength(0);

    const afterFirst = await loadManifest(ws.manifestPath, {
      origin: "production",
    });
    const bAfterFirst = afterFirst.records.find(
      (r) => r.sourcePath === b.sourcePath,
    );
    expect(bAfterFirst?.status).toBe("failed");
    expect(bAfterFirst?.url).toBe(uploadedBUrl);
    expect(bAfterFirst?.previousUrl).toBe(oldB);

    const second = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );
    expect(client.uploadInputs).toHaveLength(1);
    expect(second.momentsUpdated).toBe(1);
    expect(second.failed).toBe(0);
    expect(second.failedGroups).toBe(0);
    expect(client.updateInputs).toHaveLength(1);
    const m2 = client.moments.get(130);
    expect(m2?.coverUrl).toBe(uploadedBUrl);
    const urls2 = [
      ...(m2?.content ?? "").matchAll(/!\[[^\]]*\]\(([^)]+)\)/g),
    ].map((m) => m[1]);
    expect(urls2).toEqual([urlA, uploadedBUrl]);
    expect(m2?.content).toContain("开头文本");

    const afterSecond = await loadManifest(ws.manifestPath, {
      origin: "production",
    });
    expect(afterSecond.records.every((r) => r.status === "uploaded")).toBe(
      true,
    );
    expect(afterSecond.records.every((r) => (r.previousUrl ?? "") === "")).toBe(
      true,
    );

    const third = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { origin: "production" }),
    );
    expect(third.momentsUpdated).toBe(0);
    expect(third.momentsCreated).toBe(0);
    expect(third.failed).toBe(0);
    expect(third.failedGroups).toBe(0);
    expect(client.uploadInputs).toHaveLength(1);
    expect(client.updateInputs).toHaveLength(1);
    expect(client.createInputs).toHaveLength(0);
  });

  it("item5 错位manifest：manifest slug与moment相等但不是expectedSlug时整组跳过不上传", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "mismatched-link-slug",
      "g",
    );
    const group = makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" })[0];
    if (!group) throw new Error("expected group");

    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: "/uploads/existing-linked.jpg",
        uploadedAt: FIXED_ISO,
        momentId: 42,
        slug: "not-deterministic-slug",
      },
    ]);
    await fs.writeFile(
      path.join(ws.uploadsRoot, "existing-linked.jpg"),
      "mismatched-link-slug",
    );

    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 42,
      title: group.title,
      slug: "not-deterministic-slug", // 与 manifest slug 相等，但不等于 expectedSlug
      status: "draft",
      allowComment: false,
      content: "别人的草稿",
    });

    const result = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(result.skippedGroups).toBe(1);
    expect(client.uploadInputs).toHaveLength(0);
    expect(client.updateInputs).toHaveLength(0);
    expect(client.createInputs).toHaveLength(0);
  });

  it("item5 linked分支即使slug相等但title!==group.title也整组跳过", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "mismatched-link-title",
      "g",
    );
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const group = makeGroups([c1], ws.sourceRoot, {
      groupKey: "g#1",
      title: "本组应有标题",
    })[0];
    if (!group) throw new Error("expected group");

    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: path.join(ws.sourceRoot, "link-only.jpg"),
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "failed",
        url: "",
        momentId: 43,
        slug: expectedSlug,
      },
    ]);
    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 43,
      title: "用户改成别的标题",
      slug: expectedSlug,
      status: "draft",
      allowComment: false,
      content: "原内容",
    });

    const result = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(result.skippedGroups).toBe(1);
    expect(client.uploadInputs).toHaveLength(0);
    expect(client.updateInputs).toHaveLength(0);
  });

  it("item5 create返回-2冲突slug且无确定slug原记录时不绑定不计成功、记failedGroups", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "create-minus-two-alone",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    let returnedId = 0;
    client.createHook = async (input) => {
      const saved = await client.defaultCreate(input);
      const withSuffix = `${input.slug}-2`;
      const m = client.moments.get(saved.id);
      if (m) client.moments.set(saved.id, { ...m, slug: withSuffix });
      returnedId = saved.id;
      return { ...saved, slug: withSuffix };
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.createInputs).toHaveLength(1);
    expect(result.momentsCreated).toBe(0);
    expect(result.failedGroups).toBe(1);
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    for (const r of state.records) {
      expect(r.momentId).not.toBe(returnedId);
      expect(r.slug ?? "").not.toContain("-2");
    }
  });

  it("itemB -2按slug找到555后走runUpdateFlow合并正文/替换previous与cover；当次记失败提示审核，下轮0增量", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "create-minus-two-takeover-new",
      "g",
    );
    const oldImgUrl = "https://cdn.test/old-missing-image.jpg";
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const group = makeGroups([c1], ws.sourceRoot, {
      groupKey: "g#1",
      title: "并发已建原稿",
    })[0];
    if (!group) throw new Error("expected group");

    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: oldImgUrl,
        uploadedAt: FIXED_ISO,
      },
    ]);

    const client = new FakeClient(ws.uploadsRoot);
    let orphanId = -1;
    client.uploadHook = async (input) => {
      const url = await client.defaultUpload(input);
      // 上传期间另一实例已按确定 slug 建好同标题草稿（gate 预检时已不存在），含普通文本与旧图。
      client.seedMoment({
        id: 555,
        title: group.title,
        slug: expectedSlug,
        status: "draft",
        allowComment: false,
        coverUrl: oldImgUrl,
        content: `另一实例并发创建的正文\n\n![旧图](${oldImgUrl})`,
      });
      return url;
    };
    client.createHook = async (input) => {
      const saved = await client.defaultCreate(input);
      const withSuffix = `${input.slug}-2`;
      const m = client.moments.get(saved.id);
      if (m) client.moments.set(saved.id, { ...m, slug: withSuffix });
      orphanId = saved.id;
      return { ...saved, slug: withSuffix };
    };
    const progress: string[] = [];

    const result = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, {
        uploadsRoot: ws.uploadsRoot,
        onProgress: (m) => progress.push(m),
      }),
    );

    const uploadedCountAfterFirst = client.uploadInputs.length;
    const createCountAfterFirst = client.createInputs.length;
    const updateCountAfterFirst = client.updateInputs.length;

    expect(createCountAfterFirst).toBe(1);
    expect(orphanId).not.toBe(555);
    expect(client.updateInputs.some((u) => u.id === orphanId)).toBe(false); // 不绑定也不更新 -2
    expect(client.updateInputs.some((u) => u.id === 555)).toBe(true); // 走 runUpdateFlow 更新 555
    expect(result.momentsCreated).toBe(0); // 不把 -2 冲突请求计为创建成功
    expect(result.failedGroups).toBeGreaterThan(0); // 有未关联 -2 草稿需审核，当次非全 0 成功
    expect(progress.some((m) => m.includes("-2") && m.includes("审核"))).toBe(
      true,
    );

    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    expect(state.records.length).toBeGreaterThan(0);
    const newImgUrl = state.records[0]?.url ?? "";
    expect(newImgUrl).not.toBe(oldImgUrl);
    for (const r of state.records) {
      expect(r.momentId).toBe(555);
      expect(r.slug).toBe(expectedSlug);
      expect(r.previousUrl ?? "").toBe(""); // 已合入核验草稿后清理
    }

    const m555 = client.moments.get(555);
    expect(m555?.content).toContain("另一实例并发创建的正文");
    const imgUrls555 = [
      ...(m555?.content ?? "").matchAll(/!\[[^\]]*\]\(([^)]+)\)/g),
    ].map((m) => m[1]);
    expect(imgUrls555).toContain(newImgUrl);
    expect(imgUrls555).not.toContain(oldImgUrl); // previous 旧图已替换而非双图
    expect(m555?.coverUrl).toBe(newImgUrl);

    // 第二轮：正确 linkage 已保存 -> 0 upload、0 create、0 update、0 failedGroups。
    const second = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.uploadInputs).toHaveLength(uploadedCountAfterFirst);
    expect(client.createInputs).toHaveLength(createCountAfterFirst);
    expect(client.updateInputs).toHaveLength(updateCountAfterFirst);
    expect(second.momentsCreated).toBe(0);
    expect(second.momentsUpdated).toBe(0);
    expect(second.failedGroups).toBe(0);
  });

  it("item4 上传期间用户并发追加正文 -> 更新前重新GET合并，用户新文本不丢", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "concurrent-edit-img",
      "g",
    );
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const group = makeGroups([c1], ws.sourceRoot, {
      groupKey: "g#1",
      title: "并发编辑组",
    })[0];
    if (!group) throw new Error("expected group");

    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: path.join(ws.sourceRoot, "old-linked-only.jpg"),
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "failed",
        url: "",
        momentId: 100,
        slug: expectedSlug,
      },
    ]);
    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 100,
      title: group.title,
      slug: expectedSlug,
      status: "draft",
      allowComment: false,
      coverUrl: null,
      content: "初始段落",
    });
    client.uploadHook = async (input) => {
      const url = await client.defaultUpload(input);
      const m = client.moments.get(100);
      if (m) {
        client.moments.set(100, {
          ...m,
          content: `${m.content}\n\n用户在上传期间写的新段落`,
        });
      }
      return url;
    };

    const result = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.uploadInputs).toHaveLength(1);
    expect(client.updateInputs).toHaveLength(1);
    const finalContent = client.moments.get(100)?.content ?? "";
    expect(finalContent).toContain("初始段落");
    expect(finalContent).toContain("用户在上传期间写的新段落");
    expect(client.updateInputs[0]?.content).toBe(finalContent);
    expect(result.failedGroups).toBe(0);
    expect(result.momentsUpdated).toBe(1);
  });

  it.each([
    { label: "发布 published", patch: { status: "published" } },
    { label: "开启评论 allowComment=true", patch: { allowComment: true } },
  ])(
    "item4 上传期间被$label -> 不再更新、不通过旧快照改回draft、记failedGroups",
    async ({ patch }) => {
      const ws = await makeWorkspace();
      const c1 = await writeCandidate(
        ws.sourceRoot,
        "g/a.jpg",
        "concurrent-publish-img",
        "g",
      );
      const expectedSlug = buildWechatImportSlug("local", "g#1");
      const group = makeGroups([c1], ws.sourceRoot, {
        groupKey: "g#1",
        title: "并发发布组",
      })[0];
      if (!group) throw new Error("expected group");

      await seedUploadedManifest(ws.manifestPath, "local", [
        {
          sourcePath: path.join(ws.sourceRoot, "only-link.jpg"),
          sourceSha256: c1.sourceSha256,
          uploadSha256: c1.uploadSha256,
          size: c1.size,
          groupKey: "g#1",
          origin: "local",
          status: "failed",
          url: "",
          momentId: 101,
          slug: expectedSlug,
        },
      ]);
      const client = new FakeClient(ws.uploadsRoot);
      client.seedMoment({
        id: 101,
        title: group.title,
        slug: expectedSlug,
        status: "draft",
        allowComment: false,
        coverUrl: null,
        content: "发布前正文",
      });
      client.uploadHook = async (input) => {
        const url = await client.defaultUpload(input);
        const m = client.moments.get(101);
        if (m) client.moments.set(101, { ...m, ...patch });
        return url;
      };
      // 模拟若 runner 错误提交旧快照 updateDraft，后端把状态按请求体改回 draft/allowComment:false。
      client.updateHook = async (existing, content, _n, coverUrl) => {
        const forcedDraft = {
          ...existing,
          status: "draft",
          allowComment: false,
        };
        return client.defaultUpdate(forcedDraft, content, coverUrl);
      };

      const result = await importWechatGroups(
        [group],
        baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
      );

      expect(client.updateInputs).toHaveLength(0);
      expect(client.createInputs).toHaveLength(0);
      const stored = client.moments.get(101);
      if (patch.status === "published")
        expect(stored?.status).toBe("published");
      if (patch.allowComment === true) expect(stored?.allowComment).toBe(true);
      expect(result.failedGroups).toBe(1);
      expect(result.skippedGroups).toBe(0);
      expect(result.momentsUpdated).toBe(0);
    },
  );

  it("item4 uncertain重试前重新GET最新正文并重新merge，不覆盖超时期间的新文本", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "uncertain-merge-img",
      "g",
    );
    await fs.writeFile(
      path.join(ws.uploadsRoot, "uc.jpg"),
      "uncertain-merge-img",
    );
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 102,
      title: "超时并发组",
      slug: expectedSlug,
      status: "draft",
      allowComment: false,
      coverUrl: null,
      content: "第一版",
    });
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: "/uploads/uc.jpg",
        uploadedAt: FIXED_ISO,
        momentId: 102,
        slug: expectedSlug,
      },
    ]);
    client.updateHook = async (existing, content, callIndex, coverUrl) => {
      if (callIndex === 1) {
        // 第一次 update 超时未应用，但期间用户在服务端补了一段正文。
        const m = client.moments.get(existing.id);
        if (m) {
          client.moments.set(existing.id, {
            ...m,
            content: `${m.content}\n\n超时期间用户补充的句子`,
          });
        }
        throw makeError("update timeout", 500, true);
      }
      return client.defaultUpdate(existing, content, coverUrl);
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "超时并发组" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.updateInputs).toHaveLength(2);
    expect(client.createInputs).toHaveLength(0);
    expect(client.moments.get(102)?.content).toContain(
      "超时期间用户补充的句子",
    );
    expect(client.moments.get(102)?.content).toContain("/uploads/uc.jpg");
    expect(result.momentsUpdated).toBe(1);
    expect(result.failedGroups).toBe(0);
  });

  it("item3 create最终GET封面被改成非首图URL时判失败、不计momentsCreated", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "create-cover-tampered",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.createHook = async (input) => {
      const saved = await client.defaultCreate(input);
      const m = client.moments.get(saved.id);
      if (m) {
        client.moments.set(saved.id, {
          ...m,
          coverUrl: "https://cdn.test/tampered-cover.jpg",
        });
      }
      return saved;
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.createInputs).toHaveLength(1);
    expect(result.momentsCreated).toBe(0);
    expect(result.failedGroups).toBe(1);
  });

  it("item3 create uncertain 的 settleFound 对账封面被改判失败，不强算成功", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "settle-cover-tampered",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.createHook = async (input) => {
      const saved = await client.defaultCreate(input);
      const m = client.moments.get(saved.id);
      if (m) {
        client.moments.set(saved.id, {
          ...m,
          coverUrl: "https://cdn.test/settle-wrong-cover.jpg",
        });
      }
      throw makeError("create response timeout after write", 500, true);
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.createInputs).toHaveLength(1);
    expect(result.momentsCreated).toBe(0);
    expect(result.failedGroups).toBe(1);
  });

  it("item3 null封面追加更新期望封面取nextContent首图且第一次就成功", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "null-cover-add-image",
      "g",
    );
    await fs.writeFile(
      path.join(ws.uploadsRoot, "nc.jpg"),
      "null-cover-add-image",
    );
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 96,
      title: "空封面组",
      slug: expectedSlug,
      status: "draft",
      allowComment: false,
      coverUrl: null, // 用户当前无封面，正文原本没有图片
      content: "用户原有说明",
    });
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: "/uploads/nc.jpg",
        uploadedAt: FIXED_ISO,
        momentId: 96,
        slug: expectedSlug,
      },
    ]);

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "空封面组" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.uploadInputs).toHaveLength(0);
    expect(client.updateInputs).toHaveLength(1); // 第一次更新即成功，不多重试
    expect(client.updateInputs[0]?.coverUrl).toBe("/uploads/nc.jpg");
    expect(client.moments.get(96)?.coverUrl).toBe("/uploads/nc.jpg");
    expect(result.momentsUpdated).toBe(1);
    expect(result.failedGroups).toBe(0);
  });

  it("item2 第一次update400落盘previousUrl、第二次成功替换正文并同步cover、第三次0更新", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "persist-prev-payload",
      "g",
    );
    const oldUrl = "/uploads/deleted-old-location.jpg";
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const group = makeGroups([c1], ws.sourceRoot, {
      groupKey: "g#1",
      title: "previousUrl 持久化组",
    })[0];
    if (!group) throw new Error("expected group");

    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: group.groupKey,
        origin: "local",
        status: "uploaded",
        url: oldUrl,
        uploadedAt: FIXED_ISO,
        momentId: 60,
        slug: expectedSlug,
      },
    ]);

    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 60,
      title: group.title,
      slug: expectedSlug,
      status: "draft",
      allowComment: false,
      coverUrl: oldUrl,
      content: `用户原有说明\n\n![上次导入](${oldUrl})`,
    });
    client.updateHook = async (existing, content, _callIndex, coverUrl) => {
      if (client.updateInputs.length === 1) {
        throw makeError(
          "HTTP 400 deterministic validation failure",
          400,
          false,
        );
      }
      return client.defaultUpdate(existing, content, coverUrl);
    };

    const first = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(first.failedGroups).toBe(1);
    expect(client.updateInputs).toHaveLength(1); // 400 非 uncertain 不重试

    const afterFirst = await loadManifest(ws.manifestPath, { origin: "local" });
    const rec1 = afterFirst.records.find((r) => r.sourcePath === c1.sourcePath);
    const newUrl = rec1?.url ?? "";
    expect(rec1?.status).toBe("uploaded");
    expect(newUrl).not.toBe(oldUrl);
    expect(rec1?.previousUrl).toBe(oldUrl); // 草稿未成功前持久保存 previousUrl

    // 第二次运行：图片已上传复用，仍要把正文 oldUrl 图片替换为 newUrl 且同步封面，不追加成双图。
    const second = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.uploadInputs).toHaveLength(1);
    expect(client.updateInputs).toHaveLength(2);
    expect(second.momentsUpdated).toBe(1);
    expect(second.failedGroups).toBe(0);
    const updatedMoment = client.moments.get(60);
    expect(updatedMoment?.coverUrl).toBe(newUrl);
    const imageUrlsInContent = [
      ...(updatedMoment?.content ?? "").matchAll(/!\[[^\]]*\]\(([^)]+)\)/g),
    ].map((m) => m[1]);
    expect(imageUrlsInContent).toEqual([newUrl]);
    expect(updatedMoment?.content).toContain("用户原有说明");

    const afterSecond = await loadManifest(ws.manifestPath, {
      origin: "local",
    });
    expect(afterSecond.records[0]?.previousUrl ?? "").toBe("");

    // 第三次运行：0 更新。
    const third = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(third.momentsUpdated).toBe(0);
    expect(client.updateInputs).toHaveLength(2);
    expect(client.uploadInputs).toHaveLength(1);
  });

  it.each([
    {
      name: "已发布 published",
      moment: { status: "published", allowComment: false },
      manifestSlugMatches: true,
    },
    {
      name: "开启评论 allowComment=true",
      moment: { status: "draft", allowComment: true },
      manifestSlugMatches: true,
    },
    {
      name: "manifest slug 与返回 slug 不符",
      moment: {
        status: "draft",
        allowComment: false,
        slug: "someone-else-slug",
      },
      manifestSlugMatches: false,
    },
  ])(
    "已关联记录为 $name 时在上传任何新文件前跳过整组",
    async ({ moment, manifestSlugMatches }) => {
      const ws = await makeWorkspace();
      const c1 = await writeCandidate(
        ws.sourceRoot,
        "g/a.jpg",
        "must-not-upload",
        "g",
      );
      const expectedSlug = buildWechatImportSlug("local", "g#1");
      const manifestSlug = manifestSlugMatches
        ? expectedSlug
        : "manifest-old-slug";
      await seedUploadedManifest(ws.manifestPath, "local", [
        {
          sourcePath: path.join(ws.sourceRoot, "old-already.jpg"),
          sourceSha256: c1.sourceSha256,
          uploadSha256: c1.uploadSha256,
          size: c1.size,
          groupKey: "g#1",
          origin: "local",
          status: "uploaded",
          url: "/uploads/old-already.jpg",
          uploadedAt: FIXED_ISO,
          momentId: 42,
          slug: manifestSlug,
        },
      ]);
      const client = new FakeClient(ws.uploadsRoot);
      client.seedMoment({
        id: 42,
        title: "标题",
        slug: expectedSlug,
        ...moment,
      });

      const result = await importWechatGroups(
        makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "标题" }),
        baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
      );

      expect(result.skippedGroups).toBe(1);
      expect(client.uploadInputs).toHaveLength(0);
      expect(client.createInputs).toHaveLength(0);
      expect(client.updateInputs).toHaveLength(0);
      expect(client.getIds).toContain(42);
      const state = await loadManifest(ws.manifestPath, { origin: "local" });
      expect(state.records.some((r) => r.sourcePath === c1.sourcePath)).toBe(
        false,
      );
    },
  );

  it("无 momentId 时按确定 slug 查找，title/draft/allowComment 任一不符都不接管、不上传", async () => {
    const ws = await makeWorkspace();
    const slug = buildWechatImportSlug("local", "g#1");
    const cases = [
      { title: "用户同名内容不同标题", status: "draft", allowComment: false },
      { title: "组标题", status: "published", allowComment: false },
      { title: "组标题", status: "draft", allowComment: true },
    ];
    for (const [index, mismatch] of cases.entries()) {
      const client = new FakeClient(ws.uploadsRoot);
      client.seedMoment({ id: 88, slug, ...mismatch });
      const c1 = await writeCandidate(
        ws.sourceRoot,
        `case-${index}/a.jpg`,
        "payload",
        "g",
      );
      const result = await importWechatGroups(
        makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "组标题" }),
        baseOptions(path.join(ws.dir, `m-${index}.json`), client, {
          uploadsRoot: ws.uploadsRoot,
        }),
      );
      expect(result.skippedGroups).toBe(1);
      expect(client.uploadInputs).toHaveLength(0);
      expect(client.createInputs).toHaveLength(0);
      expect(client.updateInputs).toHaveLength(0);
    }
  });

  it("无 momentId 按 slug 接管匹配草稿：只追加缺失图、替换旧图目的地址、保留用户文本与元数据，且不重复调用 updateDraft", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "image-a-bytes",
      "g",
    );
    const c2 = await writeCandidate(
      ws.sourceRoot,
      "g/b.jpg",
      "image-b-bytes",
      "g",
    );
    const oldUrl = "https://cdn.test/old-a.jpg";
    const keepUserImage = "https://cdn.test/user-own.jpg";
    const expectedSlug = buildWechatImportSlug("local", "g#1");

    const group = makeGroups([c1, c2], ws.sourceRoot, {
      groupKey: "g#1",
      title: "接管测试标题",
    })[0];
    if (!group) throw new Error("expected group");

    // 先预置 manifest：c1 上次 uploaded 的 url 是 oldUrl（本地磁盘没有该文件，且远端也没有，模拟需重传/换 URL），c2 无记录。
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: oldUrl,
        uploadedAt: FIXED_ISO,
        slug: expectedSlug, // 只有 slug，无 momentId -> 走 findMomentIdBySlug
      },
    ]);

    // c2 的本地文件预先存在 -> c2 直接本地复用，只有 c1 需要重传（1 次 upload）。
    await fs.writeFile(
      path.join(ws.uploadsRoot, "pre-c2.jpg"),
      "image-b-bytes",
    );
    const c2LocalUrl = "/uploads/pre-c2.jpg";

    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 55,
      title: group.title,
      slug: expectedSlug,
      status: "draft",
      allowComment: false,
      summary: "保留摘要",
      coverUrl: keepUserImage,
      mood: "开心",
      location: "杭州",
      content: [
        "用户写的开头文字。",
        `正文里提到旧地址但不应替换：${oldUrl}`,
        `![用户自己的图](${keepUserImage})`,
        `![上次导入的A](${oldUrl})`,
      ].join("\n\n"),
    });

    const result = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.findSlugs).toContain(expectedSlug);
    expect(client.uploadInputs).toHaveLength(1);
    expect(result.momentsUpdated).toBe(1);
    expect(result.momentsCreated).toBe(0);
    expect(client.updateInputs).toHaveLength(1);
    expect(client.createInputs).toHaveLength(0);

    const newC1Url = stateUrlFor(
      await loadManifest(ws.manifestPath, { origin: "local" }),
      c1.sourcePath,
    );
    expect(newC1Url).not.toBe(oldUrl);
    const content = client.updateInputs[0]?.content ?? "";
    expect(content).toContain("用户写的开头文字。");
    expect(content).toContain(`正文里提到旧地址但不应替换：${oldUrl}`);
    expect(content).toContain(`![用户自己的图](${keepUserImage})`);
    expect(content).toContain(`![上次导入的A](${newC1Url})`);
    expect(content).toContain(`![图片](${c2LocalUrl})`);
    expect(content).not.toContain(`![图片](${newC1Url})`);

    // updateDraft 收到完整原对象（coverUrl/summary/mood/location 等由客户端保留）。
    const passedExisting = client.updateExisting[0];
    expect(passedExisting?.coverUrl).toBe(keepUserImage);
    expect(passedExisting?.summary).toBe("保留摘要");
    expect(passedExisting?.mood).toBe("开心");
    expect(passedExisting?.location).toBe("杭州");

    const linkedState = await loadManifest(ws.manifestPath, {
      origin: "local",
    });
    expect(linkedState.records).toHaveLength(2);
    for (const r of linkedState.records) {
      expect(r.momentId).toBe(55);
      expect(r.slug).toBe(expectedSlug);
      expect(r.status).toBe("uploaded");
    }

    // 重跑完全幂等：upload/create/update 均不再增加。
    const second = await importWechatGroups(
      [group],
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.uploadInputs).toHaveLength(1);
    expect(client.createInputs).toHaveLength(0);
    expect(client.updateInputs).toHaveLength(1);
    expect(second.momentsUpdated).toBe(0);
  });

  function stateUrlFor(
    state: { records: { sourcePath: string; url: string }[] },
    sourcePath: string,
  ): string {
    return state.records.find((r) => r.sourcePath === sourcePath)?.url ?? "";
  }

  async function seedCoverReplacementScenario(
    initialCoverUrl: string | null | "previousUrl",
    momentId = 91,
  ): Promise<{
    manifestPath: string;
    uploadsRoot: string;
    previousUrl: string;
    expectedSlug: string;
    c1: CandidateImage;
    group: GroupInfo<CandidateImage>;
    client: FakeClient;
  }> {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "cover-group/a.jpg",
      "cover-replacement-new-bytes",
      "cover-group",
    );
    const previousUrl = "/uploads/old-cover-not-on-disk.jpg";
    const expectedSlug = buildWechatImportSlug("local", "cover-group#1");
    const group = makeGroups([c1], ws.sourceRoot, {
      groupKey: "cover-group#1",
      title: "封面替换组",
    })[0];
    if (!group) throw new Error("expected group");

    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: group.groupKey,
        origin: "local",
        status: "uploaded",
        url: previousUrl,
        uploadedAt: FIXED_ISO,
        momentId,
        slug: expectedSlug,
      },
    ]);

    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: momentId,
      title: group.title,
      slug: expectedSlug,
      status: "draft",
      allowComment: false,
      coverUrl:
        initialCoverUrl === "previousUrl" ? previousUrl : initialCoverUrl,
      content: [
        `![正文旧图](${previousUrl})`,
        `正文普通地址保留：${previousUrl}`,
      ].join("\n\n"),
    });
    return {
      manifestPath: ws.manifestPath,
      uploadsRoot: ws.uploadsRoot,
      previousUrl,
      expectedSlug,
      c1,
      group,
      client,
    };
  }

  it("封面 coverUrl 等于被替换 previousUrl 时随正文图片一起替换为 newUrl，正文普通地址仍不误改", async () => {
    const ctx = await seedCoverReplacementScenario("previousUrl", 91);
    const prev = ctx.previousUrl;

    const result = await importWechatGroups(
      [ctx.group],
      baseOptions(ctx.manifestPath, ctx.client, {
        uploadsRoot: ctx.uploadsRoot,
      }),
    );

    expect(ctx.client.uploadInputs).toHaveLength(1);
    expect(ctx.client.updateInputs).toHaveLength(1);
    expect(ctx.client.createInputs).toHaveLength(0);
    const state = await loadManifest(ctx.manifestPath, { origin: "local" });
    const newUrl = stateUrlFor(state, ctx.c1.sourcePath);
    expect(newUrl).not.toBe(prev);
    expect(ctx.client.updateInputs[0]?.coverUrl).toBe(newUrl);
    expect(ctx.client.moments.get(91)?.coverUrl).toBe(newUrl);
    const content = ctx.client.moments.get(91)?.content ?? "";
    expect(content).toContain(`![正文旧图](${newUrl})`);
    expect(content).toContain(`正文普通地址保留：${prev}`);
    expect(result.momentsUpdated).toBe(1);
    expect(result.failedGroups).toBe(0);
  });

  it.each([
    {
      label: "用户其它自定义封面",
      cover: "https://cdn.test/user-own-cover.jpg",
    },
  ])("封面是 $label 时保持原 coverUrl 不随正文图片替换", async ({ cover }) => {
    const ctx = await seedCoverReplacementScenario(cover, 93);

    const result = await importWechatGroups(
      [ctx.group],
      baseOptions(ctx.manifestPath, ctx.client, {
        uploadsRoot: ctx.uploadsRoot,
      }),
    );

    expect(ctx.client.updateInputs).toHaveLength(1);
    expect(ctx.client.updateInputs[0]?.coverUrl).toBe(cover);
    expect(ctx.client.moments.get(93)?.coverUrl).toBe(cover);
    const content = ctx.client.moments.get(93)?.content ?? "";
    expect(content).not.toContain(`![正文旧图](${ctx.previousUrl})`);
    expect(result.momentsUpdated).toBe(1);
    expect(result.failedGroups).toBe(0);

    // 重跑封面与正文均已生效 -> 幂等不再调用 updateDraft。
    await importWechatGroups(
      [ctx.group],
      baseOptions(ctx.manifestPath, ctx.client, {
        uploadsRoot: ctx.uploadsRoot,
      }),
    );
    expect(ctx.client.updateInputs).toHaveLength(1);
    expect(ctx.client.uploadInputs).toHaveLength(1);
  });

  it("update uncertain 后 GET 仅正文生效而封面未生效 -> 不视为成功，对同 ID 安全重试一次", async () => {
    const ctx = await seedCoverReplacementScenario("previousUrl", 94);

    ctx.client.updateHook = async (existing, content, _callIndex, coverUrl) => {
      if (ctx.client.updateInputs.length === 1) {
        // 模拟服务端部分生效：正文已更新，但封面仍是 previousUrl。
        await ctx.client.defaultUpdate(existing, content, ctx.previousUrl);
        throw makeError("timeout after partial apply", 500, true);
      }
      return ctx.client.defaultUpdate(existing, content, coverUrl);
    };

    const result = await importWechatGroups(
      [ctx.group],
      baseOptions(ctx.manifestPath, ctx.client, {
        uploadsRoot: ctx.uploadsRoot,
      }),
    );

    expect(ctx.client.updateInputs).toHaveLength(2);
    expect(ctx.client.updateInputs.every((u) => u.id === 94)).toBe(true);
    const newUrl = stateUrlFor(
      await loadManifest(ctx.manifestPath, { origin: "local" }),
      ctx.c1.sourcePath,
    );
    expect(ctx.client.updateInputs.every((u) => u.coverUrl === newUrl)).toBe(
      true,
    );
    expect(ctx.client.createInputs).toHaveLength(0);
    expect(ctx.client.moments.get(94)?.coverUrl).toBe(newUrl);
    expect(result.momentsUpdated).toBe(1);
    expect(result.failedGroups).toBe(0);
  });

  it("updateDraft 正常返回但最终 GET 封面与期望不符 -> 核验失败不记 momentsUpdated", async () => {
    const ctx = await seedCoverReplacementScenario("previousUrl", 95);
    ctx.client.updateHook = async (existing, content) => {
      // 模拟服务端忽略封面参数：只更新正文，封面仍旧。
      return ctx.client.defaultUpdate(existing, content, ctx.previousUrl);
    };

    const result = await importWechatGroups(
      [ctx.group],
      baseOptions(ctx.manifestPath, ctx.client, {
        uploadsRoot: ctx.uploadsRoot,
      }),
    );

    expect(ctx.client.updateInputs).toHaveLength(1);
    expect(ctx.client.moments.get(95)?.coverUrl).toBe(ctx.previousUrl);
    expect(result.momentsUpdated).toBe(0);
    expect(result.failedGroups).toBe(1);
  });

  it("findMomentIdBySlug 无结果时不误建其它 slug，按确定 slug 新建草稿", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "new-draft-by-slug",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 7,
      slug: "user-custom-slug",
      title: "用户内容",
      content: "别动我",
    });

    await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, {
        groupKey: "g#1",
        title: "新建草稿标题",
      }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.createInputs).toHaveLength(1);
    expect(client.createInputs[0]?.slug).toBe(
      buildWechatImportSlug("local", "g#1"),
    );
    expect(client.moments.get(7)?.content).toBe("别动我");
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    const createdMoment = [...client.moments.values()].find(
      (m) => m.slug === state.records[0]?.slug,
    );
    expect(createdMoment).toBeDefined();
    expect(state.records[0]?.momentId).toBe(createdMoment?.id);
  });

  it("createDraft 超时 uncertain：按确定 slug + getMoment 核对后恢复 ID，不重复 create", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "create-timeout-hit",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.createHook = async (input) => {
      await client.defaultCreate(input); // 已创建成功但响应超时
      throw makeError("create timeout Cookie: c=secretpassword123", 500, true);
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "超时恢复" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.createInputs).toHaveLength(1);
    expect(client.updateInputs).toHaveLength(0); // 内容已经正确无需再 update
    expect(result.momentsCreated).toBe(1);
    expect(result.failedGroups).toBe(0);
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    expect(state.records[0]?.momentId).toBe(1);
    expect(state.records[0]?.slug).toBe(client.createInputs[0]?.slug);
    const raw = await fs.readFile(ws.manifestPath, "utf8");
    expect(raw).not.toContain("secretpassword123");
  });

  it("createDraft 第一次 uncertain 且 slug 不存在 -> sleep 后只重试一次成功", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "create-retry",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.createHook = async (input, callIndex) => {
      if (callIndex === 1) throw makeError("timeout", undefined, true);
      return client.defaultCreate(input);
    };
    const sleep = vi.fn(async () => undefined);

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "重试创建" }),
      baseOptions(ws.manifestPath, client, {
        uploadsRoot: ws.uploadsRoot,
        sleep,
      }),
    );

    expect(client.createInputs).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.momentsCreated).toBe(1);
    expect(result.failedGroups).toBe(0);
    const state = await loadManifest(ws.manifestPath, { origin: "local" });
    expect(state.records[0]?.momentId).toBeDefined();
  });

  it("createDraft 两次均 uncertain 且始终未创建：不第三次创建；后续健康运行复用已上传图并成功建草稿", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "create-double-fail",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.createHook = async () => {
      throw makeError("always timeout", 500, true);
    };
    const groups = makeGroups([c1], ws.sourceRoot, {
      groupKey: "g#1",
      title: "稍后恢复",
    });

    const failedRun = await importWechatGroups(
      groups,
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.createInputs).toHaveLength(2);
    expect(failedRun.failedGroups).toBe(1);
    expect(failedRun.momentsCreated).toBe(0);
    expect(client.findSlugs.length).toBeGreaterThanOrEqual(2); // 重跑按 slug 对账

    // 第二次客户端恢复健康：图片已 uploaded 可复用，只需 create 一次成功。
    client.createHook = undefined;
    const beforeUploads = client.uploadInputs.length;
    const healthyRun = await importWechatGroups(
      groups,
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(healthyRun.momentsCreated).toBe(1);
    expect(healthyRun.failedGroups).toBe(0);
    expect(client.uploadInputs.length).toBe(beforeUploads);
  });

  it("createDraft uncertain 且对账接口 500（预检正常）-> 确认不了不存在则绝不重试 create", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "create-find-fails-2",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    let inCreateReconcile = false;
    const findSlugHook = vi.fn(async () => {
      if (!inCreateReconcile) return undefined;
      throw makeError("HTTP 500", 500, false);
    });
    client.findSlugHook = findSlugHook;
    client.createHook = async () => {
      inCreateReconcile = true;
      throw makeError("timeout", undefined, true);
    };
    const sleep = vi.fn(async () => undefined);

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, {
        uploadsRoot: ws.uploadsRoot,
        sleep,
      }),
    );
    expect(client.createInputs).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(findSlugHook.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(result.failedGroups).toBe(1);
    expect(result.momentsCreated).toBe(0);
  });

  it("updateDraft 第一次 uncertain 但服务端 content 已是期望值 -> 视为成功，1 次 update、0 create", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "update-uncertain-applied",
      "g",
    );
    await fs.writeFile(
      path.join(ws.uploadsRoot, "u.jpg"),
      "update-uncertain-applied",
    );
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const client = new FakeClient(ws.uploadsRoot);
    const url = "/uploads/u.jpg";
    const desiredContent = mergeMarkdownImages("旧正文", [url]);
    client.seedMoment({
      id: 61,
      title: "更新组",
      slug: expectedSlug,
      content: "旧正文",
      coverUrl: "https://cdn.test/cover.jpg",
      summary: "摘要保留",
    });
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url,
        uploadedAt: FIXED_ISO,
        momentId: 61,
        slug: expectedSlug,
      },
    ]);
    client.updateHook = async (existing, content) => {
      await client.defaultUpdate(existing, content); // 已生效
      throw makeError("update response timeout", 500, true);
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "更新组" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.updateInputs).toHaveLength(1);
    expect(client.createInputs).toHaveLength(0);
    expect(result.momentsUpdated).toBe(1);
    expect(result.failedGroups).toBe(0);
    expect(client.moments.get(61)?.content).toBe(desiredContent);
    expect(client.moments.get(61)?.coverUrl).toBe("https://cdn.test/cover.jpg");
  });

  it("updateDraft 第一次 uncertain 未生效 -> 对同 ID 安全重试一次成功；绝不新建", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "update-retry-payload",
      "g",
    );
    await fs.writeFile(
      path.join(ws.uploadsRoot, "ur.jpg"),
      "update-retry-payload",
    );
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 71,
      title: "更新重试",
      slug: expectedSlug,
      content: "旧正文",
    });
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: "/uploads/ur.jpg",
        uploadedAt: FIXED_ISO,
        momentId: 71,
        slug: expectedSlug,
      },
    ]);
    client.updateHook = async (existing, content, callIndex) => {
      if (callIndex === 1) throw makeError("update timeout", 500, true);
      return client.defaultUpdate(existing, content);
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "更新重试" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(client.updateInputs).toHaveLength(2);
    expect(client.updateInputs.every((u) => u.id === 71)).toBe(true);
    expect(client.createInputs).toHaveLength(0);
    expect(result.momentsUpdated).toBe(1);
    expect(result.failedGroups).toBe(0);
    expect(client.moments.get(71)?.content).toBe(
      mergeMarkdownImages("旧正文", ["/uploads/ur.jpg"]),
    );
  });

  it("updateDraft 第二次仍 uncertain 但已生效 -> 最终 GET 命中目标正文视为成功，不再第 3 次更新", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "update-second-applied",
      "g",
    );
    await fs.writeFile(
      path.join(ws.uploadsRoot, "u2.jpg"),
      "update-second-applied",
    );
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 73,
      title: "更新组",
      slug: expectedSlug,
      content: "原文",
    });
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: "/uploads/u2.jpg",
        uploadedAt: FIXED_ISO,
        momentId: 73,
        slug: expectedSlug,
      },
    ]);
    client.updateHook = async (existing, content, callIndex) => {
      if (callIndex === 2) {
        await client.defaultUpdate(existing, content);
      }
      throw makeError("timeout both times", 500, true);
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "更新组" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.updateInputs).toHaveLength(2);
    expect(client.createInputs).toHaveLength(0);
    expect(result.momentsUpdated).toBe(1);
    expect(result.failedGroups).toBe(0);
    expect(client.moments.get(73)?.content).toBe(
      mergeMarkdownImages("原文", ["/uploads/u2.jpg"]),
    );
  });

  it("updateDraft 两次 uncertain 且始终未生效 -> 最多更新 2 次、绝不 create、记 failedGroups", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "update-never-applies",
      "g",
    );
    await fs.writeFile(
      path.join(ws.uploadsRoot, "un.jpg"),
      "update-never-applies",
    );
    const expectedSlug = buildWechatImportSlug("local", "g#1");
    const client = new FakeClient(ws.uploadsRoot);
    client.seedMoment({
      id: 72,
      title: "更新组",
      slug: expectedSlug,
      content: "原文不动",
    });
    await seedUploadedManifest(ws.manifestPath, "local", [
      {
        sourcePath: c1.sourcePath,
        sourceSha256: c1.sourceSha256,
        uploadSha256: c1.uploadSha256,
        size: c1.size,
        groupKey: "g#1",
        origin: "local",
        status: "uploaded",
        url: "/uploads/un.jpg",
        uploadedAt: FIXED_ISO,
        momentId: 72,
        slug: expectedSlug,
      },
    ]);
    client.updateHook = async () => {
      throw makeError("update timeout", 500, true);
    };

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1", title: "更新组" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(client.updateInputs).toHaveLength(2);
    expect(client.updateInputs.every((u) => u.id === 72)).toBe(true);
    expect(client.createInputs).toHaveLength(0);
    expect(result.momentsUpdated).toBe(0);
    expect(result.failedGroups).toBe(1);
    expect(client.moments.get(72)?.content).toBe("原文不动");
  });

  it("最终 GET 验证失败（返回非 draft 或 content 不一致）不计 momentsCreated", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "final-get-mismatch",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    let created = false;
    client.getHook = async (id) => {
      if (!created) return undefined;
      const m = client.moments.get(id);
      return m ? { ...m, allowComment: true } : undefined;
    };
    client.createHook = async (input) => {
      created = true;
      return client.defaultCreate(input);
    };
    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(result.momentsCreated).toBe(0);
    expect(result.failedGroups).toBe(1);
  });

  it("部分图片确定 400 不重试、继续其它图成草稿；两不同来源同字节 URL 不重复", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/ok1.jpg",
      "shared-image-bytes",
      "g",
    );
    const cBad = await writeCandidate(
      ws.sourceRoot,
      "g/bad.jpg",
      "bad-request-bytes",
      "g",
    );
    const cDup = await writeCandidate(
      ws.sourceRoot,
      "g/ok2-copy.jpg",
      "shared-image-bytes",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    client.uploadHook = async (input) => {
      if (input.path === cBad.path) {
        throw makeError(
          "HTTP 400 bad image Cookie: sid=topsecretcookie csrfToken=abc123secret password=pw123456",
          400,
          false,
        );
      }
      return client.defaultUpload(input);
    };

    const result = await importWechatGroups(
      makeGroups([c1, cBad, cDup], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );

    expect(
      client.uploadInputs.filter((u) => u.path === cBad.path),
    ).toHaveLength(1);
    expect(client.uploadInputs).toHaveLength(2); // ok1 上传 + ok2-copy 本地同 hash 复用 + bad 失败
    expect(result.failed).toBe(1);
    expect(result.momentsCreated).toBe(1);
    const markdown = client.createInputs[0]?.content ?? "";
    const urls = [...markdown.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map(
      (m) => m[1],
    );
    expect(urls).toHaveLength(1);
    expect(urls[0]).toBeTruthy();

    const raw = await fs.readFile(ws.manifestPath, "utf8");
    for (const secret of ["topsecretcookie", "abc123secret", "pw123456"]) {
      expect(raw).not.toContain(secret);
    }
    // 凭据字段也绝不能写入清单结构。
    expect(raw).not.toMatch(/"cookie"\s*:|"csrfToken"\s*:|"password"\s*:/i);
  });
});

describe("importWechatGroups 锁与 origin 隔离", () => {
  it("其它实例持有锁时拒绝执行且 0 客户端调用；释放后可正常执行", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(ws.sourceRoot, "g/a.jpg", "lock-test", "g");
    const lock = await acquireImportLock(manifestLockPath(ws.manifestPath));
    const client = new FakeClient(ws.uploadsRoot);
    try {
      await expect(
        importWechatGroups(
          makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
          baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
        ),
      ).rejects.toBeInstanceOf(ImportLockError);
      expect(client.uploadInputs).toHaveLength(0);
      expect(client.createInputs).toHaveLength(0);
    } finally {
      await lock.close();
    }

    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, { uploadsRoot: ws.uploadsRoot }),
    );
    expect(result.momentsCreated).toBe(1);
  });

  it("清单 origin 与 options.origin 不一致时拒绝覆盖", async () => {
    const ws = await makeWorkspace();
    await saveManifest(ws.manifestPath, createEmptyManifest("production"));
    const client = new FakeClient(ws.uploadsRoot);
    await expect(
      importWechatGroups(
        [],
        baseOptions(ws.manifestPath, client, { origin: "local" }),
      ),
    ).rejects.toBeInstanceOf(ManifestOriginMismatchError);
  });

  it("momentDate 非 yyyy-MM-dd 时在任何上传/锁状态变更前抛 TypeError", async () => {
    const ws = await makeWorkspace();
    const client = new FakeClient(ws.uploadsRoot);
    await expect(
      importWechatGroups(
        [],
        baseOptions(ws.manifestPath, client, { momentDate: "2026/12/30" }),
      ),
    ).rejects.toBeInstanceOf(TypeError);
    expect(client.uploadInputs).toHaveLength(0);
  });

  it("onProgress 输出可直接打印的字符串，观察器抛错不影响导入", async () => {
    const ws = await makeWorkspace();
    const c1 = await writeCandidate(
      ws.sourceRoot,
      "g/a.jpg",
      "progress-msg",
      "g",
    );
    const client = new FakeClient(ws.uploadsRoot);
    const messages: string[] = [];
    const result = await importWechatGroups(
      makeGroups([c1], ws.sourceRoot, { groupKey: "g#1" }),
      baseOptions(ws.manifestPath, client, {
        uploadsRoot: ws.uploadsRoot,
        onProgress: (message) => {
          expect(typeof message).toBe("string");
          messages.push(message);
          if (messages.length === 1) throw new Error("observer boom");
        },
      }),
    );
    expect(result.momentsCreated).toBe(1);
    expect(messages.length).toBeGreaterThanOrEqual(3);
    expect(messages.every((m) => typeof m === "string")).toBe(true);
  });
});
