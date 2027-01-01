import type {
  AlbumPage,
  AlbumPhoto,
  Anniversaries,
  Anniversary,
  AnniversaryDetail,
  CalendarCell,
  CalendarMonth,
  Home,
  MomentCard,
  MomentDetailResponse,
  MomentsPage,
  Review,
  SearchHit,
  SearchPage,
} from "@/lib/api-types";

/** 测试用的接口数据样本。字段和生成的类型一一对应，改了接口这里会先报类型错误。 */

export function moment(overrides: Partial<MomentCard> = {}): MomentCard {
  return {
    id: 1,
    title: "海边的下午",
    slug: "seaside",
    excerpt: "风很大，照片里全是笑。",
    coverUrl: "/uploads/2026/seaside.jpg",
    cover: "/media/cover/2026/seaside.jpg",
    mood: "开心",
    location: "青岛",
    momentDate: "2026-12-04T00:00:00",
    isLocked: false,
    isProtected: false,
    authorName: "阿明",
    commentCount: 2,
    loveDay: 2030,
    url: "/moments/seaside",
    ...overrides,
  };
}

export function momentsPage(
  items: MomentCard[],
  overrides: Partial<MomentsPage> = {},
): MomentsPage {
  return {
    ok: true,
    items,
    page: 1,
    pageSize: 10,
    totalCount: items.length,
    totalPages: 1,
    hasPrevious: false,
    hasNext: false,
    loveDays: 2030,
    ...overrides,
  };
}

export function momentDetail(
  overrides: Partial<MomentDetailResponse["detail"]> = {},
  contentHtml = "<p>正文</p>",
): MomentDetailResponse {
  const card = moment();
  return {
    ok: true,
    contentHtml,
    comments: {
      allowComment: true,
      requireMail: false,
      allowGuestComments: true,
      totalCount: 2,
    },
    // 详情比卡片多了能不能留言和前后篇，少了封面和摘要。
    detail: {
      id: card.id,
      title: card.title,
      slug: card.slug,
      mood: card.mood,
      location: card.location,
      momentDate: card.momentDate,
      isLocked: card.isLocked,
      isProtected: card.isProtected,
      allowComment: true,
      authorName: card.authorName,
      loveDay: card.loveDay,
      commentCount: card.commentCount,
      previous: null,
      next: null,
      ...overrides,
    },
  };
}

export function home(overrides: Partial<Home> = {}): Home {
  return {
    ok: true,
    site: {
      title: "心与君",
      description: "两个人的小宇宙",
      personalMode: false,
      homeSentence: "日子慢慢过，故事慢慢写。",
      dailyNote: "想和你一起，把柴米油盐过成诗。",
      boyName: "阿明",
      girlName: "小予",
      boyAvatar: "",
      girlAvatar: "/uploads/girl.jpg",
      boySentence: "温柔又坚定地爱着你",
      girlSentence: "我的例外，也是我的偏爱",
      loveLetters: ["今晚的月亮很圆。"],
    },
    latestMoments: [moment()],
    onThisDay: [
      {
        title: "第一次一起看海",
        slug: "first-sea",
        coverUrl: "",
        cover: "",
        momentDate: "2024-12-25T00:00:00",
        yearsAgo: 2,
        url: "/moments/first-sea",
      },
    ],
    momentsCount: 12,
    anniversariesCount: 4,
    nextAnniversary: null,
    shopCount: 2,
    latestShopItems: [
      {
        id: 7,
        title: "一起看一次日出",
        description: "",
        coverUrl: "",
        cover: "",
        price: 20,
        isPrivate: true,
        status: "listed",
        sellerName: "阿明",
      },
    ],
    heartbeat: {
      ok: true,
      role: "guest",
      dailyLimit: 99,
      totals: { boy: 120, girl: 98, guest: 6 },
      self: { total: 0, today: 0, streak: 0, best: 0 },
      display: { total: 224, today: 5, streak: 12, best: 30 },
    },
    heartbeatToken: "token",
    loveLetter: "今晚的月亮很圆。",
    cycleStatus: "登录后查看 · 仅限情侣",
    tarotStatus: "登录后抽一张",
    isGuest: true,
    roleName: "路过的朋友",
    loveDays: 2030,
    // 起点 2020-04-20 20:00:00（东八区）之后 2030 天 3 小时 4 分 5 秒，和 loveDays 对得上。
    nowUnixMs: 1762787045000,
    loveStartedAtUnixMs: 1587384000000,
    loveStartedAt: "2020-04-20 20:00:00",
    ...overrides,
  };
}

// ---------- 发现与回看 ----------

export function albumPhoto(overrides: Partial<AlbumPhoto> = {}): AlbumPhoto {
  return {
    source: "moment",
    sourceName: "点点滴滴",
    sourceId: 1,
    title: "海边的下午",
    url: "/moments/seaside",
    imageUrl: "/uploads/2026/sea.jpg",
    thumb: "/media/thumb/2026/sea.jpg",
    preview: "/media/preview/2026/sea.jpg",
    width: 1600,
    height: 1100,
    date: "2026-12-22",
    mood: "开心",
    location: "青岛",
    ...overrides,
  };
}

