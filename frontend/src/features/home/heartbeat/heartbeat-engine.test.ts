import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-error";
import { home } from "@/test/fixtures";
import { HeartbeatEngine, type HeartbeatHooks } from "./heartbeat-engine";
import {
  initialSnapshot,
  view,
  type HeartRole,
  type HeartbeatReceipt,
  type HeartbeatSnapshot,
} from "./heartbeat-math";

const zero = { total: 0, today: 0, streak: 0, best: 0 };
const guestOnly = { boy: 0, girl: 0, guest: 1 };

/** 和后端回包形状一致的一份回执。 */
function receipt(overrides: Partial<HeartbeatReceipt> = {}): HeartbeatReceipt {
  return {
    ok: true,
    accepted: 1,
    limited: false,
    dailyLimit: 99,
    role: "guest",
    totals: { boy: 120, girl: 98, guest: 7 },
    self: { ...zero, today: 1 },
    display: { ...zero, today: 6, streak: 1, best: 6, total: 225 },
    ...overrides,
  };
}

function setup(
  {
    role = "guest",
    today = 0,
    dailyLimit = 99,
  }: { role?: HeartRole; today?: number; dailyLimit?: number } = {},
  motion = false,
) {
  const hooks = {
    snapshot: vi.fn<(next: HeartbeatSnapshot) => void>(),
    pulse: vi.fn(),
    holding: vi.fn(),
    feedback: vi.fn(),
    spark: vi.fn(),
    sparkEnd: vi.fn(),
    celebration: vi.fn(),
    failed: vi.fn(),
  } satisfies HeartbeatHooks;
  const posts: URLSearchParams[] = [];
  const beacons: URLSearchParams[] = [];
  /** 每次上报由测试自己答复。没排答复的请求会一直挂着，相当于网络很慢。 */
  const answers: ((body: URLSearchParams) => Promise<HeartbeatReceipt>)[] = [];
  const transport = {
    post: vi.fn((body: URLSearchParams) => {
      posts.push(body);
      return answers.shift()?.(body) ?? new Promise<HeartbeatReceipt>(() => {});
    }),
    beacon: vi.fn((body: URLSearchParams) => {
      beacons.push(body);
      return true;
    }),
  };
  const start = initialSnapshot({
    heartbeat: {
      ...home().heartbeat,
      role,
      dailyLimit,
      self: { ...zero, today },
      display: { ...zero, today, streak: 0 },
    },
  });
  const engine = new HeartbeatEngine(
    hooks,
    start,
    "token-1",
    transport,
    motion,
  );

  /** 引擎最近一次报给界面的状态；还没报过就是打开页面时的那一份。 */
  const last = (): HeartbeatSnapshot =>
    hooks.snapshot.mock.lastCall?.[0] ?? start;
  /** 引擎最近一次报给界面的、页面上该显示的数。 */
  const stats = () => view(last());
  /** 引擎一共报了多少次状态，用来断言「这次点击没有改动任何数」。 */
  const commits = () => hooks.snapshot.mock.calls.length;

  return {
    engine,
    hooks,
    posts,
    beacons,
    transport,
    answers,
    last,
    stats,
    commits,
  };
}

const taps = (body: URLSearchParams) => body.getAll("taps[]").map(Number);
const failWith = (error: Error) => async () => {
  throw error;
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("点一下", () => {
  it("本地先加一；停手 500 毫秒后带着令牌和「多少毫秒之前点的」报上去", async () => {
    const { engine, posts, stats } = setup();

    engine.click();

    expect(stats().counter).toBe(7);
    expect(stats().today).toBe(1);
    expect(posts).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(499);
    expect(posts).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(posts).toHaveLength(1);
    expect(posts[0].get("_")).toBe("token-1");
    expect(taps(posts[0])).toHaveLength(1);
    // 报的是间隔，不是客户端的时间戳：是一个不大的非负整数。
    const [age] = taps(posts[0]);
    expect(Number.isInteger(age)).toBe(true);
    expect(age).toBeGreaterThanOrEqual(0);
    expect(age).toBeLessThan(5000);
  });

  it("连点：攒着一起报，停手后只发一次", async () => {
    const { engine, posts, hooks } = setup();

    for (let index = 0; index < 6; index++) engine.click();
    await vi.advanceTimersByTimeAsync(500);

    expect(posts).toHaveLength(1);
    expect(taps(posts[0])).toHaveLength(6);
    expect(hooks.pulse).toHaveBeenCalledTimes(6);
  });

  it("一次最多报 20 下，多的下一轮再报", async () => {
    const { engine, posts, answers } = setup();
    answers.push(async () => receipt());

    for (let index = 0; index < 25; index++) engine.click();
    await vi.advanceTimersByTimeAsync(500);

    expect(posts).toHaveLength(1);
    expect(taps(posts[0])).toHaveLength(20);

    await vi.advanceTimersByTimeAsync(500);
    expect(posts).toHaveLength(2);
    expect(taps(posts[1])).toHaveLength(5);
  });

  it("第一下就有反馈：说的是今天第几份", () => {
    const { engine, hooks } = setup();

    engine.click();

    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "combo",
      text: "第 1 份祝福已送达",
    });
  });

  it("900 毫秒内连点算连击，隔开了就重新数", async () => {
    const { engine, hooks } = setup();

    engine.click();
    engine.click();
    engine.click();
    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "combo",
      text: "祝福连击 · ×3",
    });

    await vi.advanceTimersByTimeAsync(901);
    engine.click();
    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "combo",
      text: "第 4 份祝福已送达",
    });
  });

  it("成员的措辞不一样", () => {
    const { engine, hooks } = setup({ role: "boy" });

    engine.click();
    engine.click();

    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "combo",
      text: "想你连击 · ×2",
    });
  });
});

