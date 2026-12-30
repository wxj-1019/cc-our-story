"use client";

import { ListChecks } from "lucide-react";
import { useState, type FormEvent, type RefObject } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { CycleFormOptionsData, CycleWriteData } from "@/lib/api-types";
import { shortDay } from "./cycle-text";

type Module = "period" | "daily" | "intimacy";

const fieldClass =
  "min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink disabled:opacity-50 md:text-sm";

/**
 * 补充某一天：经期状况、当天的心情和亲密记录，三块各填各的，可以只填一块。
 * 「主要身体状况」和「其他身体状况」互斥（和旧页面一样）：选了一边，另一边就清空。
 */
export function CycleDayEditor({
  date,
  options,
  titleRef,
  onSaved,
  onCancel,
}: {
  date: string;
  options: CycleFormOptionsData;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [enabled, setEnabled] = useState<Record<Module, boolean>>({
    period: false,
    daily: false,
    intimacy: false,
  });
  const [flow, setFlow] = useState(0);
  const [pain, setPain] = useState(0);
  const [primary, setPrimary] = useState(0);
  const [secondary, setSecondary] = useState<number[]>([]);
  const [mood, setMood] = useState(0);
  const [note, setNote] = useState("");
  const [intimacyCount, setIntimacyCount] = useState(1);
  const [protection, setProtection] = useState(0);
  const [outcome, setOutcome] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function toggleModule(module: Module) {
    setEnabled((old) => ({ ...old, [module]: !old[module] }));
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!enabled.period && !enabled.daily && !enabled.intimacy) {
      setError("至少填写一项状态");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await apiSend<CycleWriteData>("/api/v1/cycles/days", {
        date,
        flow: enabled.period ? flow : 0,
        mood: enabled.daily ? mood : 0,
        pain: enabled.period ? pain : 0,
        // 主要身体状况和其他身体状况只会剩一边，另一边在勾选时已经清空
        symptoms: enabled.period
          ? [...secondary, ...(primary > 0 ? [primary] : [])]
          : [],
        note: enabled.daily ? note : "",
        isIntimate: enabled.intimacy,
        intimacyCount: enabled.intimacy ? intimacyCount : 1,
        intimacyProtection: enabled.intimacy ? protection : 0,
        intimacyOutcome: enabled.intimacy ? outcome : 0,
      });
      toast.success(`${shortDay(date)}新增了一条补充记录。`);
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-4 rounded-3xl border border-border bg-card p-5 shadow-card-sm"
      aria-labelledby="cycle-day-editor-title"
    >
      <header className="flex items-center gap-2">
        <ListChecks className="size-5 text-pink" aria-hidden="true" />
        <div>
          <h3
            ref={titleRef}
            tabIndex={-1}
            id="cycle-day-editor-title"
            className="font-serif text-xl"
          >
            补充这一天（{shortDay(date)}）
          </h3>
          <p className="text-xs text-muted-foreground">
            三块各填各的，可以只填一块；不填的那块不会写进记录。
          </p>
        </div>
      </header>

      <ModuleToggle
        title="经期记录"
        note="经量、不适程度与身体状况"
        checked={enabled.period}
        onChange={() => toggleModule("period")}
        controls="day-editor-period"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            经量
            <select
              value={flow}
              onChange={(event) => setFlow(Number(event.target.value))}
              className={fieldClass}
            >
              <option value={0}>未填</option>
              {options.flows.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            不适程度
            <select
              value={pain}
              onChange={(event) => setPain(Number(event.target.value))}
              className={fieldClass}
            >
              {options.painLevels.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            主要身体状况
            <select
              value={primary}
              onChange={(event) => {
                const value = Number(event.target.value);
                setPrimary(value);
                // 互斥靠清空而不是禁用：选了主要，其他那组就清空；勾了其他，主要这项就清空
                if (value > 0) setSecondary([]);
              }}
              className={fieldClass}
            >
              <option value={0}>未选择</option>
              {options.symptoms.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset disabled={primary > 0}>
            <legend className="text-sm">
              其他身体状况{" "}
              <small className="text-muted-foreground">可多选</small>
            </legend>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {options.symptoms.map((item) => (
                <label
                  key={item.value}
                  className="inline-flex min-h-11 items-center gap-1"
                >
                  <input
                    type="checkbox"
                    value={item.value}
                    checked={secondary.includes(item.value)}
                    onChange={(event) => {
                      setSecondary((old) =>
                        event.target.checked
                          ? [...old, item.value]
                          : old.filter((value) => value !== item.value),
                      );
                      if (event.target.checked) setPrimary(0);
                    }}
                    className="accent-pink-dark"
                  />
                  {item.name}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </ModuleToggle>

      <ModuleToggle
        title="日常记录"
        note="记录当天心情或写下一段描述"
        checked={enabled.daily}
        onChange={() => toggleModule("daily")}
        controls="day-editor-daily"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            心情
            <select
              value={mood}
              onChange={(event) => setMood(Number(event.target.value))}
              className={fieldClass}
            >
              <option value={0}>未填</option>
              {options.moods.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            想记录的话
            <textarea
              rows={3}
              maxLength={300}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="例如：下午休息后舒服了一些，想让你也知道"
              className={fieldClass}
            />
          </label>
        </div>
      </ModuleToggle>

      <ModuleToggle
        title="亲密记录"
        note="单独保存亲密互动与安全信息"
        checked={enabled.intimacy}
        onChange={() => toggleModule("intimacy")}
        controls="day-editor-intimacy"
        heart
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm">
            亲密次数
            <input
              type="number"
              min={1}
              max={20}
              value={intimacyCount}
              onChange={(event) => setIntimacyCount(Number(event.target.value))}
              className={fieldClass}
            />
          </label>
          <label className="grid gap-1 text-sm">
            安全措施
            <select
              value={protection}
              onChange={(event) => setProtection(Number(event.target.value))}
              className={fieldClass}
            >
              <option value={0}>未记录</option>
              {options.protections.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            结束方式
            <select
              value={outcome}
              onChange={(event) => setOutcome(Number(event.target.value))}
              className={fieldClass}
            >
              <option value={0}>未记录</option>
              {options.outcomes.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </ModuleToggle>

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          className="rounded-full"
        >
          取消
        </Button>
        <Button type="submit" disabled={busy} className="rounded-full">
          {busy ? "正在保存…" : "添加记录"}
        </Button>
      </div>
    </form>
  );
}

function ModuleToggle({
  title,
  note,
  checked,
  onChange,
  controls,
  heart = false,
  children,
}: {
  title: string;
  note: string;
  checked: boolean;
  onChange: () => void;
  controls: string;
  heart?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-4 rounded-2xl border border-border">
      <header className="flex items-center justify-between gap-2 p-3">
        <div>
          <h4 className="text-sm font-medium">{title}</h4>
          <p className="text-xs text-muted-foreground">{note}</p>
        </div>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={checked}
            onChange={onChange}
            aria-controls={controls}
            aria-expanded={checked}
            className="size-4 accent-pink-dark"
          />
          {heart ? "记录" : "填写"}
        </label>
      </header>
      <div
        id={controls}
        hidden={!checked}
        className="grid gap-3 border-t border-border p-3"
      >
        {children}
      </div>
    </section>
  );
}
