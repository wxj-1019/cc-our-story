"use client";

import { useEffect } from "react";

/** 页面加载后注册根作用域的 Service Worker；它只处理 Push，不缓存任何页面。 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let disposed = false;
    const register = () => {
      if (disposed) return;
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // 私密站点不支持或拒绝注册时不影响阅读；开启推送的按钮会另行说明。
      });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => {
      disposed = true;
      window.removeEventListener("load", register);
    };
  }, []);

  return null;
}
