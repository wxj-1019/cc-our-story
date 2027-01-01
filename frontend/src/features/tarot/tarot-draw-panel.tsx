"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { Dices, Shuffle, Sparkles, Undo2, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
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
import { RitualAtmosphere } from "./tarot-ritual-atmosphere";
import styles from "./tarot-ritual.module.css";

/** 问题最多写多少字（和后端一致）。 */
const QUESTION_MAX = 200;

type Stage = "ask" | "pick" | "result";

type TarotDrawPanelProps = {
  spreads: TarotSpreadData[];
  aiEnabled: boolean;
};

const STAGES = [
  { key: "ask", number: "01", label: "静心提问" },
  { key: "pick", number: "02", label: "凭直觉选牌" },
  { key: "result", number: "03", label: "翻牌解读" },
] as const;

/** 牌阵对应的星位图：单星环或三星连线，只作装饰，不参与 radio 的可访问名称。 */
function SpreadGlyph({ count }: { count: number }) {
  const single = count === 1;
  return (
    <span className={styles.spreadGlyph} data-spread-glyph aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none">
        {single ? (
          <circle cx="32" cy="32" r="15" className={styles.spreadGlyphLine} />
        ) : (
          <path d="M14 44 32 20 50 44Z" className={styles.spreadGlyphLine} />
        )}
        {(single
          ? [[32, 32]]
          : [
              [14, 44],
              [32, 20],
              [50, 44],
            ]
        ).map(([cx, cy]) => (
          <circle
            key={`${cx}-${cy}`}
            cx={cx}
            cy={cy}
            r="5"
            className={styles.spreadGlyphStar}
          />
        ))}
      </svg>
    </span>
  );
}

/** 牌桌自己的标题与进度；三个阶段共用，切换时不再卸掉一整层纸面。 */
function StageHeader({ stage }: { stage: Stage }) {
  const copy = {
    ask: {
      kicker: "QUESTION RITUAL",
      title: "静心提问",
      description: "不用把问题想得周全，先让心静下来。",
    },
    pick: {
      kicker: "CARD SELECTION",
      title: "凭直觉选牌",
      description: "不必分析牌背，凭第一感觉选就好。",
    },
    result: {
      kicker: "REVELATION",
      title: "此刻的牌面",
      description: "把牌面当作此刻的一面镜子，慢慢看，不急着下结论。",
    },
  }[stage];

  return (
    <CardHeader key={stage} className={styles.header}>
      <ol className={styles.steps} aria-label="占卜进度">
        {STAGES.map((item) => (
          <li
            key={item.key}
            className={styles.step}
            data-active={item.key === stage ? "" : undefined}
            aria-current={item.key === stage ? "step" : undefined}
          >
            <span className={styles.stepNumber} aria-hidden="true">
              {item.number}
            </span>
            <span>{item.label}</span>
          </li>
        ))}
      </ol>
      <p className={styles.stageKicker} data-stage-kicker aria-hidden="true">
        {copy.kicker}
      </p>
      <h2 id="tarot-stage-title" className={styles.stageTitle}>
        {copy.title}
      </h2>
      <CardDescription className={styles.stageDescription}>
        {copy.description}
      </CardDescription>
    </CardHeader>
  );
}

/**
 * 抽牌的流程：写下问题、选牌阵 → 洗牌 → 从扇形牌堆里点够牌 → 翻牌 → 读牌义。
 * 牌序在洗牌时就定在服务器上，点的是位置；所以点选和翻牌是两个请求，中间不能换牌阵。
 */
