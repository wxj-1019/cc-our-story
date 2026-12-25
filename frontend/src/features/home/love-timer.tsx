"use client";

import { useEffect, useState } from "react";
import { pad } from "@/lib/format";

type LoveTimerProps = {
  /** 服务端渲染那一刻的时间。首次渲染以它为准，保证水合前后输出一致；挂载后才换成浏览器自己的时钟。 */
  nowUnixMs: number;
  loveStartedAtUnixMs: number;
};

export type Elapsed = {
  days: number;
  hours: string;
  minutes: string;
  seconds: string;
};

/**
 * 两个真实时间戳相减，和访客在哪个时区无关。
 * 旧版把「2020-04-20 20:00:00」交给浏览器的 Date 解析，按访客所在时区理解，不在站点时区的访客看到的计时会差几个小时。
 */
export function elapsed(now: number, startedAt: number): Elapsed {
  const total = Math.max(0, Math.floor((now - startedAt) / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: pad(Math.floor((total % 86400) / 3600)),
    minutes: pad(Math.floor((total % 3600) / 60)),
    seconds: pad(total % 60),
  };
}

function Unit({ value, label }: { value: string; label: string }) {
  return (
    <span className="flex flex-col items-center gap-1.5">
      <strong className="font-serif text-[clamp(1.5rem,8.5vw,2rem)] leading-none tabular-nums sm:text-5xl">
        {value}
      </strong>
      <span className="text-xs tracking-wider text-muted-foreground">
        {label}
      </span>
    </span>
  );
}

/** 在一起多久了：天、小时、分钟、秒，每秒走一格。 */
export function LoveTimer({ nowUnixMs, loveStartedAtUnixMs }: LoveTimerProps) {
  const [now, setNow] = useState(nowUnixMs);

  useEffect(() => {
    const resync = () => setNow(Date.now());
    let timer: number | undefined;
    // 先对齐到整秒再开始走，数字恰好在秒的边界上变化。
    const align = window.setTimeout(
      () => {
        resync();
        timer = window.setInterval(resync, 1000);
      },
      1000 - (Date.now() % 1000),
    );
    // 标签页在后台时节流器走得很慢，回到前台立刻校正一次，不用再等下一格。
    document.addEventListener("visibilitychange", resync);

    return () => {
      window.clearTimeout(align);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resync);
    };
  }, []);

  const value = elapsed(now, loveStartedAtUnixMs);

  return (
    <>
      {/* 每秒都在变的数字对读屏是灾难：跳过它，另给一句不随秒跳动的概述。 */}
      <div
        aria-hidden="true"
        className="flex items-start justify-center gap-1.5 sm:gap-3"
      >
        <Unit value={String(value.days)} label="天" />
        <span className="mt-0.5 font-serif text-2xl leading-none text-pink-dark sm:mt-1 sm:text-4xl">
          :
        </span>
        <Unit value={value.hours} label="小时" />
        <span className="mt-0.5 font-serif text-2xl leading-none text-pink-dark sm:mt-1 sm:text-4xl">
          :
        </span>
        <Unit value={value.minutes} label="分钟" />
        <span className="mt-0.5 font-serif text-2xl leading-none text-pink-dark sm:mt-1 sm:text-4xl">
          :
        </span>
        <Unit value={value.seconds} label="秒" />
      </div>
      <p className="sr-only">
        在一起 {value.days} 天 {Number(value.hours)} 小时{" "}
        {Number(value.minutes)} 分钟
      </p>
    </>
  );
}
