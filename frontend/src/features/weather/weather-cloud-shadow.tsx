"use client";

import { motion } from "motion/react";
import type { WeatherData } from "@/lib/api-types";
import { RAIN_LAYER_FADE } from "./weather-motion";
import { windVariables } from "./weather-scene";

/**
 * 阴天云影层：铺满视口的固定层，与背板同处 z-index 0、在 DOM 里排在背板之后，
 * 所以云影压在天空与地面之上、站点内容之下——页面底色与半透明 hero 纱被云影扫过，卡片表面与其上的文字不受影响。
 * 两条云影带（远带大而慢、近带小而快）各自匀速平移恰好一个瓦片宽度后无缝循环，
 * 周期按风速档 --cloud-drift 缩放；元素不接收指针事件，运动与暂停全部交给 CSS（.weather-cloud-shadow），
 * 这里只负责挂载与交叉淡化。
 */
export function WeatherCloudShadow({
  weather,
  paused,
  fadeOnMount = false,
}: {
  weather: WeatherData;
  paused: boolean;
  fadeOnMount?: boolean;
}) {
  return (
    <motion.div
      className="weather-cloud-shadow pointer-events-none fixed"
      aria-hidden="true"
      data-animated="true"
      data-paused={paused}
      data-weather-force={weather.intensity}
      style={windVariables(weather.windSpeedKph)}
      initial={fadeOnMount ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={RAIN_LAYER_FADE}
    >
      <span className="weather-cloud-shadow-belt weather-cloud-shadow-far" />
      <span className="weather-cloud-shadow-belt weather-cloud-shadow-near" />
    </motion.div>
  );
}