export function TarotDrawPanel({ spreads, aiEnabled }: TarotDrawPanelProps) {
  const router = useRouter();
  const resultRef = useRef<HTMLDivElement>(null);
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const focusAfterReset = useRef(false);
  const [stage, setStage] = useState<Stage>("ask");
  const [question, setQuestion] = useState("");
  const [spreadKey, setSpreadKey] = useState(spreads[0]?.key ?? "single");
  const [shuffle, setShuffle] = useState<TarotShuffleData | null>(null);
  const [picks, setPicks] = useState<number[]>([]);
  const [reading, setReading] = useState<TarotReadingData | null>(null);
  /** POST 已保存、GET 没读成时只记住 id；重试读取，绝不重复创建。 */
  const [savedId, setSavedId] = useState<number | null>(null);
  const [busy, setBusy] = useState<"shuffle" | "draw" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const spread = spreads.find((item) => item.key === spreadKey) ?? spreads[0];
  const needed = spread?.positions.length ?? 1;
  const full = Boolean(shuffle) && picks.length >= needed;

  useEffect(() => {
    if (stage !== "ask" || !focusAfterReset.current) return;
    focusAfterReset.current = false;
    questionRef.current?.focus();
  }, [stage]);

  function reset() {
    focusAfterReset.current = true;
    setShuffle(null);
    setPicks([]);
    setReading(null);
    setSavedId(null);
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
      setSavedId(null);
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

  function undoLast() {
    if (busy || savedId !== null) return;
    setPicks((old) => old.slice(0, -1));
    setFailure(null);
  }

  async function reveal() {
    if (!shuffle || !full || busy) return;
    setBusy("draw");
    setFailure(null);
    let id = savedId;
    try {
      if (id === null) {
        const saved = await apiSend<TarotReadingSaved>(
          "/api/v1/tarot/readings",
          {
            shuffleId: shuffle.shuffleId,
            question: question.trim(),
            spread: spreadKey,
            picks,
          },
        );
        id = saved.id;
        setSavedId(id);
      }
      const result = await apiGet<TarotReadingResponse>(
        `/api/v1/tarot/readings/${id}`,
      );
      setReading(result.reading);
      setShuffle(null);
      setSavedId(null);
      setStage("result");
      // 下面的历史和统计跟着多出这一次
      router.refresh();
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (cause) {
      if (id !== null) {
        setFailure(
          "这一次占卜已经保存，只是暂时没能读取牌面。点「重新读取牌面」再试一次。",
        );
        // 历史里已经能看到这次记录，不需要再洗一副。
        router.refresh();
      } else {
        setFailure(message(cause));
        // 这副牌已经用掉或者放得太久：旧选择和提示也不能留在原地。
        if (cause instanceof ApiError && cause.status === 409) {
          setShuffle(null);
          setPicks([]);
        }
      }
    } finally {
      setBusy(null);
    }
  }

  if (stage === "result" && reading) {
    return (
      <>
        <StageHeader stage={stage} />
        <CardContent key={`content-${stage}`} className={styles.stageBody}>
          <div
            className={styles.result}
            ref={resultRef}
            tabIndex={-1}
            role="region"
            aria-labelledby="tarot-stage-title"
          >
            <p role="status" className="sr-only">
              牌已翻开。
            </p>
            <TarotReadingView reading={reading} aiEnabled={aiEnabled} reveal />
            <div className="mt-8 text-center">
              <Button
                variant="outline"
                className="rounded-full"
                onClick={reset}
              >
                <Shuffle data-icon="inline-start" aria-hidden="true" />
                再占一次
              </Button>
            </div>
          </div>
        </CardContent>
      </>
    );
  }

  if (stage === "pick" && spread) {
    return (
      <>
        <StageHeader stage={stage} />
        <CardContent key={`content-${stage}`} className={styles.stageBody}>
          <div
            data-slot="tarot-pick-stage"
            className={styles.pickStage}
            data-revealing={busy === "draw" ? "" : undefined}
          >
            <div aria-live="polite" className="sr-only">
              {shuffle && full
                ? `已选满 ${needed} 张，可以翻牌了。`
                : picks.length > 0
                  ? `已选 ${picks.length} 张，还差 ${needed - picks.length} 张。`
                  : ""}
            </div>

            <div className={styles.pickSummary}>
              <p className={styles.questionEcho} title={question.trim()}>
                {question.trim()
                  ? `「${question.trim()}」`
                  : "没有写问题，就当看看提示。"}
              </p>
              <p className={styles.pickSpread}>
                {spread.name} · {spread.positions.join(" / ")}
              </p>
            </div>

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
                    <span
                      data-slot="tarot-slot-card"
                      className={styles.slotCard}
                      style={{ "--slot-index": index } as CSSProperties}
                    >
                      <TarotCard flipped={false} face={null} />
                    </span>
                  )}
                </div>
              ))}
            </div>

            {shuffle ? (
              <>
                <p className={styles.fanGesture}>左右滑动牌堆，凭直觉点一张</p>
                <TarotFan
                  count={shuffle.cardCount}
                  picked={picks}
                  onPick={(position) => {
                    if (busy || full || savedId !== null) return;
                    setPicks((old) =>
                      old.length >= needed || old.includes(position)
                        ? old
                        : [...old, position],
                    );
                  }}
                  disabled={busy !== null || full || savedId !== null}
                  autoFocus
                />
              </>
            ) : (
              <p className="mt-8 text-center text-sm text-muted-foreground">
                这副牌已经不在了，重新洗一次吧。
              </p>
            )}

            {failure && (
              <p role="alert" className={styles.failure}>
                {failure}
              </p>
            )}

            <div className={styles.pickActions}>
              {shuffle ? (
                <>
                  <Button
                    variant="ghost"
                    className="rounded-full"
                    onClick={undoLast}
                    disabled={
                      busy !== null || picks.length === 0 || savedId !== null
                    }
                  >
                    <Undo2 data-icon="inline-start" aria-hidden="true" />
                    撤回上一张
                  </Button>
                  <Button
                    variant="outline"
                    className="rounded-full"
                    onClick={pickForMe}
                    disabled={busy !== null || full || savedId !== null}
                  >
                    <Dices data-icon="inline-start" aria-hidden="true" />
                    帮我选
                  </Button>
                  <Button
                    className={styles.revealAction}
                    onClick={reveal}
                    disabled={busy !== null || !full}
                    aria-describedby="tarot-reveal-hint"
                  >
                    <Sparkles data-icon="inline-start" aria-hidden="true" />
                    {busy === "draw"
                      ? savedId !== null
                        ? "读取中…"
                        : "翻牌中…"
                      : savedId !== null
                        ? "重新读取牌面"
                        : "翻牌"}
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
            {shuffle && (
              <p id="tarot-reveal-hint" className={styles.revealHint}>
                {full
                  ? savedId !== null
                    ? "记录已经保存，可以重新读取牌面。"
                    : "牌已选齐，点「翻牌」看牌面。"
                  : `从上方牌堆里再选 ${needed - picks.length} 张。`}
              </p>
            )}
          </div>
        </CardContent>
      </>
    );
  }

  return (
    <>
      <StageHeader stage="ask" />
      <CardContent
        key={`content-${stage}`}
        className={`${styles.stageBody} ${styles.askStageBody}`}
      >
        <RitualAtmosphere />
        <form
          onSubmit={shuffleCards}
          aria-label="抽牌"
          className={styles.askForm}
          noValidate
        >
          <fieldset disabled={busy !== null} className={styles.formFields}>
            <div className={styles.questionField}>
              <label htmlFor="tarot-question" className={styles.fieldLabel}>
                想问什么？
                <span>可以不写</span>
              </label>
              <Textarea
                ref={questionRef}
                id="tarot-question"
                className={styles.questionInput}
                placeholder="比如：新的一年，我们的关系会怎么走？"
                maxLength={QUESTION_MAX + 50}
                rows={3}
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value);
                  setFailure(null);
                }}
                aria-describedby="tarot-question-hint"
                aria-invalid={question.trim().length > QUESTION_MAX}
              />
              <p id="tarot-question-hint" className={styles.questionHint}>
                <span>不必写得完整，一个念头也可以。</span>
                <span className="tabular-nums">
                  {question.trim().length > QUESTION_MAX
                    ? `问题不能超过 ${QUESTION_MAX} 个字，现在 ${question.trim().length} 个。`
                    : `${question.trim().length} / ${QUESTION_MAX}`}
                </span>
              </p>
            </div>

            <fieldset className={styles.spreadFieldset}>
              <legend className={styles.fieldLabel}>牌阵</legend>
              <div className={styles.spreadGrid}>
                {spreads.map((item) => {
                  const selected = item.key === spreadKey;
                  return (
                    // 原生的单选：方向键在牌阵之间走、读屏报「已选中」；样式画在 label 上。
                    <label
                      key={item.key}
                      className={styles.spreadOption}
                      data-selected={selected ? "" : undefined}
                    >
                      <input
                        type="radio"
                        name="tarot-spread"
                        value={item.key}
                        checked={selected}
                        onChange={() => setSpreadKey(item.key)}
                        className="sr-only"
                      />
                      <span className={styles.spreadTop}>
                        <span className={styles.spreadName}>{item.name}</span>
                        <span className={styles.spreadCount}>
                          {item.positions.length} 张
                        </span>
                      </span>
                      <SpreadGlyph count={item.positions.length} />
                      <span className={styles.spreadPositions}>
                        {item.positions.join(" · ")}
                      </span>
                      <span className={styles.spreadDescription}>
                        {item.description}
                      </span>
                    </label>
                  );
                })}
              </div>
              <p
                className={styles.selectedSpreadDescription}
                aria-live="polite"
              >
                {spread?.description}
              </p>
            </fieldset>
          </fieldset>

          {failure && (
            <p role="alert" className={styles.failure}>
              {failure}
            </p>
          )}

          <div className={styles.submitArea}>
            <Button
              type="submit"
              className={styles.primaryAction}
              disabled={busy !== null}
              aria-describedby="tarot-shuffle-hint"
            >
              <WandSparkles data-icon="inline-start" aria-hidden="true" />
              {busy === "shuffle" ? "洗牌中…" : "开始洗牌"}
            </Button>
            <p id="tarot-shuffle-hint" className={styles.submitHint}>
              {spread ? `${spread.name} · 将抽 ${needed} 张` : "选择一种牌阵"}
            </p>
          </div>

          {busy === "shuffle" && (
            <div
              className={styles.shuffleRitual}
              data-slot="tarot-shuffle-ritual"
              aria-hidden="true"
            >
              {[-18, 0, 18].map((angle, index) => (
                <span
                  className={styles.shuffleCard}
                  key={angle}
                  style={
                    {
                      "--shuffle-angle": `${angle}deg`,
                      "--shuffle-index": index,
                    } as CSSProperties
                  }
                >
                  <TarotCard flipped={false} face={null} />
                </span>
              ))}
            </div>
          )}
        </form>
      </CardContent>
    </>
  );
}

function message(cause: unknown): string {
  return cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE;
}
