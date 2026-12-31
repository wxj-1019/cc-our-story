// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Models;

namespace OurStory.Services.Tarot.Models;

/// <summary>
/// 塔罗占卜提供的牌阵。位置顺序就是点牌顺序：第一张落在第一个位置。
/// </summary>
public static class TarotSpreads {
    /// <summary>
    /// 解读提示词的版本：改了写法就升一位，旧解读会因此失效并重写。
    /// </summary>
    public const string PromptVersion = "tarot-interpretation-v1";

    /// <summary>
    /// 全部牌阵，按展示顺序排列
    /// </summary>
    public static readonly IReadOnlyList<TarotSpreadInfo> All = [
        new(TarotSpread.Single, "一牌", "一个问题，一张牌，看看此刻的提示。", ["此刻"], false),
        new(TarotSpread.Timeline, "时间之流", "过去、现在、未来，三张牌看一件事的来路和去处。", ["过去", "现在", "未来"], false),
        new(TarotSpread.Us, "心与君", "我、你、我们：各自的位置，和你们之间的事。", ["我", "你", "我们"], true)
    ];

    /// <summary>
    /// 按牌阵找到定义
    /// </summary>
    public static TarotSpreadInfo? Find(TarotSpread spread) =>
        All.FirstOrDefault(item => item.Key == spread);

    /// <summary>
    /// 当前站点模式下能用的牌阵：个人模式没有「心与君」
    /// </summary>
    public static IReadOnlyList<TarotSpreadInfo> For(bool personalMode) =>
        personalMode ? All.Where(item => !item.CoupleOnly).ToList() : All;
}
