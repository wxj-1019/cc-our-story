/**
 * 编辑器的内容在浏览器里留一份底：断网、误关标签页、按了返回，回来还能接着写。
 * 访问密码不存：它只写不读，丢了重新输一次就好，不该躺在浏览器里。
 */
export type MomentDraft = {
  title: string;
  slug: string;
  content: string;
  summary: string;
  coverUrl: string;
  mood: string;
  location: string;
  momentDate: string;
  status: "published" | "draft";
  allowComment: boolean;
  /** 存下的时刻（毫秒时间戳），用来告诉人是「几点的那一份」。 */
  savedAt: number;
};

const PREFIX = "cc-moment-draft:";

/** 新建的那一份和编辑某一篇的各存各的。 */
const key = (id: number | "new") => `${PREFIX}${id}`;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** 可以拿来比对、拿来存的形状：记录的各栏，不含密码。 */
export type DraftLike = Omit<MomentDraft, "savedAt">;

/**
 * 只留该存的几栏。就算调用方把整份表单的值递进来（里面有密码），落到浏览器里的也只有这些。
 */
function pick(values: DraftLike): DraftLike {
  return {
    title: values.title,
    slug: values.slug,
    content: values.content,
    summary: values.summary,
    coverUrl: values.coverUrl,
    mood: values.mood,
    location: values.location,
    momentDate: values.momentDate,
    status: values.status,
    allowComment: values.allowComment,
  };
}

export function loadMomentDraft(id: number | "new"): MomentDraft | null {
  try {
    const raw = storage()?.getItem(key(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MomentDraft> | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.title !== "string"
    ) {
      return null;
    }
    if (
      typeof parsed.content !== "string" ||
      typeof parsed.savedAt !== "number"
    ) {
      return null;
    }
    return {
      title: parsed.title,
      slug: typeof parsed.slug === "string" ? parsed.slug : "",
      content: parsed.content,
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      coverUrl: typeof parsed.coverUrl === "string" ? parsed.coverUrl : "",
      mood: typeof parsed.mood === "string" ? parsed.mood : "",
      location: typeof parsed.location === "string" ? parsed.location : "",
      momentDate:
        typeof parsed.momentDate === "string" ? parsed.momentDate : "",
      status: parsed.status === "draft" ? "draft" : "published",
      allowComment: parsed.allowComment !== false,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveMomentDraft(id: number | "new", values: DraftLike): void {
  try {
    const draft: MomentDraft = { ...pick(values), savedAt: Date.now() };
    storage()?.setItem(key(id), JSON.stringify(draft));
  } catch {
    // 存不下就算了：草稿只是兜底，不能因为它挡住编辑。
  }
}

export function clearMomentDraft(id: number | "new"): void {
  try {
    storage()?.removeItem(key(id));
  } catch {
    // 同上。
  }
}

/** 草稿和现在的内容是不是一样：一样的话就没有必要让人「恢复」。 */
export function sameDraft(a: DraftLike, b: DraftLike): boolean {
  return (
    a.title === b.title &&
    a.slug === b.slug &&
    a.content === b.content &&
    a.summary === b.summary &&
    a.coverUrl === b.coverUrl &&
    a.mood === b.mood &&
    a.location === b.location &&
    a.momentDate === b.momentDate &&
    a.status === b.status &&
    a.allowComment === b.allowComment
  );
}

/** 接着用的那一版内容：记录的各栏，加上当时写在密码框里的（只在内存里过一下手，不落到浏览器）。 */
export type CarriedValues = DraftLike & {
  password: string;
  clearPassword: boolean;
};

const CARRIED_FOR = 30_000;
let carried: { id: number; values: CarriedValues; at: number } | null = null;

/**
 * 新建成功后要转到那一篇的编辑页，可保存的那一会儿人没停手，又写了些。
 * 编辑页是另一个页面，表单的状态带不过去，所以在这里交接一下：
 * carryOver 在跳走之前放下，takeCarriedOver 到了编辑页取走。只放在内存里、只认半分钟以内的一次，
 * 所以密码也敢带着；真要是没接上（比如跳转失败后隔了很久才打开这一篇），就当没有这回事。
 */
export function carryOver(id: number, values: CarriedValues): void {
  carried = { id, values, at: Date.now() };
}

export function takeCarriedOver(id: number): CarriedValues | null {
  if (!carried || carried.id !== id) return null;
  const { values, at } = carried;
  carried = null;
  return Date.now() - at <= CARRIED_FOR ? values : null;
}

/** 「今天 14:30」这样的一句话；不跨时区，访客自己看自己的钟。 */
export function draftTime(savedAt: number, now = Date.now()): string {
  const date = new Date(savedAt);
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  const today = new Date(now);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(date, today)) return `今天 ${time}`;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")} ${time}`;
}
