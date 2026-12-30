import { getBootstrap, getHome } from "@/lib/api";
import { HomePage } from "@/features/home/home-page";
import { WeatherFeature } from "@/features/weather/weather-feature";
import { canonical } from "@/lib/seo";

export const metadata = canonical("/");

export default async function Home() {
  // 天气由根布局统一取数；首页只并行获取自己的内容和当前身份。
  // 这样软导航不会重新创建天气请求、计时器或场景。
  const [home, bootstrap] = await Promise.all([getHome(), getBootstrap()]);

  return (
    <HomePage
      home={home}
      weather={
        <WeatherFeature
          boyName={home.site.boyName}
          girlName={home.site.girlName}
        />
      }
      member={
        bootstrap.user
          ? { today: bootstrap.today, userId: bootstrap.user.id }
          : null
      }
    />
  );
}
