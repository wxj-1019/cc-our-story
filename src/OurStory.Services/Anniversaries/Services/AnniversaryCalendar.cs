// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Globalization;
using OurStory.Core.Models;
using OurStory.Core.Time;

namespace OurStory.Services.Anniversaries;

/// <summary>
/// 纪念日的月历：公历或农历的某一个月，每一天对应的农历，以及落在这一天的纪念日
/// </summary>
/// <remarks>
/// 只做计算，不读库。旧的前台页面和给新前端用的接口都从这里拿同一份结果。
/// </remarks>
public static class AnniversaryCalendar {
    /// <summary>月历至少排几行</summary>
    public const int MinimumRows = 5;

    /// <summary>月历的第一行和最后一行里有相邻月份的日子</summary>
    private const int SpillDays = 6;

    private static readonly string[] WeekdayNames = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

    /// <summary>
    /// 算出一张月历
    /// </summary>
    /// <param name="items">当前访问者能看到的纪念日</param>
    /// <param name="today">站点时区下的今天</param>
    /// <param name="lunar">按农历还是公历排</param>
    /// <param name="year">要看的年份；不给就看今年</param>
    /// <param name="month">要看的月份；不给就看本月</param>
    /// <param name="leap">农历时要看的是不是闰月；那一年没有闰月、或者闰的不是这个月时按平月算</param>
    /// <returns>这个月的月历</returns>
    public static CalendarMonth Build(
        IReadOnlyList<AnniversaryOccurrence> items,
        DateOnly today,
        bool lunar = false,
        int? year = null,
        int? month = null,
        bool leap = false) {
        ArgumentNullException.ThrowIfNull(items);

        var todayLunar = ChineseLunarCalendar.FromSolar(today);
        var viewYear = year ?? (lunar ? todayLunar.Year : today.Year);
        var viewMonth = month ?? (lunar ? todayLunar.Month : today.Month);

        DateOnly firstDate;
        int days;
        (CalendarTarget Previous, CalendarTarget Next) navigation;

        // 年份和月份先夹回能算的范围。贴着范围边缘的那几个月，月历首尾里相邻月份的日子换不出农历，再往里挪一格。
        for (var guard = 0; ; guard++) {
            (viewYear, viewMonth, leap) = Normalize(viewYear, viewMonth, leap, lunar);
            (firstDate, days) = Span(viewYear, viewMonth, leap, lunar);
            navigation = Navigate(viewYear, viewMonth, leap, lunar);

            var beforeIsKnown = CanConvert(firstDate.AddDays(-SpillDays));
            var afterIsKnown = CanConvert(firstDate.AddDays(days + SpillDays));
            if (guard >= 14 || (beforeIsKnown && afterIsKnown)) {
                break;
            }

            var step = beforeIsKnown ? navigation.Previous : navigation.Next;
            (viewYear, viewMonth, leap) = (step.Year, step.Month, step.Leap);
        }

        // 周一起排；第一行前面的空格留给上个月末尾的日子
        var leading = ((int)firstDate.DayOfWeek + 6) % 7;
        var rows = Math.Max(MinimumRows, (int)Math.Ceiling((leading + days) / 7d));

        var cells = Enumerable.Range(0, rows * 7)
            .Select(index => Cell(items, firstDate.AddDays(index - leading), today, lunar, viewYear, viewMonth, leap))
            .ToArray();

        var originalYears = items.Select(item => item.OriginalDate.Year).DefaultIfEmpty(today.Year);
        // 公历纪念日可以早于农历能算的日子（比如家里长辈的生日），换不出农历年的就按能算的第一年算
        var originalLunarYears = items
            .Select(item => CanConvert(item.OriginalDate) ? ChineseLunarCalendar.FromSolar(item.OriginalDate).Year : ChineseLunarCalendar.MinimumYear)
            .DefaultIfEmpty(todayLunar.Year);

        return new CalendarMonth(
            lunar,
            viewYear,
            viewMonth,
            leap,
            MonthKey(viewMonth, leap),
            // 年份下拉的范围：最早的一条记录所在的年份，到十年后
            lunar
                ? Math.Max(ChineseLunarCalendar.MinimumYear, originalLunarYears.Min())
                : Math.Max(ChineseLunarCalendar.MinimumYear, originalYears.Min()),
            lunar
                ? Math.Min(ChineseLunarCalendar.MaximumYear, Math.Max(todayLunar.Year + 10, viewYear))
                : Math.Min(ChineseLunarCalendar.MaximumYear, Math.Max(today.Year + 10, viewYear)),
            rows,
            lunar ? LunarMonthOptions(viewYear) : SolarMonthOptions(),
            navigation.Previous,
            navigation.Next,
            cells);
    }

    /// <summary>农历月、闰月在地址里怎么写：「7」或「7-leap」</summary>
    public static string MonthKey(int month, bool leap) => $"{month}{(leap ? "-leap" : string.Empty)}";

    private static (int Year, int Month, bool Leap) Normalize(int year, int month, bool leap, bool lunar) {
        year = Math.Clamp(year, ChineseLunarCalendar.MinimumYear, ChineseLunarCalendar.MaximumYear);
        month = Math.Clamp(month, 1, 12);
        if (!lunar || ChineseLunarCalendar.LeapMonth(year) != month) {
            leap = false;
        }

        return (year, month, leap);
    }

