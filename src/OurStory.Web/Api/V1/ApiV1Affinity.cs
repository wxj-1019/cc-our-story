// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Services.Affinity;
using OurStory.Services.Settings;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 心有灵犀：今天的题、答题、答题足迹，以及后台的封存题库和出题。
/// </summary>
/// <remarks>
/// 只给两个人：访客 401，登录了但不是情侣一方的 403。个人模式下整个模块由 SitePrivacy 隐藏。
/// 封存题目的题干和选项不进后台列表（启封前不公开）；对方答案只有揭晓后才给。
/// 业务规则全在 <see cref="IAffinityService"/>，这里只做请求和响应的转换。
/// </remarks>
public static class ApiV1Affinity {
    /// <summary>答题足迹每页几条，和旧页面一致。</summary>
    public const int HistoryPageSize = PageNumbers.AffinityHistoryPageSize;

    private const int AdminPageSize = PageNumbers.AdminPageSize;

    public sealed record AnswerRequest(int DailyQuestionId, int[]? SelectedOptionIndexes, string? Text);

    public sealed record QuestionRequest(string? Text, string? Category, string? Type, string[]? Options);

    /// <summary>今天的题、四个数字和一页答题足迹。</summary>
    public static async Task<IResult> DashboardAsync(
        HttpContext context,
        string? page,
        IAffinityService affinity,
        ISettingsService settings) {
        if (Deny(context) is { } denied) return denied;

        var dashboard = await affinity.GetDashboardAsync(
            context.User.UserId()!.Value, context.User.Role(), ApiV1Params.Page(page), HistoryPageSize, context.RequestAborted);
        var site = await settings.GetAsync(context.RequestAborted);
        return Results.Json(Page(dashboard, site, context.User.Role()), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>提交今天这一题的答案；答案交上去就不能改。</summary>
    public static async Task<IResult> AnswerAsync(
        HttpContext context,
        AnswerRequest request,
        IAffinityService affinity,
        IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var result = await affinity.SubmitAsync(
            request.DailyQuestionId,
            new AffinityAnswerSubmission(request.SelectedOptionIndexes ?? [], request.Text),
            context.User.UserId()!.Value,
            context.User.Role(),
            context.RequestAborted);
        return result switch {
            AffinitySubmitResult.Accepted => Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK),
            AffinitySubmitResult.AlreadyAnswered =>
                ApiV1Contracts.Fail("今天已经回答过啦，每个人每天只能提交一次。", StatusCodes.Status409Conflict),
            AffinitySubmitResult.InvalidAnswer =>
                ApiV1Contracts.Fail("请按题型要求填写答案后再提交。", StatusCodes.Status422UnprocessableEntity),
            AffinitySubmitResult.InvalidQuestion =>
                ApiV1Contracts.Fail("今日题目已经更新，请重新打开页面。", StatusCodes.Status409Conflict),
            _ => ApiV1Contracts.Fail("仅两个人可参与。", StatusCodes.Status403Forbidden)
        };
    }

    /// <summary>后台：待启封的题和共同作答记录，两个分页各算各的；附出题时要用的分类。</summary>
    public static async Task<IResult> AdminPageAsync(HttpContext context, string? page, string? answeredPage, IAffinityService affinity) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var questions = await affinity.GetSealedQuestionsAsync(ApiV1Params.Page(page), AdminPageSize, context.RequestAborted);
        var answered = await affinity.GetAnsweredQuestionsAsync(ApiV1Params.Page(answeredPage), AdminPageSize, context.RequestAborted);
        return Results.Json(AdminPage(questions, answered), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>出一道题：创建即封存，之后不能改也不能删。</summary>
    public static async Task<IResult> CreateQuestionAsync(
        HttpContext context,
        QuestionRequest request,
        IAffinityService affinity,
        IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (Validate(request, out var type, out var options) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        try {
            var card = await affinity.CreateQuestionAsync(new AffinityQuestionCreateModel {
                Text = request.Text!.Trim(),
                Category = request.Category!.Trim(),
                Type = type,
                Options = options
            }, context.User.UserId()!.Value, context.RequestAborted);
            return Results.Json(new ApiV1Contracts.AffinityQuestionSaved(card.Id), statusCode: StatusCodes.Status201Created);
        } catch (ArgumentException exception) {
            // 服务层的最后一道把关（题干、分类或选项不符合要求）
            return ApiV1Contracts.Fail(exception.Message, StatusCodes.Status422UnprocessableEntity);
        }
    }

    /// <summary>字段名归类的错误；都对时返回 null。字段名和前端表单的一致。</summary>
    public static IReadOnlyDictionary<string, string>? Validate(
        QuestionRequest request,
        out AffinityQuestionType type,
        out IReadOnlyList<string> options) {
        var errors = new Dictionary<string, string>();
        type = AffinityQuestionType.SingleChoice;

        var text = request.Text?.Trim() ?? string.Empty;
        if (text.Length == 0) {
            errors["text"] = "请填写题目";
        } else if (text.Length is < 2 or > 300) {
            errors["text"] = "题目应为 2 到 300 字";
        }

        var category = request.Category?.Trim() ?? string.Empty;
        if (category.Length == 0 || !AffinityQuestionCategories.Contains(category)) {
            errors["category"] = "请选择分类";
        }

        var validType = request.Type switch {
            "singleChoice" => (AffinityQuestionType?)AffinityQuestionType.SingleChoice,
            "multipleChoice" => AffinityQuestionType.MultipleChoice,
            "openEnded" => AffinityQuestionType.OpenEnded,
            _ => null
        };
        if (validType is not { } chosen) {
            errors["type"] = "请选择有效题型";
        } else {
            type = chosen;
        }

        // 选项一行一个：去掉空白行、去重，和旧页面一样
        options = [.. (request.Options ?? [])
            .Select(option => option.Trim())
            .Where(option => option.Length > 0)
            .Distinct(StringComparer.Ordinal)];
        if (validType is AffinityQuestionType.SingleChoice or AffinityQuestionType.MultipleChoice) {
            if (options.Count is < 2 or > 8) {
                errors["options"] = "单选题和多选题请填写 2 到 8 个不重复选项，每行一个";
            } else if (options.Any(option => option.Length > 120)) {
                errors["options"] = "每个选项不能超过 120 字。";
            }
        } else if (validType is AffinityQuestionType.OpenEnded && options.Count > 0) {
            errors["options"] = "开放题不需要设置选项";
        }

        return errors.Count == 0 ? null : errors;
    }

    /// <summary>只给两个人：没登录 401，登录了但不是情侣一方的 403。</summary>
    private static IResult? Deny(HttpContext context) {
        context.Response.Headers.CacheControl = "no-store";
        if (context.User.UserId() is not null && context.User.Role() is UserRole.Boy or UserRole.Girl) return null;

        return context.User.IsOwner()
            ? ApiV1Contracts.Fail("仅两个人可参与。", StatusCodes.Status403Forbidden)
            : ApiV1Contracts.Fail("请先登录。", StatusCodes.Status401Unauthorized);
    }

    private static ApiV1Contracts.AffinityPage Page(AffinityDashboard dashboard, SiteSettings site, UserRole role) => new(
        site.RoleName(role),
        site.RoleName(role == UserRole.Boy ? UserRole.Girl : UserRole.Boy),
        dashboard.Today is { } today ? Today(today, site) : null,
        new ApiV1Contracts.AffinityStatsData(
            dashboard.Stats.TotalAnswers,
            dashboard.Stats.CurrentStreak,
            dashboard.Stats.SameChoiceAnswerDays,
            dashboard.Stats.CreatedQuestions),
        [.. dashboard.History.Items.Select(item => History(item, site))],
        dashboard.History.Page,
        dashboard.History.PageSize,
        dashboard.History.TotalCount,
        dashboard.History.TotalPages,
        dashboard.History.HasPrevious,
        dashboard.History.HasNext);

    private static ApiV1Contracts.AffinityTodayData Today(AffinityToday today, SiteSettings site) => new(
        today.DailyQuestionId,
        today.Day,
        today.LoveDay,
        today.CreatorRole is { } role ? site.RoleName(role) : "系统预置",
        today.Question,
        today.Category,
        today.Type.Key(),
        today.Options,
        today.RewardPoints,
        today.MyAnswer is { } mine ? Answer(mine) : null,
        today.MyAnsweredAt,
        // 没揭晓之前不带对方的答案，也不带对方答题的时间
        today.PartnerAnswer is { } partner ? Answer(partner) : null,
        today.PartnerAnsweredAt,
        today.HasSameAnswer);

    private static ApiV1Contracts.AffinityAnswerData Answer(AffinityAnswerValue answer) =>
        new(answer.SelectedOptionIndexes, answer.Text);

    private static ApiV1Contracts.AffinityHistoryItemData History(AffinityHistoryItem item, SiteSettings site) => new(
        item.DailyQuestionId,
        item.Day,
        item.LoveDay,
        item.CreatorRole is { } role ? site.RoleName(role) : "系统预置",
        item.Question,
        item.Category,
        item.Type.Key(),
        item.MyAnswer,
        item.MyAnsweredAt,
        item.PartnerAnswer,
        item.PartnerAnsweredAt,
        item.RewardPoints,
        item.HasSameAnswer);

    private static ApiV1Contracts.AffinityAdminPage AdminPage(
        PagedList<AffinityQuestionCard> questions,
        PagedList<AffinityAnsweredQuestionCard> answered) => new(
            [.. AffinityQuestionCategories.All],
            new ApiV1Contracts.AffinityQuestionList(
                [.. questions.Items.Select(item => new ApiV1Contracts.AffinityQuestionData(
                    item.Id, item.Category, item.Type.Key(), item.OptionCount, item.RewardPoints, item.CreatorName, item.CreatedAt))],
                questions.Page, questions.PageSize, questions.TotalCount, questions.TotalPages, questions.HasPrevious, questions.HasNext),
            new ApiV1Contracts.AffinityAnsweredList(
                [.. answered.Items.Select((item, index) => new ApiV1Contracts.AffinityAnsweredQuestionData(
                    item.DailyQuestionId, item.Day, item.LoveDay, item.Question, item.Category, item.Type.Key(),
                    item.RewardPoints, item.CreatorName, item.RevealedAt,
                    // 链到前台答题足迹里对应的那一条（前台每页比后台少，页码要重新算）
                    HistoryUrl(answered.Page, answered.PageSize, index, item.DailyQuestionId)))],
                answered.Page, answered.PageSize, answered.TotalCount, answered.TotalPages, answered.HasPrevious, answered.HasNext));

    private static string HistoryUrl(int page, int pageSize, int index, int dailyQuestionId) {
        var absoluteIndex = ((page - 1) * pageSize) + index;
        var historyPage = (absoluteIndex / HistoryPageSize) + 1;
        var pageQuery = historyPage > 1 ? $"?page={historyPage}" : string.Empty;
        return $"/affinity{pageQuery}#affinity-history-{dailyQuestionId}";
    }
}

public static partial class ApiV1Contracts {
    // ---------- 心有灵犀 ----------

    /// <param name="SelectedOptionIndexes">选择题选了哪几项，按选项顺序</param>
    /// <param name="Text">开放题写的话；选择题是 null</param>
    public sealed record AffinityAnswerData(IReadOnlyList<int> SelectedOptionIndexes, string? Text);

    /// <param name="CreatorName">这道题是谁出的，预置的就是「系统预置」</param>
    /// <param name="MyAnswer">自己还没答就是 null；对方没答完之前，对方的一律是 null</param>
    /// <param name="PartnerAnswer">只有两个人都答完才有</param>
    public sealed record AffinityTodayData(
        int DailyQuestionId,
        string Day,
        int LoveDay,
        string CreatorName,
        string Question,
        string Category,
        string Type,
        IReadOnlyList<string> Options,
        int RewardPoints,
        AffinityAnswerData? MyAnswer,
        DateTime? MyAnsweredAt,
        AffinityAnswerData? PartnerAnswer,
        DateTime? PartnerAnsweredAt,
        bool HasSameAnswer);

    public sealed record AffinityStatsData(int TotalAnswers, int CurrentStreak, int SameChoiceAnswerDays, int CreatedQuestions);

    /// <summary>一条已经揭晓的答题足迹；两个人的答案都是排好序的文字。</summary>
    public sealed record AffinityHistoryItemData(
        int DailyQuestionId,
        string Day,
        int LoveDay,
        string CreatorName,
        string Question,
        string Category,
        string Type,
        string MyAnswer,
        DateTime MyAnsweredAt,
        string PartnerAnswer,
        DateTime PartnerAnsweredAt,
        int RewardPoints,
        bool HasSameAnswer);

    public sealed record AffinityPage(
        string MyName,
        string PartnerName,
        AffinityTodayData? Today,
        AffinityStatsData Stats,
        AffinityHistoryItemData[] History,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext) : ApiResponse;

    /// <summary>后台待启封的题目：只有元数据，没有题干和选项。</summary>
    public sealed record AffinityQuestionData(
        int Id,
        string Category,
        string Type,
        int OptionCount,
        int RewardPoints,
        string CreatorName,
        DateTime CreatedAt);

    public sealed record AffinityAnsweredQuestionData(
        int DailyQuestionId,
        string Day,
        int LoveDay,
        string Question,
        string Category,
        string Type,
        int RewardPoints,
        string CreatorName,
        DateTime RevealedAt,
        string HistoryUrl);

    public sealed record AffinityQuestionList(
        AffinityQuestionData[] Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext);

    public sealed record AffinityAnsweredList(
        AffinityAnsweredQuestionData[] Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext);

    public sealed record AffinityAdminPage(
        string[] Categories,
        AffinityQuestionList Questions,
        AffinityAnsweredList Answered) : ApiResponse;

    public sealed record AffinityQuestionSaved(int Id) : ApiResponse;
}
