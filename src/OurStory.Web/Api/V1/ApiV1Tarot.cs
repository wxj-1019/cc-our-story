// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core;
using OurStory.Core.Configuration;
using System.Globalization;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Tarot;
using OurStory.Services.Tarot.Helpers;
using OurStory.Services.Tarot.Models;
using OurStory.Services.Tarot.Services;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>塔罗占卜：洗牌、抽牌、看记录；后台的模型配置与试写。</summary>
public static class ApiV1Tarot {
    private const string NoStore = "no-store";

    /// <param name="ShuffleId">洗牌时拿到的不透明编号</param>
    /// <param name="Question">抽牌时想着的问题，可以不填</param>
    /// <param name="Spread">牌阵键：single、timeline、us</param>
    /// <param name="Picks">点选的位置（从 0 开始），顺序就是牌阵位置的顺序</param>
    public sealed record TarotDrawRequest(string? ShuffleId, string? Question, string? Spread, int[]? Picks);

    public sealed record TarotSettingsRequest(
        bool Enabled,
        string? BaseUrl,
        string? Model,
        string? ApiKey,
        string? Tone,
        int TimeoutSeconds,
        int MaxOutputTokens);

    /// <summary>塔罗页：牌阵、牌库、历史和统计。</summary>
    public static Task<IResult> PageAsync(HttpContext context, string? page, ITarotService tarot, SiteClock clock) =>
        Deny(context) is { } denied
            ? Task.FromResult(denied)
            : GuardedAsync(async () => {
                var model = await tarot.GetPageAsync(context.User.UserId()!.Value, ApiV1Params.Page(page), context.RequestAborted);
                var history = model.History;
                return Results.Json(new ApiV1Contracts.TarotPage(
                    model.Spreads.Select(spread => new ApiV1Contracts.TarotSpreadData(
                        spread.Key.Key(), spread.Name, spread.Description, [.. spread.Positions], spread.CoupleOnly)).ToArray(),
                    model.Cards.Select(ToData).ToArray(),
                    history.Items.Select(item => ToData(item, clock)).ToArray(),
                    history.Page,
                    history.PageSize,
                    history.TotalCount,
                    history.TotalPages,
                    history.HasPrevious,
                    history.HasNext,
                    model.Stats.Total,
                    model.Stats.Today,
                    model.Stats.MajorCount,
                    model.Stats.TopCards.Select(top => new ApiV1Contracts.TarotTopCardData(top.Card.Index, top.Card.Key, top.Card.Name, top.Count)).ToArray(),
                    model.AiEnabled,
                    model.TodayStatus), statusCode: StatusCodes.Status200OK);
            });

    /// <summary>洗一副牌：只把编号和摊开的牌数交给页面，牌序留在服务器上。</summary>
    public static async Task<IResult> ShuffleAsync(HttpContext context, ITarotService tarot, IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        return await GuardedAsync(async () => {
            var shuffle = await tarot.CreateShuffleAsync(context.User.UserId()!.Value, context.RequestAborted);
            return Results.Json(new ApiV1Contracts.TarotShuffleData(shuffle.ShuffleId, shuffle.CardCount), statusCode: StatusCodes.Status200OK);
        });
    }

    /// <summary>按点选的位置翻牌，并保存这次占卜。</summary>
    public static async Task<IResult> DrawAsync(HttpContext context, TarotDrawRequest request, ITarotService tarot, IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        // 只认小驼峰的键（single / timeline / us）；数字之类的写法一律当作没有这种牌阵
        var spread = TarotSpreads.All.FirstOrDefault(item =>
            string.Equals(item.Key.Key(), request.Spread?.Trim(), StringComparison.OrdinalIgnoreCase));
        if (spread is null) {
            return ApiV1Contracts.Fail("没有这种牌阵。", StatusCodes.Status422UnprocessableEntity);
        }

        return await GuardedAsync(async () => {
            var reading = await tarot.DrawAsync(
                context.User.UserId()!.Value,
                request.ShuffleId,
                request.Question,
                spread.Key,
                request.Picks ?? [],
                context.RequestAborted);
            return Results.Json(new ApiV1Contracts.TarotReadingSaved(reading.Id), statusCode: StatusCodes.Status201Created);
        });
    }