    // 这个月从哪天起、有几天
    private static (DateOnly FirstDate, int Days) Span(int year, int month, bool leap, bool lunar) => lunar
        ? (ChineseLunarCalendar.ToSolar(new ChineseLunarDate(year, month, 1, leap)), ChineseLunarCalendar.DaysInMonth(year, month, leap))
        : (new DateOnly(year, month, 1), DateTime.DaysInMonth(year, month));

    private static CalendarCell Cell(
        IReadOnlyList<AnniversaryOccurrence> items,
        DateOnly solarDate,
        DateOnly today,
        bool lunar,
        int viewYear,
        int viewMonth,
        bool leap) {
        var lunarDate = ChineseLunarCalendar.FromSolar(solarDate);
        var outside = lunar
            ? lunarDate.Year != viewYear || lunarDate.Month != viewMonth || lunarDate.IsLeapMonth != leap
            : solarDate.Year != viewYear || solarDate.Month != viewMonth;

        var records = items
            .Where(item => AnniversaryTimeline.OccursOn(item, solarDate))
            .OrderBy(item => item.Title)
            .Select(item => new CalendarRecord(
                item.Id, item.Title, item.Url, item.Kind, item.CalendarType, item.RepeatYearly, item.IsPrivate, item.AuthorName))
            .ToArray();

        return new CalendarCell(
            solarDate,
            lunarDate,
            lunar
                ? ChineseLunarCalendar.DayName(lunarDate.Day)
                : solarDate.Day.ToString(CultureInfo.InvariantCulture),
            lunar
                ? $"{solarDate.Month}/{solarDate.Day}"
                : lunarDate.Day == 1
                    ? ChineseLunarCalendar.MonthName(lunarDate.Month, lunarDate.IsLeapMonth)
                    : ChineseLunarCalendar.DayName(lunarDate.Day),
            solarDate.ToString("yyyy 年 M 月 d 日", CultureInfo.InvariantCulture),
            lunarDate.DisplayText,
            WeekdayNames[(int)solarDate.DayOfWeek],
            solarDate.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday,
            outside,
            solarDate == today,
            records);
    }

    private static bool CanConvert(DateOnly date) {
        try {
            _ = ChineseLunarCalendar.FromSolar(date);
            return true;
        } catch (ArgumentOutOfRangeException) {
            return false;
        }
    }

    private static CalendarMonthOption[] SolarMonthOptions() =>
        [.. Enumerable.Range(1, 12).Select(month => new CalendarMonthOption(MonthKey(month, false), $"{month} 月"))];

    private static CalendarMonthOption[] LunarMonthOptions(int year) {
        var leapMonth = ChineseLunarCalendar.LeapMonth(year);
        var result = new List<CalendarMonthOption>(13);
        for (var month = 1; month <= 12; month++) {
            result.Add(new CalendarMonthOption(MonthKey(month, false), ChineseLunarCalendar.MonthName(month)));
            if (leapMonth == month) {
                result.Add(new CalendarMonthOption(MonthKey(month, true), ChineseLunarCalendar.MonthName(month, true)));
            }
        }

        return [.. result];
    }

    private static (CalendarTarget Previous, CalendarTarget Next) Navigate(int year, int month, bool leap, bool lunar) =>
        lunar ? NavigateLunar(year, month, leap) : NavigateSolar(year, month);

    private static (CalendarTarget Previous, CalendarTarget Next) NavigateSolar(int year, int month) {
        var current = new DateOnly(year, month, 1);
        var previous = current.AddMonths(-1);
        var next = current.AddMonths(1);
        return (new CalendarTarget(previous.Year, previous.Month, false), new CalendarTarget(next.Year, next.Month, false));
    }

    // 农历的月首尾相连：跨年时，上一年最后一个月可能是闰月，所以要把那一年的月份重新数一遍
    private static (CalendarTarget Previous, CalendarTarget Next) NavigateLunar(int year, int month, bool leap) {
        var values = LunarMonthOptions(year).Select(option => option.Value).ToArray();
        var index = Array.IndexOf(values, MonthKey(month, leap));

        if (index > 0 && index + 1 < values.Length) {
            return (Target(year, values[index - 1]), Target(year, values[index + 1]));
        }

        if (index == 0) {
            var previousYear = Math.Max(ChineseLunarCalendar.MinimumYear, year - 1);
            var previousValues = LunarMonthOptions(previousYear).Select(option => option.Value).ToArray();
            return (Target(previousYear, previousValues[^1]), Target(year, values[1]));
        }

        var nextYear = Math.Min(ChineseLunarCalendar.MaximumYear, year + 1);
        var nextValues = LunarMonthOptions(nextYear).Select(option => option.Value).ToArray();
        return (Target(year, values[^2]), Target(nextYear, nextValues[0]));
    }

    private static CalendarTarget Target(int year, string key) {
        var parts = key.Split('-');
        return new CalendarTarget(year, int.Parse(parts[0], CultureInfo.InvariantCulture), parts.Length == 2);
    }
}
