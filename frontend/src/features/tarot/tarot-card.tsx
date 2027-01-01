import type { CSSProperties, ReactNode } from "react";
import { BrandSeal } from "@/components/layout/brand-seal";
import { cn } from "cn";
import { CARD_ART, CARD_BACK } from "./card-art.generated";

/** 占位牌面要用的几张字；接口里的 TarotPlacedData 和牌库里的 TarotCardData 都带着它们。 */
export type TarotFaceCard = {
  key: string;
  name: string;
  english: string;
  numeral: string;
  arcana: string;
};

const ARCANA_NAMES: Record<string, string> = {
  major: "大阿卡纳",
  wands: "权杖",
  cups: "圣杯",
  swords: "宝剑",
  pentacles: "星币",
};

/**
 * 牌面：站长放了图就用图；没放图的牌用纸色底 + 花色 + 数字 + 牌名画的占位牌面，所以随时可以只放几张。
 * 牌名不在图里重复念给读屏听（alt 留空），读屏听的是旁边位置的说明。
 */
export function TarotFace({
  card,
  eager = false,
}: {
  card: TarotFaceCard;
  /** 结果和详情只有 1–3 张，是主要内容；历史缩略图继续懒加载。 */
  eager?: boolean;
}) {
  const art = CARD_ART[card.key];
  if (art) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- 静态牌面不走优化器，和站里其它 img 一致
      <img
        className="tarot-face-art"
        src={art.src}
        alt=""
        width={art.width}
        height={art.height}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"}
        decoding="async"
      />
    );
  }

  return (
    <div className="tarot-face" data-arcana={card.arcana}>
      <span className="tarot-face-arcana">
        {ARCANA_NAMES[card.arcana] ?? card.arcana}
      </span>
      <span className="tarot-face-ring" aria-hidden="true">
        <span className="tarot-face-numeral">{card.numeral}</span>
      </span>
      <span className="tarot-face-name">{card.name}</span>
      <span className="tarot-face-english" lang="en">
        {card.english}
      </span>
    </div>
  );
}

/** 牌背：有图用图，没有就是纸色 + 斜纹 + 站点的印章。 */
export function TarotBack() {
  if (CARD_BACK) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- 静态牌背不走优化器
      <img
        className="tarot-back-art"
        src={CARD_BACK.src}
        alt=""
        width={CARD_BACK.width}
        height={CARD_BACK.height}
        loading="lazy"
        decoding="async"
      />
    );
  }

  return (
    <div className="tarot-back">
      <BrandSeal className="tarot-back-seal" />
    </div>
  );
}

type TarotCardProps = {
  /** 牌面内容。 */
  face: ReactNode;
  /** 翻开了没有；没翻开时背面朝上。 */
  flipped: boolean;
  /** 逆位：牌面转 180°，再加一枚不转的「逆位」标签。 */
  reversed?: boolean;
  /** 多张牌错开翻时，这张延迟多少毫秒。 */
  delay?: number;
  /** 缩略版：牌面不写英文名。 */
  compact?: boolean;
  className?: string;
  style?: CSSProperties;
};

/**
 * 一张可以翻的牌。翻开靠 data-flipped 驱动一个 3D 翻转（样式在 globals.css 的 tarot 区块），
 * reduce 下没有过渡，直接是翻开的。
 */
export function TarotCard({
  face,
  flipped,
  reversed = false,
  delay = 0,
  compact = false,
  className,
  style,
}: TarotCardProps) {
  return (
    <div
      className={cn("tarot-card", className)}
      data-flipped={flipped ? "" : undefined}
      data-reversed={reversed ? "" : undefined}
      data-compact={compact ? "" : undefined}
      style={{ "--tarot-delay": `${delay}ms`, ...style } as CSSProperties}
    >
      <div className="tarot-card-inner">
        <div className="tarot-card-side tarot-card-back">
          <TarotBack />
        </div>
        <div className="tarot-card-side tarot-card-front">
          <div className="tarot-card-art">{face}</div>
        </div>
      </div>
      {/* 标签放在牌的外沿、不随 3D 翻转走：翻开前它不出现，翻开前也不该挡住牌背。 */}
      {reversed && <span className="tarot-reversed-tag">逆位</span>}
    </div>
  );
}
