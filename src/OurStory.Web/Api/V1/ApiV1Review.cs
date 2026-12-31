// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Reviews;

namespace OurStory.Web.Api.V1;

/// <summary>年度回顾：地址里的年份怎么认，以及交给前端的安全响应形状。</summary>
public static class ApiV1Review {
    /// <summary>
    /// 地址里的年份：四位数字、而且已经到来的才认。没给就是「最近一个有记录的年份」。
    /// 不认的（不是数字、还没到来、0 年）<paramref name="Supported"/> 是 false，接口回 404，页面据此回到默认那一年。
    /// </summary>
    public static (int? Requested, bool Supported) ResolveYear(string? year, int thisYear) {
        if (string.IsNullOrEmpty(year)) return (null, true);
        var requested = ApiV1Params.Number(year);
        return (requested, requested is { } chosen && ReviewYears.IsSupported(chosen, thisYear));
    }
    /// <param name="review">服务给出的某一年统计；上锁的记录不计入任何数字</param>
    /// <param name="years">有记录的年份，从新到旧，用来切换年份</param>
    /// <param name="personal">个人模式下站点不带心动次数和相恋天数</param>
    public static ApiV1Contracts.Review Build(AnnualReview review, IReadOnlyList<int> years, bool personal) =>
        new(
            review.Year,
            years,
            personal,
            review.MomentCount,
            review.ImageCount,
            review.WordCount,
            review.CommentCount,
            personal ? 0 : review.HeartbeatCount,
            personal ? 0 : review.LoveDays,
            personal ? 0 : review.TarotCount,
            [.. review.Months.Select(month => new ApiV1Contracts.MonthData(month.Month, month.Count))],
            [.. review.TopMoods.Select(mood => new ApiV1Contracts.MoodData(mood.Mood, mood.Count))],
            review.MostViewed is { } moment
                ? new ApiV1Contracts.ReviewMomentData(moment.Title, moment.Url, moment.MomentDate, moment.ViewCount)
                : null);
}
