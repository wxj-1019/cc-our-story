"use client";

import { useEffect } from "react";

/** 从所属故事带回 #album-photo-… 时，把键盘焦点也还给那张照片。 */
export function AlbumPhotoFocus() {
  useEffect(() => {
    const restoreFocus = () => {
      const id = window.location.hash.slice(1);
      if (!id.startsWith("album-photo-")) return;
      document.getElementById(id)?.focus({ preventScroll: true });
    };
    const frame = requestAnimationFrame(restoreFocus);
    window.addEventListener("hashchange", restoreFocus);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", restoreFocus);
    };
  }, []);

  return null;
}
