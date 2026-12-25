// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;

namespace OurStory.Services.Anniversaries;

/// <summary>
/// 纪念日页面上几个名单的排法和分批，旧页面和新接口共用同一个口径
/// </summary>
public static class AnniversaryLists {
    /// <summary>一批最多给几条</summary>
    public const int MaxBatch = 10;

    /// <summary>
    /// 时间轴：按原来的日期从近到远，同一天的按编号倒序
    /// </summary>
    public static IReadOnlyList<AnniversaryOccurrence> Timeline(IEnumerable<AnniversaryOccurrence> items) =>
        [.. items.OrderByDescending(item => item.OriginalDate).ThenByDescending(item => item.Id)];

    /// <summary>
    /// 每年提醒：每年重复、而且还没成为历史的，按剩余天数从近到远，同一天的按标题排
    /// </summary>
    public static IReadOnlyList<AnniversaryOccurrence> Upcoming(IEnumerable<AnniversaryOccurrence> items) =>
        [.. items
            .Where(item => item.RepeatYearly && !item.IsArchived)
            .OrderBy(item => item.DaysUntil)
            .ThenBy(item => item.Title)];

    /// <summary>
    /// 从一份名单里取一批
    /// </summary>
    /// <param name="source">排好序的名单</param>
    /// <param name="skip">跳过前面几条；负数按 0 算</param>
    /// <param name="take">这一批要几条；夹在 1 到 <see cref="MaxBatch"/> 之间</param>
    /// <returns>这一批的内容，以及后面还有没有</returns>
    public static (IReadOnlyList<AnniversaryOccurrence> Items, bool HasMore) Take(IReadOnlyList<AnniversaryOccurrence> source, int skip, int take) {
        skip = Math.Max(0, skip);
        take = Math.Clamp(take, 1, MaxBatch);
        var items = source.Skip(skip).Take(take).ToArray();
        return (items, skip + items.Length < source.Count);
    }
}
