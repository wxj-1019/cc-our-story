import { beforeEach, describe, expect, it, vi } from "vitest";
import { prepareImage } from "./image-tools";
import { uploadImages, type UploadRunner } from "./image-upload";

vi.mock("./image-tools", async (original) => {
  const actual = await original<typeof import("./image-tools")>();
  return { ...actual, prepareImage: vi.fn(actual.prepareImage) };
});

const photo = (name: string, type = "image/jpeg") =>
  new File(["bytes"], name, { type });

function progressSteps() {
  const steps: { ratio: number; label: string }[] = [];
  return {
    steps,
    onProgress: (ratio: number, label: string) => steps.push({ ratio, label }),
  };
}

/** 假的上传：按调用先后答复，顺便记下每次传上去的是哪个文件。 */
function fakeUpload(...outcomes: Array<string | Error>) {
  const sent: File[] = [];
  const upload = vi.fn(
    async (file: File, onProgress: (ratio: number) => void) => {
      sent.push(file);
      onProgress(0.5);
      onProgress(1);
      const outcome = outcomes[Math.min(sent.length - 1, outcomes.length - 1)];
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  );
  return { upload, sent };
}

describe("uploadImages", () => {
  beforeEach(() => {
    vi.mocked(prepareImage).mockClear();
  });

  it("几张图一张一张地传，按顺序报进度和地址", async () => {
    const { upload, sent } = fakeUpload("/uploads/1.jpg", "/uploads/2.jpg");
    const tracker = progressSteps();

    const report = await uploadImages([photo("1.jpg"), photo("2.jpg")], {
      upload,
      onProgress: tracker.onProgress,
    });

    expect(sent.map((file) => file.name)).toEqual(["1.jpg", "2.jpg"]);
    expect(report).toMatchObject({
      uploaded: 2,
      failure: null,
      urls: ["/uploads/1.jpg", "/uploads/2.jpg"],
      summary: "2 张图片都传上去了。",
    });
    // 进度只增不减，最后到 100%。
    const ratios = tracker.steps.map((step) => step.ratio);
    expect(ratios.at(-1)).toBe(1);
    expect([...ratios].sort((a, b) => a - b)).toEqual(ratios);
    expect(tracker.steps[0].label).toBe("正在上传第 1 / 2 张…");
  });

  it("每传成功一张就回调一次，拿到地址就能往正文里插", async () => {
    const { upload } = fakeUpload("/uploads/1.jpg", "/uploads/2.jpg");
    const onUploaded = vi.fn();

    await uploadImages([photo("1.jpg"), photo("2.jpg")], {
      upload,
      onUploaded,
    });

    expect(onUploaded.mock.calls.map(([url]) => url)).toEqual([
      "/uploads/1.jpg",
      "/uploads/2.jpg",
    ]);
    expect(onUploaded.mock.calls[0][1].name).toBe("1.jpg");
  });

  it("中间有一张坏了不停下，其余的接着传，并说清是第几张为什么", async () => {
    const { upload } = fakeUpload(
      "/uploads/1.jpg",
      new Error("文件太大"),
      "/uploads/3.jpg",
    );

    const report = await uploadImages(
      [photo("1.jpg"), photo("2.jpg"), photo("3.jpg")],
      { upload },
    );

    expect(report.uploaded).toBe(2);
    expect(report.urls).toEqual(["/uploads/1.jpg", "/uploads/3.jpg"]);
    expect(report.failure).toBe("文件太大");
    expect(report.summary).toBe("已上传 2 张，其余上传失败：文件太大");
  });

  it("一张都没传上去时只说失败原因", async () => {
    const { upload } = fakeUpload(new Error("服务暂时没有响应。"));

    const report = await uploadImages([photo("1.jpg")], { upload });

    expect(report).toMatchObject({
      uploaded: 0,
      urls: [],
      failure: "服务暂时没有响应。",
      summary: "服务暂时没有响应。",
    });
  });

  it("只传一张时不带「第几张」", async () => {
    const { upload } = fakeUpload("/uploads/1.jpg");
    const tracker = progressSteps();

    await uploadImages([photo("1.jpg")], {
      upload,
      onProgress: tracker.onProgress,
    });

    expect(tracker.steps[0].label).toBe("正在上传…");
  });

  it("HEIC 在上传前会被转换，传上去的是转好的那一张", async () => {
    const converted = photo("IMG_0001.jpg");
    vi.mocked(prepareImage).mockResolvedValueOnce(converted);
    const { upload, sent } = fakeUpload("/uploads/1.jpg");

    await uploadImages([photo("IMG_0001.HEIC", "image/heic")], { upload });

    expect(sent[0].name).toBe("IMG_0001.jpg");
  });

  it("HEIC 转不了算这一张失败，给的是照着做能解决的那句话", async () => {
    const { upload, sent } = fakeUpload("/uploads/2.jpg");

    const report = await uploadImages(
      [photo("IMG_0001.HEIC", "image/heic"), photo("2.jpg")],
      { upload },
    );

    expect(sent.map((file) => file.name)).toEqual(["2.jpg"]);
    expect(report.uploaded).toBe(1);
    expect(report.failure).toContain("请先在手机相册中导出为 JPG");
  });

  it("没选文件就什么都不做", async () => {
    const runner: UploadRunner = { upload: vi.fn() };

    const report = await uploadImages([], runner);

    expect(runner.upload).not.toHaveBeenCalled();
    expect(report.uploaded).toBe(0);
  });
});