    /// <summary>读一次占卜的完整结果。</summary>
    public static Task<IResult> ReadingAsync(HttpContext context, long id, ITarotService tarot, SiteClock clock) =>
        Deny(context) is { } denied
            ? Task.FromResult(denied)
            : GuardedAsync(async () => {
                var reading = await tarot.GetReadingAsync(id, context.User.UserId()!.Value, context.RequestAborted);
                return reading is null
                    ? ApiV1Contracts.Fail("没有这一次占卜。", StatusCodes.Status404NotFound)
                    : Results.Json(new ApiV1Contracts.TarotReadingResponse(ToData(reading, clock), reading.AiEnabled), statusCode: StatusCodes.Status200OK);
            });

    /// <summary>给一次占卜重新安排 AI 解读。</summary>
    public static async Task<IResult> InterpretAsync(HttpContext context, long id, ITarotService tarot, SiteClock clock, IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        return await GuardedAsync(async () => {
            var reading = await tarot.RequestInterpretationAsync(context.User.UserId()!.Value, id, context.RequestAborted);
            return Results.Json(new ApiV1Contracts.TarotReadingResponse(ToData(reading, clock), reading.AiEnabled), statusCode: StatusCodes.Status202Accepted);
        });
    }

    /// <summary>流程里能预期到的拒绝（不在关系里、牌用过了、次数到了……）按它带的状态码回给页面。</summary>
    private static async Task<IResult> GuardedAsync(Func<Task<IResult>> action) {
        try {
            return await action();
        } catch (TarotException exception) {
            return ApiV1Contracts.Fail(exception.Message, exception.StatusCode);
        }
    }

