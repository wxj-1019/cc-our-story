// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Services.Tarot.Models;

namespace OurStory.Services.Tarot.Helpers;

/// <summary>
/// 固定牌义：把抽到的牌按牌阵位置拼成逐句牌意和一段综合小结。不调模型，结果只取决于牌面。
/// </summary>
public static class TarotComposer {
    /// <summary>
    /// 组合一次占卜的解读
    /// </summary>
    /// <param name="spread">牌阵</param>
    /// <param name="cards">抽到的牌，按位置排序</param>
    public static TarotInterpretation Compose(TarotSpreadInfo spread, IReadOnlyList<TarotDrawnCard> cards) {
        var placed = new List<TarotPlacedCard>(cards.Count);
        for (var index = 0; index < cards.Count && index < spread.Positions.Count; index++) {
            var card = cards[index];
            var info = TarotCatalogue.At(card.Index);
            var keywords = card.Reversed ? info.Reversed : info.Upright;
            var love = card.Reversed ? info.LoveReversed : info.Love;
            placed.Add(new TarotPlacedCard(
                index,
                spread.Positions[index],
                card,
                info,
                $"{spread.Positions[index]}是「{info.Name}」{Orientation(card)}：{string.Join("、", keywords)}。{love}"));
        }

        return new TarotInterpretation(placed, Summarize(spread, cards));
    }

    /// <summary>
    /// 「正位」或「逆位」
    /// </summary>
    public static string Orientation(TarotDrawnCard card) => card.Reversed ? "（逆位）" : "（正位）";

    private static string Summarize(TarotSpreadInfo spread, IReadOnlyList<TarotDrawnCard> cards) {
        if (cards.Count == 0) {
            return string.Empty;
        }

        var reversed = cards.Count(card => card.Reversed);
        var majors = cards.Count(card => TarotCatalogue.At(card.Index).Arcana == "major");
        var sentences = new List<string>(5);

        switch (spread.Key) {
            case TarotSpread.Single:
                sentences.Add(cards[0].Reversed
                    ? "牌是逆位的，事情可能还没到顺流的时候；先不急着推进，把节奏放慢一点反而更稳。"
                    : "牌是正位的，事情大体顺着自己的心意；不妨顺着这股劲，往前迈一小步。");
                break;
            case TarotSpread.Timeline when cards.Count >= 3:
                sentences.Add(
                    $"从「{TarotCatalogue.At(cards[0].Index).Name}」走到「{TarotCatalogue.At(cards[1].Index).Name}」，牌面把这件事的来路和当下都摆了出来；" +
                    $"落在「{TarotCatalogue.At(cards[2].Index).Name}」的那张，是接下来可以留意的方向。");
                break;
            case TarotSpread.Us when cards.Count >= 3:
                sentences.Add(
                    $"「我」这边是「{TarotCatalogue.At(cards[0].Index).Name}」，「你」那边是「{TarotCatalogue.At(cards[1].Index).Name}」；" +
                    $"两张牌放在一起看，先各自读懂自己，再看「我们」的「{TarotCatalogue.At(cards[2].Index).Name}」在说什么。");
                break;
        }

        if (cards.Count > 1 && reversed >= 2) {
            sentences.Add($"牌面里有 {reversed} 张逆位，说明有几处还没理顺；不必急着下结论，给彼此一点时间。");
        }

        if (cards.Count > 1 && majors == cards.Count) {
            sentences.Add($"{cards.Count} 张都是大阿卡纳，这件事对你们分量不轻，值得认真对待。");
        } else if (cards.Count > 1 && majors == 0) {
            sentences.Add("抽到的都是小牌，更多指向日常里的具体细节；从小处着手，反而更见效。");
        }

        sentences.Add("牌面只是一面镜子，帮你看清此刻的心绪；怎么选，仍在你们手里。");

        return string.Concat(sentences.Select(sentence => sentence + Environment.NewLine)).TrimEnd();
    }
}
