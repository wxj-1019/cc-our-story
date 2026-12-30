"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Lightbox from "yet-another-react-lightbox";
import Captions from "yet-another-react-lightbox/plugins/captions";
import Counter from "yet-another-react-lightbox/plugins/counter";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/captions.css";
import "yet-another-react-lightbox/plugins/counter.css";

type Slide = {
  src: string;
  alt?: string;
  title?: string;
  description?: ReactNode;
};

type Opened = {
  slides: Slide[];
  index: number;
  reducedMotion: boolean;
};

// 按钮的名字和读屏用的描述。键名是查看器自己定的（带空格的也是键名，不能改）。
const labels = {
  Previous: "上一张",
  Next: "下一张",
  Close: "关闭",
  "Zoom in": "放大",
  "Zoom out": "缩小",
  Lightbox: "查看图片",
  "Photo gallery": "正文配图",
  Slide: "图片",
  Carousel: "图片轮播",
  Caption: "图片说明",
  "Show captions": "显示说明",
  "Hide captions": "隐藏说明",
  "{index} of {total}": "{index} / {total}",
};

/**
 * 图片查看器：正文配图和照片墙共用。
 *
 * 图片是服务端渲染的 HTML，不经过 React，所以这里不拦 React 的点击，而是在文档上监听：
 * 点到带 data-lightbox 的元素就打开查看器，从同一个分组的所有元素里读出大图地址和说明。
 * 正文里这些元素是按钮；照片墙上是链到所属记录的链接，没有脚本时点进去就是那篇记录，有脚本时留在这里看大图。
 * 不用 next/image：原图可能要带 Cookie 才取得到。
 */
export function ArticleLightbox({ group }: { group: string }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openedRef = useRef(false);

  const close = useCallback((fromPopState = false) => {
    if (!openedRef.current) return;
    openedRef.current = false;
    setOpened(null);
    // 焦点交还给被点的那张图。等查看器卸载以后再交，否则会被它的收尾动作抢回去。
    requestAnimationFrame(() => opener.current?.focus());
    if (!fromPopState && window.history.state?.ourStoryLightbox) {
      window.history.back();
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (openedRef.current) close(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [close]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      // 想在新标签页里打开那条记录的点击（按住了修饰键、或者用的是中键）照常让它去
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      )
        return;

      const buttons = [
        ...document.querySelectorAll<HTMLElement>("[data-lightbox]"),
      ].filter((button) => button.dataset.lightbox === group);
      const trigger = buttons.find((button) => button.contains(target));
      if (!trigger) return;
      // 触发的元素可能是链到某篇记录的链接：有脚本时留在查看器里，不让它跳走
      event.preventDefault();

      const slides: Slide[] = buttons.map((button) => {
        const image = button.querySelector("img");
        const alt = image?.alt ?? "";
        const caption = button.dataset.caption ?? "";
        const rawHref = button.getAttribute("href") ?? "";
        const from = `${window.location.pathname}${window.location.search}`;
        const storyHref =
          group === "album" && !rawHref.includes("from=")
            ? `${rawHref}${rawHref.includes("?") ? "&" : "?"}from=${encodeURIComponent(from)}`
            : rawHref;
        const showCaption = !(alt && caption === alt) && caption;
        return {
          // 没有大图地址（比如存在别处的图）就放大页面上这一张。
          src: button.dataset.full || image?.getAttribute("src") || "",
          alt:
            alt || caption || (group === "album" ? "照片墙照片" : "正文配图"),
          // 查看器里标题和说明各占一行，替代文字做标题。照片没有替代文字时不拿说明去顶标题，否则同一句出两遍。
          title: alt,
          description: storyHref ? (
            <>
              {showCaption && <span>{caption}</span>}
              <a
                href={storyHref}
                className="album-story-link"
                onClick={(event) => {
                  if (
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey ||
                    event.button !== 0
                  )
                    return;
                  event.preventDefault();
                  // 用故事页替换灯箱的重复历史项，之后一次返回就回到原照片墙。
                  window.location.replace(storyHref);
                }}
              >
                查看所属记录
              </a>
            </>
          ) : (
            showCaption || undefined
          ),
        };
      });

      opener.current = trigger;
      openedRef.current = true;
      window.history.pushState(
        { ...window.history.state, ourStoryLightbox: true },
        "",
        window.location.href,
      );
      setOpened({
        slides,
        index: buttons.indexOf(trigger),
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)")
          .matches,
      });
    };

    // 图片加载失败（error 事件不冒泡，只能在捕获阶段接）：标上 is-failed，由样式换成一句提示。
    const onError = (event: Event) => {
      const image = event.target;
      if (
        image instanceof HTMLImageElement &&
        image.closest<HTMLElement>("[data-lightbox]")?.dataset.lightbox ===
          group
      ) {
        image.parentElement?.classList.add("is-failed");
      }
    };

    document.addEventListener("click", onClick);
    document.addEventListener("error", onError, true);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("error", onError, true);
    };
  }, [group]);

  if (!opened) return null;

  return (
    <Lightbox
      open
      close={close}
      slides={opened.slides}
      index={opened.index}
      on={{
        view: ({ index }) =>
          setOpened((current) => (current ? { ...current, index } : current)),
      }}
      plugins={[Zoom, Captions, Counter]}
      labels={{
        ...labels,
        "Photo gallery": group === "album" ? "照片墙" : "正文配图",
      }}
      carousel={{ finite: opened.slides.length <= 1, imageFit: "contain" }}
      animation={
        opened.reducedMotion
          ? {
              fade: 0,
              swipe: 0,
              navigation: 0,
              easing: {
                fade: "ease",
                swipe: "ease-out",
                navigation: "ease-out",
              },
            }
          : undefined
      }
    />
  );
}
