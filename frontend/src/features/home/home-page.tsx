import {
  ArrowRight,
  Camera,
  CalendarDays,
  CalendarHeart,
  Coins,
  Gift,
  Heart,
  Lock,
  Quote,
  Sparkles,
  Store,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Cover } from "@/components/ui/cover";
import { CoverFallback } from "@/components/ui/cover-fallback";
import { Kicker } from "@/components/ui/kicker";
import { SectionHeading } from "@/components/ui/section-heading";
import { ButtonLink } from "@/components/ui/button-link";
import { daysUntilText } from "@/features/anniversaries/anniversary-query";
import { CoverPlaceholder, MomentTile } from "@/features/moments/moment-tile";
import type {
  Anniversary,
  Home,
  HomeSite,
  OnThisDay,
  ShopItem,
} from "@/lib/api-types";
import { dotted, dottedTime } from "@/lib/format";
import { cn } from "cn";
import {
  HeartbeatButton,
  HeartbeatProvider,
  HeartNumber,
  type HeartKind,
} from "./heartbeat/heartbeat-context";
import { LoveTimer } from "./love-timer";
import { LatestMomentsLink } from "./latest-moments-link";
import { VisitRecorder } from "./visit-recorder";

/** 头像：有图显示图，没图或图挂了就退回名字的第一个字，页面上不会出现空框。 */
function Avatar({
  src,
  tone,
  name,
}: {
  src: string;
  tone: "boy" | "girl";
  name: string;
}) {
  const shape = cn(
    "size-20 shrink-0 rounded-[42%_58%_52%_48%/50%_42%_58%_50%] ring-4 ring-background/80 sm:size-24",
    tone === "boy"
      ? "bg-[linear-gradient(145deg,#7e92a6,#b8cbd2)]"
      : "bg-[linear-gradient(145deg,#d98da0,#f0bdaf)]",
  );
  const initial = (
    <span className="font-serif text-2xl text-white sm:text-3xl">
      {name.trim().slice(0, 1) || "TA"}
    </span>
  );

  return src ? (
    <Cover src={src} alt="" eager className={shape} fallback={initial} />
  ) : (
    <span className={cn("cover", shape)} aria-hidden="true">
      <CoverFallback>{initial}</CoverFallback>
    </span>
  );
}

/**
 * 「想你 120」这类计数小胶囊。
 * mine 表示当前访客就在这一侧（自己是男生、自己是女生，或者是访客），换个底色标出来，
 * 每点一下这个数也会放大一下；身份在「心动珍藏」里也有文字说明，所以这里只是多一个视觉提示，不单独承担信息。
 */
function CountPill({
  icon: Icon,
  label,
  kind,
  fallback,
  mine,
}: {
  icon: LucideIcon;
  label: string;
  kind: "boy" | "girl" | "guest";
  fallback: number;
  mine: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs text-muted-foreground",
        mine ? "border-pink bg-pink-softer" : "border-border bg-surface-soft",
      )}
    >
      <Icon className="size-3.5 text-pink" aria-hidden="true" />
      {label}
      <HeartNumber kind={kind} fallback={fallback} bump={mine} />
    </span>
  );
}

function PersonCard({
  side,
  roleLabel,
  name,
  sentence,
  avatar,
  tone,
  kind,
  count,
  mine,
}: {
  side: "left" | "right";
  roleLabel: string;
  name: string;
  sentence: string;
  avatar: string;
  tone: "boy" | "girl";
  kind: "boy" | "girl";
  count: number;
  mine: boolean;
}) {
  return (
    <article
      className={cn(
        "flex items-center gap-4 rounded-2xl border border-border bg-card/80 p-4 text-left shadow-card-sm sm:gap-5 sm:p-5",
        side === "right" && "md:flex-row-reverse md:text-right",
      )}
    >
      <Avatar src={avatar} tone={tone} name={name} />
      <div className="min-w-0">
        <p className="text-xs font-semibold tracking-[0.2em] text-pink-dark">
          {roleLabel}
        </p>
        <p className="mt-1 font-serif text-2xl leading-tight">{name}</p>
        {sentence && (
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {sentence}
          </p>
        )}
        <CountPill
          icon={Heart}
          label="想你"
          kind={kind}
          fallback={count}
          mine={mine}
        />
      </div>
    </article>
  );
}