    /// <summary>后台的解读配置：API Key 只写不读，并说明当前实际用的是哪套通道。</summary>
    public static IResult Settings(HttpContext context, ActiveConfiguration configuration, ITarotInterpreter interpreter) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var options = configuration.Tarot;
        var channel = interpreter.Describe();
        return Results.Json(new ApiV1Contracts.TarotSettingsData(
            options.Enabled,
            options.BaseUrl,
            options.Model,
            !string.IsNullOrWhiteSpace(options.ApiKey),
            options.Tone,
            options.TimeoutSeconds,
            options.MaxOutputTokens,
            channel.Source,
            channel.Model,
            channel.HasApiKey,
            channel.IsUsable), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>保存解读配置；API Key 留空就是不变。</summary>
    public static async Task<IResult> SaveSettingsAsync(HttpContext context, TarotSettingsRequest request, ActiveConfiguration configuration, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;
        if (ValidateSettings(request) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        if (!configuration.Update(next => {
            var options = next.Tarot;
            options.Enabled = request.Enabled;
            options.BaseUrl = (request.BaseUrl ?? string.Empty).Trim().TrimEnd('/');
            options.Model = (request.Model ?? string.Empty).Trim();
            options.Tone = (request.Tone ?? string.Empty).Trim();
            options.TimeoutSeconds = request.TimeoutSeconds;
            options.MaxOutputTokens = request.MaxOutputTokens;
            if (!string.IsNullOrWhiteSpace(request.ApiKey)) {
                options.ApiKey = request.ApiKey.Trim();
            }
        }, out var error)) {
            return ApiV1Contracts.Fail($"{configuration.FilePath} 无法写入：{error}", StatusCodes.Status500InternalServerError);
        }

        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>试写一次解读：用一副固定的示例牌，只回给调用方，不写进任何记录。</summary>
    public static async Task<IResult> ProbeAsync(HttpContext context, ITarotInterpreter interpreter, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (!interpreter.IsUsable) {
            return Results.Json(new ApiV1Contracts.TarotProbeData(Success: false, "还没有可用的模型通道：填好塔罗的配置，或者打开花信小结的配置。", string.Empty), statusCode: StatusCodes.Status200OK);
        }

        var cards = new List<TarotDrawnCard> { new(0, false), new(17, true), new(19, false) };
        var spread = TarotSpreads.Find(TarotSpread.Timeline) ?? TarotSpreads.All[0];
        var sample = new TarotReadingView(
            0, 0, "示例", TarotSpread.Timeline, "接下来我们的关系会怎么走？", "2026-01-01", DateTimeOffset.UtcNow,
            cards, TarotComposer.Compose(spread, cards), TarotAiStatus.None, null, null, interpreter.IsUsable);
        var result = await interpreter.WriteAsync(sample, context.RequestAborted);
        return Results.Json(
            new ApiV1Contracts.TarotProbeData(result.Success, result.Success ? string.Empty : "模型这次没有写出可用的解读，稍后再试一次。", result.Text),
            statusCode: StatusCodes.Status200OK);
    }

    private static Dictionary<string, string>? ValidateSettings(TarotSettingsRequest request) {
        var errors = new Dictionary<string, string>();
        var baseUrl = (request.BaseUrl ?? string.Empty).Trim();
        var model = (request.Model ?? string.Empty).Trim();
        if (baseUrl.Length > 300) {
            errors["baseUrl"] = "服务地址不能超过 300 个字符";
        } else if (baseUrl.Length > 0 && (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https"))) {
            errors["baseUrl"] = "服务地址要写完整的 http(s) 地址";
        }

        if (model.Length > 120) {
            errors["model"] = "模型名称不能超过 120 个字符";
        }

        if (request.ApiKey?.Trim().Length > 300) {
            errors["apiKey"] = "API Key 不能超过 300 个字符";
        }

        if (request.Tone?.Trim().Length > 200) {
            errors["tone"] = "语气偏好不能超过 200 个字符";
        }

        if (request.TimeoutSeconds is < 5 or > 300) {
            errors["timeoutSeconds"] = "调用超时必须在 5 到 300 秒之间";
        }

        if (request.MaxOutputTokens is < 256 or > 2048) {
            errors["maxOutputTokens"] = "输出上限必须在 256 到 2048 Token 之间";
        }

        // 服务地址和模型名称要一起填（Key 留空表示沿用已保存的）；都留空就是沿用花信小结的配置
        if ((baseUrl.Length > 0) != (model.Length > 0)) {
            errors["baseUrl"] = "服务地址和模型名称要一起填；想沿用花信小结的配置就都留空";
        }

        return errors.Count == 0 ? null : errors;
    }

    private static IResult? Deny(HttpContext context) {
        context.Response.Headers.CacheControl = NoStore;
        if (context.User.UserId() is not null && context.User.Role() is UserRole.Boy or UserRole.Girl) return null;

        return context.User.IsOwner()
            ? ApiV1Contracts.Fail("塔罗占卜只对站点成员开放。", StatusCodes.Status403Forbidden)
            : ApiV1Contracts.Fail("请先登录。", StatusCodes.Status401Unauthorized);
    }

    private static ApiV1Contracts.TarotCardData ToData(TarotCardInfo card) =>
        new(card.Index, card.Key, card.Name, card.English, card.Arcana, card.Rank, card.Numeral, [.. card.Upright], [.. card.Reversed], card.Love, card.LoveReversed);

    // 时间按站点时区的墙上时钟给，和站里其它接口一样不带时区：页面按字面显示，不在浏览器里换算。
    private static string WallClock(DateTimeOffset instant, SiteClock clock) =>
        clock.ToLocal(instant).ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);

    private static ApiV1Contracts.TarotReadingData ToData(TarotReadingView view, SiteClock clock) =>
        new(
            view.Id,
            view.UserId,
            view.AuthorName,
            view.Spread.Key(),
            TarotSpreads.Find(view.Spread)?.Name ?? view.Spread.ToString(),
            view.Question,
            view.Day,
            WallClock(view.CreatedAt, clock),
            view.Interpretation.Cards
                .Select(placed => new ApiV1Contracts.TarotPlacedData(
                    placed.Position,
                    placed.PositionName,
                    placed.Card.Index,
                    placed.Info.Key,
                    placed.Info.Name,
                    placed.Info.English,
                    placed.Info.Arcana,
                    placed.Info.Numeral,
                    placed.Card.Reversed,
                    placed.Line))
                .ToArray(),
            view.Interpretation.Summary,
            view.AiStatus.Key(),
            view.AiText,
            view.AiUpdatedAt is { } written ? WallClock(written, clock) : null);
}

public static partial class ApiV1Contracts {
    // ---------- 塔罗占卜 ----------

    /// <param name="Key">牌阵键：single、timeline、us</param>
    /// <param name="CoupleOnly">个人模式下是否不可用</param>
    public sealed record TarotSpreadData(string Key, string Name, string Description, string[] Positions, bool CoupleOnly);

    /// <param name="Index">牌库下标，记录里只存它</param>
    public sealed record TarotCardData(
        int Index,
        string Key,
        string Name,
        string English,
        string Arcana,
        string Rank,
        string Numeral,
        string[] Upright,
        string[] Reversed,
        string Love,
        string LoveReversed);

    /// <param name="Arcana">大阿卡纳（major）或花色键（wands / cups / swords / pentacles），占位牌面用它写花色</param>
    /// <param name="Reversed">是否逆位</param>
    /// <param name="Line">这一位置的牌意，页面原样显示</param>
    public sealed record TarotPlacedData(
        int Position,
        string PositionName,
        int Index,
        string Key,
        string Name,
        string English,
        string Arcana,
        string Numeral,
        bool Reversed,
        string Line);

    /// <param name="Spread">牌阵键</param>
    /// <param name="Day">抽牌那天（站点时区）</param>
    /// <param name="CreatedAt">抽牌时间，站点时区的墙上时钟，形如 2026-01-01 20:30</param>
    /// <param name="AiStatus">none、pending、ready、failed</param>
    /// <param name="AiUpdatedAt">解读写入时间，站点时区；没写过是 null</param>
    public sealed record TarotReadingData(
        long Id,
        int UserId,
        string AuthorName,
        string Spread,
        string SpreadName,
        string Question,
        string Day,
        string CreatedAt,
        TarotPlacedData[] Cards,
        string Summary,
        string AiStatus,
        string? AiText,
        string? AiUpdatedAt);

    /// <param name="AiEnabled">现在有没有可用的模型通道</param>
    /// <param name="TodayStatus">首页入口用的一句话</param>
    public sealed record TarotPage(
        TarotSpreadData[] Spreads,
        TarotCardData[] Cards,
        TarotReadingData[] History,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext,
        int TotalReadings,
        int TodayReadings,
        int MajorCardCount,
        TarotTopCardData[] TopCards,
        bool AiEnabled,
        string TodayStatus) : ApiResponse;

    public sealed record TarotTopCardData(int Index, string Key, string Name, int Count);

    public sealed record TarotShuffleData(string ShuffleId, int CardCount) : ApiResponse;

    public sealed record TarotReadingSaved(long Id) : ApiResponse;

    /// <param name="AiEnabled">现在有没有可用的模型通道</param>
    public sealed record TarotReadingResponse(TarotReadingData Reading, bool AiEnabled) : ApiResponse;

    /// <param name="Source">当前用的通道：tarot（自己的配置）、cycles（沿用花信小结）或 none</param>
    /// <param name="SourceModel">当前通道的模型名称</param>
    public sealed record TarotSettingsData(
        bool Enabled,
        string BaseUrl,
        string Model,
        bool HasApiKey,
        string Tone,
        int TimeoutSeconds,
        int MaxOutputTokens,
        string Source,
        string SourceModel,
        bool SourceHasApiKey,
        bool IsUsable) : ApiResponse;

    /// <param name="Success">模型是否写出了可用的解读</param>
    public sealed record TarotProbeData(bool Success, string Message, string Text) : ApiResponse;
}
