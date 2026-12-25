import { describe, expect, it } from "vitest";
import { home } from "@/test/fixtures";
import type { Home } from "@/lib/api-types";
import {
  afterReceipt,
  assumeAccepted,
  beatDuration,
  holdRepeatDelay,
  initialSnapshot,
  view,
  withoutPending,
} from "./heartbeat-math";

type Heartbeat = Home["heartbeat"];

function start(overrides: Partial<Heartbeat> = {}) {
  const heartbeat: Heartbeat = { ...home().heartbeat, ...overrides };
  return initialSnapshot({ heartbeat });
}

const guest = {
  total: 0,
  today: 0,
  streak: 0,
  best: 0,
};

describe("刚打开页面时的数", () => {
  it("全部来自接口，没有待确认的", () => {
    const stats = view(start());

    // 接口给的 display 对访客来说是所有祝福的人，今天 5、累计 224。
    expect(stats).toMatchObject({
      dailyLimit: 99,
      counter: 6,
      totals: { boy: 120, girl: 98, guest: 6 },
      selfToday: 0,
      today: 5,
      streak: 12,
      best: 30,
      total: 224,
      capped: false,
    });
  });

  it("每天的上限以接口为准，页面上不写死数字", () => {
    expect(view(start({ dailyLimit: 42 })).dailyLimit).toBe(42);
  });

  it("接口没给上限时按 99 算，不至于一次都点不了", () => {
    expect(view(start({ dailyLimit: 0 })).dailyLimit).toBe(99);
  });

  it("今天已经点到上限了", () => {
    const stats = view(start({ dailyLimit: 3, self: { ...guest, today: 3 } }));

    expect(stats.selfToday).toBe(3);
    expect(stats.capped).toBe(true);
  });

  it("接口里缺字段、或者给了不是数字的值时按 0 算，页面上不出现 NaN", () => {
    const broken = {
      role: "guest",
      dailyLimit: 5,
      totals: null,
      self: null,
      display: undefined,
    } as unknown as Heartbeat;

    expect(view(start(broken))).toMatchObject({
      counter: 0,
      today: 0,
      total: 0,
      capped: false,
    });
  });

  it("不认识的身份当成访客", () => {
    expect(start({ role: "robot" }).role).toBe("guest");
  });
});

describe("本地先加上", () => {
  it("点一下：自己的那一栏、今天、累计各加一，别人的不动", () => {
    const before = view(start());
    const after = view({ ...start(), pending: 1 });

    expect(after.totals).toEqual({ boy: 120, girl: 98, guest: 7 });
    expect(after.counter).toBe(7);
    expect(after.today).toBe(before.today + 1);
    expect(after.total).toBe(before.total + 1);
    expect(after.selfToday).toBe(1);
    expect(after.streak).toBe(before.streak);
    expect(after.capped).toBe(false);
  });

  it("访客没有自己的连续记录，「单日最高」跟着今天的人数走；成员的不会", () => {
    const low = { display: { ...guest, today: 5, best: 5 } };

    expect(view(start(low)).best).toBe(5);
    expect(view({ ...start(low), pending: 10 }).best).toBe(15);
    expect(view({ ...start({ ...low, role: "boy" }), pending: 10 }).best).toBe(
      5,
    );
  });

  it("成员今天的第一下先把「连续天数」显示成 1；访客的不变", () => {
    const member = start({
      role: "girl",
      self: { ...guest, today: 4 },
      display: { ...guest, streak: 0 },
    });

    expect(view(member).streak).toBe(0);
    expect(view({ ...member, pending: 1 }).streak).toBe(1);
    expect(
      view({ ...start({ display: { ...guest, streak: 0 } }), pending: 3 })
        .streak,
    ).toBe(0);
  });

  it("本地点到上限就算到上限了，不用等回执", () => {
    const snapshot = start({ dailyLimit: 3, self: { ...guest, today: 2 } });

    expect(view({ ...snapshot, pending: 1 }).capped).toBe(true);
    expect(view({ ...snapshot, pending: 1 }).selfToday).toBe(3);
  });
});

