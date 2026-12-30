import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { MarkdownComposer, type ComposerProps } from "./markdown-composer";

type Requests = Pick<
  ComposerProps,
  "uploadRequest" | "previewRequest" | "onBusyChange"
>;

function Harness({
  uploadRequest,
  previewRequest,
  onBusyChange,
  initial = "",
}: Requests & { initial?: string }) {
  const { register, getValues, setValue } = useForm({
    defaultValues: { content: initial },
  });
  // 跟着正文变一下，好让「表单库里的值」和输入框里的字始终对得上。
  const [, redraw] = useState(0);

  return (
    <form>
      <label htmlFor="content">正文</label>
      <MarkdownComposer
        id="content"
        registration={register("content")}
        getContent={() => getValues("content")}
        setContent={(content) => {
          setValue("content", content, { shouldDirty: true });
          redraw((n) => n + 1);
        }}
        uploadRequest={uploadRequest}
        previewRequest={previewRequest}
        onBusyChange={onBusyChange}
      />
    </form>
  );
}

const png = (name: string) => new File(["bytes"], name, { type: "image/png" });

function fileInput(container: HTMLElement) {
  return container.querySelector('input[type="file"]') as HTMLInputElement;
}

function textarea() {
  return screen.getByLabelText("正文") as HTMLTextAreaElement;
}

async function choose(container: HTMLElement, ...files: File[]) {
  await act(async () => {
    fireEvent.change(fileInput(container), { target: { files } });
  });
}

/** 上传先挂起，等测试说可以了再回话。 */
function pendingUpload() {
  const calls: {
    file: File;
    progress: (ratio: number) => void;
    done: (url: string) => void;
  }[] = [];
  const uploadRequest: ComposerProps["uploadRequest"] = (file, onProgress) =>
    new Promise<string>((resolve) => {
      calls.push({ file, progress: onProgress, done: resolve });
    });
  return { uploadRequest, calls };
}

