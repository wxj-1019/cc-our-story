// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Anniversaries;
using OurStory.Web.Infrastructure;
using System.Globalization;

namespace OurStory.Web.Api.V1;

/// <summary>后台的纪念日：列表、读取、创建、更新、删除，以及农历月份的级联。</summary>
public static class ApiV1AdminAnniversaries {
    private const int PageSize = PageNumbers.AdminPageSize;

    public sealed record SaveRequest(
        int? Id,
        string? Title,
        string? CalendarType,
        string? AnniversaryDate,
        int? LunarYear,
        string? LunarMonthKey,
        int? LunarDay,
        string? Note,
        string? CoverUrl,
        string? Kind,
        bool RepeatYearly,
        bool IsPrivate);

    /// <summary>后台的纪念日列表，和旧页面一样按服务给出的顺序分页。</summary>
    public static async Task<IResult> PageAsync(HttpContext context, string? page, IAnniversaryService anniversaries) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var all = await anniversaries.GetAllAsync(context.RequestAborted);
        var number = ApiV1Params.Page(page);
        var totalPages = Math.Max(1, (all.Count + PageSize - 1) / PageSize);
        number = Math.Min(number, totalPages);
        var items = all.Skip((number - 1) * PageSize).Take(PageSize).ToArray();
        return Results.Json(new ApiV1Contracts.AdminAnniversariesPage(
            [.. items.Select(Item)],
            number,
            PageSize,
            all.Count,
            totalPages,
            number > 1,
            number < totalPages), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>读取一个纪念日，给编辑表单用；农历的日期同时拆成农历年月日。</summary>
    public static async Task<IResult> GetAsync(HttpContext context, int id, IAnniversaryService anniversaries) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var item = await anniversaries.GetByIdAsync(id, context.RequestAborted);
        if (item is null) {
            return ApiV1Contracts.Fail("这个纪念日不存在。", StatusCodes.Status404NotFound);
        }

        ChineseLunarDate? lunar = item.CalendarType == AnniversaryCalendarType.Lunar
            ? ChineseLunarCalendar.FromSolar(item.AnniversaryDate)
            : null;
        return Results.Json(new ApiV1Contracts.AnniversaryEditData(
            item.Id,
            item.Title,
            item.Note,
            item.CoverUrl,
            item.Kind.Key(),
            item.CalendarType.Key(),
            item.AnniversaryDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            lunar?.Year,
            lunar is { } value ? $"{value.Month}{(value.IsLeapMonth ? "-leap" : string.Empty)}" : null,
            lunar?.Day,
            item.RepeatYearly,
            item.IsPrivate), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>创建或更新一个纪念日；农历的日期在这里换算成公历再交给服务。</summary>
    public static async Task<IResult> SaveAsync(HttpContext context, SaveRequest request, IAnniversaryService anniversaries, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;
        if (Validate(request, out var date, out var kind, out var calendarType) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        var model = new AnniversaryEditModel {
            Title = request.Title!.Trim(),
            AnniversaryDate = date,
            CalendarType = calendarType,
            Note = request.Note,
            CoverUrl = request.CoverUrl,
            Kind = kind,
            RepeatYearly = request.RepeatYearly,
            IsPrivate = request.IsPrivate
        };
        if (request.Id is { } id) {
            return await anniversaries.UpdateAsync(id, model, context.RequestAborted)
                ? Results.Json(new ApiV1Contracts.AnniversarySaved(id), statusCode: StatusCodes.Status200OK)
                : ApiV1Contracts.Fail("这个纪念日不存在。", StatusCodes.Status404NotFound);
        }

        var created = await anniversaries.CreateAsync(model, context.User.UserId(), context.RequestAborted);
        return Results.Json(new ApiV1Contracts.AnniversarySaved(created.Id), statusCode: StatusCodes.Status201Created);
    }

    /// <summary>删除一个纪念日。</summary>
    public static async Task<IResult> DeleteAsync(HttpContext context, int id, IAnniversaryService anniversaries, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        return await anniversaries.DeleteAsync(id, context.RequestAborted)
            ? Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail("这个纪念日不存在。", StatusCodes.Status404NotFound);
    }

    /// <summary>某一年的农历月份（含闰月），给表单的年份切换用。</summary>
    public static IResult LunarMonths(HttpContext context, string? year) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var value = ApiV1Params.Number(year);
        var months = value is { } chosen && chosen >= ChineseLunarCalendar.MinimumYear && chosen <= ChineseLunarCalendar.MaximumYear
            ? AnniversaryLunarMonths.ForYear(chosen)
            : [];
        var items = months
            .Select(month => new ApiV1Contracts.LunarMonthData(month.Value, month.Label, month.Days))
            .ToArray();
        return Results.Json(new ApiV1Contracts.LunarMonthList(items), statusCode: StatusCodes.Status200OK);
    }

    private static ApiV1Contracts.AdminAnniversaryData Item(AnniversaryOccurrence item) => new(
        item.Id,
        item.Title,
        item.Url,
        item.Kind.Key(),
        AnniversaryKinds.Name(item.Kind),
        item.CalendarType.Key(),
        item.CalendarName,
        item.OriginalDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        item.NextDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        item.DaysUntil,
        item.RepeatYearly,
        item.IsPrivate,
        item.IsArchived,
        item.IsToday,
        item.AuthorName,
        item.CoverUrl);

    private static Dictionary<string, string>? Validate(
        SaveRequest request,
        out DateOnly date,
        out AnniversaryKind kind,
        out AnniversaryCalendarType calendarType) {
        var errors = new Dictionary<string, string>();
        date = default;
        kind = AnniversaryKind.Love;
        calendarType = AnniversaryCalendarType.Solar;

        var title = request.Title?.Trim() ?? string.Empty;
        if (title.Length == 0) {
            errors["title"] = "名称不能为空";
        } else if (title.Length > 80) {
            errors["title"] = "名称不能超过 80 个字符。";
        }
        CheckLength(errors, request.CoverUrl, 500, "coverUrl", "封面图片地址");
        CheckLength(errors, request.Note, 8000, "note", "这一天的故事");

        if (request.CalendarType is not null and not ("solar" or "lunar")) {
            errors["calendarType"] = "请选择历法";
        } else {
            calendarType = request.CalendarType == "lunar" ? AnniversaryCalendarType.Lunar : AnniversaryCalendarType.Solar;
        }

        if (calendarType == AnniversaryCalendarType.Solar) {
            if (!DateOnly.TryParseExact(request.AnniversaryDate?.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date)) {
                errors["anniversaryDate"] = "请填写日期";
            }
        } else {
            if (request.LunarYear is not { } year || year < ChineseLunarCalendar.MinimumYear || year > ChineseLunarCalendar.MaximumYear) {
                errors["lunarYear"] = "请选择有效的农历年份";
            } else if (request.LunarDay is not { } day) {
                errors["lunarDay"] = "请选择农历日";
            } else {
                var parts = (request.LunarMonthKey ?? string.Empty).Split('-', StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length is < 1 or > 2 || !int.TryParse(parts[0], out var month)) {
                    errors["lunarMonthKey"] = "请选择有效的农历月份";
                } else if (!ChineseLunarCalendar.TryToSolar(new ChineseLunarDate(year, month, day, parts.Length == 2 && parts[1] == "leap"), out date)) {
                    errors["lunarDay"] = "这个农历日期不存在，请重新选择";
                }
            }
        }

        if (!Enum.TryParse<AnniversaryKind>(request.Kind, ignoreCase: true, out kind)
            || Enum.GetName(kind) is not { } kindName
            || !string.Equals(kindName, request.Kind, StringComparison.OrdinalIgnoreCase)) {
            errors["kind"] = "请选择分类";
        }

        return errors.Count == 0 ? null : errors;
    }

    private static void CheckLength(Dictionary<string, string> errors, string? value, int max, string field, string label) {
        if (value?.Trim().Length > max) {
            errors[field] = $"{label}不能超过 {max} 个字符。";
        }
    }
}

public static partial class ApiV1Contracts {
    // ---------- 后台纪念日 ----------

    public sealed record AdminAnniversaryData(
        int Id,
        string Title,
        string Url,
        string Kind,
        string KindName,
        string CalendarType,
        string CalendarName,
        string OriginalDate,
        string? NextDate,
        int? DaysUntil,
        bool RepeatYearly,
        bool IsPrivate,
        bool IsArchived,
        bool IsToday,
        string AuthorName,
        string? CoverUrl);

    public sealed record AdminAnniversariesPage(
        AdminAnniversaryData[] Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext) : ApiResponse;

    public sealed record AnniversaryEditData(
        int Id,
        string Title,
        string? Note,
        string? CoverUrl,
        string Kind,
        string CalendarType,
        string AnniversaryDate,
        int? LunarYear,
        string? LunarMonthKey,
        int? LunarDay,
        bool RepeatYearly,
        bool IsPrivate) : ApiResponse;

    public sealed record AnniversarySaved(int Id) : ApiResponse;

    public sealed record LunarMonthData(string Value, string Label, int Days);

    public sealed record LunarMonthList(LunarMonthData[] Months) : ApiResponse;
}
