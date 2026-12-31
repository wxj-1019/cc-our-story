// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Core.Models;

/// <summary>抽到的一张牌：牌库下标，以及是否逆位。</summary>
public sealed record TarotDrawnCard(int Index, bool Reversed);

/// <summary>牌库里的一张牌。下标就是它在牌库里的位置，记录里只存下标。</summary>
public sealed record TarotCardInfo(
    int Index,
    string Key,
    string Name,
    string English,
    string Arcana,
    string Rank,
    string Numeral,
    IReadOnlyList<string> Upright,
    IReadOnlyList<string> Reversed,
    string Love,
    string LoveReversed);

/// <summary>一种牌阵：几张牌、每个位置叫什么。</summary>
public sealed record TarotSpreadInfo(
    TarotSpread Key,
    string Name,
    string Description,
    IReadOnlyList<string> Positions,
    bool CoupleOnly);

/// <summary>结果里摆在某个位置上的一张牌，连同它那一位置的牌意。</summary>
public sealed record TarotPlacedCard(
    int Position,
    string PositionName,
    TarotDrawnCard Card,
    TarotCardInfo Info,
    string Line);

/// <summary>由固定牌义组合出来的解读：逐句牌意加一段综合小结。</summary>
public sealed record TarotInterpretation(IReadOnlyList<TarotPlacedCard> Cards, string Summary);

/// <summary>一次占卜的完整视图。</summary>
/// <param name="AiEnabled">现在有没有可用的模型通道，页面据此决定要不要给「写一段解读」的入口。</param>
public sealed record TarotReadingView(
    long Id,
    int UserId,
    string AuthorName,
    TarotSpread Spread,
    string Question,
    string Day,
    DateTimeOffset CreatedAt,
    IReadOnlyList<TarotDrawnCard> Cards,
    TarotInterpretation Interpretation,
    TarotAiStatus AiStatus,
    string? AiText,
    DateTimeOffset? AiUpdatedAt,
    bool AiEnabled);

/// <summary>出现次数最多的一张牌。</summary>
public sealed record TarotTopCard(TarotCardInfo Card, int Count);

/// <summary>两个人加在一起的抽牌统计。</summary>
public sealed record TarotStats(int Total, int Today, int MajorCount, IReadOnlyList<TarotTopCard> TopCards);

/// <summary>塔罗页需要的全部数据。</summary>
public sealed record TarotPageModel(
    IReadOnlyList<TarotSpreadInfo> Spreads,
    IReadOnlyList<TarotCardInfo> Cards,
    PagedList<TarotReadingView> History,
    TarotStats Stats,
    bool AiEnabled,
    string TodayStatus);
