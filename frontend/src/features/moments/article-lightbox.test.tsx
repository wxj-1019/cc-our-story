import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { lightbox } = vi.hoisted(() => ({ lightbox: vi.fn() }));

vi.mock("yet-another-react-lightbox", () => ({ default: lightbox }));
vi.mock("yet-another-react-lightbox/plugins/captions", () => ({
  default: { name: "captions" },
}));
vi.mock("yet-another-react-lightbox/plugins/counter", () => ({
  default: { name: "counter" },
}));
vi.mock("yet-another-react-lightbox/plugins/zoom", () => ({
  default: { name: "zoom" },
}));

import { ArticleBody } from "./article-body";
import { ArticleLightbox } from "./article-lightbox";

type Slide = {
  src: string;
  alt?: string;
  title?: string;
  description?: ReactNode;
};
type LightboxProps = {
  open: boolean;
  close: () => void;
  slides: Slide[];
  index: number;
  labels: Record<string, string>;
  plugins: { name: string }[];
  animation: { fade: number; swipe: number; navigation: number } | undefined;
};

// 后端改写好的正文长这样：每个图片按钮带着大图地址、说明和分组名。
const article = `
<p>风很大。<br>
<button type="button" data-cover data-lightbox="moment-sea" data-index="0" data-full="/uploads/sea.jpg" data-caption="下午四点的海"><img src="/media/preview/sea.jpg" alt="海边" width="1600" height="1100"></button><br>
你说海水凉了。</p>
<figure><button type="button" data-lightbox="moment-sea" data-index="1" data-full="/uploads/feet.jpg"><img src="/media/preview/feet.jpg" alt="两个人光着脚" width="800" height="600"></button><figcaption>光着脚</figcaption></figure>
<p>夹在字中间的小图 <button type="button" data-lightbox="moment-sea" data-index="2" data-full="/uploads/small.jpg"><img src="/media/preview/small.jpg" alt="" width="200" height="200"></button> 后面还有字。</p>
<figure><button type="button" data-lightbox="moment-other" data-index="0" data-full="/uploads/other.jpg"><img src="/media/preview/other.jpg" alt="别的文章的图"></button></figure>
`;

function renderArticle() {
  return render(
    <>
      <ArticleBody html={article} />
      <ArticleLightbox group="moment-sea" />
    </>,
  );
}

/** 这一篇正文里的图片按钮（不含别的分组）。 */
function imageButtons() {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-lightbox="moment-sea"]'),
  ];
}

/** 渲染查看器时拿到的属性（最近一次）。 */
function props(): LightboxProps {
  const call = lightbox.mock.calls.at(-1);
  if (!call) throw new Error("查看器没有被打开");
  return call[0] as LightboxProps;
}

