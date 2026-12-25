/**
 * 只接受站内相对地址，挡掉「登录后被送到外站」的开放重定向。
 *
 * 和后端 ApiV1Auth.SafeReturnUrl 是同一条规则：后端才是最终的裁判，
 * 这里是为了在跳去登录页之前就把明显不对的地址换掉。
 */
export function safeReturnUrl(
  value: string | string[] | undefined,
  fallback = "/admin",
): string {
  const url = Array.isArray(value) ? value[0] : value;
  const isSafe =
    typeof url === "string" &&
    url.length > 0 &&
    !/[\u0000-\u001f\u007f-\u009f]/.test(url) &&
    url.startsWith("/") &&
    !url.startsWith("//") &&
    !url.includes("\\");

  return isSafe ? url : fallback;
}
