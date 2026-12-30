// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Time;

namespace OurStory.Services.Anniversaries;

/// <summary>农历年份的月份选项，旧后台和 v1 API 共用，不依赖 Razor PageModel。</summary>
public static class AnniversaryLunarMonths {
    public static IReadOnlyList<LunarMonthOption> ForYear(int year) {
        var leapMonth = ChineseLunarCalendar.LeapMonth(year);
        var result = new List<LunarMonthOption>(13);
        for (var month = 1; month <= 12; month++) {
            result.Add(new LunarMonthOption(
                month.ToString(System.Globalization.CultureInfo.InvariantCulture),
                ChineseLunarCalendar.MonthName(month),
                ChineseLunarCalendar.DaysInMonth(year, month)));
            if (leapMonth == month) {
                result.Add(new LunarMonthOption(
                    $"{month}-leap",
                    ChineseLunarCalendar.MonthName(month, true),
                    ChineseLunarCalendar.DaysInMonth(year, month, true)));
            }
        }

        return result;
    }
}

/// <summary>农历月份下拉框选项。</summary>
public sealed record LunarMonthOption(string Value, string Label, int Days);
