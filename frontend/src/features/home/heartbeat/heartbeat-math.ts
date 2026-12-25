import type { HeartbeatStats, Home } from "@/lib/api-types";

/**
 * 首页心动的算数：本地先加上，等服务端的回执再校准。
 *
 * 全部是纯函数，不碰界面，也不碰网络——怎么加、怎么减、回执来了信谁，都在这里定。
 */
export type HeartRole = "boy" | "girl" | "guest";

export const HEART_ROLES: readonly HeartRole[] = ["boy", "girl", "guest"];

/** 服务端确认过的数。 */
export interface HeartbeatConfirmed {
  /** 三个身份各自的累计。 */
  totals: Record<HeartRole, number>;
  /** 当前身份今天点了几次。 */
  selfToday: number;
  /** 下面四项是当前身份视角下展示的统计。 */
  today: number;
  streak: number;
  best: number;
  total: number;
}

export interface HeartbeatSnapshot {
  role: HeartRole;
  dailyLimit: number;
  confirmed: HeartbeatConfirmed;
  /** 本地已经加上、服务端还没确认的次数。 */
  pending: number;
}

/** 当前身份视角下，页面上该显示的数。 */
export interface HeartbeatView {
  /** 每天最多能点几下，以接口给的为准。 */
  dailyLimit: number;
  /** 当前身份自己的累计。 */
  counter: number;
  /** 三个身份的累计；自己那一栏含还没确认的。 */
  totals: Record<HeartRole, number>;
  selfToday: number;
  today: number;
  streak: number;
  best: number;
  total: number;
  /** 今天已经到上限。 */
  capped: boolean;
}

/**
 * 心动接口的回执。这个接口不在 v1 里，没有生成的类型；
 * 字段按后端 HeartbeatEndpoints 的输出写，读的时候都当成可能缺。
 */
export interface HeartbeatReceipt {
  ok?: boolean;
  accepted?: number;
  limited?: boolean;
  dailyLimit?: number;
  role?: string;
  totals?: Record<string, number> | null;
  self?: Partial<HeartbeatStats> | null;
  display?: Partial<HeartbeatStats> | null;
}

function count(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : 0;
}

function isRole(value: string): value is HeartRole {
  return (HEART_ROLES as readonly string[]).includes(value);
}

function emptyTotals(): Record<HeartRole, number> {
  return { boy: 0, girl: 0, guest: 0 };
}

/** 页面刚打开时的数：全部来自接口，没有待确认的。 */
export function initialSnapshot(
  home: Pick<Home, "heartbeat">,
): HeartbeatSnapshot {
  const { heartbeat } = home;
  const self = heartbeat.self;
  const display = heartbeat.display;
  const totals = emptyTotals();
  for (const key of HEART_ROLES) {
    totals[key] = count(heartbeat.totals?.[key]);
  }

  return {
    role: isRole(heartbeat.role) ? heartbeat.role : "guest",
    // 上限以接口为准，页面上不写死数字。
    dailyLimit: count(heartbeat.dailyLimit) || 99,
    confirmed: {
      totals,
      selfToday: count(self?.today),
      today: count(display?.today),
      streak: count(display?.streak),
      best: count(display?.best),
      total: count(display?.total),
    },
    pending: 0,
  };
}

export function view(snapshot: HeartbeatSnapshot): HeartbeatView {
  const { role, pending, confirmed } = snapshot;

  const totals = { ...confirmed.totals };
  totals[role] += pending;

  const selfToday = confirmed.selfToday + pending;
  const today = confirmed.today + pending;

  return {
    dailyLimit: snapshot.dailyLimit,
    counter: totals[role],
    totals,
    selfToday,
    today,
    // 连续天数要等过了今天才涨；成员今天刚点第一下时先显示 1，回执来了会校准。
    streak: confirmed.streak || (role !== "guest" && pending > 0 ? 1 : 0),
    // 访客没有自己的连续记录，「单日最高」跟着今天的人数走。
    best: role === "guest" ? Math.max(confirmed.best, today) : confirmed.best,
    total: confirmed.total + pending,
    capped: selfToday >= snapshot.dailyLimit,
  };
}

/**
 * 收到回执：一切以服务端为准，再加上还排在队列里、这次没一起发出去的。
 * 服务端说到上限了（limited），排队里的那些就不可能再被记上，直接不算。
 */
export function afterReceipt(
  snapshot: HeartbeatSnapshot,
  receipt: HeartbeatReceipt,
  queued: number,
): HeartbeatSnapshot {
  const self = receipt.self;
  const display = receipt.display;
  const totals = emptyTotals();
  for (const key of HEART_ROLES) {
    totals[key] = count(receipt.totals?.[key]);
  }

  return {
    role: snapshot.role,
    dailyLimit: count(receipt.dailyLimit) || snapshot.dailyLimit,
    confirmed: {
      totals,
      selfToday: count(self?.today),
      today: count(display?.today),
      streak: count(display?.streak),
      best: count(display?.best),
      total: count(display?.total),
    },
    pending: receipt.limited ? 0 : Math.max(0, queued),
  };
}

/**
 * 有一批发出去但拿不到可用回执了（发送失败，或者页面正在关掉、用补发送出去的）：
 * 先把加上去的这些减回来。失败时数字会回退；补发时下次打开页面以服务端的数为准。
 */
export function withoutPending(
  snapshot: HeartbeatSnapshot,
  sent: number,
): HeartbeatSnapshot {
  return {
    ...snapshot,
    pending: Math.max(0, snapshot.pending - sent),
  };
}

/**
 * 页面切到后台或者关掉时用补发送出去一批：拿不到回执，先按「都记上了」算，
 * 把这一批从「待确认」挪进「已确认」。不然访客切回来时会看到数字掉回去。
 * 超出当天上限的部分服务端不会记，这里也不算；下次打开页面以服务端的数为准。
 */
export function assumeAccepted(
  snapshot: HeartbeatSnapshot,
  sent: number,
): HeartbeatSnapshot {
  const { role, pending, confirmed } = snapshot;
  const accepted = Math.min(
    sent,
    Math.max(0, snapshot.dailyLimit - confirmed.selfToday),
  );
  const today = confirmed.today + accepted;
  const totals = { ...confirmed.totals };
  totals[role] += accepted;

  return {
    ...snapshot,
    pending: Math.max(0, pending - sent),
    confirmed: {
      totals,
      selfToday: confirmed.selfToday + accepted,
      today,
      streak: confirmed.streak || (role !== "guest" && accepted > 0 ? 1 : 0),
      best: role === "guest" ? Math.max(confirmed.best, today) : confirmed.best,
      total: confirmed.total + accepted,
    },
  };
}

/** 长按连发的间隔：越按越快，从 230 毫秒压到 70 毫秒出头。 */
export function holdRepeatDelay(combo: number): number {
  const progress = Math.min(Math.max(combo - 1, 0), 24) / 24;
  return Math.round(230 - 158 * (1 - Math.pow(1 - progress, 1.65)));
}

/** 连点时心跳和数字放大的节奏跟着变快。 */
export function beatDuration(combo: number): number {
  const step = Math.min(Math.max(combo - 1, 0), 18);
  return Math.max(170, 420 - step * 14);
}
