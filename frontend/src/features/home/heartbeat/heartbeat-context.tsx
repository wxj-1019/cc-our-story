"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useReducedMotion } from "motion/react";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { apiSendForm } from "@/lib/client-api";
import { useHydrated, useTouchScreen } from "@/lib/use-hydrated";
import type { Home } from "@/lib/api-types";
import {
  HeartbeatEngine,
  heartLabel,
  type HeartFeedback,
  type HeartSpark,
} from "./heartbeat-engine";
import {
  initialSnapshot,
  view,
  type HeartbeatReceipt,
  type HeartbeatView,
} from "./heartbeat-math";

const ENDPOINT = "/api/heartbeat";

type HeartbeatContextValue = {
  /** 页面上该显示的数。 */
  stats: HeartbeatView;
  /** 脚本已经接上：这时才把装饰用的爱心换成真正能点的按钮。 */
  hydrated: boolean;
  touch: boolean;
  /** 每点一下加一，爱心和数字靠它重新播一遍动画。 */
  pulse: { count: number; beatMs: number; bumpMs: number };
  holding: boolean;
  feedback: HeartFeedback | null;
  sparks: readonly HeartSpark[];
  celebrating: boolean;
  /** 到达上限时庆祝画面上的两行字。 */
  banner: { heading: string; subheading: string };
  label: string;
  press: () => void;
  release: () => void;
  cancelPress: () => void;
  click: () => void;
  /** 小爱心飘完了，把它从页面上收掉。 */
  dropSpark: (id: number) => void;
};

const HeartbeatContext = createContext<HeartbeatContextValue | null>(null);

/**
 * 首页心动区的状态。children 仍然由服务端渲染，这里只把「现在的数」通过上下文发给里面的小组件。
 * 心动令牌由首页数据带过来，专用在心动接口上，和防伪令牌不是一回事。
 */
export function HeartbeatProvider({
  heartbeat,
  token,
  children,
}: {
  heartbeat: Home["heartbeat"];
  token: string;
  children: ReactNode;
}) {
  const [initial] = useState(() => initialSnapshot({ heartbeat }));
  const [snapshot, setSnapshot] = useState(initial);
  const [pulse, setPulse] = useState({ count: 0, beatMs: 420, bumpMs: 360 });
  const [holding, setHolding] = useState(false);
  const [feedback, setFeedback] = useState<HeartFeedback | null>(null);
  const [sparks, setSparks] = useState<HeartSpark[]>([]);
  const [celebrating, setCelebrating] = useState(false);
  const reduceMotion = useReducedMotion();
  const hydrated = useHydrated();
  const touch = useTouchScreen();

  const [engine] = useState(
    () =>
      new HeartbeatEngine(
        {
          snapshot: setSnapshot,
          pulse: (beatMs, bumpMs) =>
            setPulse((current) => ({
              count: current.count + 1,
              beatMs,
              bumpMs,
            })),
          holding: setHolding,
          feedback: setFeedback,
          spark: (spark) =>
            setSparks((current) => [...current.slice(-15), spark]),
          sparkEnd: (id) =>
            setSparks((current) => current.filter((spark) => spark.id !== id)),
          celebration: setCelebrating,
          failed: (message) =>
            toast.error("这一下没记上", { description: message }),
        },
        initial,
        token,
        {
          post: (body) => apiSendForm<HeartbeatReceipt>(ENDPOINT, body),
          beacon: (body) =>
            typeof navigator.sendBeacon === "function" &&
            navigator.sendBeacon(
              ENDPOINT,
              new Blob([body.toString()], {
                type: "application/x-www-form-urlencoded",
              }),
            ),
        },
      ),
  );

  useEffect(() => {
    // 小爱心是纯装饰，系统要求减少动态效果时不画。
    engine.setMotion(!reduceMotion);
  }, [engine, reduceMotion]);

  useEffect(() => {
    const hide = () => void engine.flush(true);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hide();
    };
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", onVisibility);
      // 站内跳转离开首页时也把攒着的点击补上，别白点。
      engine.dispose();
    };
  }, [engine]);

  const stats = view(snapshot);
  const role = snapshot.role;

  // 这些回调只调引擎的方法。引擎实例从头到尾是同一个，所以它们也不会变。
  // 粒子只在水合之后才画：服务端渲染和客户端的第一次渲染都不画，两边一致。
  const value: HeartbeatContextValue = {
    stats,
    hydrated,
    touch,
    pulse,
    holding,
    feedback,
    sparks,
    celebrating,
    banner:
      role === "guest"
        ? {
            heading: `${stats.dailyLimit} 份祝福 · 愿你们长长久久`,
            subheading: "BEST WISHES FOR YOU",
          }
        : {
            heading: `${stats.dailyLimit} 次心动 · 爱你长长久久`,
            subheading: "LOVE WITHOUT END",
          },
    label: heartLabel(role, stats),
    press: () => engine.press(),
    release: () => engine.release(),
    cancelPress: () => engine.cancelPress(),
    click: () => engine.click(),
    dropSpark: (id: number) => engine.dropSpark(id),
  };

  return (
    <HeartbeatContext value={value}>
      {children}
      {celebrating && (
        <HeartbeatCelebration
          heading={value.banner.heading}
          subheading={value.banner.subheading}
          motion={hydrated && !reduceMotion}
        />
      )}
    </HeartbeatContext>
  );
}

