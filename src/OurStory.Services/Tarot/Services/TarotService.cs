// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Settings;
using OurStory.Services.Tarot.Helpers;
using OurStory.Services.Tarot.Models;

namespace OurStory.Services.Tarot.Services;

/// <summary>
/// 塔罗占卜的核心流程：洗牌、按点选的位置翻牌、存档、读记录，以及安排后台写 AI 解读。
/// </summary>
internal sealed class TarotService(
    OurStoryDbContext db,
    SiteClock clock,
    ISettingsService settings,
    TarotShuffleStore shuffles,
    ITarotInterpreter interpreter) : ITarotService {
    /// <summary>
    /// 每人每天最多抽几次：防止把占卜当成老虎机
    /// </summary>
    public const int MaxDrawsPerDay = 20;

    /// <summary>
    /// 每人每天最多写几段 AI 解读：防止刷模型额度
    /// </summary>
    public const int MaxAiPerDay = 10;

    /// <summary>
    /// 问题最多写多少个字
    /// </summary>
    public const int QuestionMax = 200;

    /// <summary>
    /// 塔罗页历史一页几条
    /// </summary>
    public const int HistoryPageSize = 8;

    /// <summary>
    /// 统计里列出几张「最常出现的牌」
    /// </summary>
    public const int TopCardCount = 3;

    private const int ReversedOneIn = 3;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <inheritdoc />
    public async Task<TarotPageModel> GetPageAsync(int userId, int page, CancellationToken cancellationToken = default) {
        page = Math.Max(1, page);
        _ = await RequireMemberAsync(userId, cancellationToken);
        var site = await settings.GetAsync(cancellationToken);
        var scoped = Scope(site, userId);

        var total = await scoped.CountAsync(cancellationToken);
        var rows = await scoped.AsNoTracking()
            .OrderByDescending(reading => reading.CreatedAt)
            .ThenByDescending(reading => reading.Id)
            .Select(reading => new Row(reading.CardsJson, reading.Day))
            .ToListAsync(cancellationToken);
        var today = clock.TodayKey;
        var stats = Stats(rows, today);

        var history = await scoped.AsNoTracking()
            .OrderByDescending(reading => reading.CreatedAt)
            .ThenByDescending(reading => reading.Id)
            .Skip((page - 1) * HistoryPageSize)
            .Take(HistoryPageSize)
            .ToListAsync(cancellationToken);

        var views = history.Select(reading => ToView(reading, site)).ToList();
        var firstToday = rows.FirstOrDefault(row => row.Day == today)?.CardsJson;
        return new TarotPageModel(
            TarotSpreads.For(site.PersonalMode),
            TarotCatalogue.All,
            new PagedList<TarotReadingView>(views, page, HistoryPageSize, total),
            stats,
            interpreter.IsUsable,
            TodayStatus(firstToday));
    }

    /// <inheritdoc />
    public async Task<TarotShuffleModel> CreateShuffleAsync(int userId, CancellationToken cancellationToken = default) {
        _ = await RequireMemberAsync(userId, cancellationToken);
        return shuffles.Create(userId);
    }

    /// <inheritdoc />
    public async Task<TarotReadingView> DrawAsync(
        int userId,
        string? shuffleId,
        string? question,
        TarotSpread spread,
        IReadOnlyList<int> picks,
        CancellationToken cancellationToken = default) {
        var role = await RequireMemberAsync(userId, cancellationToken);
        var site = await settings.GetAsync(cancellationToken);

        var spreadInfo = TarotSpreads.Find(spread) ?? throw new TarotException(422, "没有这种牌阵。");
        if (spreadInfo.CoupleOnly && site.PersonalMode) {
            throw new TarotException(422, "个人模式下没有这个牌阵。");
        }

        question = (question ?? string.Empty).Trim();
        if (question.Length > QuestionMax) {
            throw new TarotException(422, $"问题不能超过 {QuestionMax} 个字。");
        }

        if (picks.Count != spreadInfo.Positions.Count
            || picks.Distinct().Count() != picks.Count
            || picks.Any(position => position < 0 || position >= TarotShuffleStore.CardCount)) {
            throw new TarotException(422, "选的牌数不对，请按牌阵重新选。");
        }

        var today = clock.TodayKey;
        var drawnToday = await db.TarotReadings.CountAsync(reading => reading.UserId == userId && reading.Day == today, cancellationToken);
        if (drawnToday >= MaxDrawsPerDay) {
            throw new TarotException(429, $"今天已经抽了 {MaxDrawsPerDay} 次了，牌也需要歇一歇，明天再来吧。");
        }

        if (!shuffles.TryTake(shuffleId, userId, out var order)) {
            throw new TarotException(409, "这副牌已经抽过或者放得太久了，重新洗一次吧。");
        }

        // 正逆位在翻开的那一刻才定
        var cards = picks
            .Select(position => new TarotDrawnCard(order[position], RandomNumberGenerator.GetInt32(ReversedOneIn) == 0))
            .ToList();
        var aiToday = await db.TarotReadings.CountAsync(
            reading => reading.UserId == userId && reading.Day == today && reading.AiStatus != TarotAiStatus.None,
            cancellationToken);

        var reading = new TarotReading {
            UserId = userId,
            Role = role,
            Day = today,
            Spread = spread,
            Question = question,
            CardsJson = JsonSerializer.Serialize(cards, Json),
            AiStatus = interpreter.IsUsable && aiToday < MaxAiPerDay ? TarotAiStatus.Pending : TarotAiStatus.None,
            CreatedAt = DateTimeOffset.UtcNow
        };
        _ = db.TarotReadings.Add(reading);
        _ = await db.SaveChangesAsync(cancellationToken);

        return ToView(reading, site);
    }

    /// <inheritdoc />
    public async Task<TarotReadingView?> GetReadingAsync(long id, int userId, CancellationToken cancellationToken = default) {
        _ = await RequireMemberAsync(userId, cancellationToken);
        var site = await settings.GetAsync(cancellationToken);
        var reading = await db.TarotReadings.AsNoTracking().FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (reading is null || (site.PersonalMode && reading.UserId != userId)) {
            return null;
        }

        return ToView(reading, site);
    }

    /// <inheritdoc />
    public async Task<TarotReadingView> RequestInterpretationAsync(int userId, long id, CancellationToken cancellationToken = default) {
        _ = await RequireMemberAsync(userId, cancellationToken);
        var site = await settings.GetAsync(cancellationToken);
        var reading = await db.TarotReadings.FirstOrDefaultAsync(item => item.Id == id, cancellationToken)
            ?? throw new TarotException(404, "没有这一次占卜。");
        if (site.PersonalMode && reading.UserId != userId) {
            throw new TarotException(404, "没有这一次占卜。");
        }

        // 已经写好、或者正在写的，不用再排一次
        if (reading.AiStatus is TarotAiStatus.Pending || HasAiText(reading)) {
            return ToView(reading, site);
        }

        if (!interpreter.IsUsable) {
            throw new TarotException(409, "还没有配置模型，暂时写不了 AI 解读。");
        }

        var aiToday = await db.TarotReadings.CountAsync(
            item => item.UserId == reading.UserId && item.Day == reading.Day && item.AiStatus != TarotAiStatus.None,
            cancellationToken);
        if (aiToday >= MaxAiPerDay) {
            throw new TarotException(429, $"这一天的 AI 解读已经写了 {MaxAiPerDay} 段，明天再来吧。");
        }

        reading.AiStatus = TarotAiStatus.Pending;
        _ = await db.SaveChangesAsync(cancellationToken);
        return ToView(reading, site);
    }

    /// <inheritdoc />
    public async Task<string> GetHomeStatusAsync(int? userId, CancellationToken cancellationToken = default) {
        if (userId is not { } id) {
            return "登录后抽一张";
        }

        var today = clock.TodayKey;
        var firstToday = await db.TarotReadings.AsNoTracking()
            .Where(reading => reading.UserId == id && reading.Day == today)
            .OrderByDescending(reading => reading.CreatedAt)
            .ThenByDescending(reading => reading.Id)
            .Select(reading => reading.CardsJson)
            .FirstOrDefaultAsync(cancellationToken);
        return TodayStatus(firstToday);
    }

    /// <inheritdoc />
    public async Task<int> RefreshInterpretationsAsync(int batch, CancellationToken cancellationToken = default) {
        if (!interpreter.IsUsable) {
            return 0;
        }

        batch = Math.Clamp(batch, 1, 10);
        var site = await settings.GetAsync(cancellationToken);
        var pending = await db.TarotReadings
            .Where(reading => reading.AiStatus == TarotAiStatus.Pending)
            .OrderBy(reading => reading.CreatedAt)
            .Take(batch)
            .ToListAsync(cancellationToken);

        var processed = 0;
        foreach (var reading in pending) {
            var result = await interpreter.WriteAsync(ToView(reading, site), cancellationToken);
            reading.AiStatus = result.Success ? TarotAiStatus.Ready : TarotAiStatus.Failed;
            reading.AiText = result.Success ? result.Text : null;
            reading.AiStamp = result.Success ? TarotPrompt.Stamp(reading) : null;
            reading.AiUpdatedAt = DateTimeOffset.UtcNow;
            _ = await db.SaveChangesAsync(cancellationToken);
            processed++;
        }

        return processed;
    }

    /// <summary>
    /// 只有当前情侣关系里的双方才能用：登录票据里的角色不够，还要是激活的账号和进行中的关系
    /// </summary>
    private async Task<UserRole> RequireMemberAsync(int userId, CancellationToken cancellationToken) =>
        await db.Users.AsNoTracking()
            .Where(user => user.Id == userId
                && user.IsActive
                && user.CoupleRelationshipId != null
                && user.CoupleRelationship!.IsActive
                && (user.Role == UserRole.Boy || user.Role == UserRole.Girl))
            .Select(user => (UserRole?)user.Role)
            .SingleOrDefaultAsync(cancellationToken)
        ?? throw new TarotException(403, "塔罗占卜只对当前情侣关系中的双方开放。");

    /// <summary>
    /// 这个人能看到的记录：情侣模式下两个人的都算，个人模式下只有自己的
    /// </summary>
    private IQueryable<TarotReading> Scope(SiteSettings site, int userId) =>
        site.PersonalMode ? db.TarotReadings.Where(reading => reading.UserId == userId) : db.TarotReadings;

    private static TarotStats Stats(IEnumerable<Row> rows, string today) {
        var counts = new Dictionary<int, int>();
        var total = 0;
        var majorCount = 0;
        var todayCount = 0;
        foreach (var row in rows) {
            total++;
            if (row.Day == today) {
                todayCount++;
            }

            foreach (var card in ParseCards(row.CardsJson)) {
                counts[card.Index] = counts.GetValueOrDefault(card.Index) + 1;
                if (TarotCatalogue.At(card.Index).Arcana == "major") {
                    majorCount++;
                }
            }
        }

        var top = counts
            .OrderByDescending(pair => pair.Value)
            .ThenBy(pair => pair.Key)
            .Take(TopCardCount)
            .Select(pair => new TarotTopCard(TarotCatalogue.At(pair.Key), pair.Value))
            .ToList();
        return new TarotStats(total, todayCount, majorCount, top);
    }

    private TarotReadingView ToView(TarotReading reading, SiteSettings site) {
        var cards = ParseCards(reading.CardsJson);
        var spread = TarotSpreads.Find(reading.Spread) ?? TarotSpreads.All[0];
        var aiText = HasAiText(reading) ? reading.AiText : null;
        return new TarotReadingView(
            reading.Id,
            reading.UserId,
            site.RoleName(reading.Role),
            reading.Spread,
            reading.Question,
            reading.Day,
            reading.CreatedAt,
            cards,
            TarotComposer.Compose(spread, cards),
            // 标成写好却没有正文的，按没写过处理，页面上才会给出「重试」
            aiText is null && reading.AiStatus is TarotAiStatus.Ready ? TarotAiStatus.None : reading.AiStatus,
            aiText,
            reading.AiUpdatedAt,
            interpreter.IsUsable);
    }

    private sealed record Row(string CardsJson, string Day);

    private static bool HasAiText(TarotReading reading) =>
        reading.AiStatus is TarotAiStatus.Ready && !string.IsNullOrWhiteSpace(reading.AiText);

    private static string TodayStatus(string? firstToday) {
        if (firstToday is null) {
            return "今天还没抽牌";
        }

        var cards = ParseCards(firstToday);
        return cards.Count > 0 ? $"今日已抽「{TarotCatalogue.At(cards[0].Index).Name}」" : "今天还没抽牌";
    }

    private static List<TarotDrawnCard> ParseCards(string json) {
        try {
            return JsonSerializer.Deserialize<List<TarotDrawnCard>>(json, Json) ?? [];
        } catch (JsonException) {
            return [];
        }
    }
}