describe("MarkdownComposer 页签", () => {
  it("一开始在「编辑」，有选图片的按钮", () => {
    render(<Harness />);

    expect(screen.getByRole("tab", { name: "编辑" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByRole("button", { name: "选择图片" }),
    ).toBeInTheDocument();
    expect(textarea()).toBeInTheDocument();
  });

  it("切到「预览」：把正文交给服务端渲染，再画出来", async () => {
    const previewRequest = vi.fn(
      async (content: string) => `<p>预览：${content}</p>`,
    );
    render(<Harness initial="风很大" previewRequest={previewRequest} />);

    await userEvent.click(screen.getByRole("tab", { name: "预览" }));

    expect(await screen.findByText("预览：风很大")).toBeInTheDocument();
    expect(previewRequest).toHaveBeenCalledWith("风很大");
    expect(
      screen.queryByRole("textbox", { name: "正文" }),
    ).not.toBeInTheDocument();
  });

  it("正文没改，来回切不重复请求", async () => {
    const previewRequest = vi.fn(async () => "<p>正文</p>");
    render(<Harness initial="风很大" previewRequest={previewRequest} />);

    await userEvent.click(screen.getByRole("tab", { name: "预览" }));
    await screen.findByRole("tabpanel", { name: "预览" });
    await userEvent.click(screen.getByRole("tab", { name: "编辑" }));
    await userEvent.click(screen.getByRole("tab", { name: "预览" }));

    expect(previewRequest).toHaveBeenCalledTimes(1);
  });

  it("正文改过了：下次切过去按新的生成", async () => {
    const previewRequest = vi.fn(
      async (content: string) => `<p>${content}</p>`,
    );
    render(<Harness initial="旧" previewRequest={previewRequest} />);

    await userEvent.click(screen.getByRole("tab", { name: "预览" }));
    await screen.findByText("旧");
    await userEvent.click(screen.getByRole("tab", { name: "编辑" }));
    await userEvent.type(textarea(), "新");
    await userEvent.click(screen.getByRole("tab", { name: "预览" }));

    expect(await screen.findByText("旧新")).toBeInTheDocument();
  });

  it("生成需要时间：先说一声正在生成", async () => {
    let finish!: (html: string) => void;
    render(
      <Harness
        initial="风很大"
        previewRequest={() =>
          new Promise<string>((resolve) => (finish = resolve))
        }
      />,
    );

    await userEvent.click(screen.getByRole("tab", { name: "预览" }));

    expect(await screen.findByText("正在生成预览…")).toBeInTheDocument();
    await act(async () => finish("<p>好了</p>"));
    expect(screen.getByText("好了")).toBeInTheDocument();
  });

  it("生成不了：说一声稍后再试，还能切回去接着写", async () => {
    render(
      <Harness
        initial="风很大"
        previewRequest={async () => {
          throw new Error("boom");
        }}
      />,
    );

    await userEvent.click(screen.getByRole("tab", { name: "预览" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "预览暂时生成不了，请稍后重试。",
    );
    await userEvent.click(screen.getByRole("tab", { name: "编辑" }));
    expect(textarea()).toHaveValue("风很大");
  });

  it("生成不了可以原地重试，成功后换上新的预览", async () => {
    const previewRequest = vi.fn(async () => "<p>恢复了</p>");
    previewRequest.mockRejectedValueOnce(new Error("boom"));
    render(<Harness initial="风很大" previewRequest={previewRequest} />);

    await userEvent.click(screen.getByRole("tab", { name: "预览" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "预览暂时生成不了，请稍后重试。",
    );

    await userEvent.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByText("恢复了")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(previewRequest).toHaveBeenCalledTimes(2);
    expect(previewRequest).toHaveBeenNthCalledWith(2, "风很大");
  });

  it("正文是空的：提示先写点东西", async () => {
    render(<Harness previewRequest={async () => ""} />);

    await userEvent.click(screen.getByRole("tab", { name: "预览" }));

    expect(
      await screen.findByText("还没有内容，先写点什么再看预览。"),
    ).toBeInTheDocument();
  });
});

describe("MarkdownComposer 上传", () => {
  it("选一张图：传上去以后插到正文最后，并说一声", async () => {
    const uploadRequest = vi.fn(async () => "/uploads/sea.png");
    const busy: boolean[] = [];
    const { container } = render(
      <Harness
        uploadRequest={uploadRequest}
        onBusyChange={(b) => busy.push(b)}
      />,
    );
    await userEvent.type(textarea(), "风很大。");

    await choose(container, png("sea.png"));

    await waitFor(() =>
      expect(textarea().value).toBe("风很大。\n\n![图片](/uploads/sea.png)"),
    );
    expect(await screen.findByText("图片已插入正文。")).toBeInTheDocument();
    expect(uploadRequest).toHaveBeenCalledTimes(1);
    expect(busy[0]).toBe(true);
    expect(busy.at(-1)).toBe(false);
  });

  it("光标在第一行：图片插在那一行后面，后面的内容不乱", async () => {
    const { container } = render(
      <Harness
        uploadRequest={async () => "/uploads/sea.png"}
        initial={"第一行\n第二行"}
      />,
    );

    // 光标落在第一行中间（挪一下光标，组件会记下位置）。
    textarea().focus();
    textarea().setSelectionRange(2, 2);
    fireEvent.keyUp(textarea());
    await choose(container, png("sea.png"));

    await waitFor(() =>
      expect(textarea().value).toBe(
        "第一行\n\n![图片](/uploads/sea.png)\n\n第二行",
      ),
    );
  });

  it("选了好几张：按先后一张一张插，提示说一共几张", async () => {
    const order: string[] = [];
    const { container } = render(
      <Harness
        uploadRequest={async (file) => {
          order.push(file.name);
          return `/uploads/${file.name}`;
        }}
      />,
    );

    await choose(container, png("a.png"), png("b.png"), png("c.png"));

    expect(
      await screen.findByText("3 张图片都插进正文了。"),
    ).toBeInTheDocument();
    expect(order).toEqual(["a.png", "b.png", "c.png"]);
    expect(textarea().value).toBe(
      "![图片](/uploads/a.png)\n\n![图片](/uploads/b.png)\n\n![图片](/uploads/c.png)",
    );
  });

  it("中间一张坏了：其余照插，提示说清是第几张为什么", async () => {
    const { container } = render(
      <Harness
        uploadRequest={async (file) => {
          if (file.name === "b.png") throw new Error("文件太大");
          return `/uploads/${file.name}`;
        }}
      />,
    );

    await choose(container, png("a.png"), png("b.png"), png("c.png"));

    expect(
      await screen.findByText("已插入 2 张，其余上传失败：文件太大"),
    ).toBeInTheDocument();
    expect(textarea().value).toContain("/uploads/a.png");
    expect(textarea().value).not.toContain("b.png");
    expect(textarea().value).toContain("/uploads/c.png");
  });

  it("一张都没传上去：只说原因，正文一个字都不动", async () => {
    const { container } = render(
      <Harness
        initial="风很大。"
        uploadRequest={async () => {
          throw new Error("服务暂时没有响应，请稍后重试。");
        }}
      />,
    );

    await choose(container, png("sea.png"));

    expect(
      await screen.findByText("服务暂时没有响应，请稍后重试。"),
    ).toBeInTheDocument();
    expect(textarea().value).toBe("风很大。");
  });

  it("不是图片的文件不传，说清楚能传哪些", async () => {
    const uploadRequest = vi.fn(async () => "/uploads/x");
    const { container } = render(<Harness uploadRequest={uploadRequest} />);

    await choose(
      container,
      new File(["x"], "notes.txt", { type: "text/plain" }),
    );

    expect(
      await screen.findByText(
        "只能上传图片（JPG、PNG、GIF、WebP、AVIF、HEIC）。",
      ),
    ).toBeInTheDocument();
    expect(uploadRequest).not.toHaveBeenCalled();
  });

  it("混着选：图片照传，不是图片的那张算被拒", async () => {
    const { container } = render(
      <Harness uploadRequest={async () => "/uploads/ok.png"} />,
    );

    await choose(
      container,
      new File(["x"], "notes.txt", { type: "text/plain" }),
      png("ok.png"),
    );

    expect(
      await screen.findByText(
        "只能上传图片（JPG、PNG、GIF、WebP、AVIF、HEIC）。",
      ),
    ).toBeInTheDocument();
    expect(textarea().value).toContain("/uploads/ok.png");
  });

  it("传的时候显示进度，按下去的按钮先不能用", async () => {
    const pending = pendingUpload();
    const { container } = render(
      <Harness uploadRequest={pending.uploadRequest} />,
    );

    await choose(container, png("a.png"));

    expect(await screen.findByText("正在上传…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "选择图片" })).toBeDisabled();
    expect(
      screen.getByRole("progressbar", { name: "上传进度" }),
    ).toHaveAttribute("aria-valuenow", "0");

    await act(async () => pending.calls[0].progress(0.5));
    expect(
      screen.getByRole("progressbar", { name: "上传进度" }),
    ).toHaveAttribute("aria-valuenow", "50");
    await act(async () => pending.calls[0].done("/uploads/a.png"));

    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    expect(screen.getByRole("button", { name: "选择图片" })).toBeEnabled();
  });

  it("几张图一起传：进度说的是第几张", async () => {
    const pending = pendingUpload();
    const { container } = render(
      <Harness uploadRequest={pending.uploadRequest} />,
    );

    await choose(container, png("a.png"), png("b.png"));

    expect(await screen.findByText("正在上传第 1 / 2 张…")).toBeInTheDocument();
    await act(async () => pending.calls[0].done("/uploads/a.png"));
    expect(await screen.findByText("正在上传第 2 / 2 张…")).toBeInTheDocument();
    await act(async () => pending.calls[1].done("/uploads/b.png"));
    expect(
      await screen.findByText("2 张图片都插进正文了。"),
    ).toBeInTheDocument();
  });

  it("输入框里的字在预览和上传之后都还在", async () => {
    const { container } = render(
      <Harness
        uploadRequest={async () => "/uploads/a.png"}
        previewRequest={async (content) => `<p>${content}</p>`}
      />,
    );
    await userEvent.type(textarea(), "abc");
    await choose(container, png("a.png"));
    await screen.findByText("图片已插入正文。");

    await userEvent.click(screen.getByRole("tab", { name: "预览" }));
    await waitFor(() =>
      expect(screen.getByRole("tabpanel").textContent).toBe(
        "abc\n\n![图片](/uploads/a.png)",
      ),
    );
  });
});