describe("回执", () => {
  it("以服务端为准：本地点了三下，服务端说只记上了一下，数字跟着校准", async () => {
    const { engine, answers, stats, last } = setup();
    answers.push(async () =>
      receipt({ self: { ...zero, today: 1 }, totals: guestOnly }),
    );

    for (let index = 0; index < 3; index++) engine.click();
    await vi.advanceTimersByTimeAsync(500);

    expect(last().pending).toBe(0);
    expect(stats().counter).toBe(1);
    expect(stats().today).toBe(6);
  });

  it("上报途中又点的几下，等回执来了一起算上，之后接着报", async () => {
    const { engine, answers, posts, stats } = setup();
    let answer: (value: HeartbeatReceipt) => void = () => {};
    answers.push(
      () =>
        new Promise<HeartbeatReceipt>((resolve) => {
          answer = resolve;
        }),
    );

    engine.click();
    await vi.advanceTimersByTimeAsync(500);
    // 请求还挂着，这时又点了两下。
    engine.click();
    engine.click();
    expect(stats().counter).toBe(9);

    answer(receipt({ self: { ...zero, today: 1 }, totals: guestOnly }));
    await vi.advanceTimersByTimeAsync(0);

    expect(stats().counter).toBe(3);

    // 剩下的两下不会卡死：上一批结束后接着报。
    await vi.advanceTimersByTimeAsync(500);
    expect(posts).toHaveLength(2);
    expect(taps(posts[1])).toHaveLength(2);
  });
});

describe("没记上", () => {
  it("发送失败：把先加上去的减回来，只提醒一次", async () => {
    const { engine, answers, hooks, stats } = setup();
    answers.push(
      failWith(new ApiError(0, "网络好像不太顺畅，请检查连接后再试。")),
    );

    for (let index = 0; index < 4; index++) engine.click();
    await vi.advanceTimersByTimeAsync(500);

    expect(stats().counter).toBe(6);
    expect(stats().today).toBe(0);
    expect(hooks.failed).toHaveBeenCalledTimes(1);
    expect(hooks.failed).toHaveBeenCalledWith(
      "网络好像不太顺畅，请检查连接后再试。",
    );

    // 再失败一次不再重复打扰。
    answers.push(failWith(new ApiError(500, "这一下没记上，等会儿再点点看。")));
    engine.click();
    await vi.advanceTimersByTimeAsync(500);
    expect(stats().counter).toBe(6);
    expect(hooks.failed).toHaveBeenCalledTimes(1);
  });

  it("不是接口给的错误（比如回包读不出来）也给一句人话", async () => {
    const { engine, answers, hooks } = setup();
    answers.push(failWith(new TypeError("not json")));

    engine.click();
    await vi.advanceTimersByTimeAsync(500);

    expect(hooks.failed).toHaveBeenCalledWith("这一下没记上，等会儿再点点看。");
  });

  it("令牌过期（403）：之后点了不再计数，直接提示刷新", async () => {
    const { engine, answers, hooks, commits } = setup();
    answers.push(failWith(new ApiError(403, "页面停留太久啦，刷新一下再点。")));

    engine.click();
    await vi.advanceTimersByTimeAsync(500);

    const settled = commits();
    engine.click();
    engine.click();

    expect(commits()).toBe(settled);
    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "limit",
      text: "页面停留太久啦，刷新一下再点。",
    });
    // 过期的令牌不会再被拿去上报。
    await vi.advanceTimersByTimeAsync(1000);
    expect(hooks.failed).toHaveBeenCalledTimes(1);
  });
});

