import { ApiError } from "@/lib/api-error";
import {
  afterReceipt,
  assumeAccepted,
  beatDuration,
  holdRepeatDelay,
  view,
  withoutPending,
  type HeartbeatReceipt,
  type HeartbeatSnapshot,
  type HeartRole,
  type HeartbeatView,
} from "./heartbeat-math";

/** 每次最多上报这么多下。 */
const BATCH = 20;
/** 停下来这么久之后，把攒着的点击一次报上去。 */
const FLUSH_DELAY = 500;
/** 按住这么久算长按，开始连发。 */
const HOLD_DELAY = 430;
/** 两下之间隔了这么久就不算连击。 */
const COMBO_WINDOW = 900;
/** 连击的提示停留这么久，然后收起。 */
const COMBO_FEEDBACK_MS = 1250;
/** 到达上限的庆祝动画放这么久。 */
const CELEBRATION_MS = 3800;
/** 松手后这么久还没等到那次 click，就不再等了（有的浏览器长按之后不发 click）。 */
const CLICK_GRACE_MS = 400;
/** 页面上同时飘着的小爱心上限。 */
const MAX_SPARKS = 16;
/** 页面在后台时动画不往前走，animationend 也就不会来；到点直接把小爱心收掉。 */
const SPARK_LIFETIME_MS = 2000;
/** 令牌是 12 小时有效；这个状态码说明它过期了，再点也不会被记上。 */
const TOKEN_EXPIRED_STATUS = 403;

const TOKEN_EXPIRED_MESSAGE = "页面停留太久啦，刷新一下再点。";

/** 爱心下面那行提示。combo 是点出来的反馈；limit 是今天到上限了。 */
export type HeartFeedback = {
  tone: "combo" | "limit";
  text: string;
};

/** 每点一次飘上去的一颗小爱心。位置和角度由这里随机给。 */
export type HeartSpark = {
  id: number;
  drift: number;
  tilt: number;
  size: number;
};

type Wording = {
  hold: string;
  combo: string;
  limit: string;
  /** 到达上限时按钮上的说明。 */
  done: (limit: number) => string;
  /** 点了第一下时的反馈。 */
  single: (today: number) => string;
};

const MEMBER_WORDING: Wording = {
  hold: "长按想你",
  combo: "想你连击",
  limit: "今日想你已达上限",
  done: (limit) => `今天的 ${limit} 次心动已经全部送达`,
  single: (today) => `第 ${today} 次想你已送达`,
};

export const HEART_WORDING: Record<HeartRole, Wording> = {
  guest: {
    hold: "长按祝福",
    combo: "祝福连击",
    limit: "今日祝福已达上限",
    done: (limit) => `今天的 ${limit} 份祝福已经全部送达`,
    single: (today) => `第 ${today} 份祝福已送达`,
  },
  boy: MEMBER_WORDING,
  girl: MEMBER_WORDING,
};

/** 按钮上给读屏和悬停用的说明。 */
export function heartLabel(role: HeartRole, stats: HeartbeatView): string {
  if (stats.capped) {
    return `${HEART_WORDING[role].done(stats.dailyLimit)}，明天再继续`;
  }
  return role === "guest" ? "送上一句祝福" : "送出一颗心，让对方知道你在想他";
}

/** 引擎把变化报给界面的几件事。全部是同步通知，界面照着更新自己的状态。 */
export interface HeartbeatHooks {
  snapshot(snapshot: HeartbeatSnapshot): void;
  /** 点了一下：带着这一下的节奏，爱心和数字照此重新播一遍动画。 */
  pulse(beatMs: number, bumpMs: number): void;
  holding(active: boolean): void;
  feedback(feedback: HeartFeedback | null): void;
  /** 一颗小爱心飘出来了。 */
  spark(spark: HeartSpark): void;
  /** 这颗小爱心该收掉了（飘完了，或者等太久没飘完）。同一个 id 只会通知一次。 */
  sparkEnd(id: number): void;
  celebration(active: boolean): void;
  /** 有一批没记上，只提醒一次。 */
  failed(message: string): void;
}

/** 怎么把点击送到后端。页面在用 fetch；关页面的时候用 sendBeacon 补发。 */
export interface HeartbeatTransport {
  post(body: URLSearchParams): Promise<HeartbeatReceipt>;
  /** 返回 false 表示补发没排上（比如浏览器不支持），引擎会改走 post。 */
  beacon(body: URLSearchParams): boolean;
}

type Timer = ReturnType<typeof setTimeout> | undefined;

/**
 * 首页那颗心的全部行为：点一下记一下，按住连发，攒着批量上报，失败回滚。
 *
 * 不依赖 React。数字以 state 为准，界面上显示的数都由它算出来（见 view）。
 */
