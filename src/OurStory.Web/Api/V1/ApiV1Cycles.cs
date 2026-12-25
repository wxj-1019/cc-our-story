// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Cycles;
using OurStory.Web.Infrastructure;
using System.Globalization;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 花信如期：当前状态、统计与预测、月历、历史记录，以及登记和后台的小结配置。
/// </summary>
/// <remarks>
/// 只给当前情侣关系里的双方。幂等键、二次确认、冲突与不可信输入一律由 <see cref="ICycleService"/> 决定，
/// 接口只把它的结构化结果原样变成 HTTP 状态码和 JSON，不在接口里另写规则。
/// 每日补充可能包含敏感内容，通知和响应都不额外带出细节（月历里的补充记录按旧页面的口径给出）。
/// </remarks>
public static class ApiV1Cycles {
    /// <summary>历史时间轴每页几条，和旧页面一致。</summary>
    public const int HistoryPageSize = PageNumbers.CycleHistoryPageSize;

    public sealed record StartRequest(string? RequestKey, bool ConfirmSuspicious);

    public sealed record RecordRequest(
        string? StartDate,
        string? EndDate,
        string? Note,
        string? RequestKey,
        bool ConfirmSuspicious);

    public sealed record DayRequest(
        string? Date,
        int Flow,
        int Mood,
        int Pain,
        int[]? Symptoms,
        string? Note,
        bool IsIntimate,
        int IntimacyCount,
        int IntimacyProtection,
        int IntimacyOutcome);

    /// <summary>整页：当前状态、统计与预测、月历和一页历史。</summary>
    public static async Task<IResult> DashboardAsync(
        HttpContext context,
        string? year,
        string? month,
        string? page,
        ICycleService cycles,
        SiteClock clock) {
        if (Deny(context) is { } denied) return denied;

        try {
            var dashboard = await cycles.GetDashboardAsync(
                context.User.UserId()!.Value,
                ApiV1Params.Page(page),
                HistoryPageSize,
                Year(year, clock),
                Month(month, clock),
                context.RequestAborted);
            return Results.Json(Page(dashboard), statusCode: StatusCodes.Status200OK);
        } catch (UnauthorizedAccessException) {
            return Forbidden();
        }
    }

    /// <summary>只取一个月的月历，翻月时不用重新渲染整页。</summary>
    public static async Task<IResult> CalendarAsync(
        HttpContext context,
        string? year,
        string? month,
        ICycleService cycles,
        SiteClock clock) {
        if (Deny(context) is { } denied) return denied;

        try {
            var calendar = await cycles.GetCalendarAsync(
                context.User.UserId()!.Value, Year(year, clock), Month(month, clock), context.RequestAborted);
            return Results.Json(CycleCalendarPayload.From(calendar), statusCode: StatusCodes.Status200OK);
        } catch (UnauthorizedAccessException) {
            return Forbidden();
        }
    }

    /// <summary>今天开始。</summary>
    public static Task<IResult> StartAsync(HttpContext context, StartRequest request, ICycleService cycles, IAntiforgery antiforgery) =>
        WriteAsync(context, antiforgery, () => cycles.StartAsync(
            context.User.UserId()!.Value, request.RequestKey ?? string.Empty, request.ConfirmSuspicious, context.RequestAborted));

    /// <summary>今天结束。</summary>
    public static Task<IResult> EndAsync(HttpContext context, ICycleService cycles, IAntiforgery antiforgery) =>
        WriteAsync(context, antiforgery, () => cycles.EndAsync(context.User.UserId()!.Value, context.RequestAborted));

    /// <summary>补记一次完整或仍在进行的记录。</summary>
    public static Task<IResult> CreateAsync(HttpContext context, RecordRequest request, ICycleService cycles, IAntiforgery antiforgery) =>
        WriteAsync(context, antiforgery, () => {
            if (!Date(request.StartDate, out var start)) {
                return Task.FromResult(new CycleWriteResult(CycleWriteStatus.Invalid, "请填写开始日期。"));
            }

            if (!string.IsNullOrWhiteSpace(request.EndDate) && !Date(request.EndDate, out _)) {
                return Task.FromResult(new CycleWriteResult(CycleWriteStatus.Invalid, "结束日期的格式不对。"));
            }

            _ = Date(request.EndDate, out var end);
            return cycles.CreateAsync(
                context.User.UserId()!.Value,
                new CycleRecordSubmission(
                    start,
                    string.IsNullOrWhiteSpace(request.EndDate) ? null : end,
                    request.Note ?? string.Empty,
                    request.RequestKey ?? string.Empty,
                    request.ConfirmSuspicious),
                context.RequestAborted);
        });