function CoupleHero({ home, weather }: { home: Home; weather?: ReactNode }) {
  // 没拿到心动令牌时（接口没给），爱心只当装饰，点了也记不上，也就不必包一层状态。
  const interactive = home.heartbeatToken !== "";

  return (
    <section className="home-weather-hero relative isolate overflow-hidden border-b border-border">
      <div className="mx-auto max-w-7xl px-4 pt-14 pb-12 text-center sm:px-6 sm:pt-20 sm:pb-16">
        {interactive ? (
          <HeartbeatProvider
            heartbeat={home.heartbeat}
            token={home.heartbeatToken}
          >
            <HeroContent home={home} weather={weather} />
          </HeartbeatProvider>
        ) : (
          <HeroContent home={home} weather={weather} />
        )}
      </div>
    </section>
  );
}

/**
 * 主视觉区的内容。中间那颗心在 HeartbeatProvider 里面时能点（见 HeartbeatButton），
 * 不在里面（没拿到令牌，或者单独渲染的测试）时只是装饰。
 */
function HeroContent({ home, weather }: { home: Home; weather?: ReactNode }) {
  const { site, heartbeat } = home;
  const mine = (role: string) => heartbeat.role === role;
  // 没填相恋起始时间时没有计时可走，那一块整段不渲染。
  const hasStarted = home.loveStartedAtUnixMs > 0 && home.loveStartedAt !== "";

  return (
    <>
      <Kicker>WELCOME TO OUR LITTLE WORLD</Kicker>
      <h1 className="mt-5 font-serif text-4xl leading-tight tracking-tight sm:text-5xl lg:text-6xl">
        两个人的
        <span className="ml-2 text-pink-dark italic">小宇宙</span>
      </h1>
      {site.homeSentence && (
        <p className="mt-4 font-serif text-base text-muted-foreground sm:text-lg">
          {site.homeSentence}
        </p>
      )}
      {home.latestMoments.length > 0 && (
        <p className="mt-5">
          <LatestMomentsLink title={home.latestMoments[0].title} />
        </p>
      )}

      {/* 宽屏时天气卡停靠到 hero 右上角留白（见 .home-weather-slot），不再占据正中央的位置。 */}
      <div className="home-weather-slot">{weather}</div>

      <div className="mt-10 grid grid-cols-1 items-center gap-4 md:mt-14 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-6">
        <PersonCard
          side="left"
          roleLabel="BOY"
          name={site.boyName}
          sentence={site.boySentence}
          avatar={site.boyAvatar}
          tone="boy"
          kind="boy"
          count={heartbeat.totals.boy}
          mine={mine("boy")}
        />
        <HeartbeatButton>
          <CountPill
            icon={Sparkles}
            label="祝福"
            kind="guest"
            fallback={heartbeat.totals.guest}
            mine={home.isGuest}
          />
        </HeartbeatButton>
        <PersonCard
          side="right"
          roleLabel="GIRL"
          name={site.girlName}
          sentence={site.girlSentence}
          avatar={site.girlAvatar}
          tone="girl"
          kind="girl"
          count={heartbeat.totals.girl}
          mine={mine("girl")}
        />
      </div>

      {(home.loveLetter || hasStarted) && (
        <div className="mx-auto mt-10 grid max-w-5xl grid-cols-1 gap-5 text-left lg:mt-14 lg:grid-cols-[1.15fr_0.85fr]">
          <section
            aria-label="相伴"
            className="flex flex-col gap-6 rounded-3xl border border-border bg-card p-6 shadow-card-sm sm:p-8"
          >
            {home.loveLetter && (
              <p className="flex items-start gap-2.5 font-serif text-base leading-relaxed sm:text-lg">
                <Heart
                  className="mt-1.5 size-4 shrink-0 fill-current text-pink"
                  aria-hidden="true"
                />
                <span>{home.loveLetter}</span>
              </p>
            )}
            {hasStarted && (
              <>
                <LoveTimer
                  nowUnixMs={home.nowUnixMs}
                  loveStartedAtUnixMs={home.loveStartedAtUnixMs}
                />
                <p className="-mt-3 text-center text-xs text-muted-foreground">
                  始于 {dottedTime(home.loveStartedAt)} · 至今
                </p>
              </>
            )}
          </section>

          <HeartBoard home={home} />
        </div>
      )}
    </>
  );
}