export class HeartbeatEngine {
  private state: HeartbeatSnapshot;
  /** 每一下点击的时刻（performance.now），还没报上去的。 */
  private queue: number[] = [];
  private flushTimer: Timer;
  private holdTimer: Timer;
  private repeatTimer: Timer;
  private feedbackTimer: Timer;
  private celebrationTimer: Timer;
  private clickTimer: Timer;
  private sending = false;
  /** 发着补发时还没回来的请求数。这些请求的回执不含补发的那一批，回来也不采用。 */
  private staleReceipts = 0;
  private combo = 0;
  private comboAt = 0;
  private holdActive = false;
  /** 长按之后紧跟的那次 click 已经算在连发里了，要吞掉。 */
  private suppressClick = false;
  private warned = false;
  private expired = false;
  private sparkId = 0;
  /** 还飘在页面上的小爱心。 */
  private liveSparks = new Set<number>();
  /** 系统开了「减少动态效果」时为 false：不飘小爱心。 */
  private motion: boolean;

  constructor(
    private readonly hooks: HeartbeatHooks,
    snapshot: HeartbeatSnapshot,
    private readonly token: string,
    private readonly transport: HeartbeatTransport,
    motion = true,
  ) {
    this.state = snapshot;
    this.motion = motion;
  }

  /** 访客在系统里开了或关了「减少动态效果」。 */
  setMotion(enabled: boolean): void {
    this.motion = enabled;
  }

  /** 当前该显示的数。 */
  get stats(): HeartbeatView {
    return view(this.state);
  }

