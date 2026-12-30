"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type {
  AnniversaryEditData,
  AnniversarySaved,
  LunarMonthData,
} from "@/lib/api-types";

const fieldClass =
  "mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm";

/** 分类的中文名，和旧后台 AnniversaryKinds 一致。 */
export const ANNIVERSARY_KINDS = [
  { value: "love", label: "恋爱纪念" },
  { value: "birthday", label: "生日" },
  { value: "milestone", label: "里程碑" },
  { value: "custom", label: "自定义" },
  { value: "firstMeeting", label: "初次相遇" },
  { value: "travel", label: "共同旅行" },
  { value: "festival", label: "节日" },
  { value: "promise", label: "承诺" },
  { value: "family", label: "家人" },
  { value: "wedding", label: "婚礼" },
] as const;

type Values = {
  title: string;
  kind: string;
  calendarType: "solar" | "lunar";
  anniversaryDate: string;
  lunarYear: string;
  lunarMonthKey: string;
  lunarDay: string;
  note: string;
  coverUrl: string;
  repeatYearly: boolean;
  isPrivate: boolean;
};

/** 写一个或改一个纪念日；农历的日期按农历年月日来，月份天数跟着年份走。 */
export function AnniversaryForm({
  item,
}: {
  item: AnniversaryEditData | null;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Values>({
    title: item?.title ?? "",
    kind: item?.kind ?? "love",
    calendarType: item?.calendarType === "lunar" ? "lunar" : "solar",
    anniversaryDate: item?.anniversaryDate ?? "",
    lunarYear: item?.lunarYear?.toString() ?? "",
    lunarMonthKey: item?.lunarMonthKey ?? "1",
    lunarDay: item?.lunarDay?.toString() ?? "1",
    note: item?.note ?? "",
    coverUrl: item?.coverUrl ?? "",
    repeatYearly: item?.repeatYearly ?? true,
    isPrivate: item?.isPrivate ?? false,
  });
  const [months, setMonths] = useState<LunarMonthData[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const lunar = values.calendarType === "lunar";
  const month = months.find((option) => option.value === values.lunarMonthKey);
  const days = month?.days ?? 31;

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((old) => ({ ...old, [key]: value }));
    setErrors((old) => {
      const next = { ...old };
      delete next[key];
      return next;
    });
  }

  async function loadLunarYear(year: string) {
    set("lunarYear", year);
    if (!/^\d{4}$/.test(year)) {
      setMonths([]);
      return;
    }
    try {
      const response = await fetch(
        `/api/v1/admin/anniversaries/lunar-months?year=${year}`,
        {
          credentials: "same-origin",
          cache: "no-store",
          headers: { accept: "application/json" },
        },
      );
      if (!response.ok) throw new Error("bad status");
      const data = (await response.json()) as { months: LunarMonthData[] };
      setMonths(data.months);
      // 月份天数变了以后，日号夹回这个月里（月份和天数由服务端算）
      const first = data.months[0];
      if (
        first &&
        !data.months.some((option) => option.value === values.lunarMonthKey)
      ) {
        set("lunarMonthKey", first.value);
      }
    } catch {
      setMonths([]);
      toast.error("这一年的农历月份没能取回来，再试一次。");
    }
  }

  useEffect(() => {
    // 编辑已有的农历日子时，进入页面就把这一年的月份取回来，不能只显示当前那一个月。
    if (item?.calendarType === "lunar" && item.lunarYear) {
      queueMicrotask(() => void loadLunarYear(String(item.lunarYear)));
    }
    // 只在换另一条纪念日时重取；loadLunarYear 随每次渲染重建，不该因此反复请求。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    try {
      await apiSend<AnniversarySaved>("/api/v1/admin/anniversaries", {
        id: item?.id ?? null,
        title: values.title,
        calendarType: values.calendarType,
        anniversaryDate: lunar ? null : values.anniversaryDate,
        lunarYear: lunar ? Number(values.lunarYear) : null,
        lunarMonthKey: lunar ? values.lunarMonthKey : null,
        lunarDay: lunar ? Number(values.lunarDay) : null,
        note: values.note,
        coverUrl: values.coverUrl,
        kind: values.kind,
        repeatYearly: values.repeatYearly,
        isPrivate: values.isPrivate,
      });
      toast.success(item ? "纪念日已更新。" : "纪念日已创建。");
      router.push("/admin/anniversaries");
    } catch (cause) {
      if (cause instanceof ApiError) {
        setErrors(cause.fields);
        toast.error(cause.message);
      } else {
        toast.error(GENERIC_ERROR_MESSAGE);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 grid gap-5" data-js-only="">
      <label className="block text-sm font-medium">
        名称
        <input
          value={values.title}
          onChange={(event) => set("title", event.target.value)}
          maxLength={80}
          className={fieldClass}
        />
        {errors.title && (
          <span className="mt-1 block text-xs text-destructive">
            {errors.title}
          </span>
        )}
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          分类
          <select
            value={values.kind}
            onChange={(event) => set("kind", event.target.value)}
            className={fieldClass}
          >
            {ANNIVERSARY_KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
          {errors.kind && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.kind}
            </span>
          )}
        </label>
        <fieldset>
          <legend className="text-sm font-medium">历法</legend>
          <div className="mt-1 flex gap-4 text-sm">
            {(["solar", "lunar"] as const).map((value) => (
              <label key={value} className="flex min-h-11 items-center gap-1.5">
                <input
                  type="radio"
                  name="calendarType"
                  value={value}
                  checked={values.calendarType === value}
                  onChange={() => set("calendarType", value)}
                  className="accent-pink-dark"
                />
                {value === "solar" ? "公历" : "农历"}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {!lunar ? (
        <label className="block text-sm font-medium">
          日期
          <input
            type="date"
            value={values.anniversaryDate}
            onChange={(event) => set("anniversaryDate", event.target.value)}
            className={fieldClass}
          />
          {errors.anniversaryDate && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.anniversaryDate}
            </span>
          )}
        </label>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-sm font-medium">
            农历年份
            <input
              type="number"
              value={values.lunarYear}
              onChange={(event) => void loadLunarYear(event.target.value)}
              placeholder="2020"
              className={fieldClass}
            />
            {errors.lunarYear && (
              <span className="mt-1 block text-xs text-destructive">
                {errors.lunarYear}
              </span>
            )}
          </label>
          <label className="block text-sm font-medium">
            农历月份
            <select
              value={values.lunarMonthKey}
              onChange={(event) => set("lunarMonthKey", event.target.value)}
              className={fieldClass}
            >
              {months.length === 0 && (
                <option value={values.lunarMonthKey}>
                  {values.lunarMonthKey}
                </option>
              )}
              {months.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {errors.lunarMonthKey && (
              <span className="mt-1 block text-xs text-destructive">
                {errors.lunarMonthKey}
              </span>
            )}
          </label>
          <label className="block text-sm font-medium">
            农历日
            <select
              value={values.lunarDay}
              onChange={(event) => set("lunarDay", event.target.value)}
              className={fieldClass}
            >
              {Array.from({ length: days }, (_, index) => index + 1).map(
                (day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ),
              )}
            </select>
            {errors.lunarDay && (
              <span className="mt-1 block text-xs text-destructive">
                {errors.lunarDay}
              </span>
            )}
          </label>
        </div>
      )}

      <label className="block text-sm font-medium">
        封面图片地址（可留空）
        <input
          value={values.coverUrl}
          onChange={(event) => set("coverUrl", event.target.value)}
          maxLength={500}
          className={fieldClass}
        />
        {errors.coverUrl && (
          <span className="mt-1 block text-xs text-destructive">
            {errors.coverUrl}
          </span>
        )}
      </label>

      <label className="block text-sm font-medium">
        这一天的故事
        <textarea
          rows={6}
          maxLength={8000}
          value={values.note}
          onChange={(event) => set("note", event.target.value)}
          className={fieldClass}
        />
        {errors.note && (
          <span className="mt-1 block text-xs text-destructive">
            {errors.note}
          </span>
        )}
      </label>

      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={values.repeatYearly}
            onChange={(event) => set("repeatYearly", event.target.checked)}
            className="size-4 accent-pink-dark"
          />
          每年重复
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={values.isPrivate}
            onChange={(event) => set("isPrivate", event.target.checked)}
            className="size-4 accent-pink-dark"
          />
          私密（只给两个人看）
        </label>
      </div>

      <div>
        <Button type="submit" disabled={busy} className="rounded-full px-5">
          {busy ? "正在保存…" : item ? "保存这个日子" : "创建这个日子"}
        </Button>
      </div>
    </form>
  );
}
