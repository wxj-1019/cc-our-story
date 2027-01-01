"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { TarotCard } from "./tarot-card";
import styles from "./tarot-ritual.module.css";

type TarotFanProps = {
  /** 摊开来几张。 */
  count: number;
  /** 已经点走的位置。 */
  picked: readonly number[];
  onPick: (position: number) => void;
  /** 翻牌请求进行中：牌堆只看不点。 */
  disabled?: boolean;
  /** 挂上来就把焦点交给第一张空牌：洗牌是键盘上刚按的下一步，焦点不该掉回页面顶部。 */
  autoFocus?: boolean;
};

/** 一张牌在扇形里的位置：离中心越远越斜、越低；中间的牌压在两边的上面。 */
function fanStyle(index: number, count: number): CSSProperties {
  const offset = index - (count - 1) / 2;
  return {
    "--rot": `${(offset * 1.8).toFixed(2)}deg`,
    "--lift": `${(offset * offset * 0.45).toFixed(1)}px`,
    "--z": Math.round(30 - Math.abs(offset)),
    "--tarot-deal-delay": `${Math.min(index * 20, 300)}ms`,
  } as CSSProperties;
}

/** 两端下垂的牌要落在容器里：底部按最外一张的下沉留出空间。 */
function listStyle(count: number): CSSProperties {
  const edge = (count - 1) / 2;
  return { paddingBottom: `${Math.ceil(edge * edge * 0.45 + 8)}px` };
}

/** 从 from 起朝 dir 方向找第一张还没点走的牌；走到头就掉头往另一边找。 */
function nextFree(
  picked: readonly number[],
  count: number,
  from: number,
  dir: 1 | -1,
): number {
  const clamp = (value: number) => Math.min(count - 1, Math.max(0, value));
  for (let index = clamp(from); index >= 0 && index < count; index += dir) {
    if (!picked.includes(index)) return index;
  }
  for (let index = clamp(from); index >= 0 && index < count; index -= dir) {
    if (!picked.includes(index)) return index;
  }
  return clamp(from);
}

/**
 * 扇形牌堆：每一张都是背面朝上的按钮，点哪张就是把哪个位置交给牌阵。
 * 键盘上是一组方向键漫游：Tab 进来只停一次，左右 / 上下在牌之间走，Home / End 跳到两头；点走的牌跳过去不停。
 */
export function TarotFan({
  count,
  picked,
  onPick,
  disabled = false,
  autoFocus = false,
}: TarotFanProps) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);
  // 「帮我选」或父组件撤回会绕过这里的点击处理器；active 已点走时仍要留一个 Tab 落点。
  const activeFree = picked.includes(active)
    ? nextFree(picked, count, active + 1, 1)
    : active;

  useEffect(() => {
    if (autoFocus) buttons.current[activeFree]?.focus();
    // 只在挂上来时交一次焦点；之后由方向键和点击接管。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = nextFree(picked, count, index + 1, 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = nextFree(picked, count, index - 1, -1);
    } else if (event.key === "Home") {
      next = nextFree(picked, count, 0, 1);
    } else if (event.key === "End") {
      next = nextFree(picked, count, count - 1, -1);
    }
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    buttons.current[next]?.focus();
  }

  return (
    <div className={`tarot-fan ${styles.fan}`} data-slot="tarot-fan">
      <div className={`tarot-fan-scroller ${styles.fanScroller}`}>
        <div
          role="group"
          aria-label={`牌堆，共 ${count} 张，点一张交给牌阵`}
          className="tarot-fan-list"
          style={listStyle(count)}
        >
          {Array.from({ length: count }, (_, index) => {
            const taken = picked.includes(index);
            return (
              <button
                key={index}
                ref={(node) => {
                  buttons.current[index] = node;
                }}
                type="button"
                className="tarot-pick"
                style={fanStyle(index, count)}
                aria-pressed={taken}
                aria-label={`第 ${index + 1} 张${taken ? "，已选" : ""}`}
                tabIndex={index === activeFree && !taken ? 0 : -1}
                disabled={taken || disabled}
                onClick={() => {
                  if (taken) return;
                  // 点走的牌会变成禁用、失去焦点：把焦点交给下一张空牌，键盘上不用重新找。
                  const next = nextFree(picked, count, index + 1, 1);
                  setActive(next);
                  onPick(index);
                  if (next !== index) buttons.current[next]?.focus();
                }}
                onKeyDown={(event) => onKeyDown(event, index)}
              >
                <span data-slot="tarot-deal-card" className={styles.dealCard}>
                  <TarotCard flipped={false} face={null} />
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className={styles.fanBase} aria-hidden="true" />
    </div>
  );
}