  /** 鼠标点了一下，或者按了回车 / 空格。 */
  click(): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    this.tap();
  }

  /** 按下：开始计时，按住不放就进入连发。 */
  press(): void {
    this.stopHold(false);
    this.holdTimer = setTimeout(() => {
      this.holdTimer = undefined;
      this.holdActive = true;
      this.suppressClick = true;
      this.hooks.holding(true);
      this.tap();
      this.repeat();
    }, HOLD_DELAY);
  }

  /** 松手。长按过的话，紧跟着的那次 click 已经算在连发里了，要吞掉。 */
  release(): void {
    const wasHolding = this.holdActive;
    this.stopHold(false);
    if (!wasHolding) return;

    this.suppressClick = true;
    // 有的浏览器长按之后不会再发 click；等一小会儿没等到就作罢，免得吞掉下一次真正的点击。
    this.clickTimer = setTimeout(() => {
      this.clickTimer = undefined;
      this.suppressClick = false;
    }, CLICK_GRACE_MS);
  }

  /** 按压被打断（来了电话、浏览器自己取消了）：这次不算。 */
  cancelPress(): void {
    this.stopHold(false);
  }

  /** 动画播完了：把这颗小爱心收掉。 */
  dropSpark(id: number): void {
    if (this.liveSparks.delete(id)) this.hooks.sparkEnd(id);
  }

  /** 页面要关了，或者正在离开首页：把攒着的点击补发出去。 */
  flush(leaving: boolean): Promise<void> {
    if (this.queue.length === 0 || (this.sending && !leaving)) {
      return Promise.resolve();
    }

    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }

    const taps = leaving ? this.queue.splice(0) : this.queue.splice(0, BATCH);
    const body = new URLSearchParams();
    body.set("_", this.token);
    const now = performance.now();
    // 报的是「多少毫秒之前点的」，不是客户端的时间戳：访客的系统时间不准，也不会把奇怪的时间写进库里。
    for (const at of taps) {
      body.append("taps[]", String(Math.max(0, Math.round(now - at))));
    }

    if (leaving && this.transport.beacon(body)) {
      // 补发拿不到回执：先按都记上了算，免得访客切回来时看到数字掉回去；下次打开页面以服务端的数为准。
      // 此前已经发出去、还没回来的那一批，它的回执不包括这一批，回来也不采用。
      if (this.sending) this.staleReceipts += 1;
      this.commit(assumeAccepted(this.state, taps.length));
      return Promise.resolve();
    }

    this.sending = true;
    return this.transport
      .post(body)
      .then((receipt) => {
        if (this.staleReceipts > 0) {
          this.staleReceipts -= 1;
          return;
        }
        // 服务端说到上限了：还排在队列里的那些不可能再被记上。
        if (receipt.limited) this.queue.length = 0;
        this.commit(afterReceipt(this.state, receipt, this.queue.length));
        if (receipt.limited) this.showLimit();
      })
      .catch((error: unknown) => {
        this.commit(withoutPending(this.state, taps.length));
        if (
          error instanceof ApiError &&
          error.status === TOKEN_EXPIRED_STATUS
        ) {
          this.expired = true;
        }
        if (this.warned) return;
        this.warned = true;
        this.hooks.failed(
          error instanceof ApiError
            ? error.message
            : "这一下没记上，等会儿再点点看。",
        );
      })
      .finally(() => {
        this.sending = false;
        if (this.queue.length > 0) this.schedule();
      });
  }

  /**
   * 离开首页（站内跳转走开，或者组件被卸载）：停掉所有计时，把攒着的点击补发出去。
   * 开发模式下 React 会先把组件挂上再卸载再挂一次，所以这里不留下任何「已经结束」的标记，同一个引擎还能接着用。
   */
  dispose(): void {
    for (const timer of [
      this.flushTimer,
      this.holdTimer,
      this.repeatTimer,
      this.feedbackTimer,
      this.celebrationTimer,
      this.clickTimer,
    ]) {
      if (timer) clearTimeout(timer);
    }
    this.flushTimer = undefined;
    this.holdTimer = undefined;
    this.repeatTimer = undefined;
    this.feedbackTimer = undefined;
    this.celebrationTimer = undefined;
    this.clickTimer = undefined;
    this.holdActive = false;
    this.suppressClick = false;
    void this.flush(true);
  }

  private commit(next: HeartbeatSnapshot): void {
    this.state = next;
    this.hooks.snapshot(next);
  }

  /** 记一下：先在本地加上，等回执再校准，连点的时候数字不会一顿一顿的。 */
  private tap(): void {
    const before = this.stats;
    const wording = HEART_WORDING[this.state.role];

    // 令牌过期了，再点也记不上：直接说清楚，不让数字白涨一遍再退回去。
    if (this.expired) {
      this.showFeedback({ tone: "limit", text: TOKEN_EXPIRED_MESSAGE });
      return;
    }

    // 用 aria-disabled 做「逻辑禁用」：不再计数，但仍然能点，点了看得到上限的提示。
    if (before.capped) {
      this.showLimit();
      return;
    }

    const now = performance.now();
    this.combo = now - this.comboAt < COMBO_WINDOW ? this.combo + 1 : 1;
    this.comboAt = now;
    this.queue.push(now);
    this.commit({ ...this.state, pending: this.state.pending + 1 });

    const after = this.stats;
    this.hooks.pulse(beatDuration(this.combo), bumpDuration(this.combo));
    this.showCombo(after.today, wording);
    if (this.motion && this.liveSparks.size < MAX_SPARKS) {
      const id = ++this.sparkId;
      this.liveSparks.add(id);
      this.hooks.spark({
        id,
        drift: Math.random() * 72 - 36,
        tilt: Math.random() * 50 - 25,
        size: 0.65 + Math.random() * 0.5,
      });
      // 兜底：动画结束的事件万一不来（页面切到了后台），到点也把它收掉。
      setTimeout(() => this.dropSpark(id), SPARK_LIFETIME_MS);
    }

    // 正好点到上限：先庆祝，等回执来了再确认。
    if (after.selfToday === after.dailyLimit) this.celebrate(wording, after);
    // 到上限了就停掉连发，免得继续按出不该记的数。
    if (after.capped) this.stopHold(false);
    this.schedule();
  }

  private repeat(): void {
    if (!this.holdActive || this.stats.capped) return;
    this.repeatTimer = setTimeout(() => {
      this.repeatTimer = undefined;
      if (!this.holdActive) return;
      this.tap();
      this.repeat();
    }, holdRepeatDelay(this.combo));
  }

  private stopHold(keepClickSuppressed: boolean): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    if (this.repeatTimer) clearTimeout(this.repeatTimer);
    this.holdTimer = undefined;
    this.repeatTimer = undefined;
    if (this.holdActive) {
      this.holdActive = false;
      this.hooks.holding(false);
    }
    if (!keepClickSuppressed) {
      this.suppressClick = false;
      if (this.clickTimer) clearTimeout(this.clickTimer);
      this.clickTimer = undefined;
    }
  }

  private schedule(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      void this.flush(false);
    }, FLUSH_DELAY);
  }

  private showFeedback(feedback: HeartFeedback | null): void {
    this.hooks.feedback(feedback);
  }

  private showCombo(today: number, wording: Wording): void {
    const text = this.holdActive
      ? `${wording.hold} · ×${this.combo}`
      : this.combo >= 2
        ? `${wording.combo} · ×${this.combo}`
        : wording.single(today);

    this.showFeedback({ tone: "combo", text });
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => {
      this.feedbackTimer = undefined;
      this.showFeedback(this.stats.capped ? this.limitFeedback() : null);
    }, COMBO_FEEDBACK_MS);
  }

  private limitFeedback(): HeartFeedback {
    return {
      tone: "limit",
      text: HEART_WORDING[this.state.role].limit,
    };
  }

  private showLimit(): void {
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.feedbackTimer = undefined;
    this.showFeedback(this.limitFeedback());
  }

  private celebrate(wording: Wording, after: HeartbeatView): void {
    this.hooks.celebration(true);
    // 庆祝的画面不给读屏看；这句「都送到了」留在提示行里，从一开始就念得出来。
    this.showFeedback({
      tone: "limit",
      text: wording.done(after.dailyLimit),
    });
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.feedbackTimer = undefined;
    this.celebrationTimer = setTimeout(() => {
      this.celebrationTimer = undefined;
      this.hooks.celebration(false);
      this.showLimit();
    }, CELEBRATION_MS);
  }
}

/** 连点时数字放大的节奏跟着变快。 */
function bumpDuration(combo: number): number {
  const step = Math.min(Math.max(combo - 1, 0), 18);
  return Math.max(150, 360 - step * 11);
}