const COLORS = ["#ef91a8", "#f5bf75", "#d7b3ff", "#ffffff", "#f7dbe3"];
const ORIGINS: readonly (readonly [number, number])[] = [
  [23, 33],
  [50, 24],
  [77, 35],
  [35, 67],
  [68, 66],
];
const PER_BURST = 15;

type Particle = {
  left: string;
  top: string;
  x: string;
  y: string;
  rotate: string;
  delay: string;
  size: string;
  color: string;
  glyph: string;
};

/** 五处同时炸开的彩色小星星和小爱心。位置、方向、大小都是随机的，每次不太一样。 */
function particles(): Particle[] {
  const list: Particle[] = [];
  ORIGINS.forEach((origin, burst) => {
    for (let index = 0; index < PER_BURST; index++) {
      const angle = (Math.PI * 2 * index) / PER_BURST + Math.random() * 0.2;
      const distance = 70 + Math.random() * 105;
      list.push({
        left: `${origin[0]}%`,
        top: `${origin[1]}%`,
        x: `${(Math.cos(angle) * distance).toFixed(1)}px`,
        y: `${(Math.sin(angle) * distance).toFixed(1)}px`,
        rotate: `${(Math.random() * 360 - 180).toFixed(0)}deg`,
        delay: `${(burst * 0.13 + Math.random() * 0.12).toFixed(2)}s`,
        size: `${(8 + Math.random() * 9).toFixed(0)}px`,
        color: COLORS[(index + burst) % COLORS.length],
        glyph: index % 4 === 0 ? "♥" : "✦",
      });
    }
  });
  return list;
}

/** 点满当天上限时的彩蛋：纯 CSS 的粒子，不依赖烟花库。只在点击之后才会出现，所以这里直接挂到 body 上。 */
function HeartbeatCelebration({
  heading,
  subheading,
  motion,
}: {
  heading: string;
  subheading: string;
  motion: boolean;
}) {
  const [list] = useState(particles);

  return (
    <div className="heart-celebration" aria-hidden="true">
      {motion &&
        list.map((particle, index) => (
          <span
            key={index}
            className="celebration-particle"
            style={
              {
                left: particle.left,
                top: particle.top,
                "--particle-x": particle.x,
                "--particle-y": particle.y,
                "--particle-rotate": particle.rotate,
                "--particle-delay": particle.delay,
                "--particle-size": particle.size,
                "--particle-color": particle.color,
              } as CSSProperties
            }
          >
            {particle.glyph}
          </span>
        ))}
      <p className={`celebration-banner${motion ? "" : "is-still"}`}>
        {heading}
        <small>{subheading}</small>
      </p>
    </div>
  );
}

/**
 * 首页中间那颗心，下面跟着 children（访客的「祝福」计数）。
 *
 * 在 HeartbeatProvider 里面：脚本接上之后是个按钮，没接上之前只是装饰，不摆一个按不动的按钮。
 * 不在里面（没拿到令牌，或者单独渲染的测试）：一直是装饰。
 */
