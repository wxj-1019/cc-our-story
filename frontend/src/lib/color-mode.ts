// 站点设置里的配色。后端 SiteSettings.ColorMode 用的就是这三个值。
export type SiteColorMode = "auto" | "light" | "dark";

// next-themes 认的主题名。它没有 auto，「跟随系统」叫 system。
export type ThemeName = "system" | "light" | "dark";

/** 站点配色 → next-themes 主题名。认不出的值（包括旧数据）一律跟随系统。 */
export function toTheme(value: string | null | undefined): ThemeName {
  return value === "light" || value === "dark" ? value : "system";
}

/** next-themes 主题名 → 站点配色。组件还没挂载时 next-themes 给的是 undefined，也算跟随系统。 */
export function toColorMode(value: string | null | undefined): SiteColorMode {
  return value === "light" || value === "dark" ? value : "auto";
}

/**
 * 服务端能确定的配色，直接写在 <html> 上：站点明确选了浅色或深色就是它，访客不管开没开脚本、系统是什么配色都先看到它。
 * 「跟随系统」服务端不知道，只能留给脚本（以及样式里按系统配色走的兜底）。
 */
export function toServerTheme(
  value: string | null | undefined,
): "light" | "dark" | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}

/** 访客选的配色存在浏览器里的键。沿用旧前台的同名键，之前选过的照样生效。 */
export const THEME_STORAGE_KEY = "cc-color-mode";

/** 配色写在 <html> 的哪个属性上。样式里的深色变量和 dark: 变体认的也是它。 */
export const THEME_ATTRIBUTE = "data-theme";

/**
 * <meta name="color-scheme"> 的值。样式表还没下完的那一小段时间，浏览器画底色、滚动条、表单只认它，
 * 不用等样式：站点选了深色就是深色，跟随系统就写「浅色或深色」由浏览器按系统配色定。
 */
export function toColorSchemeHint(
  value: string | null | undefined,
): "light" | "dark" | "light dark" {
  return value === "dark" ? "dark" : value === "light" ? "light" : "light dark";
}
