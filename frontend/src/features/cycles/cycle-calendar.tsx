"use client";

import {
  BookHeart,
  ChevronLeft,
  ChevronRight,
  Heart,
  PenLine,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { useHydrated } from "@/lib/use-hydrated";
import type {
  CycleCalendarPayload,
  CycleDayPayload,
  CycleFormOptionsData,
  CycleLogPayload,
} from "@/lib/api-types";
import { CycleDayEditor } from "./cycle-day-editor";
import { cyclesHref, monthParts, shortDay } from "./cycle-text";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

/**
 * 花信月历：格子按阶段着色，点一天看它的记录，再补充这一天。
 * 翻月、选年月走接口，失败可以重试；没有脚本时月历照样读得到，翻月是普通的链接。
 */
export function CycleCalendar({
  initialMonth,
  options,
  page,
}: {
  initialMonth: CycleCalendarPayload;
  options: CycleFormOptionsData;
  page: number;
}) {
  const hydrated = useHydrated();
  const [month, setMonth] = useState(initialMonth);
  const [selected, setSelected] = useState(initialMonth.today);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const editorTitleRef = useRef<HTMLHeadingElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);

  const selectedDay =
    month.days.find((day) => day.date === selected) ??
    month.days.find((day) => day.isToday) ??
    month.days[0];
  const previous = monthParts(month.previousMonth);
  const next = monthParts(month.nextMonth);
  const years = Array.from(
    { length: month.maximumYear - month.minimumYear + 1 },
    (_, index) => month.minimumYear + index,
  );

  useEffect(() => {
    if (!editing || !selectedDay) return;
    const frame = requestAnimationFrame(() => {
      editorTitleRef.current?.scrollIntoView?.({ block: "center" });
      editorTitleRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [editing, selectedDay]);

  async function load(
    year: number,
    monthNumber: number,
    preferredDate?: string,
  ) {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/v1/cycles/calendar?year=${year}&month=${monthNumber}`,
        {
          credentials: "same-origin",
          cache: "no-store",
          headers: { accept: "application/json" },
        },
      );
      if (!response.ok)
        throw new ApiError(response.status, GENERIC_ERROR_MESSAGE);
      const payload = (await response.json()) as CycleCalendarPayload;
      setMonth(payload);
      setSelected(
        preferredDate ??
          (payload.days.some((day) => day.isToday)
            ? payload.today
            : (payload.days[0]?.date ?? payload.today)),
      );
      setEditing(false);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setLoading(false);
    }
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!selectedDay) return;
    const current = month.days.findIndex(
      (day) => day.date === selectedDay.date,
    );
    if (current < 0) return;

    let next = current;
    const weekday = new Date(`${selectedDay.date}T00:00:00`).getDay();
    const mondayFirst = (weekday + 6) % 7;
    switch (event.key) {
      case "ArrowLeft":
        next = current - 1;
        break;
      case "ArrowRight":
        next = current + 1;
        break;
      case "ArrowUp":
        next = current - 7;
        break;
      case "ArrowDown":
        next = current + 7;
        break;
      case "Home":
        next = current - mondayFirst;
        break;
      case "End":
        next = current + (6 - mondayFirst);
        break;
      default:
        return;
    }

    const bounded = Math.max(0, Math.min(month.days.length - 1, next));
    if (bounded === current) return;
    event.preventDefault();
    const date = month.days[bounded].date;
    setSelected(date);
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>(`[data-cycle-day="${date}"]`)
        ?.focus();
    });
  }

  return (
    <section aria-labelledby="cycle-calendar-title" className="mt-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs tracking-[0.2em] text-muted-foreground">
            CALENDAR
          </p>
          <h2 id="cycle-calendar-title" className="mt-1 font-serif text-2xl">
            日历
          </h2>
        </div>
        {hydrated && (
          <div
            className="flex flex-wrap items-center gap-2 text-sm"
            aria-label="切换日历月份"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="上一个月"
              disabled={loading}
              onClick={() => void load(previous.year, previous.month)}
              className="rounded-full"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </Button>
            <select
              aria-label="选择年份"
              key={month.year}
              defaultValue={month.year}
              disabled={loading}
              onChange={(event) =>
                void load(Number(event.target.value), month.month)
              }
              className="min-h-11 rounded-full border border-border bg-card px-3 py-2 text-base md:text-sm"
            >
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
            <select
              aria-label="选择月份"
              key={`${month.year}-${month.month}`}
              defaultValue={month.month}
              disabled={loading}
              onChange={(event) =>
                void load(month.year, Number(event.target.value))
              }
              className="min-h-11 rounded-full border border-border bg-card px-3 py-2 text-base md:text-sm"
            >
              {Array.from({ length: 12 }, (_, index) => index + 1).map(
                (value) => (
                  <option key={value} value={value}>
                    {value} 月
                  </option>
                ),
              )}
            </select>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="下一个月"
              disabled={loading}
              onClick={() => void load(next.year, next.month)}
              className="rounded-full"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => {
                const today = monthParts(month.today);
                void load(today.year, today.month);
              }}
              className="rounded-full"
            >
              回到今天
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setHelpOpen(true)}
              className="rounded-full"
            >
              <BookHeart className="size-4" aria-hidden="true" />
              周期说明
            </Button>
          </div>
        )}
        <noscript>
          <nav
            className="flex gap-2 text-sm"
            aria-label="切换日历月份（无脚本）"
          >
            <a href={cyclesHref(previous.year, previous.month, page)}>
              上一个月
            </a>
            <a href={cyclesHref(next.year, next.month, page)}>下一个月</a>
          </nav>
        </noscript>
      </header>

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}{" "}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => void load(month.year, month.month)}
          >
            重试
          </button>
        </p>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="rounded-3xl border border-border bg-card p-4 shadow-card-sm sm:p-5">
          <div
            className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground"
            aria-hidden="true"
          >
            {WEEKDAYS.map((weekday) => (
              <span key={weekday}>{weekday}</span>
            ))}
          </div>
          <div
            role="group"
            aria-label="花信月历"
            className="mt-2 grid grid-cols-7 gap-1"
            onKeyDown={moveWithKeyboard}
          >
            {month.days.map((day) => (
              <DayCell
                key={day.date}
                day={day}
                selected={selectedDay?.date === day.date}
                interactive={hydrated}
                onSelect={() => {
                  setSelected(day.date);
                  setEditing(false);
                }}
              />
            ))}
          </div>
          <div
            className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[0.68rem] text-muted-foreground"
            aria-label="图例"
          >
            {options.phases.map((phase) => (
              <span key={phase.slug} className="inline-flex items-center gap-1">
                <i
                  aria-hidden="true"
                  className={`phase-${phase.slug} inline-block size-2 rounded-full`}
                />
                {phase.name}
              </span>
            ))}
          </div>
        </div>

        <aside
          className="rounded-3xl border border-border bg-surface-soft p-5"
          aria-live="polite"
        >
          {selectedDay && (
            <>
              <header>
                <p className="text-xs text-muted-foreground">
                  {shortDay(selectedDay.date)}
                </p>
                <h3 className="mt-1 font-serif text-xl">
                  {selectedDay.phaseName}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {selectedDay.phaseHint}
                </p>
              </header>
              {selectedDay.record && (
                <div className="mt-3 rounded-2xl bg-card p-3 text-sm">
                  <strong>{selectedDay.record.range}</strong>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {selectedDay.record.summary}
                  </p>
                </div>
              )}
              {selectedDay.logs.length > 0 ? (
                <ol className="mt-3 grid gap-2">
                  {selectedDay.logs.map((log, index) => (
                    <LogItem key={`${log.recordedAt}-${index}`} log={log} />
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">
                  这一天还没有补充记录。
                </p>
              )}
              {hydrated && (
                <Button
                  ref={editButtonRef}
                  type="button"
                  variant="outline"
                  disabled={selectedDay.isFuture}
                  onClick={() => setEditing(true)}
                  className="mt-4 rounded-full"
                >
                  <PenLine className="size-4" aria-hidden="true" />
                  补充这一天
                </Button>
              )}
            </>
          )}
        </aside>
      </div>

      {editing && selectedDay && (
        <CycleDayEditor
          date={selectedDay.date}
          options={options}
          titleRef={editorTitleRef}
          onSaved={() => {
            setEditing(false);
            void load(month.year, month.month, selectedDay.date);
          }}
          onCancel={() => {
            setEditing(false);
            requestAnimationFrame(() => editButtonRef.current?.focus());
          }}
        />
      )}

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>月历上的名词</DialogTitle>
          </DialogHeader>
          <dl className="grid gap-3">
            {options.phases.map((phase) => (
              <div key={phase.slug}>
                <dt className="text-sm font-medium">{phase.name}</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {phase.hint}
                </dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function DayCell({
  day,
  selected,
  interactive,
  onSelect,
}: {
  day: CycleDayPayload;
  selected: boolean;
  interactive: boolean;
  onSelect: () => void;
}) {
  const className = `phase-${day.phase} flex min-h-12 flex-col items-center justify-center rounded-xl border px-0.5 py-1 text-center text-xs transition-colors ${
    day.inMonth ? "font-medium" : "font-normal text-muted-foreground"
  } ${selected ? "border-pink ring-2 ring-pink/40" : "border-transparent"} ${
    day.isToday ? "font-semibold" : ""
  } ${interactive ? "cursor-pointer hover:border-pink/60" : "cursor-default"}`;
  const label = `${shortDay(day.date)}${day.isToday ? "，今天" : ""}，${day.phaseName}${
    day.periodStart ? "，经期开始" : ""
  }${day.periodEnd ? "，经期结束" : ""}${day.expectedStart ? "，预计开始" : ""}${
    day.logs.length > 0 ? `，${day.logs.length} 条补充` : ""
  }${day.jointRecord ? "，两个人都记过" : ""}`;
  const content = (
    <>
      <span className="tabular-nums">{day.day}</span>
      {/* 标记一律用小圆点和小图标，不写文字：按钮的读屏名称已经把这些信息说全了，
          写成文字反而会和按钮的可访问名称对不上。 */}
      <span className="mt-0.5 flex h-2 items-center gap-1" aria-hidden="true">
        {day.periodStart && <i className="size-1.5 rounded-full bg-pink" />}
        {day.periodEnd && (
          <i className="size-1.5 rounded-full border border-pink" />
        )}
        {day.expectedStart && (
          <i className="size-1.5 rounded-full border border-dashed border-pink" />
        )}
        {day.logs.length > 0 && !day.periodStart && !day.periodEnd && (
          <i className="size-1 rounded-full bg-muted-foreground" />
        )}
        {day.jointRecord && (
          <span className="flex gap-0.5">
            <i className="size-1 rounded-full bg-pink" />
            <i className="size-1 rounded-full bg-pink" />
          </span>
        )}
        {day.logs.some((log) => log.isIntimate) && (
          <Heart className="size-2.5 text-pink" aria-hidden="true" />
        )}
      </span>
    </>
  );

  if (!interactive) {
    return (
      <span aria-label={label} className={className}>
        {content}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-cycle-day={day.date}
      tabIndex={selected ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
      className={className}
    >
      {content}
    </button>
  );
}

function LogItem({ log }: { log: CycleLogPayload }) {
  const facts = [
    log.flowName !== "未填" ? log.flowName : "",
    log.moodName !== "未填" ? log.moodName : "",
    log.pain > 0 ? log.painName : "",
    ...log.symptomNames,
  ].filter(Boolean);
  return (
    <li className="rounded-2xl bg-card p-3 text-xs leading-relaxed">
      {facts.length > 0 && <p>{facts.join(" · ")}</p>}
      {log.note && <p className="mt-1">{log.note}</p>}
      {log.isIntimate && (
        <p className="mt-1 text-muted-foreground">
          亲密 {log.intimacyCount} 次 · {log.protectionName} · {log.outcomeName}
        </p>
      )}
      <p className="mt-1 text-muted-foreground">
        {log.recordedBy} · {log.recordedAtText}
      </p>
    </li>
  );
}
