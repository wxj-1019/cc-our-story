import { cookies, headers as nextHeaders } from "next/headers";
import { cache } from "react";
import { ApiError, GENERIC_ERROR_MESSAGE, NETWORK_ERROR } from "./api-error";
import { backendUrl } from "./backend";
import type {
  AlbumPage,
  AdminMomentEdit,
  AdminMomentsPage,
  Anniversaries,
  AnniversaryDetail,
  ApiFailure,
  Bootstrap,
  CommentsTree,
  CyclePage,
  CycleSettingsData,
  Home,
  MomentDetailResponse,
  MomentsPage,
  Review,
  SearchPage,
  ShopPage,
  WarehousePage,
  AdminShopPage,
  AtmospherePage,
  AdminAnniversariesPage,
  AnniversaryEditData,
  LunarMonthList,
  MediaPage,
  AdminAccountPage,
  AdminCommentsPage,
  NotificationsPage,
  AdminSettingsData,
  HomeWeatherData,
  WeatherSettingsData,
  TarotPage,
  TarotReadingResponse,
  TarotSettingsData,
} from "./api-types";

export { ApiError };

/**
 * Next 是替访客去取数的，所以这几样要跟着过去。
 *
 * 后端靠「地址 + User-Agent」认没登录的访客：心动按钮的令牌、按访客的限流都挂在它上面。
 * 不带的话，后端看到的是 Next 自己（服务器地址、node 这个 User-Agent），
 * 页面上签给「访客」的令牌到了访客自己的浏览器里就对不上，点一下只会被告知「页面停留太久」。
 * x-forwarded-for 由 Next 对每个请求自动补上访客的真实地址（前面有网关时就是网关转来的那一个）。
 */
const VISITOR_HEADERS = ["user-agent", "x-forwarded-for"] as const;

/**
 * 服务端渲染时取数：带上访客的 Cookie 交给后端，并且明确不进缓存。
 * 私密内容的可见性完全由后端按 Cookie 判断，这里不做任何过滤。
 */
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const [cookieStore, incoming] = await Promise.all([cookies(), nextHeaders()]);
  const outgoing = new Headers(init.headers);
  outgoing.set("accept", "application/json");
  const cookie = cookieStore
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  if (cookie) outgoing.set("cookie", cookie);
  // 这两样只认访客自己的，调用方给了也不算。
  for (const name of VISITOR_HEADERS) {
    const value = incoming.get(name);
    if (value) outgoing.set(name, value);
  }

  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !outgoing.has("content-type")
  ) {
    outgoing.set("content-type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(backendUrl(path), {
      ...init,
      headers: outgoing,
      cache: "no-store",
    });
  } catch {
    // 后端没起来或连不上：也包成 ApiError，让错误页能给出同一句人话。
    throw new ApiError(NETWORK_ERROR, GENERIC_ERROR_MESSAGE);
  }

  if (!response.ok) {
    const payload = (await response
      .json()
      .catch(() => null)) as ApiFailure | null;
    throw new ApiError(
      response.status,
      payload?.message ?? GENERIC_ERROR_MESSAGE,
      payload?.errors ?? {},
    );
  }

  // 没有正文的成功响应（204 或空体）不强行解析。
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// 同一次渲染里布局和页面都会用到引导数据；React 的 cache 让一次请求只向后端取一遍。
//
// 这里的 csrfToken 配的是「Next 替访客取数」那次请求里的防伪 Cookie，浏览器拿不到那个 Cookie，
// 所以页面里的这个令牌在浏览器里用不了；浏览器写操作用的令牌由 lib/client-api.ts 另外向浏览器要。
export const getBootstrap = cache((): Promise<Bootstrap> =>
  apiFetch<Bootstrap>("/api/v1/me"),
);

// 同理：页面和 generateMetadata 都会取同一份数据，一次请求只向后端取一遍。
// cache 的作用范围是「这一次服务端渲染」，访客之间不共用，私密内容不会串。
export const getHome = cache((): Promise<Home> =>
  apiFetch<Home>("/api/v1/home"),
);

// 天气独立于首页聚合；204 表示管理员尚未启用或配置默认城市。
export const getDefaultWeather = cache(
  async (): Promise<HomeWeatherData | null> => {
    const weather = await apiFetch<HomeWeatherData | undefined>(
      "/api/v1/weather",
      { signal: AbortSignal.timeout(6000) },
    );
    return weather ?? null;
  },
);

export const getMoments = cache((page: number): Promise<MomentsPage> => {
  const number = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  return apiFetch<MomentsPage>(`/api/v1/moments?page=${number}`);
});

export const getMoment = cache((slug: string): Promise<MomentDetailResponse> =>
  apiFetch<MomentDetailResponse>(`/api/v1/moments/${encodeURIComponent(slug)}`),
);

// 留言单独取：上锁的记录后端直接回一份空的，不会把留言内容带给没解开锁的访客。
export const getComments = cache((slug: string): Promise<CommentsTree> =>
  apiFetch<CommentsTree>(
    `/api/v1/moments/${encodeURIComponent(slug)}/comments`,
  ),
);

// 后台的取数。没登录时后端回 401；app/admin/layout.tsx 会在取数之前就把匿名访客送去登录，
// 所以到了页面这里拿到的 401 多半是「页面开着开着登录过期了」，交给错误页去说明。
// 页码只认正整数；别的写法（0、负数、小数、NaN）都按第 1 页算。（lib/pagination.ts 里管地址参数的那个叫 pageNumber。）
const pageOrDefault = (value: number) =>
  Number.isFinite(value) && value > 0 ? Math.floor(value) : 1;

