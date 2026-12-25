// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Time;

namespace OurStory.Services.Anniversaries;

/// <summary>
/// 月历要看的那个月：年份和月份；农历月份还要说明是不是闰月
/// </summary>
public sealed record CalendarTarget(int Year, int Month, bool Leap);

/// <summary>
/// 月份下拉里的一个选项
/// </summary>
/// <param name="Value">地址里的写法：平月是「7」，闰月是「7-leap」</param>
/// <param name="Label">页面上显示的名字</param>
public sealed record CalendarMonthOption(string Value, string Label);

/// <summary>月历某一格里的一个纪念日</summary>
public sealed record CalendarRecord(
    int Id,
    string Title,
    string Url,
    AnniversaryKind Kind,
    AnniversaryCalendarType CalendarType,
    bool RepeatYearly,
    bool IsPrivate,
    string AuthorName);

/// <summary>月历里的一格：一个公历日子，以及它对应的农历</summary>
/// <remarks>
/// 格子里显示的文字两种历法各有一套。<paramref name="Primary"/> 是格子里的大字，<paramref name="Secondary"/> 是下面的小字：
/// 公历月历里大字是几号、小字是农历日名（每月初一换成月名）；农历月历里大字是农历日名、小字是「月/日」。
/// </remarks>
public sealed record CalendarCell(
    DateOnly SolarDate,
    ChineseLunarDate LunarDate,
    string Primary,
    string Secondary,
    string SolarLabel,
    string LunarLabel,
    string Weekday,
    bool Weekend,
    bool Outside,
    bool IsToday,
    IReadOnlyList<CalendarRecord> Records);

/// <summary>一张月历要的全部内容</summary>
public sealed record CalendarMonth(
    bool Lunar,
    int Year,
    int Month,
    bool Leap,
    string MonthKey,
    int MinimumYear,
    int MaximumYear,
    int Rows,
    IReadOnlyList<CalendarMonthOption> Months,
    CalendarTarget Previous,
    CalendarTarget Next,
    IReadOnlyList<CalendarCell> Cells);