describe("回执来了以服务端为准", () => {
  const base = {
    ok: true,
    dailyLimit: 99,
    totals: { boy: 120, girl: 98, guest: 10 },
    self: { ...guest, today: 10 },
    display: { ...guest, today: 9, streak: 1, best: 10, total: 228 },
  };

  it("全部换成服务端的数，再加上还排在队列里、这次没一起发出去的", () => {
    const next = afterReceipt(start(), base, 2);

    expect(next.pending).toBe(2);
    expect(view(next)).toMatchObject({
      counter: 12,
      totals: { boy: 120, girl: 98, guest: 12 },
      selfToday: 12,
      today: 11,
      total: 230,
    });
  });

  it("队列空了就是服务端的数本身", () => {
    const next = afterReceipt({ ...start(), pending: 4 }, base, 0);

    expect(next.pending).toBe(0);
    expect(view(next).counter).toBe(10);
  });

  it("服务端把上限改小了，跟着改", () => {
    expect(
      afterReceipt(start(), { ...base, dailyLimit: 50 }, 0).dailyLimit,
    ).toBe(50);
  });

  it("回执里没给上限时沿用原来的", () => {
    expect(
      afterReceipt(start({ dailyLimit: 30 }), { ok: true }, 0).dailyLimit,
    ).toBe(30);
  });

  it("服务端说到上限了：排在队列里的那些不可能再被记上，直接不算", () => {
    const limited = afterReceipt(
      { ...start({ dailyLimit: 9 }), pending: 5 },
      {
        ...base,
        dailyLimit: 9,
        limited: true,
        self: { ...guest, today: 9 },
      },
      3,
    );

    expect(limited.pending).toBe(0);
    expect(view(limited).capped).toBe(true);
    expect(view(limited).selfToday).toBe(9);
  });

  it("回执缺字段时按 0 算，不出现 NaN", () => {
    const stats = view(afterReceipt(start(), { ok: true }, 0));

    expect(stats.counter).toBe(0);
    expect(stats.total).toBe(0);
  });
});

describe("拿不到回执", () => {
  it("发送失败：把先加上去的减回去", () => {
    const failed = withoutPending({ ...start(), pending: 5 }, 3);

    expect(failed.pending).toBe(2);
    expect(view(failed).counter).toBe(8);
  });

  it("减的比加的多也不会减成负数", () => {
    expect(withoutPending({ ...start(), pending: 1 }, 4).pending).toBe(0);
    expect(view(withoutPending({ ...start(), pending: 1 }, 4)).counter).toBe(6);
  });
});

describe("节奏", () => {
  it("长按连发越按越快，最快 70 毫秒出头", () => {
    const first = holdRepeatDelay(1);
    const later = holdRepeatDelay(10);
    const fastest = holdRepeatDelay(100);

    expect(first).toBe(230);
    expect(later).toBeLessThan(first);
    expect(fastest).toBeLessThan(later);
    expect(fastest).toBeGreaterThanOrEqual(70);
  });

  it("心跳的节拍", () => {
    expect(beatDuration(1)).toBe(420);
    expect(beatDuration(10)).toBeLessThan(420);
    expect(beatDuration(100)).toBe(170);
  });
});

describe("补发（页面切走或关掉时）", () => {
  it("拿不到回执：按都记上了算，从待确认挪进已确认，切回来时数字不会掉", () => {
    const sent = assumeAccepted({ ...start(), pending: 30 }, 30);

    expect(sent.pending).toBe(0);
    expect(view(sent)).toMatchObject({
      counter: 36,
      selfToday: 30,
      today: 35,
      total: 254,
      streak: 12,
      capped: false,
    });
  });

  it("超出当天上限的部分服务端不会记，这里也不算，并且算作到上限", () => {
    const sent = assumeAccepted(
      { ...start({ dailyLimit: 10 }), pending: 30 },
      30,
    );

    expect(sent.pending).toBe(0);
    expect(view(sent)).toMatchObject({
      counter: 16,
      selfToday: 10,
      today: 15,
      capped: true,
    });
  });

  it("成员今天的第一下先显示连续 1 天", () => {
    const member = start({
      role: "boy",
      display: { ...guest, streak: 0 },
    });

    expect(view(assumeAccepted({ ...member, pending: 2 }, 2)).streak).toBe(1);
  });
});