/** 把焦点交还给图片要等一帧；测试里立刻执行。 */
function flushAnimationFrames() {
  Object.defineProperty(window, "requestAnimationFrame", {
    configurable: true,
    writable: true,
    value: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  flushAnimationFrames();
  lightbox.mockImplementation(({ close, slides, index }) => (
    <div role="dialog" aria-label="查看图片">
      <p>第 {index + 1} 张</p>
      {slides.map((slide: Slide) => (
        <div key={slide.src}>
          {/* 测试替身里就用普通 <img>：这里不走 next/image。 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={slide.src} alt="" />
          <div>{slide.description}</div>
        </div>
      ))}
      <button onClick={() => close()}>关</button>
    </div>
  ));
});

afterEach(() => vi.unstubAllGlobals());

describe("ArticleLightbox", () => {
  it("正文原样输出，图片按钮不经过 React 也在", () => {
    renderArticle();

    expect(
      document
        .querySelector(".article-body")
        ?.querySelectorAll("[data-lightbox]"),
    ).toHaveLength(4);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("点正文里的图片打开查看器：同一篇的所有图片为一组，点到的那张排第一屏", async () => {
    renderArticle();

    await userEvent.click(imageButtons()[1]);

    expect(screen.getByRole("dialog", { name: "查看图片" })).toHaveTextContent(
      "第 2 张",
    );
    const current = props();
    expect(current.open).toBe(true);
    expect(current.index).toBe(1);
    expect(current.slides).toEqual([
      {
        src: "/uploads/sea.jpg",
        alt: "海边",
        title: "海边",
        description: "下午四点的海",
      },
      {
        src: "/uploads/feet.jpg",
        alt: "两个人光着脚",
        title: "两个人光着脚",
        description: undefined,
      },
      {
        src: "/uploads/small.jpg",
        alt: "正文配图",
        title: "",
        description: undefined,
      },
    ]);
    expect(current.labels).toMatchObject({
      Previous: "上一张",
      Next: "下一张",
      Close: "关闭",
    });
    expect(
      current.plugins.map((plugin: { name: string }) => plugin.name),
    ).toEqual(["zoom", "captions", "counter"]);
  });

  it("说明和替代文字一样时不重复显示", async () => {
    render(
      <>
        <ArticleBody html='<button type="button" data-lightbox="g" data-full="/uploads/a.jpg" data-caption="同一句"><img src="/media/preview/a.jpg" alt="同一句"></button>' />
        <ArticleLightbox group="g" />
      </>,
    );
    await userEvent.click(
      document.querySelector("[data-lightbox]") as HTMLElement,
    );

    expect(props().slides).toEqual([
      {
        src: "/uploads/a.jpg",
        alt: "同一句",
        title: "同一句",
        description: undefined,
      },
    ]);
  });

  it("没有大图地址时用页面上这张", async () => {
    render(
      <>
        <ArticleBody html='<button type="button" data-lightbox="g"><img src="/media/preview/b.jpg" alt="小图"></button>' />
        <ArticleLightbox group="g" />
      </>,
    );
    await userEvent.click(
      document.querySelector("[data-lightbox]") as HTMLElement,
    );

    expect(props().slides[0].src).toBe("/media/preview/b.jpg");
  });

  it("点到的是别的分组的图片：不管", async () => {
    renderArticle();

    await userEvent.click(
      document.querySelector('[data-lightbox="moment-other"]') as HTMLElement,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("点正文里的文字不打开查看器", async () => {
    renderArticle();

    await userEvent.click(screen.getByText(/你说海水凉了/));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("显式关闭只后退一次，清掉灯箱历史并把焦点交还给被点的那张图", async () => {
    window.history.replaceState({ router: "keep" }, "", "/album?mood=开心");
    const push = vi.spyOn(window.history, "pushState");
    const back = vi.spyOn(window.history, "back");
    renderArticle();
    const trigger = imageButtons()[0];
    await userEvent.click(trigger);

    expect(push).toHaveBeenCalledWith(
      { router: "keep", ourStoryLightbox: true },
      "",
      window.location.href,
    );
    expect(window.history.state).toMatchObject({
      router: "keep",
      ourStoryLightbox: true,
    });

    await userEvent.click(screen.getByRole("button", { name: "关" }));

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("浏览器返回只关闭查看器，不在 popstate 里再后退一次", async () => {
    const back = vi.spyOn(window.history, "back");
    renderArticle();
    const trigger = imageButtons()[0];
    await userEvent.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    act(() => window.history.back());

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(back).toHaveBeenCalledTimes(1);
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("系统开了「减少动态效果」：查看器不做淡入和滑动", async () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
      })),
    });
    renderArticle();
    await userEvent.click(imageButtons()[0]);

    expect(props().animation).toMatchObject({
      fade: 0,
      swipe: 0,
      navigation: 0,
    });
  });

  it("图片加载失败：标上 is-failed，由样式换成一句提示", async () => {
    renderArticle();
    const image = imageButtons()[2].querySelector("img") as HTMLImageElement;

    image.dispatchEvent(new Event("error"));

    expect(imageButtons()[2]).toHaveClass("is-failed");
    expect(imageButtons()[0]).not.toHaveClass("is-failed");
  });

  // 照片墙上的照片是链到所属记录的链接，不是按钮。
  const wall = `
<ul class="album-grid">
  <li><a href="/moments/sea" data-lightbox="album" data-full="/media/preview/sea.jpg" data-caption="海边的下午 · 2026.12.22"><img src="/media/thumb/sea.jpg" alt=""></a></li>
  <li><a href="/moments/feet" data-lightbox="album" data-full="/media/preview/feet.jpg"><img src="/media/thumb/feet.jpg" alt=""></a></li>
</ul>
`;

  function wallLinks() {
    return [
      ...document.querySelectorAll<HTMLElement>('[data-lightbox="album"]'),
    ];
  }

  it("点照片墙上的照片：打开查看器，不跟着链接跳走", async () => {
    render(
      <>
        <div dangerouslySetInnerHTML={{ __html: wall }} />
        <ArticleLightbox group="album" />
      </>,
    );
    // 拦下与否看的是事件有没有被 preventDefault
    const clicks: MouseEvent[] = [];
    wallLinks()[0].addEventListener("click", (event) => clicks.push(event));

    await userEvent.click(wallLinks()[0]);

    expect(clicks).toHaveLength(1);
    expect(clicks[0].defaultPrevented).toBe(true);
    expect(screen.getByRole("dialog", { name: "查看图片" })).toHaveTextContent(
      "第 1 张",
    );
    const slides = props().slides;
    expect(slides[0]).toMatchObject({
      src: "/media/preview/sea.jpg",
      alt: "海边的下午 · 2026.12.22",
      title: "",
    });
    expect(renderToStaticMarkup(slides[0].description)).toContain(
      "海边的下午 · 2026.12.22",
    );
    expect(renderToStaticMarkup(slides[0].description)).toContain(
      'href="/moments/sea?from=%2F"',
    );
    expect(slides[1]).toMatchObject({
      src: "/media/preview/feet.jpg",
      alt: "照片墙照片",
      title: "",
    });
    expect(renderToStaticMarkup(slides[1].description)).toContain(
      'href="/moments/feet?from=%2F"',
    );
  });

  it("照片链接已经带来源时保留筛选和定位点，不重复追加 from", async () => {
    const source = "/album?mood=开心&page=2#album-photo-moment-1-0";
    const sourcedWall = wall.replace(
      'href="/moments/sea"',
      `href="/moments/sea?from=${encodeURIComponent(source)}"`,
    );
    render(
      <>
        <div dangerouslySetInnerHTML={{ __html: sourcedWall }} />
        <ArticleLightbox group="album" />
      </>,
    );

    await userEvent.click(wallLinks()[0]);

    const markup = renderToStaticMarkup(props().slides[0].description);
    expect(markup).toContain(
      `href="/moments/sea?from=${encodeURIComponent(source)}"`,
    );
    expect(markup.match(/from=/g)).toHaveLength(1);
  });

  it("想在新标签页里打开那条记录（按住了 Ctrl、或者用中键）：照常让它去", async () => {
    render(
      <>
        <div dangerouslySetInnerHTML={{ __html: wall }} />
        <ArticleLightbox group="album" />
      </>,
    );
    const auxClicks: Event[] = [];
    wallLinks()[0].addEventListener("auxclick", (event) =>
      auxClicks.push(event),
    );

    // 按住 Ctrl 点：查看器不拦（返回 true 表示没有被 preventDefault），浏览器照常在新标签页里打开那篇记录
    expect(fireEvent.click(wallLinks()[0], { ctrlKey: true })).toBe(true);
    // 中键同理：它发出的是 auxclick，根本不经过查看器监听的 click
    const user = userEvent.setup();
    await user.pointer([{ target: wallLinks()[0] }, "[MouseMiddle]"]);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(auxClicks).toHaveLength(1);
    expect(auxClicks[0].defaultPrevented).toBe(false);
  });
});
