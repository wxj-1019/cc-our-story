// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Globalization;
using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Anniversaries;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>纪念日列表、月历和详情：怎么按访问者取数，以及交给前端的安全响应形状。</summary>
public static class ApiV1Anniversaries {
    /// <param name="owner">是不是登录成员。私密的日子成员才看得到，有几条也只告诉成员</param>
    /// <param name="calendar">地址里的历法，lunar（不分大小写）是农历，其余都是公历</param>
    /// <param name="year">地址里的年份，读不出来是 null</param>
    /// <param name="month">地址里的月份，读不出来是 null</param>
    /// <param name="leap">是不是农历的闰月</param>
    /// <param name="anniversaries">纪念日服务</param>
    /// <param name="clock">站点时钟，「今天」按站点时区算</param>
    /// <param name="media">封面地址换算</param>
    public static async Task<IResult> GetAsync(
        bool owner,
        string? calendar,
        int? year,
        int? month,
        bool leap,
        IAnniversaryService anniversaries,
        SiteClock clock,
        MediaUrls media,
        CancellationToken cancellationToken) {
        var items = await anniversaries.GetForViewerAsync(owner, cancellationToken);
        // 私密的有几条只告诉登录成员：访客连「有几条」都不该知道
        var privateCount = owner ? await anniversaries.CountPrivateAsync(cancellationToken) : 0;
        var current = AnniversaryCalendar.Build(
            items,
            clock.Today,
            lunar: string.Equals(calendar, "lunar", StringComparison.OrdinalIgnoreCase),
            year,
            month,
            leap);
        return Results.Json(
            Page(items, current, clock.Today, privateCount, media.Cover),
            statusCode: StatusCodes.Status200OK);
    }

    /// <summary>地址里的闰月标记：1、true、TRUE 都算，其余（没给、0）不算。</summary>
    public static bool IsLeap(string? leap) =>
        leap is "1" || string.Equals(leap, "true", StringComparison.OrdinalIgnoreCase);

    /// <param name="id">地址里的编号</param>
    /// <param name="owner">是不是登录成员</param>
    /// <param name="anniversaries">纪念日服务</param>
    /// <param name="articleMedia">把故事里的图片换成预览档</param>
    /// <param name="clock">站点时钟</param>
    /// <param name="media">封面地址换算</param>
    /// <remarks>访客看不到的私密日子和不存在的一视同仁，都是 404。</remarks>
    public static async Task<IResult> GetDetailAsync(
        int id,
        bool owner,
        IAnniversaryService anniversaries,
        ArticleMedia articleMedia,
        SiteClock clock,
        MediaUrls media,
        CancellationToken cancellationToken) {
        // 前后篇要从同一名单里找，所以一次取回当前访问者能看到的全部
        var timeline = AnniversaryLists.Timeline(await anniversaries.GetForViewerAsync(owner, cancellationToken));
        var index = 0;
        while (index < timeline.Count && timeline[index].Id != id) index++;
        if (index >= timeline.Count) {
            return ApiV1Contracts.Fail("这个日子不存在。", StatusCodes.Status404NotFound);
        }

        var html = await articleMedia.RenderHtmlAsync(timeline[index].NoteHtml, $"anniversary-{id}", cancellationToken);
        return Results.Json(
            Detail(
                timeline[index],
                html,
                index > 0 ? timeline[index - 1] : null,
                index + 1 < timeline.Count ? timeline[index + 1] : null,
                clock.Today,
                media.Cover),
            statusCode: StatusCodes.Status200OK);
    }

    /// <param name="items">当前访问者能看到的纪念日，顺序不限</param>
    /// <param name="calendar">这个月访问者要看的那张月历</param>
    /// <param name="today">站点时区下的今天</param>
    /// <param name="privateCount">私密纪念日的数量；访客这里是 0</param>
    /// <param name="cover">封面地址换算</param>
    public static ApiV1Contracts.Anniversaries Page(
        IReadOnlyList<AnniversaryOccurrence> items,
        CalendarMonth calendar,
        DateOnly today,
        int privateCount,
        Func<string?, string> cover) => new(
            Iso(today),
            items.Count,
            privateCount,
            [.. AnniversaryLists.Timeline(items).Select(item => ToData(item, today, cover))],
            [.. AnniversaryLists.Upcoming(items).Select(item => ToData(item, today, cover))],
            ToData(calendar));

