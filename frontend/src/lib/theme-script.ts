import {
  THEME_ATTRIBUTE,
  THEME_STORAGE_KEY,
  type ThemeName,
} from "./color-mode";

/**
 * 放在 <head> 最前面的那段脚本：在页面画出任何东西之前，就把配色写到 <html> 上。
 *
 * next-themes 自己也有一段同样的脚本，但它渲染在 <body> 里，排在样式表后面，首屏偶尔会抢在它前面画出来：
 * 系统是深色的访客就先看到一下浅色页面，慢设备上能持续大半秒。这里把同样的判断提前做一遍。
 * 判断逻辑要和 <ThemeProvider> 的参数（同一个存储键、同一个属性、同一个默认值、开着「跟随系统」）保持一致，
 * 两边都从 color-mode.ts 取常量。
 */
export function themeScript(defaultTheme: ThemeName): string {
  return [
    "(function(){try{",
    // 存过的配色优先，没有就用站点的默认。
    `var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})||${JSON.stringify(defaultTheme)};`,
    // 「跟随系统」在这里就地定下来：读系统配色只有浏览器做得到。
    'if(t==="system")t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";',
    "var d=document.documentElement;",
    `d.setAttribute(${JSON.stringify(THEME_ATTRIBUTE)},t);`,
    // 浏览器自带的界面（滚动条、表单）也按同一个配色画。
    'if(t==="light"||t==="dark")d.style.colorScheme=t;',
    "}catch(e){}})()",
  ].join("");
}
