// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Reviews;

/// <summary>
/// 年度回顾里和「年份」有关的几条规矩，页面地址和默认年份都按它来
/// </summary>
public static class ReviewYears {
    /// <summary>
    /// 地址里能接受的最早年份，再早的就不是四位数字了
    /// </summary>
    public const int Minimum = 1000;

    /// <summary>
    /// 判断地址里的年份能不能直接看：是四位数字，而且已经到来
    /// </summary>
    /// <param name="year">地址里的年份</param>
    /// <param name="thisYear">站点时区下的今年</param>
    /// <returns>可以直接看返回 true</returns>
    public static bool IsSupported(int year, int thisYear) =>
        year >= Minimum && year <= thisYear;

    /// <summary>
    /// 地址里没带年份时看哪一年：有记录的年份里最新的一个，一个都没有就看今年
    /// </summary>
    /// <param name="recordedYears">有记录的年份，顺序不限</param>
    /// <param name="thisYear">站点时区下的今年</param>
    /// <returns>默认要显示的年份</returns>
    public static int Default(IEnumerable<int> recordedYears, int thisYear) =>
        recordedYears.Where(year => year <= thisYear).DefaultIfEmpty(thisYear).Max();
}
