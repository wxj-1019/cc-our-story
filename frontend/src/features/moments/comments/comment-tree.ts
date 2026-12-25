import type { CommentNode } from "@/lib/api-types";

/** 接口给的是两层：顶层留言，和挂在它下面的回复（更深的回复也拍平在这一层）。 */
type Walker = (node: CommentNode | undefined) => void;

function walk(items: CommentNode[], visit: Walker): void {
  for (const node of items) {
    visit(node);
    for (const reply of node?.replies ?? []) visit(reply);
  }
}

/** 每条留言是谁写的，按编号查：点「回复」和找回草稿时要用。 */
export function commentNames(items: CommentNode[]): Record<number, string> {
  const names: Record<number, string> = {};
  walk(items, (node) => {
    if (node?.id && node.authorName) names[node.id] = node.authorName;
  });
  return names;
}

/** 地址里带的回复对象（?replyTo=3）：只要一个正整数编号，别的写法都当作没有。 */
export function replyIdOf(query: {
  replyTo?: string | string[];
}): number | null {
  const raw = query.replyTo;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value) > 0 ? Number(value) : null;
}

/** 按编号找一条留言（含回复）；地址里带了 ?replyTo=3 时要说出「回复 @谁」。 */
export function findComment(
  items: CommentNode[],
  id: number,
): { id: number; name: string } | null {
  let found: { id: number; name: string } | null = null;
  walk(items, (node) => {
    if (found || !node || node.id !== id) return;
    found = { id: node.id ?? id, name: node.authorName ?? "" };
  });
  return found;
}
