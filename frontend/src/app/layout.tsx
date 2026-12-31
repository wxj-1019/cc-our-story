import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { ServiceWorkerRegistration } from "@/components/layout/service-worker-registration";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WeatherBackdrop } from "@/features/weather/weather-backdrop";
import { getBootstrap, getDefaultWeather } from "@/lib/api";
import {
  THEME_ATTRIBUTE,
  THEME_STORAGE_KEY,
  toColorSchemeHint,
  toServerTheme,
  toTheme,
} from "@/lib/color-mode";
import { Providers } from "@/lib/providers";
import { themeScript } from "@/lib/theme-script";
import "./globals.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fffaf8" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1720" },
  ],
};

export async function generateMetadata(): Promise<Metadata> {
  const { site } = await getBootstrap();

  return {
    metadataBase: new URL(
      process.env.NEXT_PUBLIC_SITE_ORIGIN ?? "http://localhost:3000",
    ),
    title: { default: site.title, template: `%s - ${site.title}` },
    description: site.description,
    manifest: "/manifest.webmanifest",
    icons: {
      // 标签页实际显示 16/32px：各给一张自己的位图，浏览器不必把大图缩小。
      icon: [
        {
          url: "/assets/icons/icon-16.png",
          sizes: "16x16",
          type: "image/png",
        },
        {
          url: "/assets/icons/icon-32.png",
          sizes: "32x32",
          type: "image/png",
        },
        {
          url: "/assets/icons/icon-192.png",
          sizes: "192x192",
          type: "image/png",
        },
        {
          url: "/assets/icons/icon-512.png",
          sizes: "512x512",
          type: "image/png",
        },
      ],
      apple: [
        {
          url: "/assets/icons/icon-180.png",
          sizes: "180x180",
          type: "image/png",
        },
      ],
    },
    // 添加到主屏幕后的名字跟着站点名称走，后台改名不用再改这里。
    appleWebApp: {
      capable: true,
      title: site.title,
      statusBarStyle: "black-translucent",
    },
    robots: site.membersOnly ? { index: false, follow: false } : undefined,
  };
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const current = await getBootstrap();
  // 整站私密时，匿名登录页不反复请求需要身份的天气；公开页面仍由根布局统一取数。
  // 天气故障只留下主题底色，不能拖垮记录、相册、登录或后台。
  const weather =
    current.site.membersOnly && !current.authenticated
      ? { value: null, unavailable: false }
      : await getDefaultWeather().then(
          (value) => ({ value, unavailable: false }),
          () => ({ value: null, unavailable: true }),
        );

  return (
    // 站点明确选了浅色或深色时，服务端就把它写在 html 上：禁用 JavaScript 的访客看到的也是它。
    // 「跟随系统」服务端不知道，由下面 head 里的脚本（和样式里的兜底）来定。
    <html
      lang="zh-CN"
      data-theme={toServerTheme(current.site.colorMode)}
      suppressHydrationWarning
    >
      <head>
        {/* 样式表下完之前，浏览器画底色、滚动条、表单只认这一条，不用等样式。 */}
        <meta
          name="color-scheme"
          content={toColorSchemeHint(current.site.colorMode)}
        />
        {/* 配色脚本放在 head 的最前面：要在页面画出任何东西之前把主题写到 html 上。
            next-themes 自带的那段在 body 里、排在样式表后面，首屏偶尔会抢在它前面画出来，
            系统是深色的访客就会先看到一下浅色页面。 */}
        {/* 配色脚本放在 head 里、尽量靠前：要在页面画出任何东西之前把主题写到 html 上。
            next-themes 自带的那段在 body 里、排在样式表后面，首屏偶尔会抢在它前面画出来。
            Next 会把它自己的样式表和脚本排在前面，这里也排在它们之后，所以光靠这段脚本还不够：
            「跟随系统」的访客另由样式里的兜底保证首屏就是对的（见 globals.css）。 */}
        <script
          dangerouslySetInnerHTML={{
            __html: themeScript(toTheme(current.site.colorMode)),
          }}
        />
      </head>
      <body>
        <ThemeProvider
          attribute={THEME_ATTRIBUTE}
          defaultTheme={toTheme(current.site.colorMode)}
          storageKey={THEME_STORAGE_KEY}
          enableSystem
          disableTransitionOnChange
        >
          <Providers
            bootstrap={current}
            weather={weather.value}
            weatherUnavailable={weather.unavailable}
          >
            <TooltipProvider>
              <WeatherBackdrop />
              <div className="site-weather-content">
                {/* 页面外壳分路由组：站点页面带导航和页脚（(site)/layout.tsx），登录页用简洁布局（(auth)/layout.tsx）。 */}
                {children}
                <Toaster position="top-center" closeButton />
              </div>
            </TooltipProvider>
          </Providers>
          <ServiceWorkerRegistration />
        </ThemeProvider>
      </body>
    </html>
  );
}