    /// <summary>补充某一天的身体状态。</summary>
    public static Task<IResult> SaveDayAsync(HttpContext context, DayRequest request, ICycleService cycles, IAntiforgery antiforgery) =>
        WriteAsync(context, antiforgery, () => {
            if (!Date(request.Date, out var day)) {
                return Task.FromResult(new CycleWriteResult(CycleWriteStatus.Invalid, "请填写日期。"));
            }

            var symptoms = (request.Symptoms ?? []).Aggregate(CycleSymptom.None, (all, value) => all | (CycleSymptom)value);
            return cycles.SaveDayAsync(
                context.User.UserId()!.Value,
                new CycleDaySubmission(
                    day,
                    (CycleFlow)request.Flow,
                    (CycleMood)request.Mood,
                    request.Pain,
                    symptoms,
                    request.Note ?? string.Empty,
                    request.IsIntimate,
                    (CycleIntimacyProtection)request.IntimacyProtection,
                    (CycleIntimacyOutcome)request.IntimacyOutcome,
                    request.IntimacyCount),
                context.RequestAborted);
        });

    /// <summary>后台的小结配置：API Key 只写不读，只告诉「有没有」。</summary>
    public static IResult Settings(HttpContext context, ActiveConfiguration configuration, ICycleInsightService insight) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var options = configuration.CycleInsight;
        return Results.Json(new ApiV1Contracts.CycleSettingsData(
            options.Enabled,
            options.BaseUrl,
            options.Model,
            !string.IsNullOrWhiteSpace(options.ApiKey),
            options.Tone,
            options.TimeoutSeconds,
            options.MaxOutputTokens,
            options.RefreshHours,
            configuration.CycleInsight.IsUsable,
            insight.UsesModel), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>保存小结配置；API Key 留空就是不变。</summary>
    public static async Task<IResult> SaveSettings(HttpContext context, CycleSettingsRequest request, ActiveConfiguration configuration, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;
        if (ValidateSettings(request) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        if (!configuration.Update(next => {
            var options = next.CycleInsight;
            options.Enabled = request.Enabled;
            options.BaseUrl = (request.BaseUrl ?? string.Empty).Trim().TrimEnd('/');
            options.Model = (request.Model ?? string.Empty).Trim();
            options.Tone = (request.Tone ?? string.Empty).Trim();
            options.TimeoutSeconds = request.TimeoutSeconds;
            options.MaxOutputTokens = request.MaxOutputTokens;
            options.RefreshHours = request.RefreshHours;
            if (!string.IsNullOrWhiteSpace(request.ApiKey)) {
                options.ApiKey = request.ApiKey.Trim();
            }
        }, out var error)) {
            return ApiV1Contracts.Fail($"{configuration.FilePath} 无法写入：{error}", StatusCodes.Status500InternalServerError);
        }

        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>试写一次小结：只回给调用方，不写进任何记录。</summary>
    public static async Task<IResult> ProbeAsync(HttpContext context, ICycleService cycles, ICycleInsightService insight, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        // 有真实记录就按最新一次试写，和正式生成时看到的事实一致；没有就用服务内置的示例
        var narrative = await cycles.LatestNarrativeAsync(context.User.UserId()!.Value, context.RequestAborted);
        var probe = await insight.ProbeAsync(narrative, context.RequestAborted);
        return Results.Json(new ApiV1Contracts.CycleProbeData(probe.Ok, probe.Message, probe.Text), statusCode: StatusCodes.Status200OK);
    }

    public sealed record CycleSettingsRequest(
        bool Enabled,
        string? BaseUrl,
        string? Model,
        string? ApiKey,
        string? Tone,
        int TimeoutSeconds,
        int MaxOutputTokens,
        int RefreshHours);

    /// <summary>配置的校验，和旧页面同一套提示。</summary>
    private static Dictionary<string, string>? ValidateSettings(CycleSettingsRequest request) {
        var errors = new Dictionary<string, string>();
        CheckLength(errors, request.BaseUrl, 300, "baseUrl", "花信小结服务地址");
        CheckLength(errors, request.Model, 120, "model", "花信小结模型名称");
        CheckLength(errors, request.ApiKey, 300, "apiKey", "花信小结 API Key");
        CheckLength(errors, request.Tone, 500, "tone", "花信小结语气偏好");
        if (request.TimeoutSeconds is < 5 or > 300) {
            errors["timeoutSeconds"] = "花信小结调用超时必须在 5 到 300 秒之间";
        }
        if (request.MaxOutputTokens is < 64 or > 8192) {
            errors["maxOutputTokens"] = "花信小结输出上限必须在 64 到 8192 Token 之间";
        }
        if (request.RefreshHours is < 1 or > 168) {
            errors["refreshHours"] = "花信小结补写间隔必须在 1 到 168 小时之间";
        }

        return errors.Count == 0 ? null : errors;
    }

    private static void CheckLength(Dictionary<string, string> errors, string? value, int max, string field, string label) {
        if (value?.Trim().Length > max) {
            errors[field] = $"{label}不能超过 {max} 个字符";
        }
    }

    private static async Task<IResult> WriteAsync(HttpContext context, IAntiforgery antiforgery, Func<Task<CycleWriteResult>> write) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var result = await write();
        var (status, code) = result.Status switch {
            CycleWriteStatus.Saved or CycleWriteStatus.AlreadyProcessed => ("saved", StatusCodes.Status200OK),
            CycleWriteStatus.RequiresConfirmation => ("requiresConfirmation", StatusCodes.Status409Conflict),
            CycleWriteStatus.Conflict => ("conflict", StatusCodes.Status409Conflict),
            CycleWriteStatus.Invalid => ("invalid", StatusCodes.Status422UnprocessableEntity),
            _ => ("forbidden", StatusCodes.Status403Forbidden)
        };
        // 幂等命中单独标出来，前端好区分「真的写进去了」和「刚才那次已经写过了」
        if (result.Status == CycleWriteStatus.AlreadyProcessed) status = "alreadyProcessed";
        return Results.Json(new ApiV1Contracts.CycleWriteData(status, result.Message, result.RecordId), statusCode: code);
    }

    private static IResult? Deny(HttpContext context) {
        context.Response.Headers.CacheControl = "no-store";
        if (context.User.UserId() is not null && context.User.Role() is UserRole.Boy or UserRole.Girl) return null;

        return context.User.IsOwner()
            ? ApiV1Contracts.Fail("花信如期仅对当前情侣关系中的双方开放。", StatusCodes.Status403Forbidden)
            : ApiV1Contracts.Fail("请先登录。", StatusCodes.Status401Unauthorized);
    }

    private static IResult Forbidden() =>
        ApiV1Contracts.Fail("花信如期仅对当前情侣关系中的双方开放。", StatusCodes.Status403Forbidden);

    private static int Year(string? year, SiteClock clock) {
        var parsed = ApiV1Params.Number(year);
        return parsed is >= 1900 and <= 2200 ? parsed.Value : clock.Today.Year;
    }

    private static int Month(string? month, SiteClock clock) {
        var parsed = ApiV1Params.Number(month);
        return parsed is >= 1 and <= 12 ? parsed.Value : clock.Today.Month;
    }

    private static bool Date(string? value, out DateOnly date) =>
        DateOnly.TryParseExact(value?.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);

    private static ApiV1Contracts.CyclePage Page(CycleDashboard dashboard) => new(
        Current(dashboard.Current),
        Statistics(dashboard.Statistics),
        CycleCalendarPayload.From(dashboard.Calendar),
        [.. dashboard.History.Items.Select(CycleRecordPayload.From)],
        dashboard.History.Page,
        dashboard.History.PageSize,
        dashboard.History.TotalCount,
        dashboard.History.TotalPages,
        dashboard.History.HasPrevious,
        dashboard.History.HasNext,
        Options());

    private static ApiV1Contracts.CycleCurrentData Current(CycleCurrentStatus current) => new(
        current.IsActive,
        current.ActiveRecordId,
        current.StartedOn?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        current.ActiveDay,
        current.ExpectedEnd?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        current.DaysUntilExpectedStart,
        current.IsLate,
        current.Phase.Name(),
        current.DayOfCycle,
        current.CycleLength,
        current.Headline,
        current.Detail,
        current.Progress,
        current.Summary?.Text,
        current.Summary?.FromModel ?? false);

    private static ApiV1Contracts.CycleStatisticsData Statistics(CycleStatistics statistics) => new(
        statistics.TotalRecords,
        statistics.CompletedRecords,
        statistics.AverageCycleDays,
        statistics.AveragePeriodDays,
        statistics.ShortestCycleDays,
        statistics.LongestCycleDays,
        statistics.CycleSwingDays,
        statistics.Analyzer,
        statistics.NextPrediction is { } prediction ? Prediction(prediction) : null);

    private static ApiV1Contracts.CyclePredictionData Prediction(CyclePrediction prediction) => new(
        prediction.ExpectedStart.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        prediction.WindowStart.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        prediction.WindowEnd.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        prediction.WindowDays,
        prediction.Ovulation?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        prediction.FertileStart?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        prediction.FertileEnd?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        prediction.SampleCount,
        prediction.Confidence);

    /// <summary>
    /// 表单里的可选项和月历名词说明。由服务端按 CycleLabels 给出，前端不再抄一份中文，
    /// 枚举值和旧页面表单提交的是同一套。
    /// </summary>
    private static ApiV1Contracts.CycleFormOptionsData Options() => new(
        [.. CycleLabels.AllFlows.Select(item => Option((int)item, item.Name()))],
        [.. CycleLabels.AllMoods.Select(item => Option((int)item, item.Name()))],
        [.. CycleLabels.AllSymptoms.Select(item => Option((int)item, item.Name()))],
        [.. CycleLabels.AllIntimacyProtections.Select(item => Option((int)item, item.Name()))],
        [.. CycleLabels.AllIntimacyOutcomes.Select(item => Option((int)item, item.Name()))],
        [.. Enumerable.Range(0, 4).Select(level => Option(level, CycleLabels.PainName(level)))],
        [
            Guide(CyclePhase.Period, "period"),
            Guide(CyclePhase.Follicular, "follicular"),
            Guide(CyclePhase.Fertile, "fertile"),
            Guide(CyclePhase.Ovulation, "ovulation"),
            Guide(CyclePhase.Luteal, "luteal"),
            Guide(CyclePhase.Observation, "observation"),
            Guide(CyclePhase.Predicted, "predicted")
        ]);

    private static ApiV1Contracts.CycleOptionData Option(int value, string name) => new(value, name);

    private static ApiV1Contracts.CyclePhaseGuideData Guide(CyclePhase phase, string slug) =>
        new(slug, phase.Name(), phase.Describe());
}

public static partial class ApiV1Contracts {
    // ---------- 花信如期 ----------

    /// <param name="PhaseName">今天所处的阶段（经期、卵泡期、易孕期、排卵日、黄体期、观察期）</param>
    /// <param name="Progress">环形进度的比例，0 到 1</param>
    /// <param name="SummaryFromModel">本次小结是不是模型写的</param>
    public sealed record CycleCurrentData(
        bool IsActive,
        int? ActiveRecordId,
        string? StartedOn,
        int ActiveDay,
        string? ExpectedEnd,
        int? DaysUntilExpectedStart,
        bool IsLate,
        string PhaseName,
        int? DayOfCycle,
        int? CycleLength,
        string Headline,
        string Detail,
        double Progress,
        string? Summary,
        bool SummaryFromModel);

    public sealed record CycleStatisticsData(
        int TotalRecords,
        int CompletedRecords,
        int? AverageCycleDays,
        int? AveragePeriodDays,
        int? ShortestCycleDays,
        int? LongestCycleDays,
        int? CycleSwingDays,
        string Analyzer,
        CyclePredictionData? NextPrediction);

    public sealed record CyclePredictionData(
        string ExpectedStart,
        string WindowStart,
        string WindowEnd,
        int WindowDays,
        string? Ovulation,
        string? FertileStart,
        string? FertileEnd,
        int SampleCount,
        int Confidence);

    public sealed record CyclePage(
        CycleCurrentData Current,
        CycleStatisticsData Statistics,
        CycleCalendarPayload Calendar,
        CycleRecordPayload[] History,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext,
        CycleFormOptionsData Options) : ApiResponse;

    /// <param name="Status">saved、alreadyProcessed、requiresConfirmation、conflict、invalid、forbidden</param>
    /// <param name="Message">后端给的那句人话，页面原样显示</param>
    /// <param name="RecordId">这次写到的是哪一条记录</param>
    public sealed record CycleWriteData(string Status, string Message, int? RecordId);

    /// <param name="HasApiKey">只告诉「有没有」；API Key 本身只写不读</param>
    /// <param name="IsUsable">当前配置能不能直接调用模型</param>
    /// <param name="UsesModel">现在实际生效的是模型还是站内规则</param>
    public sealed record CycleSettingsData(
        bool Enabled,
        string? BaseUrl,
        string? Model,
        bool HasApiKey,
        string? Tone,
        int TimeoutSeconds,
        int MaxOutputTokens,
        int RefreshHours,
        bool IsUsable,
        bool UsesModel);

    public sealed record CycleProbeData(bool Ok, string Message, string Text);

    /// <summary>表单里的一个可选项：枚举值和中文说法。</summary>
    public sealed record CycleOptionData(int Value, string Name);

    /// <summary>月历上的一个名词：类名、中文名和一句说明。</summary>
    public sealed record CyclePhaseGuideData(string Slug, string Name, string Hint);

    /// <summary>补充记录和名词说明要用到的全部可选项，由服务端按 CycleLabels 给出。</summary>
    public sealed record CycleFormOptionsData(
        CycleOptionData[] Flows,
        CycleOptionData[] Moods,
        CycleOptionData[] Symptoms,
        CycleOptionData[] Protections,
        CycleOptionData[] Outcomes,
        CycleOptionData[] PainLevels,
        CyclePhaseGuideData[] Phases);
}
