import { getBootstrap, getHome } from "@/lib/api";
import { HomePage } from "@/features/home/home-page";

export default async function Home() {
  // 引导数据根布局已经取过一次，同一次渲染里这里不会再向后端要。
  const [home, bootstrap] = await Promise.all([getHome(), getBootstrap()]);

  return (
    <HomePage
      home={home}
      member={
        bootstrap.user
          ? { today: bootstrap.today, userId: bootstrap.user.id }
          : null
      }
    />
  );
}