describe("到上限", () => {
  it("本地点满就庆祝并停下，再点只提示", async () => {
    const { engine, answers, hooks, stats, commits } = setup({
      dailyLimit: 2,
    });
    answers.push(async () =>
      receipt({ limited: true, self: { ...zero, today: 2 } }),
    );

    engine.click();
    expect(hooks.celebration).not.toHaveBeenCalled();

    engine.click();
    expect(hooks.celebration).toHaveBeenLastCalledWith(true);
    expect(stats().capped).toBe(true);
    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "limit",
      text: "今天的 2 份祝福已经全部送达",
    });

    const settled = commits();
    engine.click();
    expect(commits()).toBe(settled);
    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "limit",
      text: "今日祝福已达上限",
    });

    await vi.advanceTimersByTimeAsync(3800);
    expect(hooks.celebration).toHaveBeenLastCalledWith(false);
  });

  it("庆祝只放一次：满了之后再点不会重放", async () => {
    const { engine, answers, hooks } = setup({ dailyLimit: 1 });
    answers.push(async () =>
      receipt({ limited: true, self: { ...zero, today: 1 } }),
    );

    engine.click();
    engine.click();
    await vi.advanceTimersByTimeAsync(3800);

    expect(
      hooks.celebration.mock.calls.filter(([active]) => active),
    ).toHaveLength(1);
  });

  it("页面一打开就已经满了：点下去只提示，不计数也不庆祝", () => {
    const { engine, hooks, stats, commits } = setup({
      dailyLimit: 3,
      today: 3,
    });

    const settled = commits();
    engine.click();

    expect(commits()).toBe(settled);
    expect(stats().counter).toBe(6);
    expect(hooks.celebration).not.toHaveBeenCalled();
    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "limit",
      text: "今日祝福已达上限",
    });
  });

  it("本地还没满、但回执说服务端已经满了：以服务端为准，回到上限状态", async () => {
    // 页面开了很久，另一个标签页里已经点满了。
    const { engine, answers, hooks, stats } = setup({ dailyLimit: 3 });
    answers.push(async () =>
      receipt({
        limited: true,
        dailyLimit: 3,
        self: { ...zero, today: 3 },
        totals: guestOnly,
      }),
    );

    engine.click();
    engine.click();
    await vi.advanceTimersByTimeAsync(500);

    expect(stats().capped).toBe(true);
    expect(stats().selfToday).toBe(3);
    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "limit",
      text: "今日祝福已达上限",
    });
  });
});

describe("长按", () => {
  it("按住 430 毫秒后开始连发；松手就停", async () => {
    const { engine, hooks, stats } = setup();

    engine.press();
    await vi.advanceTimersByTimeAsync(429);
    expect(stats().counter).toBe(6);

    await vi.advanceTimersByTimeAsync(1);
    expect(hooks.holding).toHaveBeenCalledWith(true);
    expect(stats().counter).toBe(7);
    expect(hooks.feedback).toHaveBeenLastCalledWith({
      tone: "combo",
      text: "长按祝福 · ×1",
    });

    // 第二下间隔 230 毫秒。
    await vi.advanceTimersByTimeAsync(230);
    expect(stats().counter).toBe(8);

    engine.release();
    expect(hooks.holding).toHaveBeenLastCalledWith(false);

    const held = stats().counter;
    await vi.advanceTimersByTimeAsync(2000);
    expect(stats().counter).toBe(held);
  });

  it("长按之后紧跟的那次点击已经算在连发里，要吞掉", async () => {
    const { engine, stats } = setup();

    engine.press();
    await vi.advanceTimersByTimeAsync(430);
    engine.release();
    const held = stats().counter;
    engine.click();

    expect(stats().counter).toBe(held);
    // 再点就是新的一下。
    engine.click();
    expect(stats().counter).toBe(held + 1);
  });

  it("没按够久就松手：只是一次普通点击", async () => {
    const { engine, stats, hooks } = setup();

    engine.press();
    await vi.advanceTimersByTimeAsync(200);
    engine.release();
    engine.click();

    expect(stats().counter).toBe(7);
    expect(hooks.holding).not.toHaveBeenCalled();
  });

  it("按到一半被打断（来电、浏览器取消）：停下，不吞后面的点击", async () => {
    const { engine, stats } = setup();

    engine.press();
    await vi.advanceTimersByTimeAsync(430);
    const held = stats().counter;
    engine.cancelPress();

    await vi.advanceTimersByTimeAsync(1000);
    expect(stats().counter).toBe(held);

    engine.click();
    expect(stats().counter).toBe(held + 1);
  });

  it("点满上限时长按自动停下", async () => {
    const { engine, stats, hooks } = setup({ dailyLimit: 3 });

    engine.press();
    await vi.advanceTimersByTimeAsync(430 + 230 + 230);
    expect(stats().counter).toBe(9);
    expect(stats().capped).toBe(true);
    expect(hooks.holding).toHaveBeenLastCalledWith(false);

    await vi.advanceTimersByTimeAsync(3000);
    expect(stats().counter).toBe(9);
  });

  it("有的浏览器长按之后不发点击：等一小会儿没等到，就不吞下一次真正的点击", async () => {
    const { engine, stats } = setup();

    engine.press();
    await vi.advanceTimersByTimeAsync(430);
    engine.release();
    const held = stats().counter;

    await vi.advanceTimersByTimeAsync(400);
    engine.click();

    expect(stats().counter).toBe(held + 1);
  });
});

