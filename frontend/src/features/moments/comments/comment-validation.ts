/** 留言内容的上限，和后端一致（按字符串长度算）。 */
export const COMMENT_MAX_LENGTH = 2000;

export type CommentFields = {
  author: string;
  mail: string;
  url: string;
  text: string;
};

export type CommentField = "text" | "author" | "mail";

export type CommentProblem = {
  field: CommentField;
  message: string;
};

/**
 * 和后端同一套规则，先在本地拦一道，省得白跑一趟；
 * 后端收到后仍然会再验一次，这里不是安全边界。
 */
export function validateComment(
  fields: CommentFields,
  {
    authenticated,
    requireMail,
  }: { authenticated: boolean; requireMail: boolean },
): CommentProblem | null {
  if (fields.text.trim() === "") {
    return { field: "text", message: "留言内容不能为空。" };
  }
  if (fields.text.length > COMMENT_MAX_LENGTH) {
    return {
      field: "text",
      message: `留言太长了，${COMMENT_MAX_LENGTH} 字以内吧。`,
    };
  }
  if (authenticated) return null;
  if (fields.author.trim() === "") {
    return { field: "author", message: "还没有填写称呼。" };
  }
  if (requireMail && fields.mail.trim() === "") {
    return { field: "mail", message: "请填写邮箱。" };
  }
  return null;
}

/**
 * 后端拒绝时只给一句话，不给字段名。按话里的关键词猜是哪一栏出了问题，
 * 好把提示放到那一栏旁边；猜不出来就显示在整个表单上。
 */
export function fieldOf(message: string): CommentField | undefined {
  if (message.includes("称呼")) return "author";
  if (message.includes("邮箱")) return "mail";
  if (message.includes("留言")) return "text";
  return undefined;
}

/** 访客填的个人网站：只认完整的 http(s) 地址，别让 javascript: 之类的混进链接里。 */
export function safeWebsite(value: string | null | undefined): string | null {
  const text = value?.trim() ?? "";
  if (text === "") return null;
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}