    /// <param name="item">这一条纪念日，调用方已经确认过当前访问者能看</param>
    /// <param name="storyHtml">服务端改写过图片的故事正文</param>
    /// <param name="previous">时间轴上紧挨着的前一条，没有就是 null</param>
    /// <param name="next">时间轴上紧挨着的后一条，没有就是 null</param>
    /// <param name="today">站点时区下的今天</param>
    /// <param name="cover">封面地址换算</param>
    public static ApiV1Contracts.AnniversaryDetail Detail(
        AnniversaryOccurrence item,
        string storyHtml,
        AnniversaryOccurrence? previous,
        AnniversaryOccurrence? next,
        DateOnly today,
        Func<string?, string> cover) => new(
            ToData(item, today, cover),
            storyHtml,
            previous is null ? null : new ApiV1Contracts.AnniversaryLinkData(previous.Id, previous.Title, previous.Url),
            next is null ? null : new ApiV1Contracts.AnniversaryLinkData(next.Id, next.Title, next.Url));

    /// <summary>
    /// 「下一个日子」：还没成为历史、还会再来的日子里最近的那个，今天也算。
    /// 和「每年提醒」不一样：只发生一次、还没到的那一天也算进来（比如定在将来的婚期）。
    /// </summary>
    /// <param name="items">当前访问者能看到的纪念日，顺序不限</param>
    public static AnniversaryOccurrence? Next(IEnumerable<AnniversaryOccurrence> items) =>
        items
            .Where(item => !item.IsArchived && item.DaysUntil is >= 0)
            .OrderBy(item => item.DaysUntil)
            .ThenBy(item => item.Title)
            .FirstOrDefault();

    /// <param name="item">这一条纪念日，调用方已经确认过当前访问者能看</param>
    /// <param name="today">站点时区下的今天</param>
    /// <param name="cover">封面地址换算</param>
    internal static ApiV1Contracts.AnniversaryData ToData(AnniversaryOccurrence item, DateOnly today, Func<string?, string> cover) => new(
        item.Id,
        item.Title,
        item.Url,
        item.Summary,
        item.CoverUrl,
        cover(item.CoverUrl),
        item.Kind.Key(),
        AnniversaryKinds.Name(item.Kind),
        item.CalendarType.Key(),
        item.CalendarName,
        LunarText(item.OriginalDate),
        Iso(item.OriginalDate),
        item.NextDate is { } nextDate ? Iso(nextDate) : null,
        item.DaysUntil,
        Math.Max(1, today.DayNumber - item.OriginalDate.DayNumber + 1),
        item.Years,
        item.RepeatYearly,
        item.IsPrivate,
        item.IsArchived,
        item.IsToday,
        item.AuthorName);

    private static ApiV1Contracts.CalendarMonthData ToData(CalendarMonth calendar) => new(
        calendar.Lunar,
        calendar.Year,
        calendar.Month,
        calendar.Leap,
        calendar.MonthKey,
        calendar.MinimumYear,
        calendar.MaximumYear,
        calendar.Rows,
        [.. calendar.Months.Select(option => new ApiV1Contracts.CalendarMonthOptionData(option.Value, option.Label))],
        ToData(calendar.Previous),
        ToData(calendar.Next),
        [.. calendar.Cells.Select(ToData)]);

    private static ApiV1Contracts.CalendarCellData ToData(CalendarCell cell) => new(
        Iso(cell.SolarDate),
        cell.SolarDate.Year,
        cell.SolarDate.Month,
        cell.LunarDate.Year,
        cell.LunarDate.Month,
        cell.LunarDate.Day,
        cell.LunarDate.IsLeapMonth,
        cell.Primary,
        cell.Secondary,
        cell.SolarLabel,
        cell.LunarLabel,
        cell.Weekday,
        cell.Weekend,
        cell.Outside,
        cell.IsToday,
        [.. cell.Records.Select(record => new ApiV1Contracts.CalendarRecordData(
            record.Id, record.Title, record.Url, record.Kind.Key(), AnniversaryKinds.Name(record.Kind)))]);

    private static ApiV1Contracts.CalendarTargetData ToData(CalendarTarget target) =>
        new(target.Year, target.Month, target.Leap);

    /// <summary>原来那个日子的农历写法；早于农历能算的日子（1901 年 2 月以前）就留空。</summary>
    private static string LunarText(DateOnly date) {
        try {
            return ChineseLunarCalendar.FromSolar(date).ShortText;
        } catch (ArgumentOutOfRangeException) {
            return string.Empty;
        }
    }

    private static string Iso(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