export function HeartbeatButton({ children }: { children?: ReactNode }) {
  const heartbeat = useContext(HeartbeatContext);

  // 这一列的宽度写死：提示的文字有长有短，不能让两侧的卡片跟着挤来挤去。
  return (
    <div className="flex w-full flex-col items-center gap-2 md:w-48">
      <span
        className={`heart-disc relative grid size-20 place-items-center rounded-full bg-card text-pink shadow-card-md ring-1 ring-border transition-transform sm:size-24${
          heartbeat?.holding ? "scale-95" : ""
        }`}
      >
        {heartbeat?.hydrated ? (
          <button
            type="button"
            className="heart-button"
            aria-label={heartbeat.label}
            aria-disabled={heartbeat.stats.capped || undefined}
            title={heartbeat.label}
            onClick={heartbeat.click}
            onPointerDown={(event) => {
              // 只认主指针：第二根手指按上来不算一次新的按压。
              if (
                event.button !== 0 ||
                !event.isPrimary ||
                heartbeat.stats.capped
              ) {
                return;
              }
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                // 个别浏览器不支持指针捕获，点按照样可用。
              }
              heartbeat.press();
            }}
            onPointerUp={heartbeat.release}
            onPointerCancel={heartbeat.cancelPress}
            // 手机上长按会弹出系统菜单，打断连发。
            onContextMenu={(event) => event.preventDefault()}
          >
            <span className="heart-breath" aria-hidden="true">
              <span
                key={heartbeat.pulse.count}
                className="heart-beat"
                style={
                  {
                    "--beat-duration": `${heartbeat.pulse.beatMs}ms`,
                  } as CSSProperties
                }
              >
                <Heart className="size-9 fill-current sm:size-10" />
              </span>
            </span>
          </button>
        ) : (
          <span
            aria-hidden="true"
            className="grid size-full place-items-center"
          >
            <Heart className="size-9 fill-current sm:size-10" />
          </span>
        )}

        {heartbeat?.sparks.map((spark) => (
          <span
            key={spark.id}
            aria-hidden="true"
            className="heart-spark"
            style={
              {
                "--drift": `${spark.drift}px`,
                "--tilt": `${spark.tilt}deg`,
                "--size": spark.size,
              } as CSSProperties
            }
            onAnimationEnd={() => heartbeat.dropSpark(spark.id)}
          >
            <Heart className="size-4 fill-current" />
          </span>
        ))}
      </span>

      <span
        aria-hidden="true"
        className="text-xs font-semibold tracking-[0.3em] text-muted-foreground"
      >
        LOVE
      </span>

      {/* 这一块的高度是留好的（两行）：提示出来和收起时，下面的内容都不会上下跳。
          只有连击和上限的反馈放进读屏的播报区；给触屏看的固定提示在它外面，免得一打开页面就被念出来。 */}
      <p
        className={`heart-feedback min-h-10 max-w-full text-center text-xs leading-5${
          heartbeat?.feedback ? "is-on" : ""
        }${heartbeat?.feedback?.tone === "limit" ? "is-limit" : ""}`}
      >
        <span role="status" aria-live="polite">
          {heartbeat?.feedback?.text}
        </span>
        {!heartbeat?.feedback && heartbeat?.hydrated && heartbeat.touch
          ? "轻点一次 · 长按连续传递"
          : ""}
      </p>

      {children}
    </div>
  );
}

export type HeartKind =
  "counter" | "boy" | "girl" | "guest" | "today" | "streak" | "best" | "total";

/** 超过这个数就显示成「99999+」，免得把小胶囊撑破。 */
const COUNT_CEILING = 99_999;

export function formatHeartNumber(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  return safe > COUNT_CEILING ? `${COUNT_CEILING}+` : String(safe);
}

function pick(stats: HeartbeatView, kind: HeartKind): number {
  switch (kind) {
    case "counter":
      return stats.counter;
    case "boy":
      return stats.totals.boy;
    case "girl":
      return stats.totals.girl;
    case "guest":
      return stats.totals.guest;
    case "today":
      return stats.today;
    case "streak":
      return stats.streak;
    case "best":
      return stats.best;
    case "total":
      return stats.total;
  }
}

/**
 * 心动区里的一个数字。在 HeartbeatProvider 里面时跟着点击实时变化，外面（比如单独渲染的测试）显示 fallback。
 * bump：自己每点一下都放大的那两个数（自己的累计、今天）。
 */
export function HeartNumber({
  kind,
  fallback,
  bump = false,
  className,
}: {
  kind: HeartKind;
  fallback: number;
  bump?: boolean;
  className?: string;
}) {
  const heartbeat = useContext(HeartbeatContext);
  const value = heartbeat ? pick(heartbeat.stats, kind) : fallback;
  // 自己每点一下都放大的数：按最近那一下的节奏来。
  const beat =
    bump && heartbeat && heartbeat.pulse.count > 0 ? heartbeat.pulse : null;

  return (
    <strong
      // key 一变这个元素就重新挂载，放大动画从头播一遍。
      key={beat ? beat.count : undefined}
      data-bump={beat ? "" : undefined}
      data-milestone={
        heartbeat?.celebrating && kind === "today" ? "" : undefined
      }
      className={`heart-number font-serif text-base leading-none text-foreground tabular-nums${
        className ? ` ${className}` : ""
      }`}
      style={
        beat
          ? ({
              "--bump-duration": `${beat.bumpMs}ms`,
            } as CSSProperties)
          : undefined
      }
    >
      {formatHeartNumber(value)}
    </strong>
  );
}