// 编号没有「按 1 算」这一说：0 和负数是取不到的那一条，原样交给后端，让它回 404。
// （以前和页码共用一个函数，/anniversaries/0 显示的是 1 号那一条。）
const itemId = (value: number) =>
  Number.isInteger(value) && value > 0 ? value : 0;

export const getAdminMoments = cache(
  (page: number): Promise<AdminMomentsPage> =>
    apiFetch<AdminMomentsPage>(
      `/api/v1/admin/moments?page=${pageOrDefault(page)}`,
    ),
);

export const getAdminMoment = cache((id: number): Promise<AdminMomentEdit> =>
  apiFetch<AdminMomentEdit>(`/api/v1/admin/moments/${itemId(id)}`),
);

// ---------- 发现与回看 ----------
//
// 这几个取数函数都收一个「地址里除 page 以外的查询串」：cache 是按参数认人的，
// 每次现拼的对象它认不出是同一个，所以先拼成字符串再传进来，同一次渲染里才不会向后端要两遍。

export const getAlbum = cache((query: string): Promise<AlbumPage> =>
  apiFetch<AlbumPage>(`/api/v1/album${query ? `?${query}` : ""}`),
);

export const getSearch = cache((query: string): Promise<SearchPage> =>
  apiFetch<SearchPage>(`/api/v1/search${query ? `?${query}` : ""}`),
);

// 不带年份是「最近一个有记录的年份」；还没到来或者不是四位数字的年份后端回 404，页面据此回到 /review。
export const getReview = cache((year?: number): Promise<Review> =>
  apiFetch<Review>(
    `/api/v1/review${year === undefined ? "" : `?year=${year}`}`,
  ),
);

export const getAnniversaries = cache((query: string): Promise<Anniversaries> =>
  apiFetch<Anniversaries>(`/api/v1/anniversaries${query ? `?${query}` : ""}`),
);

export const getAnniversary = cache((id: number): Promise<AnniversaryDetail> =>
  apiFetch<AnniversaryDetail>(`/api/v1/anniversaries/${itemId(id)}`),
);

// ---------- 花信如期 ----------
// 只给两个人：个人模式没有这一页，访客先去登录。
// 查询串（年月、历史页码）由页面拼好，cache 按它认人。

export const getCycles = cache((query: string): Promise<CyclePage> =>
  apiFetch<CyclePage>(`/api/v1/cycles${query ? `?${query}` : ""}`),
);

export const getCycleSettings = cache((): Promise<CycleSettingsData> =>
  apiFetch<CycleSettingsData>("/api/v1/admin/cycles"),
);

// ---------- 塔罗占卜 ----------
// 只给两个人（个人模式也保留）：访客先去登录。
// 牌阵、牌库、历史和统计一次取齐；单次占卜另有地址，另一人能从记录里点开。

export const getTarot = cache((page: number): Promise<TarotPage> =>
  apiFetch<TarotPage>(`/api/v1/tarot?page=${pageOrDefault(page)}`),
);

export const getTarotReading = cache(
  (id: number): Promise<TarotReadingResponse> =>
    apiFetch<TarotReadingResponse>(`/api/v1/tarot/readings/${itemId(id)}`),
);

export const getTarotSettings = cache((): Promise<TarotSettingsData> =>
  apiFetch<TarotSettingsData>("/api/v1/admin/tarot"),
);

// ---------- 心意商城 ----------
// 访客只能看公开的心愿；仓库和后台只给登录的人。

export const getShop = cache((query: string): Promise<ShopPage> =>
  apiFetch<ShopPage>(`/api/v1/shop${query ? `?${query}` : ""}`),
);

export const getWarehouse = cache((page: string): Promise<WarehousePage> =>
  apiFetch<WarehousePage>(
    `/api/v1/shop/warehouse${page ? `?page=${page}` : ""}`,
  ),
);

export const getAdminShop = cache((query: string): Promise<AdminShopPage> =>
  apiFetch<AdminShopPage>(`/api/v1/admin/shop${query ? `?${query}` : ""}`),
);

export const getAtmosphere = cache((): Promise<AtmospherePage> =>
  apiFetch<AtmospherePage>("/api/v1/admin/atmosphere"),
);

export const getAdminAnniversaries = cache(
  (page: string): Promise<AdminAnniversariesPage> =>
    apiFetch<AdminAnniversariesPage>(
      `/api/v1/admin/anniversaries?page=${page}`,
    ),
);

export const getAdminAnniversary = cache(
  (id: number): Promise<AnniversaryEditData> =>
    apiFetch<AnniversaryEditData>(`/api/v1/admin/anniversaries/${id}`),
);

export const getLunarMonths = cache((year: number): Promise<LunarMonthList> =>
  apiFetch<LunarMonthList>(
    `/api/v1/admin/anniversaries/lunar-months?year=${year}`,
  ),
);

export const getAdminMedia = cache((page: string): Promise<MediaPage> =>
  apiFetch<MediaPage>(`/api/v1/admin/media?page=${page}`),
);

export const getAdminAccount = cache((): Promise<AdminAccountPage> =>
  apiFetch<AdminAccountPage>("/api/v1/admin/account"),
);

export const getAdminComments = cache(
  (page: string): Promise<AdminCommentsPage> =>
    apiFetch<AdminCommentsPage>(`/api/v1/admin/comments?page=${page}`),
);

export const getNotifications = cache((): Promise<NotificationsPage> =>
  apiFetch<NotificationsPage>("/api/v1/admin/notifications"),
);

export const getAdminSettings = cache((): Promise<AdminSettingsData> =>
  apiFetch<AdminSettingsData>("/api/v1/admin/settings"),
);

export const getWeatherSettings = cache((): Promise<WeatherSettingsData> =>
  apiFetch<WeatherSettingsData>("/api/v1/admin/weather"),
);