export function albumPage(
  items: AlbumPhoto[],
  overrides: Partial<AlbumPage> = {},
): AlbumPage {
  return {
    ok: true,
    items,
    page: 1,
    pageSize: 24,
    totalCount: items.length,
    totalPages: 1,
    hasPrevious: false,
    hasNext: false,
    filters: { year: null, mood: null, location: null },
    options: { years: [], moods: [], locations: [] },
    ...overrides,
  };
}

export function searchHit(overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    id: 1,
    source: "moment",
    sourceName: "点点滴滴",
    title: "海边的下午",
    url: "/moments/seaside",
    snippet: { before: "…你说", match: "海水", after: "比去年凉了…" },
    excerpt: "风很大，照片里全是笑。",
    coverUrl: "/uploads/2026/seaside.jpg",
    cover: "/media/cover/2026/seaside.jpg",
    mood: "开心",
    location: "青岛",
    kind: null,
    kindName: null,
    date: "2026-12-22",
    loveDay: 2030,
    isProtected: false,
    isLocked: false,
    isPrivate: false,
    authorName: "阿明",
    actionHint: "查看这段回忆",
    ...overrides,
  };
}

export function searchPage(
  items: SearchHit[],
  query = "",
  overrides: Partial<SearchPage> = {},
): SearchPage {
  return {
    ok: true,
    items,
    page: 1,
    pageSize: 10,
    totalCount: items.length,
    totalPages: 1,
    hasPrevious: false,
    hasNext: false,
    query,
    ...overrides,
  };
}

export function review(overrides: Partial<Review> = {}): Review {
  return {
    ok: true,
    year: 2026,
    years: [2026, 2025],
    personalMode: false,
    momentCount: 7,
    imageCount: 12,
    wordCount: 3456,
    commentCount: 9,
    heartbeatCount: 800,
    loveDays: 2447,
    tarotCount: 0,
    months: Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      count: index === 11 ? 3 : index === 6 ? 1 : 0,
    })),
    topMoods: [
      { mood: "开心", count: 3 },
      { mood: "日常", count: 2 },
    ],
    mostViewed: {
      title: "海边的下午",
      url: "/moments/seaside",
      momentDate: "2026-12-22T15:40:00",
      viewCount: 18,
    },
    ...overrides,
  };
}

export function anniversary(overrides: Partial<Anniversary> = {}): Anniversary {
  return {
    id: 3,
    title: "第一次一起旅行",
    url: "/anniversaries/3",
    summary: "两张站票，一袋橘子。",
    coverUrl: "",
    cover: "",
    kind: "travel",
    kindName: "共同旅行",
    calendarType: "solar",
    calendarName: "公历",
    lunarDate: "农历九月初八",
    originalDate: "2022-10-03",
    nextDate: "2027-10-03",
    daysUntil: 282,
    dayNumber: 1545,
    years: 5,
    repeatYearly: true,
    isPrivate: false,
    isArchived: false,
    isToday: false,
    authorName: "小予",
    ...overrides,
  };
}

export function calendarCell(
  overrides: Partial<CalendarCell> = {},
): CalendarCell {
  return {
    solarDate: "2026-12-25",
    solarYear: 2026,
    solarMonth: 12,
    lunarYear: 2026,
    lunarMonth: 11,
    lunarDay: 17,
    lunarLeap: false,
    primary: "25",
    secondary: "十七",
    solarLabel: "2026 年 12 月 25 日",
    lunarLabel: "农历 2026 年 冬月十七",
    weekday: "星期五",
    weekend: false,
    outside: false,
    isToday: false,
    records: [],
    ...overrides,
  };
}

export function calendarMonth(
  overrides: Partial<CalendarMonth> = {},
): CalendarMonth {
  return {
    lunar: false,
    year: 2026,
    month: 12,
    leap: false,
    monthKey: "12",
    minimumYear: 2022,
    maximumYear: 2036,
    rows: 5,
    months: Array.from({ length: 12 }, (_, index) => ({
      value: String(index + 1),
      label: `${index + 1} 月`,
    })),
    previous: { year: 2026, month: 11, leap: false },
    next: { year: 2027, month: 1, leap: false },
    cells: Array.from({ length: 35 }, (_, index) =>
      calendarCell({
        solarDate: `2026-12-${String(index + 1).padStart(2, "0")}`,
      }),
    ),
    ...overrides,
  };
}

export function anniversaries(
  overrides: Partial<Anniversaries> = {},
): Anniversaries {
  const item = anniversary();
  return {
    ok: true,
    today: "2026-12-25",
    totalCount: 1,
    privateCount: 0,
    timeline: [item],
    upcoming: [item],
    calendar: calendarMonth(),
    ...overrides,
  };
}

export function anniversaryDetail(
  overrides: Partial<AnniversaryDetail> = {},
  storyHtml = "<p>两张站票，一袋橘子，摇了一夜的绿皮火车。</p>",
): AnniversaryDetail {
  return {
    ok: true,
    item: anniversary(),
    storyHtml,
    previous: null,
    next: null,
    ...overrides,
  };
}
