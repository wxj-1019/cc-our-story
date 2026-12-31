"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Dices, Shuffle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiGet, apiSend } from "@/lib/client-api";
import type {
  TarotReadingData,
  TarotReadingResponse,
  TarotReadingSaved,
  TarotShuffleData,
  TarotSpreadData,
} from "@/lib/api-types";
import { TarotCard } from "./tarot-card";
import { TarotFan } from "./tarot-fan";
import { TarotReadingView } from "./tarot-reading-view";

/** 问题最多写多少字（和后端一致）。 */
const QUESTION_MAX = 200;

type Stage = "ask" | "pick" | "result";

type TarotDrawPanelProps = {
  spreads: TarotSpreadData[];
  aiEnabled: boolean;
};

/**
 * 抽牌的流程：写下问题、选牌阵 → 洗牌 → 从扇形牌堆里点够牌 → 翻牌 → 读牌义。
 * 牌序在洗牌时就定在服务器上，点的是位置；所以点选和翻牌是两个请求，中间不能换牌阵。
 */
export function TarotDrawPanel({ spreads, aiEnabled }: TarotDrawPanelProps) {
  const router = useRouter();
  const resultRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>("ask");
  const [question, setQuestion] = useState("");
  const [spreadKey, setSpreadKey] = useState(spreads[0]?.key ?? "single");
  const [shuffle, setShuffle] = useState<TarotShuffleData | null>(null);
  const [picks, setPicks] = useState<number[]>([]);
  const [reading, setReading] = useState<TarotReadingData | null>(null);
  const [busy, setBusy] = useState<"shuffle" | "draw" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const spread = spreads.find((item) => item.key === spreadKey) ?? spreads[0];
  const needed = spread?.positions.length ?? 1;
  const full = picks.length >= needed;

  function reset() {
    setShuffle(null);
    setPicks([]);
    setReading(null);
    setFailure(null);
    setStage("ask");
  }

  async function shuffleCards(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    if (question.trim().length > QUESTION_MAX) {
      setFailure(`问题不能超过 ${QUESTION_MAX} 个字。`);
      return;
    }

    setBusy("shuffle");
    setFailure(null);
    try {
      const result = await apiSend<TarotShuffleData>(
        "/api/v1/tarot/shuffles",
        {},
      );
      // 一张牌都没摊开等于没洗成：按「这副牌不在了」处理，给出重新洗牌。
      setShuffle(result.cardCount > 0 ? result : null);
      setPicks([]);
      setReading(null);
      setStage("pick");
    } catch (cause) {
      setFailure(message(cause));
    } finally {
      setBusy(null);
    }
  }

  // 帮行动不便或者不想挑的人点牌：在剩下的牌里随机补满空位；翻不翻仍由人决定。
  function pickForMe() {
    const free = Array.from(
      { length: shuffle?.cardCount ?? 0 },
      (_, index) => index,
    ).filter((index) => !picks.includes(index));
    const chosen: number[] = [];
    while (chosen.length < needed - picks.length && free.length > 0) {
      chosen.push(...free.splice(Math.floor(Math.random() * free.length), 1));
    }
    setPicks((old) => [...old, ...chosen]);
  }

  async function reveal() {
    if (!shuffle || !full || busy) return;
    setBusy("draw");
    setFailure(null);
    try {
      const saved = await apiSend<TarotReadingSaved>("/api/v1/tarot/readings", {
        shuffleId: shuffle.shuffleId,
        question: question.trim(),
        spread: spreadKey,
        picks,
      });
      const result = await apiGet<TarotReadingResponse>(
        `/api/v1/tarot/readings/${saved.id}`,
      );
      setReading(result.reading);
      setShuffle(null);
      setStage("result");
      // 下面的历史和统计跟着多出这一次
      router.refresh();
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (cause) {
      setFailure(message(cause));
      // 这副牌已经用掉或者放得太久：回不到点牌那一步，只能重新洗牌
      if (cause instanceof ApiError && cause.status === 409) setShuffle(null);
    } finally {
      setBusy(null);
    }
  }

  if (stage === "result" && reading) {
    return (
      <div className="scroll-mt-24 outline-none" ref={resultRef} tabIndex={-1}>
        <p role="status" className="sr-only">
          牌已翻开。
        </p>
        <TarotReadingView reading={reading} aiEnabled={aiEnabled} reveal />
        <div className="mt-8 text-center">
          <Button variant="outline" className="rounded-full" onClick={reset}>
            <Shuffle data-icon="inline-start" aria-hidden="true" />
            再占一次
          </Button>
        </div>
      </div>
    );
  }

  if (stage === "pick" && spread) {
    return (
      <div data-slot="tarot-pick-stage">
        <div aria-live="polite" className="sr-only">
          {full
            ? `已选满 ${needed} 张，可以翻牌了。`
            : picks.length > 0
              ? `已选 ${picks.length} 张，还差 ${needed - picks.length} 张。`
              : ""}
        </div>

        <p className="text-center text-sm text-muted-foreground">
          {question.trim() ? (
            <>
              问的是：
              <span className="text-foreground">「{question.trim()}」</span>
            </>
          ) : (
            "没有写问题，就当看看提示。"
          )}
          <span className="ml-2">
            {spread.name} · {spread.positions.join(" / ")}
          </span>
        </p>

        <div
          className="tarot-slots mt-5"
          style={{ "--tarot-slots": needed } as CSSProperties}
          aria-hidden="true"
        >
          {spread.positions.map((position, index) => (
            <div className="tarot-slot" key={position}>
              <span className="tarot-slot-label">{position}</span>
              {picks[index] === undefined ? (
                <div className="tarot-slot-empty" />
              ) : (
                <TarotCard flipped={false} face={null} />
              )}
            </div>
          ))}
        </div>

        {shuffle ? (
          <TarotFan
            count={shuffle.cardCount}
            picked={picks}
            onPick={(position) => setPicks((old) => [...old, position])}
            disabled={busy !== null || full}
            autoFocus
          />
        ) : (
          <p className="mt-8 text-center text-sm text-muted-foreground">
            这副牌已经不在了，重新洗一次吧。
          </p>
        )}

        {failure && (
          <p role="alert" className="mt-4 text-center text-sm text-destructive">
            {failure}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {shuffle ? (
            <>
              <Button
                variant="outline"
                className="rounded-full"
                onClick={pickForMe}
                disabled={busy !== null || full}
              >
                <Dices data-icon="inline-start" aria-hidden="true" />
                帮我选
              </Button>
              <Button
                onClick={reveal}
                disabled={busy !== null || !full}
                aria-describedby="tarot-reveal-hint"
              >
                <Sparkles data-icon="inline-start" aria-hidden="true" />
                {busy === "draw" ? "翻牌中…" : "翻牌"}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              className="rounded-full"
              onClick={() => shuffleCards()}
              disabled={busy !== null}
            >
              <Shuffle data-icon="inline-start" aria-hidden="true" />
              重新洗牌
            </Button>
          )}
          <Button
            variant="ghost"
            className="rounded-full"
            onClick={reset}
            disabled={busy !== null}
          >
            换个问题
          </Button>
        </div>
        <p
          id="tarot-reveal-hint"
          className="mt-3 text-center text-xs text-muted-foreground"
        >
          {full
            ? "点「翻牌」看牌面。"
            : `从下面 ${shuffle?.cardCount ?? 0} 张里点 ${needed} 张。`}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={shuffleCards} aria-label="抽牌" data-js-only="" noValidate>
      <fieldset
        className="grid gap-6 sm:grid-cols-[1fr_auto] sm:items-start"
        disabled={busy !== null}
      >
        <div className="min-w-0">
          <label
            htmlFor="tarot-question"
            className="text-sm font-medium text-foreground"
          >
            想问什么？
            <span className="ml-1 font-normal text-muted-foreground">
              可以不写
            </span>
          </label>
          <textarea
            id="tarot-question"
            className="mt-2 flex field-sizing-content min-h-20 w-full resize-none rounded-xl border border-border bg-background px-3.5 py-2.5 text-base transition-[border-color,box-shadow] duration-200 outline-none placeholder:text-muted-foreground focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm"
            placeholder="比如：新的一年，我们的关系会怎么走？"
            maxLength={QUESTION_MAX + 50}
            rows={2}
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              setFailure(null);
            }}
            aria-describedby="tarot-question-hint"
            aria-invalid={question.trim().length > QUESTION_MAX}
          />
          <p
            id="tarot-question-hint"
            className="mt-1.5 text-xs text-muted-foreground"
          >
            {question.trim().length > QUESTION_MAX
              ? `问题不能超过 ${QUESTION_MAX} 个字，现在 ${question.trim().length} 个。`
              : `${question.trim().length} / ${QUESTION_MAX}`}
          </p>
        </div>

        <fieldset className="min-w-0 sm:w-60">
          <legend className="text-sm font-medium text-foreground">牌阵</legend>
          <div className="mt-2 grid gap-2">
            {spreads.map((item) => {
              const selected = item.key === spreadKey;
              return (
                // 原生的单选：方向键在牌阵之间走、读屏报「已选中」；样式画在 label 上。
                <label
                  key={item.key}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 text-sm transition-[background-color,border-color,box-shadow] duration-200 has-[:focus-visible]:border-pink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pink",
                    selected
                      ? "border-pink/60 bg-pink-softer text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  <input
                    type="radio"
                    name="tarot-spread"
                    value={item.key}
                    checked={selected}
                    onChange={() => setSpreadKey(item.key)}
                    className="sr-only"
                  />
                  <span>
                    <span className="font-medium">{item.name}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {item.positions.join(" · ")}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </fieldset>

      {failure && (
        <p role="alert" className="mt-4 text-center text-sm text-destructive">
          {failure}
        </p>
      )}

      <div className="mt-6 text-center">
        <Button type="submit" disabled={busy !== null}>
          <Shuffle data-icon="inline-start" aria-hidden="true" />
          {busy === "shuffle" ? "洗牌中…" : "洗牌"}
        </Button>
      </div>
    </form>
  );
}

function message(cause: unknown): string {
  return cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE;
}
