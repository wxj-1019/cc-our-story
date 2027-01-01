"use client";

import { useReducedMotion } from "motion/react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ArrowDown, CalendarDays, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { StatPill } from "@/components/ui/stat-pill";
import { useOptionalWeather } from "@/features/weather/weather-context";
import { useHydrated } from "@/lib/use-hydrated";
import { TarotCard, TarotFace, type TarotFaceCard } from "./tarot-card";
import styles from "./tarot-ritual.module.css";

const PRECISE_POINTER = "(hover: hover) and (pointer: fine)";

/** 只给首屏装饰用的三张牌；不是一次真实抽牌，也不进入读屏的牌阵摘要。 */
const HERO_CARDS: TarotFaceCard[] = [
  {
    key: "major-18",
    name: "月亮",
    english: "The Moon",
    numeral: "XVIII",
    arcana: "major",
  },
  {
    key: "major-17",
    name: "星星",
    english: "The Star",
    numeral: "XVII",
    arcana: "major",
  },
  {
    key: "major-19",
    name: "太阳",
    english: "The Sun",
    numeral: "XIX",
    arcana: "major",
  },
];

export function TarotHero({ todayStatus }: { todayStatus?: string }) {
  const hydrated = useHydrated();
  const reduced = useReducedMotion() ?? false;
  const context = useOptionalWeather();
  const animated = Boolean(
    hydrated && !reduced && context?.weather?.ambientEnabled !== false,
  );
  const [offscreen, setOffscreen] = useState(false);
  const paused = Boolean(context?.paused || offscreen);
  const heroRef = useRef<HTMLElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<number | null>(null);
  const pointRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setOffscreen(!entry?.isIntersecting),
      { threshold: 0 },
    );
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  function moveDeck(event: ReactPointerEvent<HTMLElement>) {
    if (
      !animated ||
      paused ||
      event.pointerType !== "mouse" ||
      !window.matchMedia(PRECISE_POINTER).matches
    ) {
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    pointRef.current = {
      x: (event.clientX - bounds.left) / (bounds.width || 1) - 0.5,
      y: (event.clientY - bounds.top) / (bounds.height || 1) - 0.5,
    };
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      const deck = deckRef.current;
      const { x, y } = pointRef.current;
      if (deck) {
        deck.style.setProperty("--hero-rx", `${(-y * 8).toFixed(2)}deg`);
        deck.style.setProperty("--hero-ry", `${(x * 10).toFixed(2)}deg`);
        deck.style.setProperty("--hero-x", `${(x * 12).toFixed(1)}px`);
        deck.style.setProperty("--hero-y", `${(y * 10).toFixed(1)}px`);
      }
      frameRef.current = null;
    });
  }

  function resetDeck() {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const deck = deckRef.current;
    for (const property of ["--hero-rx", "--hero-ry", "--hero-x", "--hero-y"]) {
      deck?.style.removeProperty(property);
    }
  }

  return (
    <section
      ref={heroRef}
      className={styles.hero}
      data-slot="tarot-hero"
      data-animated={String(animated)}
      data-paused={String(paused)}
      aria-labelledby="tarot-hero-title"
      onPointerMove={moveDeck}
      onPointerLeave={resetDeck}
    >
      <div className={styles.heroCopy}>
        <p className={styles.heroKicker}>
          <span aria-hidden="true" />
          TAROT · CELESTIAL READING
        </p>
        <h1 id="tarot-hero-title" className={styles.heroTitle}>
          塔罗<span>占卜</span>
        </h1>
        <p className={styles.heroTagline}>让月色照见，没有说出口的心绪。</p>
        <p className={styles.heroDescription}>
          带着一个问题，让直觉穿过星轨。牌面不是答案，而是一面只照此刻的镜子。
        </p>
        <div className={styles.heroActions}>
          <ButtonLink href="#tarot-ritual" className={styles.heroCta}>
            <Sparkles data-icon="inline-start" aria-hidden="true" />
            开始占卜
            <ArrowDown data-icon="inline-end" aria-hidden="true" />
          </ButtonLink>
          {todayStatus && (
            <StatPill icon={CalendarDays}>{todayStatus}</StatPill>
          )}
        </div>
        <p className={styles.heroFootnote}>
          78 张韦特牌 <span>·</span> 服务器定序 <span>·</span> 每一次都可回看
        </p>
      </div>

      <div
        ref={deckRef}
        className={styles.heroDeck}
        data-slot="tarot-hero-deck"
        aria-hidden="true"
      >
        <div className={styles.heroAurora} />
        <div className={styles.heroOrbit}>
          <span className={styles.orbitArc} />
          <span className={styles.orbitArc} />
          <span className={styles.orbitStar} />
          <span className={styles.orbitStar} />
          <span className={styles.orbitStar} />
          <span className={styles.orbitStar} />
        </div>
        <span className={styles.shootingStar} />
        <span className={styles.shootingStar} />
        <div className={styles.heroCards}>
          {HERO_CARDS.map((card, index) => (
            <div
              className={styles.heroCard}
              data-card={index}
              key={card.key}
              style={{ "--hero-card-index": index } as CSSProperties}
            >
              <div className={styles.heroCardGlow} />
              <TarotCard flipped face={<TarotFace card={card} eager />} />
            </div>
          ))}
        </div>
        <p className={styles.heroDeckCaption}>THE MOON · THE STAR · THE SUN</p>
      </div>
    </section>
  );
}
