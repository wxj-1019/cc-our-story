"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;

/**
 * 水合完成之后才为 true。
 * 服务端渲染和客户端的第一次渲染都是 false，两边输出一致；水合后 React 再同步地重新渲染一次。
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, onClient, onServer);
}

const touchQuery = "(hover: none)";
const touchListeners = new Set<() => void>();

function subscribeTouch(notify: () => void): () => void {
  // useSyncExternalStore 要求订阅函数在服务端也能调用，那里没有 window。
  if (typeof window === "undefined") return () => {};
  touchListeners.add(notify);
  const query = window.matchMedia(touchQuery);
  const onChange = () => {
    for (const listener of touchListeners) listener();
  };
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
    touchListeners.delete(notify);
  };
}

const readTouch = () =>
  typeof window === "undefined" ? false : window.matchMedia(touchQuery).matches;

/** 触屏设备（鼠标悬停不可用）：提示文案按「轻点、长按」来说，而不是依赖悬停时的鼠标形状。 */
export function useTouchScreen(): boolean {
  return useSyncExternalStore(subscribeTouch, readTouch, () => false);
}
