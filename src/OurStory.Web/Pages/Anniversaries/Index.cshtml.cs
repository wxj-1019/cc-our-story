// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Anniversaries;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Pages.Anniversaries;

/// <summary>
/// 纪念日前台页面
/// </summary>
public class IndexModel(IAnniversaryService anniversaries, SiteClock clock) : PageModel {
    /// <summary>
    /// 获取按下一次发生日期排序的纪念日
    /// </summary>
    public IReadOnlyList<AnniversaryOccurrence> Items { get; private set; } = [];

    /// <summary>
    /// 获取站点时区下的今天
    /// </summary>
    public DateOnly Today { get; private set; }

    /// <summary>
    /// 获取私密纪念日的数量
    /// </summary>
    public int PrivateCount { get; private set; }

    /// <summary>
    /// 处理 GET 请求
    /// </summary>
    public async Task OnGetAsync(CancellationToken cancellationToken) {
        var owner = User.IsOwner();
        Today = clock.Today;
        Items = await anniversaries.GetForViewerAsync(owner, cancellationToken);
        // 私密的有几条只告诉登录成员，和 /api/v1/anniversaries 一个口径：访客连「有几条」都不给
        PrivateCount = owner ? await anniversaries.CountPrivateAsync(cancellationToken) : 0;
    }

    /// <summary>
    /// 按批次返回时间轴回忆，用于滚动加载
    /// </summary>
    public async Task<JsonResult> OnGetTimelineAsync(int skip = 0, int take = 10, CancellationToken cancellationToken = default) {
        var all = AnniversaryLists.Timeline(await anniversaries.GetForViewerAsync(User.IsOwner(), cancellationToken));
        return Page(all, clock.Today, skip, take);
    }

    /// <summary>
    /// 按剩余天数返回年度提醒，用于滚动加载
    /// </summary>
    public async Task<JsonResult> OnGetUpcomingAsync(int skip = 0, int take = 10, CancellationToken cancellationToken = default) {
        var all = AnniversaryLists.Upcoming(await anniversaries.GetForViewerAsync(User.IsOwner(), cancellationToken));
        return Page(all, clock.Today, skip, take);
    }

    /// <summary>
    /// 返回一个真实的公历或农历月份，及其中发生的纪念日
    /// </summary>
    public async Task<JsonResult> OnGetCalendarAsync(
        string calendar = "solar",
        int? year = null,
        int? month = null,
        bool leap = false,
        CancellationToken cancellationToken = default) {
        var items = await anniversaries.GetForViewerAsync(User.IsOwner(), cancellationToken);
        // 计算在 AnniversaryCalendar 里，这里只把它交出去的样子摆好
        var current = AnniversaryCalendar.Build(items, clock.Today, IsLunar(calendar), year, month, leap);

        return new JsonResult(new {
            calendar = current.Lunar ? "lunar" : "solar",
            current.Year,
            current.Month,
            current.Leap,
            current.MonthKey,
            current.MinimumYear,
            current.MaximumYear,
            current.Rows,
            current.Months,
            previous = current.Previous,
            next = current.Next,
            cells = current.Cells.Select(cell => new {
                solarDate = cell.SolarDate.ToString("yyyy-MM-dd"),
                solarYear = cell.SolarDate.Year,
                solarMonth = cell.SolarDate.Month,
                lunarYear = cell.LunarDate.Year,
                lunarMonth = cell.LunarDate.Month,
                lunarLeap = cell.LunarDate.IsLeapMonth,
                cell.Primary,
                cell.Secondary,
                cell.SolarLabel,
                cell.LunarLabel,
                cell.Weekday,
                cell.Weekend,
                cell.Outside,
                cell.IsToday,
                records = cell.Records.Select(record => new {
                    record.Id,
                    record.Title,
                    record.Url,
                    // 旧页面的脚本和样式按全小写拼类名（kind-firstmeeting）；小驼峰的键只给 /api/v1 用
                    kind = record.Kind.ToString().ToLowerInvariant(),
                    kindName = AnniversaryKinds.Name(record.Kind),
                    kindIcon = AnniversaryKinds.Icon(record.Kind),
                    record.RepeatYearly,
                    record.IsPrivate,
                    record.AuthorName,
                    calendarName = record.CalendarType == AnniversaryCalendarType.Lunar ? "农历" : "公历"
                }).ToArray()
            }).ToArray()
        });
    }

    private static bool IsLunar(string calendar) =>
        string.Equals(calendar, "lunar", StringComparison.OrdinalIgnoreCase);

    private static JsonResult Page(IReadOnlyList<AnniversaryOccurrence> source, DateOnly today, int skip, int take) {
        var (batch, hasMore) = AnniversaryLists.Take(source, skip, take);
        var items = batch.Select(item => new {
            id = item.Id,
            url = item.Url,
            title = item.Title,
            summary = item.Summary,
            authorName = item.AuthorName,
            coverUrl = item.CoverUrl,
            kind = item.Kind.ToString().ToLowerInvariant(),
            kindName = KindName(item.Kind),
            calendarType = item.CalendarType.ToString().ToLowerInvariant(),
            calendarName = item.CalendarName,
            lunarDate = item.CalendarType == AnniversaryCalendarType.Lunar ? item.LunarDate.ShortText : string.Empty,
            originalDate = item.OriginalDate.ToString("yyyy-MM-dd"),
            nextDate = item.NextDate?.ToString("yyyy-MM-dd"),
            daysUntil = item.DaysUntil,
            dayNumber = Math.Max(1, today.DayNumber - item.OriginalDate.DayNumber + 1),
            repeatYearly = item.RepeatYearly,
            isPrivate = item.IsPrivate,
            isArchived = item.IsArchived
        }).ToArray();
        return new JsonResult(new {
            items,
            hasMore
        });
    }

    /// <summary>
    /// 获取分类的中文名称
    /// </summary>
    public static string KindName(AnniversaryKind kind) => AnniversaryKinds.Name(kind);

    /// <summary>
    /// 获取分类对应图标
    /// </summary>
    public static string KindIcon(AnniversaryKind kind) => AnniversaryKinds.Icon(kind);
}