describe("离开页面", () => {
  it("用补发把攒着的全发出去（不受每次 20 下的限制），不等回执", async () => {
    const { engine, beacons, transport, stats } = setup();

    for (let index = 0; index < 30; index++) engine.click();
    await engine.flush(true);

    expect(beacons).toHaveLength(1);
    expect(beacons[0].get("_")).toBe("token-1");
    expect(taps(beacons[0])).toHaveLength(30);
    expect(transport.post).not.toHaveBeenCalled();
    // 拿不到回执，先按都记上了算；下次打开页面以服务端的数为准。
    expect(stats().counter).toBe(36);
  });

  it("补发之后才回来的那批回执不含补发的数，不拿来盖掉", async () => {
    const { engine, answers, stats } = setup();
    let answer: (value: HeartbeatReceipt) => void = () => {};
    answers.push(
      () =>
        new Promise<HeartbeatReceipt>((resolve) => {
          answer = resolve;
        }),
    );

    // 第一下走普通请求，先挂着没回来。
    engine.click();
    await vi.advanceTimersByTimeAsync(500);
    // 又点了一下就切走了：这一下走补发。
    engine.click();
    void engine.flush(true);
    expect(stats().counter).toBe(8);

    answer(receipt({ self: { ...zero, today: 1 }, totals: guestOnly }));
    await vi.advanceTimersByTimeAsync(0);

    expect(stats().counter).toBe(8);

    // 之后的请求是补发之后发的，回执含补发的那一下，照常采用：服务端说累计 9（原有 6 + 这三次）。
    answers.push(async () =>
      receipt({
        totals: { boy: 120, girl: 98, guest: 9 },
        self: { ...zero, today: 3 },
        display: { ...zero, today: 3, streak: 1, best: 3, total: 227 },
      }),
    );
    engine.click();
    await vi.advanceTimersByTimeAsync(500);

    expect(stats().counter).toBe(9);
    expect(stats().today).toBe(3);
  });

  it("补发排不上时改走普通请求", async () => {
    const { engine, transport, posts } = setup();
    transport.beacon.mockReturnValue(false);

    engine.click();
    void engine.flush(true);

    expect(posts).toHaveLength(1);
  });

  it("卸载时把攒着的补发出去，之后不再定时上报", async () => {
    const { engine, beacons, posts } = setup();

    engine.click();
    engine.dispose();

    expect(beacons).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(posts).toHaveLength(0);
  });

  it("没攒着的就不发", () => {
    const { engine, transport } = setup();

    void engine.flush(true);
    engine.dispose();

    expect(transport.beacon).not.toHaveBeenCalled();
    expect(transport.post).not.toHaveBeenCalled();
  });
});

describe("飘出来的小爱心", () => {
  it("系统要求减少动态效果时一个也不飘", () => {
    const { engine, hooks } = setup({}, false);

    engine.click();

    expect(hooks.spark).not.toHaveBeenCalled();
  });

  it("每点一下飘一颗，飘完就收掉；同一颗只通知一次", async () => {
    const { engine, hooks } = setup({}, true);

    engine.click();
    const spark = hooks.spark.mock.lastCall?.[0] as { id: number };

    engine.dropSpark(spark.id);
    engine.dropSpark(spark.id);
    expect(hooks.sparkEnd).toHaveBeenCalledTimes(1);

    // 超时兜底到点，也不会再通知第二次。
    await vi.advanceTimersByTimeAsync(2000);
    expect(hooks.sparkEnd).toHaveBeenCalledTimes(1);
  });

  it("动画结束的事件不来，到点也收掉", async () => {
    const { engine, hooks } = setup({}, true);

    engine.click();
    await vi.advanceTimersByTimeAsync(2000);

    expect(hooks.sparkEnd).toHaveBeenCalledTimes(1);
  });

  it("同时最多飘 16 颗", () => {
    const { engine, hooks } = setup({}, true);

    for (let index = 0; index < 30; index++) engine.click();

    expect(hooks.spark).toHaveBeenCalledTimes(16);
  });

  it("访客可以中途关掉动态效果", () => {
    const { engine, hooks } = setup({}, true);

    engine.setMotion(false);
    engine.click();

    expect(hooks.spark).not.toHaveBeenCalled();
  });
});