/** 当前身份的心动统计。访客看到的是祝福的人数，成员看到的是自己的坚持。 */
function HeartBoard({ home }: { home: Home }) {
  const display = home.heartbeat.display;
  const stats: [HeartKind, number, string, boolean][] = [
    ["today", display.today, "今天", true],
    ["streak", display.streak, home.isGuest ? "祝福人数" : "连续天数", false],
    ["best", display.best, home.isGuest ? "单日最高" : "心动天数", false],
    ["total", display.total, "累计", false],
  ];

  return (
    <section
      aria-label="心动珍藏"
      className="flex flex-col justify-center rounded-3xl border border-border bg-card p-6 shadow-card-sm sm:p-8"
    >
      <p className="flex items-center justify-center gap-2.5 text-xs tracking-[0.16em] text-muted-foreground">
        <span aria-hidden="true">LOVE LETTER</span>
        <span aria-hidden="true" className="size-1 rounded-full bg-pink" />
        <span className="tracking-[0.08em] text-pink-dark">心动珍藏</span>
      </p>
      <p className="mt-3 text-center text-sm leading-relaxed text-muted-foreground">
        以 <span className="text-pink-dark">{home.roleName}</span> 的身份，
        {home.isGuest ? "点亮爱心送上祝福" : "把此刻的想念留在这里"}
      </p>
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
        {stats.map(([kind, value, label, bump]) => (
          <div
            key={label}
            className="flex flex-col-reverse items-center gap-1.5 rounded-2xl bg-surface-soft px-3 py-4"
          >
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>
              <HeartNumber
                kind={kind}
                fallback={value}
                bump={bump}
                className="text-3xl"
              />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** 个人模式的站点对外是一个人的记录：这里只读标题、句子和两个数量，不碰任何双人信息。 */
function PersonalHero({
  site,
  momentsCount,
  anniversariesCount,
  latestTitle,
  weather,
}: {
  site: HomeSite;
  momentsCount: number;
  anniversariesCount: number;
  latestTitle?: string;
  weather?: ReactNode;
}) {
  return (
    <section className="home-weather-hero relative isolate overflow-hidden border-b border-border">
      <div className="mx-auto max-w-7xl px-4 pt-14 pb-12 text-center sm:px-6 sm:pt-20 sm:pb-16">
        <Kicker>A PLACE FOR EVERYDAY MOMENTS</Kicker>
        <h1 className="mt-5 font-serif text-4xl leading-tight tracking-tight sm:text-5xl lg:text-6xl">
          {site.title}
        </h1>
        {site.homeSentence && (
          <p className="mt-4 font-serif text-base text-muted-foreground sm:text-lg">
            {site.homeSentence}
          </p>
        )}
        {latestTitle && (
          <p className="mt-5">
            <LatestMomentsLink title={latestTitle} />
          </p>
        )}
        <div className="home-weather-slot">{weather}</div>
        <p className="mt-8 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Camera className="size-4" aria-hidden="true" />
          把日常留在照片里，也留在时间里。
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <StatLink href="/moments" value={momentsCount} label="个瞬间" />
          <StatLink
            href="/anniversaries"
            value={anniversariesCount}
            label="个重要日子"
          />
        </div>
      </div>
    </section>
  );
}

function StatLink({
  href,
  value,
  label,
}: {
  href: string;
  value: number;
  label: string;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="inline-flex min-h-12 items-baseline gap-1.5 rounded-full border border-border bg-card px-5 py-2.5 shadow-card-sm transition-shadow hover:shadow-card-md"
    >
      <strong className="font-serif text-2xl leading-none tabular-nums">
        {value}
      </strong>
      <span className="text-sm text-muted-foreground">{label}</span>
    </Link>
  );
}

type Feature = {
  href: string;
  icon: LucideIcon;
  title: string;
  description: string;
  hint: string;
};

function FeatureGrid({ home }: { home: Home }) {
  const personal = home.site.personalMode;
  const coupleOnly = (feature: Feature): Feature[] =>
    personal ? [] : [feature];

  const features: Feature[] = [
    {
      href: "/moments",
      icon: Camera,
      title: "点点滴滴",
      description: "收藏照片、文字与每个值得记住的小瞬间",
      hint:
        home.momentsCount > 0
          ? `已经收藏 ${home.momentsCount} 个瞬间`
          : "写下第一个瞬间",
    },
    ...coupleOnly({
      href: "/cycles",
      icon: CalendarDays,
      title: "花信如期",
      description: "花信有时，关心有迹，记录每一次如期而至",
      hint: home.cycleStatus,
    }),
    {
      href: "/anniversaries",
      icon: CalendarHeart,
      title: "纪念日",
      description: "把重要日期放进时间轴，回看故事，也不错过下一次相逢",
      hint:
        home.anniversariesCount > 0
          ? `已记录 ${home.anniversariesCount} 个重要日子`
          : "记录第一个重要日子",
    },
    // 个人模式下接口不会给商城数据，数量按 0 显示。
    ...coupleOnly({
      href: "/shop",
      icon: Store,
      title: "心意商城",
      description: "把想为彼此做的事，变成可以兑换的小心愿",
      hint:
        home.shopCount > 0
          ? `${home.shopCount} 件心愿在架上`
          : "挂上第一件心愿",
    }),
    // 塔罗在个人模式下也保留，所以不随 coupleOnly 走。
    {
      href: "/tarot",
      icon: Sparkles,
      title: "塔罗占卜",
      description: "带着一个问题抽几张牌，把心里的头绪照出来",
      hint: home.tarotStatus,
    },
  ];

  return (
    // 六列栅格：双人模式五张两两一排，多出的那张居中占四列（三分之二宽），两边留白一样，像收尾的一张，
    // 不通栏铺满显得空；个人模式三张同理。平板两列时多出的那张通栏。
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
      {features.map((feature, index) => (
        <li
          key={feature.href}
          className={
            index === features.length - 1 && features.length % 2 === 1
              ? "sm:col-span-2 lg:col-span-4 lg:col-start-2"
              : "lg:col-span-3"
          }
        >
          <FeatureCard feature={feature} number={index + 1} />
        </li>
      ))}
    </ul>
  );
}

function FeatureCard({
  feature,
  number,
}: {
  feature: Feature;
  number: number;
}) {
  const Icon = feature.icon;
  return (
    <Link
      href={feature.href}
      prefetch={false}
      className="group flex h-full flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-card-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-card-md sm:p-6"
    >
      <span className="flex items-center justify-between">
        <span className="grid size-12 place-items-center rounded-2xl bg-pink-softer text-pink-dark">
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <span
          aria-hidden="true"
          className="font-serif text-sm text-muted-foreground tabular-nums"
        >
          {String(number).padStart(2, "0")}
        </span>
      </span>
      <span className="mt-2 font-serif text-xl leading-tight">
        {feature.title}
      </span>
      <span className="text-sm leading-relaxed text-muted-foreground">
        {feature.description}
      </span>
      <span className="mt-auto flex items-center justify-between gap-3 pt-3 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">{feature.hint}</span>
        <ArrowRight
          className="size-4 shrink-0 text-pink-dark transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </span>
    </Link>
  );
}

function OnThisDayItem({ item }: { item: OnThisDay }) {
  return (
    <Link
      href={item.url}
      prefetch={false}
      className="flex items-center gap-4 rounded-2xl border border-border bg-card p-3 shadow-card-sm transition-shadow hover:shadow-card-md"
    >
      {item.cover ? (
        <Cover
          src={item.cover}
          alt=""
          className="size-20 shrink-0 rounded-xl"
        />
      ) : (
        <CoverPlaceholder className="size-20 shrink-0 rounded-xl" />
      )}
      <span className="min-w-0">
        <span className="block truncate font-serif text-lg leading-snug">
          {item.title}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <time dateTime={item.momentDate}>{dotted(item.momentDate)}</time>
          {item.yearsAgo > 0 && <span>{item.yearsAgo} 年前</span>}
        </span>
      </span>
    </Link>
  );
}

function WishTile({ item }: { item: ShopItem }) {
  return (
    <Link
      href={`/shop?focus=${item.id}`}
      prefetch={false}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card-sm transition-shadow hover:shadow-card-md"
    >
      {item.cover ? (
        <Cover src={item.cover} alt="" className="aspect-[16/9]" />
      ) : (
        <span className="cover aspect-[16/9] bg-pink-softer" aria-hidden="true">
          <CoverFallback>
            <Gift className="size-7 text-pink-dark" />
          </CoverFallback>
        </span>
      )}
      <span className="flex flex-1 flex-col gap-2 p-4">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 font-serif text-lg leading-snug">
            {item.title}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            <Coins className="size-3.5 text-pink-dark" aria-hidden="true" />
            {item.price} 心意
          </span>
        </span>
        <span className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
          {item.description || "这份心愿没有附加说明。"}
        </span>
        <span className="mt-auto flex items-center justify-between gap-3 pt-1 text-xs text-muted-foreground">
          <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <UserRound className="size-3.5" aria-hidden="true" />
            {item.sellerName} 发布
            {item.isPrivate && (
              <span className="inline-flex items-center gap-1 rounded-full bg-pink-softer px-2 py-0.5 text-pink-dark">
                <Lock className="size-3" aria-hidden="true" />
                仅双方可见
              </span>
            )}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-pink-dark">
            去看看
            <ArrowRight
              className="size-4 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </span>
        </span>
      </span>
    </Link>
  );
}

/**
 * 「下一个日子」预告：接口给的下一次纪念日（今天也算）。冷启动时记录、照片、心愿都还是空的，
 * 这一条倒计时是首页上第一眼就能看到的「活着的日子」。个人模式下纪念日照常有，所以两种模式都渲染。
 */
function NextDayBanner({ item }: { item: Anniversary }) {
  const when = item.nextDate
    ? `${dotted(item.nextDate)}，${daysUntilText(item.daysUntil)}${
        item.years > 0 ? `，${item.years} 周年` : ""
      }`
    : daysUntilText(item.daysUntil);

  return (
    <section aria-labelledby="next-day-title">
      <Link
        href={item.url}
        prefetch={false}
        className="group flex items-center gap-4 rounded-3xl border border-border bg-card p-5 shadow-card-sm transition-shadow hover:shadow-card-md sm:gap-6 sm:p-6"
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-pink-softer text-pink-dark sm:size-14">
          <CalendarHeart className="size-6 sm:size-7" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span
            id="next-day-title"
            className="block text-xs tracking-[0.16em] text-muted-foreground"
          >
            下一个日子
          </span>
          <span className="mt-1 block truncate font-serif text-xl leading-tight sm:text-2xl">
            {item.title}
          </span>
          <span className="mt-1 block text-sm text-muted-foreground">
            {when}
          </span>
        </span>
        {/* 手机上大数字和日期行重复，挤得标题换行：只留日期行里的「还有 N 天」，宽屏再放大数字。 */}
        <span className="hidden shrink-0 items-baseline gap-1 text-pink-dark sm:flex">
          <strong className="font-serif text-4xl leading-none tabular-nums sm:text-5xl">
            {item.isToday ? "今天" : item.daysUntil}
          </strong>
          {!item.isToday && <span className="text-sm">天</span>}
        </span>
        <ArrowRight
          className="size-4 shrink-0 text-pink-dark transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none sm:size-5"
          aria-hidden="true"
        />
      </Link>
    </section>
  );
}

/**
 * 还没有任何记录时的引导。只对登录成员说：他们写得了第一篇；访客那边这一块不渲染，
 * 不必特意告诉路过的人「这里还空着」。
 */
function MomentsGuide() {
  return (
    <section
      id="recent-moments"
      aria-labelledby="recent-moments-title"
      tabIndex={-1}
      className="scroll-mt-24 outline-none"
    >
      <SectionHeading
        id="recent-moments-title"
        kicker="LATEST MOMENTS"
        title="最近的点点滴滴"
        tabIndex={-1}
      />
      <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed border-border bg-surface-soft px-6 py-10 text-center">
        <Camera className="size-7 text-pink-dark" aria-hidden="true" />
        <p className="font-serif text-lg">第一篇记录，从今天开始。</p>
        <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
          一张照片、一段话都算数；写下以后，它会出现在这里。
        </p>
        <ButtonLink
          href="/admin/moments/edit"
          variant="outline"
          size="sm"
          className="rounded-full"
        >
          写下第一个瞬间
        </ButtonLink>
      </div>
    </section>
  );
}

/** 首页：页面里出现的每个字都来自接口，个人模式下只渲染一个人的记录相关的内容。 */
export function HomePage({
  home,
  member = null,
  weather = null,
}: {
  home: Home;
  /** 已登录的成员；匿名访客为 null，这时不需要报每日来访。 */
  member?: { today: string; userId: number } | null;
  /** 同一个服务端天气槽位传入两种 Hero，未配置时为 null。 */
  weather?: ReactNode;
}) {
  const personal = home.site.personalMode;

  return (
    <>
      {personal ? (
        <PersonalHero
          site={home.site}
          momentsCount={home.momentsCount}
          anniversariesCount={home.anniversariesCount}
          latestTitle={home.latestMoments[0]?.title}
          weather={weather}
        />
      ) : (
        <CoupleHero home={home} weather={weather} />
      )}

      {member && <VisitRecorder today={member.today} userId={member.userId} />}

      <div className="mx-auto max-w-7xl space-y-16 px-4 py-14 sm:px-6 sm:py-20">
        {home.nextAnniversary && <NextDayBanner item={home.nextAnniversary} />}

        {home.latestMoments.length > 0 ? (
          <section
            id="recent-moments"
            aria-labelledby="recent-moments-title"
            tabIndex={-1}
            className="scroll-mt-24 outline-none"
          >
            <SectionHeading
              id="recent-moments-title"
              kicker="LATEST MOMENTS"
              title="最近的点点滴滴"
              more={{ href: "/moments", label: "全部记录" }}
              tabIndex={-1}
            />
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {home.latestMoments.map((moment, index) => (
                <MomentTile
                  key={moment.id}
                  moment={moment}
                  eager={index === 0}
                />
              ))}
            </div>
          </section>
        ) : (
          // 一篇记录都没有时，给写得动的人（登录成员）一张引导卡；访客看不到这块。
          member && <MomentsGuide />
        )}

        <section aria-labelledby="space-title">
          <SectionHeading
            id="space-title"
            kicker="OUR SPACE"
            title={personal ? "专属空间" : "我们的专属空间"}
            note="生活不止今天，还有很多值得期待的明天。"
          />
          <FeatureGrid home={home} />
        </section>

        {home.onThisDay.length > 0 && (
          <section aria-labelledby="on-this-day-title">
            <SectionHeading
              id="on-this-day-title"
              kicker="ON THIS DAY"
              title="那年今日"
              note="往年的今天，也有值得回头看看的瞬间。"
            />
            <ul className="grid gap-4 sm:grid-cols-2">
              {home.onThisDay.map((item) => (
                <li key={item.slug}>
                  <OnThisDayItem item={item} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {!personal && home.latestShopItems.length > 0 && (
          <section aria-labelledby="recent-wishes-title">
            <SectionHeading
              id="recent-wishes-title"
              kicker="LATEST WISHES"
              title="最近发布的心愿"
              more={{ href: "/shop", label: "查看全部" }}
            />
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {home.latestShopItems.map((item) => (
                <WishTile key={item.id} item={item} />
              ))}
            </div>
          </section>
        )}

        {/* 中间的换行原样保留，但首尾的空行要去掉：不然引号和正文之间会空出好几行。 */}
        {home.site.dailyNote?.trim() && (
          <figure className="mx-auto max-w-3xl rounded-3xl bg-pink-softer/70 px-6 py-8 text-center sm:px-10">
            <Quote
              className="mx-auto size-6 fill-current text-pink-dark"
              aria-hidden="true"
            />
            {/* 按作者写的换行一行一块：块内 text-balance 把长句折成两段长度相近的行，
                不会在手机上剩两个字孤悬一行；空白行用不换行空格占住，保留作者留的空行。 */}
            <blockquote className="mt-4 font-serif text-lg leading-relaxed">
              {home.site.dailyNote
                .trim()
                .split("\n")
                .map((line, index) => (
                  <span key={index} className="block text-balance">
                    {line || "\u00A0"}
                  </span>
                ))}
            </blockquote>
            <figcaption className="mt-3 text-xs text-muted-foreground">
              — {personal ? "今日小记" : "今日恋爱小记"}
            </figcaption>
          </figure>
        )}
      </div>
    </>
  );
}
