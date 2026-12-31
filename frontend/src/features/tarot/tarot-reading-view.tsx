"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "cn";
import type { TarotReadingData } from "@/lib/api-types";
import { TarotAiPanel } from "./tarot-ai-panel";
import { TarotCard, TarotFace } from "./tarot-card";

type TarotReadingViewProps = {
  reading: TarotReadingData;
  /** 现在有没有可用的模型通道：决定「写一段解读」的入口要不要出现。 */
  aiEnabled?: boolean;
  /** 刚抽完牌：牌从背面翻开（多张错开）。历史记录和详情页里直接是翻开的。 */
  reveal?: boolean;
  /** 历史列表里的缩略版：小牌 + 问题，不展开牌意和解读。 */
  compact?: boolean;
  className?: string;
};

/** 读屏听的一句话：「过去：愚者，逆位；现在：星星，正位」。 */
export function spreadSummary(reading: TarotReadingData): string {
  return reading.cards
    .map(
      (card) =>
        `${card.positionName}：${card.name}，${card.reversed ? "逆位" : "正位"}`,
    )
    .join("；");
}

const slots = (count: number) => ({ "--tarot-slots": count }) as CSSProperties;

/**
 * 一次占卜：牌阵里的牌、每个位置的牌意、综合小结，以及（有的话）AI 解读。
 * 牌面上的字不念给读屏听（它念的是每个位置的说明）：整副牌用一句 aria-hidden 收掉，另给一句摘要。
 */
export function TarotReadingView({
  reading,
  aiEnabled = false,
  reveal = false,
  compact = false,
  className,
}: TarotReadingViewProps) {
  // 刚抽完时先背面朝上，挂上后再翻开，样式里的过渡才会走一遍。
  const [flipped, setFlipped] = useState(!reveal);
  useEffect(() => {
    if (!reveal) return;
    const frame = requestAnimationFrame(() => setFlipped(true));
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  // 没有模型、也没写过解读：这一块整个不出现，页面只剩固定牌义。
  const showAi =
    !compact && (aiEnabled || reading.aiStatus !== "none" || !!reading.aiText);

  return (
    <div
      className={cn("tarot-reading", className)}
      data-slot="tarot-reading"
      data-compact={compact ? "" : undefined}
    >
      {reading.question && (
        <p className="text-center font-serif text-lg leading-snug text-foreground sm:text-xl">
          「{reading.question}」
        </p>
      )}

      <div
        className={cn("tarot-slots", compact ? "mt-3" : "mt-5")}
        style={slots(reading.cards.length)}
        aria-hidden="true"
      >
        {reading.cards.map((card, index) => (
          <div className="tarot-slot" key={card.position}>
            <span className="tarot-slot-label">{card.positionName}</span>
            <TarotCard
              flipped={flipped}
              reversed={card.reversed}
              delay={reveal ? index * 160 : 0}
              compact={compact}
              face={<TarotFace card={card} />}
            />
          </div>
        ))}
      </div>
      <p className="sr-only">{spreadSummary(reading)}</p>

      {compact ? null : (
        <>
          <dl className="tarot-lines mt-8" style={slots(reading.cards.length)}>
            {reading.cards.map((card) => (
              <div
                key={card.position}
                className="rounded-2xl border border-border bg-surface-soft px-4 py-3"
              >
                <dt className="text-xs font-semibold tracking-[0.2em] text-pink-dark">
                  {card.positionName}
                </dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-foreground">
                  {card.line}
                </dd>
              </div>
            ))}
          </dl>

          <p className="mt-6 text-center text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
            {reading.summary}
          </p>

          {showAi && (
            <section
              aria-labelledby={`tarot-ai-${reading.id}`}
              className="mt-8 border-t border-border pt-6"
            >
              {/* 二级标题：页面只有一个一级标题（塔罗占卜 / 牌阵名），这一块直接挂在它下面。 */}
              <h2
                id={`tarot-ai-${reading.id}`}
                className="flex items-center justify-center gap-1.5 text-xs font-semibold tracking-[0.28em] text-pink-dark"
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                AI 解读
              </h2>
              <div className="mt-3">
                <TarotAiPanel reading={reading} aiEnabled={aiEnabled} />
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
