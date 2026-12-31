// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Moments;
using OurStory.Services.Settings;

namespace OurStory.Services.Reviews;

/// <summary>
/// 年度回顾的统计
///
/// 年份边界按站点时区算。能下推到 SQL 的（留言数、心动数、有记录的年份）就在 SQL 里聚合；
/// 照片数、字数、月份、心情、最常被翻开的那条要读正文，或者要按站点时区分桶，
/// EF 在 SQLite 上翻译不了，就把这一年的记录取回内存里算。
/// 上锁的判断沿用 <see cref="MomentViewer.IsLockedFor(Moment)"/>，上锁的记录不计入任何数字。
/// </summary>
internal class AnnualReviewService(
    OurStoryDbContext db,
    ISettingsService settings,
    SiteClock clock) : IAnnualReviewService {
    private const string DefaultMood = "日常";
    private const int MoodLimit = 3;

    public async Task<IReadOnlyList<int>> GetYearsAsync(MomentViewer viewer, CancellationToken cancellationToken = default) {
        var dates = await Visible(viewer)
            .Select(moment => moment.MomentDate)
            .Distinct()
            .ToListAsync(cancellationToken);

        return [.. dates.Select(clock.ToLocal).Select(local => local.Year).Distinct().OrderDescending()];
    }

    public async Task<AnnualReview> GetAsync(int year, MomentViewer viewer, CancellationToken cancellationToken = default) {
        // 站点时间的 1 月 1 日零点到下一年 1 月 1 日零点，左闭右开
        var start = clock.ToUtc(new DateTime(year, 1, 1));
        var end = clock.ToUtc(new DateTime(year + 1, 1, 1));

        var moments = await Visible(viewer)
            .Where(moment => moment.MomentDate >= start && moment.MomentDate < end)
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var visible = moments.Where(moment => !viewer.IsLockedFor(moment)).ToList();

        var ids = visible.Select(moment => moment.Id).ToList();
        var commentCount = ids.Count == 0
            ? 0
            : await db.Comments.CountAsync(
                comment => ids.Contains(comment.MomentId) && comment.IsApproved,
                cancellationToken);
        var heartbeatCount = await db.Heartbeats
            .CountAsync(beat => beat.CreatedAt >= start && beat.CreatedAt < end, cancellationToken);
        // 占卜记录是两个人的私事，访客不看这个数字
        var tarotCount = viewer.IsOwner
            ? await db.TarotReadings.CountAsync(reading => reading.CreatedAt >= start && reading.CreatedAt < end, cancellationToken)
            : 0;
        var site = await settings.GetAsync(cancellationToken);

        return new AnnualReview {
            Year = year,
            MomentCount = visible.Count,
            ImageCount = visible.Sum(moment => ReviewHelper.CountImages(moment.ContentHtml)),
            WordCount = visible.Sum(moment => ReviewHelper.CountWords(moment.ContentHtml)),
            CommentCount = commentCount,
            HeartbeatCount = heartbeatCount,
            TarotCount = tarotCount,
            LoveDays = LoveTimeline.DayNumber(new DateTime(year, 12, 31), site.LoveStartedAt),
            Months = Months(visible),
            TopMoods = TopMoods(visible),
            MostViewed = MostViewed(visible)
        };
    }

    public async Task RecordViewAsync(int momentId, CancellationToken cancellationToken = default) {
        // 在数据库里原地加一，两个人同时打开也不会少记
        _ = await db.Moments
            .Where(moment => moment.Id == momentId)
            .ExecuteUpdateAsync(
                update => update.SetProperty(moment => moment.ViewCount, moment => moment.ViewCount + 1),
                cancellationToken);
    }

    #region 私有方法

    // 和点点滴滴列表一个口径：登录成员连草稿一起看，访客只看已发布的。
    // 上锁的记录这里不过滤，取回来之后交给 MomentViewer.IsLockedFor 判断
    private IQueryable<Moment> Visible(MomentViewer viewer) =>
        viewer.IsOwner
            ? db.Moments
            : db.Moments.Where(moment => moment.Status == MomentStatus.Published);

    private List<MonthCount> Months(List<Moment> moments) {
        var counts = new int[13];
        foreach (var moment in moments) {
            counts[clock.ToLocal(moment.MomentDate).Month]++;
        }

        return [.. Enumerable.Range(1, 12).Select(month => new MonthCount(month, counts[month]))];
    }

    private static List<MoodCount> TopMoods(List<Moment> moments) =>
        [.. moments
            .GroupBy(MoodOf, StringComparer.Ordinal)
            .Select(group => new MoodCount(group.Key, group.Count()))
            .OrderByDescending(item => item.Count)
            .ThenBy(item => item.Mood, StringComparer.Ordinal)
            .Take(MoodLimit)];

    // 没填心情的记录，列表页显示的是「日常」
    private static string MoodOf(Moment moment) =>
        string.IsNullOrWhiteSpace(moment.Mood) ? DefaultMood : moment.Mood;

    private ReviewMoment? MostViewed(List<Moment> moments) =>
        moments
            .Where(moment => moment.ViewCount > 0)
            .OrderByDescending(moment => moment.ViewCount)
            .ThenByDescending(moment => moment.MomentDate)
            .ThenByDescending(moment => moment.Id)
            .Select(moment => new ReviewMoment {
                Title = moment.Title,
                Slug = moment.Slug,
                MomentDate = clock.ToLocal(moment.MomentDate),
                ViewCount = moment.ViewCount
            })
            .FirstOrDefault();

    #endregion
}
