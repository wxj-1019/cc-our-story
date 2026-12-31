// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Text.Json;
using OurStory.Core.Models;

namespace OurStory.Services.Tarot.Models;

/// <summary>
/// 塔罗牌库：78 张牌的只读目录，首次使用时从 <see cref="TarotCardData"/> 解析一次。
/// </summary>
internal static class TarotCatalogue {
    /// <summary>
    /// 四个花色的中文名
    /// </summary>
    public static readonly IReadOnlyDictionary<string, string> SuitNames = new Dictionary<string, string>(StringComparer.Ordinal) {
        ["wands"] = "权杖",
        ["cups"] = "圣杯",
        ["swords"] = "宝剑",
        ["pentacles"] = "星币"
    };

    private static readonly Lazy<List<TarotCardInfo>> Loaded = new(Load, LazyThreadSafetyMode.ExecutionAndPublication);

    /// <summary>
    /// 全部 78 张牌，下标即牌库下标
    /// </summary>
    public static IReadOnlyList<TarotCardInfo> All => Loaded.Value;

    /// <summary>
    /// 按下标取牌
    /// </summary>
    public static TarotCardInfo At(int index) => All[index];

    /// <summary>
    /// 花色（或大阿卡纳）的中文名
    /// </summary>
    public static string ArcanaName(string arcana) =>
        arcana == "major" ? "大阿卡纳" : SuitNames.GetValueOrDefault(arcana, arcana);

    private static List<TarotCardInfo> Load() {
        // 一行一张牌（JSON Lines），逐行解析，哪一行坏了都能指出行号。
        var options = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };
        var lines = TarotCardData.Json.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (lines.Length == 0) {
            throw new InvalidOperationException("塔罗牌库是空的。");
        }

        var keys = new HashSet<string>(StringComparer.Ordinal);
        var cards = new List<TarotCardInfo>(lines.Length);
        for (var index = 0; index < lines.Length; index++) {
            var item = JsonSerializer.Deserialize<RawCard>(lines[index], options)
                ?? throw new InvalidOperationException($"塔罗牌库第 {index + 1} 行解析失败。");
            if (string.IsNullOrWhiteSpace(item.Key) || !keys.Add(item.Key)) {
                throw new InvalidOperationException($"塔罗牌库第 {index + 1} 行的 key 为空或重复。");
            }

            cards.Add(new TarotCardInfo(
                index,
                item.Key,
                item.Name,
                item.English,
                item.Arcana,
                item.Rank,
                item.Numeral,
                item.Upright,
                item.Reversed,
                item.Love,
                item.LoveReversed));
        }

        return cards;
    }

    private sealed record RawCard(
        string Key,
        string Name,
        string English,
        string Arcana,
        string Rank,
        string Numeral,
        List<string> Upright,
        List<string> Reversed,
        string Love,
        string LoveReversed);
}
