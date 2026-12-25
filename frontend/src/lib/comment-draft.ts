/**
 * 留言草稿存在访客自己的浏览器里：发失败了、不小心点走了，回来还能接着写。
 * 只存留言内容和回复对象；名字、邮箱、网站交给浏览器自己的自动填充，不在这里另存一份。
 */
export type CommentDraft = {
  text: string;
  replyTo: number | null;
};

const key = (slug: string) => `cc-comment-draft:${slug}`;

function storage(): Storage | null {
  // 禁用了站点数据时，读 window.localStorage 这一步本身就会抛。
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** 读草稿；没有、存坏了、或者根本读不了（访客禁用了站点数据），都当作没有。 */
export function loadDraft(slug: string): CommentDraft | null {
  try {
    const raw = storage()?.getItem(key(slug));
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<CommentDraft> | null;
    if (
      !parsed ||
      typeof parsed.text !== "string" ||
      parsed.text.trim() === ""
    ) {
      return null;
    }
    const replyTo = parsed.replyTo;
    return {
      text: parsed.text,
      replyTo:
        typeof replyTo === "number" && Number.isInteger(replyTo) && replyTo > 0
          ? replyTo
          : null,
    };
  } catch {
    return null;
  }
}

export function saveDraft(slug: string, draft: CommentDraft): void {
  try {
    storage()?.setItem(key(slug), JSON.stringify(draft));
  } catch {
    // 存不下就算了：草稿只是兜底，不能因为它挡住留言。
  }
}

export function clearDraft(slug: string): void {
  try {
    storage()?.removeItem(key(slug));
  } catch {
    // 同上。
  }
}
