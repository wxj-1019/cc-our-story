/**
 * 后端的地址。运行时才读取：容器启动时才拿到 BACKEND_ORIGIN，
 * 所以凡是运行时要用的地方都不能经过构建期就定死的东西（例如 next.config.ts 的 rewrites）。
 */
const origin = (process.env.BACKEND_ORIGIN ?? "http://127.0.0.1:5080").replace(
  /\/+$/,
  "",
);

/** 拼出一个指向后端的完整地址；path 以斜杠开头，可以带查询串。 */
export function backendUrl(path: string): string {
  return `${origin}${path.startsWith("/") ? "" : "/"}${path}`;
}
