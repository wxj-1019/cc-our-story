"use client";

import {
  animate,
  useInView,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatNumber } from "./review-stats";

/**
 * 滚到眼前时从 0 数上去的数字。
 *
 * 服务端渲染出来的、没有脚本时看到的、系统要求减少动态效果时看到的，都是最终值；
 * 动画只是在它基础上加的一段：等这一块进了视口才开始，从 0 数到最终值。
 * 读屏不听这段数数：给它的是一句不动的最终值。
 */
export function AnimatedNumber({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const started = useRef(false);
  // 进过视口一次之后就不再管了，滚来滚去不会反复数。
  const inView = useInView(ref, { once: true, margin: "0px 0px -8% 0px" });
  const reduceMotion = useReducedMotion();
  const count = useMotionValue(value);
  // 数到一半的那个值，连同它是给哪个最终值数的。null 表示没在动，直接显示最终值。
  // 记下是给哪个值数的：数到一半时最终值变了、或者系统开始要求减少动态效果，旧的半截值就不能再显示了。
  const [frame, setFrame] = useState<{
    shown: number;
    forValue: number;
  } | null>(null);

  useEffect(() => {
    if (!inView || reduceMotion) return;
    // 第一次从 0 数起；之后数字变了（换了年份）就从当前显示的接着数过去。
    if (!started.current) {
      count.set(0);
      started.current = true;
    }
    const controls = animate(count, value, {
      duration: 1.1,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setFrame({ shown: latest, forValue: value }),
    });
    return () => controls.stop();
  }, [inView, reduceMotion, value, count]);

  const counting = !reduceMotion && frame?.forValue === value;
  return (
    <span ref={ref}>
      <span className="sr-only">{formatNumber(value)}</span>
      <span aria-hidden="true">
        {formatNumber(counting && frame ? Math.round(frame.shown) : value)}
      </span>
    </span>
  );
}
