// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Text;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.HeartPoints;
using OurStory.Services.LlmAtmosphere;
using OurStory.Services.Notifications;
using OurStory.Services.Settings;

namespace OurStory.Services.Moments;

internal class MomentService(
    OurStoryDbContext db,
    ISettingsService settings,
    IMarkdownRenderer markdown,
    IHeartPointService heartPoints,
    INotificationQueue notifications,
    ILlmAtmosphereScheduler atmosphere,
    SiteClock clock) : IMomentService {
    private const int OnThisDayLimit = 6;
    private const int OnThisDayLookbackYears = 100;
    private const int OnThisDayWindowDays = 2;

    public async Task<PagedList<MomentCard>> GetPageAsync(int page, MomentViewer viewer, CancellationToken cancellationToken = default) {
        var site = await settings.GetAsync(cancellationToken);
        var pageSize = site.MomentsPageSize;
        page = page < 1 ? 1 : page;

        var query = Visible(viewer);
        var total = await query.CountAsync(cancellationToken);

        var moments = await query
            .OrderByDescending(moment => moment.MomentDate)
            .ThenByDescending(moment => moment.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Include(moment => moment.Author)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var counts = await CommentCountsAsync(moments, cancellationToken);
        var cards = moments.Select(moment => ToCard(moment, viewer, site, counts)).ToList();

        return new PagedList<MomentCard>(cards, page, pageSize, total);
    }

    public async Task<IReadOnlyList<MomentCard>> GetLatestAsync(int count, MomentViewer viewer, CancellationToken cancellationToken = default) {
        var site = await settings.GetAsync(cancellationToken);

        var moments = await Visible(viewer)
            .OrderByDescending(moment => moment.MomentDate)
            .ThenByDescending(moment => moment.Id)
            .Take(count)
            .Include(moment => moment.Author)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var counts = await CommentCountsAsync(moments, cancellationToken);
        return [.. moments.Select(moment => ToCard(moment, viewer, site, counts))];
    }

    public async Task<IReadOnlyList<OnThisDayCard>> GetOnThisDayAsync(MomentViewer viewer, DateOnly today, CancellationToken cancellationToken = default) {
        var earliest = await db.Moments
            .Where(moment => moment.Status == MomentStatus.Published)
            .OrderBy(moment => moment.MomentDate)
            .Select(moment => moment.MomentDate)
            .FirstOrDefaultAsync(cancellationToken);

        // 一条已发布的记录都没有，就没有「往年」可回看
        if (earliest == default) {
            return [];
        }

        // 往年每一年，取站点时区下这一天正午的前后两天，换算成 UTC 时间段交给数据库去筛；
        // 两头放宽是为了兜住夏令时切换，多出来的行在内存里还会再判一次
        var windows = new List<(DateTimeOffset Start, DateTimeOffset End)>();
        var firstYear = Math.Max(clock.ToLocal(earliest).Year, today.Year - OnThisDayLookbackYears);
        for (var year = firstYear; year < today.Year; year++) {
            // 2 月 29 日只存在于闰年，平年那一段没有可回看的日子
            if (today.Day > DateTime.DaysInMonth(year, today.Month)) {
                continue;
            }

            var noon = clock.ToUtc(new DateTime(year, today.Month, today.Day, 12, 0, 0));
            windows.Add((noon.AddDays(-OnThisDayWindowDays), noon.AddDays(OnThisDayWindowDays)));
        }

        if (windows.Count == 0) {
            return [];
        }

        // 每个时间段各查一段，用 Concat 拼成一条 UNION ALL 发给数据库
        var parts = windows
            .Select(window => db.Moments.Where(moment => moment.Status == MomentStatus.Published
                && moment.MomentDate >= window.Start
                && moment.MomentDate < window.End))
            .ToList();
        var candidates = parts[0];
        foreach (var part in parts.Skip(1)) {
            candidates = candidates.Concat(part);
        }

        // 只取要用的几列，正文和渲染后的 HTML 都不带出来
        var moments = await candidates
            .Select(moment => new Moment {
                Id = moment.Id,
                Title = moment.Title,
                Slug = moment.Slug,
                CoverUrl = moment.CoverUrl,
                Password = moment.Password,
                MomentDate = moment.MomentDate
            })
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        // 同月同日和上锁这两条规矩放到内存里判：库里存的是 UTC，翻不出「站点时区的月日」
        return [.. moments
            .Where(moment => HappenedOnThisDay(moment.MomentDate, today) && !viewer.IsLockedFor(moment))
            .OrderByDescending(moment => moment.MomentDate)
            .ThenByDescending(moment => moment.Id)
            .Take(OnThisDayLimit)
            .Select(moment => ToOnThisDayCard(moment, today))];
    }

    public Task<int> CountPublishedAsync(CancellationToken cancellationToken = default) =>
        db.Moments.CountAsync(moment => moment.Status == MomentStatus.Published, cancellationToken);

    public Task<int> CountAsync(CancellationToken cancellationToken = default) =>
        db.Moments.CountAsync(cancellationToken);

    public async Task<MomentDetail?> GetDetailAsync(string slug, MomentViewer viewer, CancellationToken cancellationToken = default) {
        var moment = await Visible(viewer)
            .Include(item => item.Author)
            .AsNoTracking()
            .FirstOrDefaultAsync(item => item.Slug == slug, cancellationToken);

        if (moment is null) {
            return null;
        }

        var site = await settings.GetAsync(cancellationToken);
        var locked = viewer.IsLockedFor(moment);
        var localDate = clock.ToLocal(moment.MomentDate);

        var previous = await Visible(viewer)
            .Where(item => item.MomentDate < moment.MomentDate)
            .OrderByDescending(item => item.MomentDate)
            .Select(item => new MomentLink(item.Title, item.Slug))
            .FirstOrDefaultAsync(cancellationToken);

        var next = await Visible(viewer)
            .Where(item => item.MomentDate > moment.MomentDate)
            .OrderBy(item => item.MomentDate)
            .Select(item => new MomentLink(item.Title, item.Slug))
            .FirstOrDefaultAsync(cancellationToken);

        var commentCount = await db.Comments
            .CountAsync(comment => comment.MomentId == moment.Id && comment.IsApproved, cancellationToken);

        return new MomentDetail {
            Id = moment.Id,
            Title = moment.Title,
            Slug = moment.Slug,
            ContentHtml = locked ? string.Empty : moment.ContentHtml,
            Mood = Fallback(moment.Mood, "日常"),
            Location = moment.Location ?? string.Empty,
            MomentDate = localDate,
            IsLocked = locked,
            IsProtected = moment.IsProtected,
            AllowComment = moment.AllowComment && !locked,
            AuthorName = AuthorName(moment, site),
            LoveDay = LoveTimeline.ElapsedDays(localDate, site.LoveStartedAt),
            CommentCount = commentCount,
            Previous = previous,
            Next = next
        };
    }

    public async Task<int?> UnlockAsync(string slug, string password, CancellationToken cancellationToken = default) {
        var moment = await db.Moments.AsNoTracking()
            .FirstOrDefaultAsync(item => item.Slug == slug, cancellationToken);

        if (moment is null || !moment.IsProtected) {
            return null;
        }

        // 访问密码是给自己人用的暗号，不是账号口令，比对明文即可
        return string.Equals(moment.Password, password, StringComparison.Ordinal) ? moment.Id : null;
    }

    public async Task<PagedList<Moment>> ListForAdminAsync(int page, int pageSize, int? authorId = null, CancellationToken cancellationToken = default) {
        page = page < 1 ? 1 : page;
        pageSize = pageSize < 1 ? 20 : pageSize;

        var query = authorId is { } id
            ? db.Moments.Where(moment => moment.AuthorId == id)
            : db.Moments;

        var total = await query.CountAsync(cancellationToken);
        var items = await query
            .OrderByDescending(moment => moment.MomentDate)
            .ThenByDescending(moment => moment.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Include(moment => moment.Author)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        return new PagedList<Moment>(items, page, pageSize, total);
    }

    public Task<Moment?> GetByIdAsync(int id, CancellationToken cancellationToken = default) =>
        db.Moments.AsNoTracking().FirstOrDefaultAsync(moment => moment.Id == id, cancellationToken);

    public async Task<Moment> CreateAsync(MomentEditModel model, int authorId, CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(model);

        var moment = new Moment {
            AuthorId = authorId,
            CreatedAt = DateTimeOffset.UtcNow
        };

        await ApplyAsync(moment, model, cancellationToken);
        _ = db.Moments.Add(moment);
        _ = await db.SaveChangesAsync(cancellationToken);
        await AwardAsync(moment, cancellationToken);
        await NotifyAsync(moment, cancellationToken);
        Stir(moment);
        return moment;
    }

    public async Task<bool> UpdateAsync(int id, MomentEditModel model, CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(model);

        var moment = await db.Moments.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (moment is null) {
            return false;
        }

        var wasDraft = moment.Status == MomentStatus.Draft;

        await ApplyAsync(moment, model, cancellationToken);
        _ = await db.SaveChangesAsync(cancellationToken);

        // 只有「草稿转正」才算一次发布
        if (wasDraft) {
            await AwardAsync(moment, cancellationToken);
            await NotifyAsync(moment, cancellationToken);
            Stir(moment);
        }

        return true;
    }

    public async Task<bool> DeleteAsync(int id, CancellationToken cancellationToken = default) {
        var moment = await db.Moments.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (moment is null) {
            return false;
        }

        // 留言之间还有父子关系，外键设成了 Restrict，所以先按层级从下往上删
        var comments = await db.Comments.Where(comment => comment.MomentId == id).ToListAsync(cancellationToken);
        db.Comments.RemoveRange(comments.Where(comment => comment.ParentId is not null));
        db.Comments.RemoveRange(comments.Where(comment => comment.ParentId is null));
        _ = db.Moments.Remove(moment);

        _ = await db.SaveChangesAsync(cancellationToken);
        return true;
    }

    #region 私有方法

    private async Task AwardAsync(Moment moment, CancellationToken cancellationToken) {
        if (moment.Status != MomentStatus.Published) {
            return;
        }

        _ = await heartPoints.AwardDailyAsync(
            moment.AuthorId,
            HeartPointReason.MomentPublished,
            clock.TodayKey,
            cancellationToken);
    }

    private async Task NotifyAsync(Moment moment, CancellationToken cancellationToken) {
        if (moment.Status != MomentStatus.Published) {
            return;
        }

        var site = await settings.GetAsync(cancellationToken);
        var author = site.RoleName(await AuthorRoleAsync(moment.AuthorId, cancellationToken));

        var body = moment.IsProtected
            ? $"「{moment.Title}」上了锁，打开看看吧"
            : Preview(moment);

        _ = notifications.Enqueue(NotificationRequest.ToPartner(
            NotificationTopic.Moment,
            moment.AuthorId,
            new PushMessage(
                $"{author}写了新的点点滴滴",
                body,
                $"/moments/{moment.Slug}",
                $"moment-{moment.Id}")));
    }

    private void Stir(Moment moment) {
        if (moment.Status != MomentStatus.Published || !moment.AllowComment) {
            return;
        }

        atmosphere.OnMomentPublished(moment.Id, moment.IsProtected);
    }

    private async Task<UserRole> AuthorRoleAsync(int authorId, CancellationToken cancellationToken) =>
        await db.Users
            .Where(user => user.Id == authorId)
            .Select(user => user.Role)
            .FirstOrDefaultAsync(cancellationToken);

    private static string Preview(Moment moment) {
        var summary = (moment.Summary ?? HtmlText.Excerpt(moment.ContentHtml, 60)).Trim();
        return summary.Length == 0 ? moment.Title : $"{moment.Title} · {summary}";
    }

    private async Task ApplyAsync(Moment moment, MomentEditModel model, CancellationToken cancellationToken) {
        moment.Title = model.Title.Trim();
        moment.Content = model.Content ?? string.Empty;
        moment.ContentHtml = markdown.ToHtml(moment.Content);
        moment.Mood = Trim(model.Mood);
        moment.Location = Trim(model.Location);
        moment.Password = Trim(model.Password);
        moment.Status = model.Status;
        moment.AllowComment = model.AllowComment;
        moment.MomentDate = clock.ToUtc(model.MomentDate);
        moment.UpdatedAt = DateTimeOffset.UtcNow;

        moment.Summary = Trim(model.Summary) ?? HtmlText.Excerpt(moment.ContentHtml, 140);
        moment.CoverUrl = Trim(model.CoverUrl) ?? NullIfEmpty(HtmlText.FirstImage(moment.ContentHtml));

        var desired = SlugFactory.Normalize(model.Slug);
        if (desired.Length == 0) {
            desired = SlugFactory.FromTitle(moment.Title, model.MomentDate);
        }

        if (!string.Equals(desired, moment.Slug, StringComparison.Ordinal)) {
            moment.Slug = await UniqueSlugAsync(desired, moment.Id, cancellationToken);
        }
    }

    private async Task<string> UniqueSlugAsync(string desired, int selfId, CancellationToken cancellationToken) {
        var candidate = desired;
        var suffix = 2;

        while (await db.Moments.AnyAsync(moment => moment.Slug == candidate && moment.Id != selfId, cancellationToken)) {
            candidate = $"{desired}-{suffix++}";
        }

        return candidate;
    }

    private IQueryable<Moment> Visible(MomentViewer viewer) =>
        viewer.IsOwner
            ? db.Moments
            : db.Moments.Where(moment => moment.Status == MomentStatus.Published);

    private async Task<Dictionary<int, int>> CommentCountsAsync(List<Moment> moments, CancellationToken cancellationToken) {
        if (moments.Count == 0) {
            return [];
        }

        var ids = moments.Select(moment => moment.Id).ToList();
        return await db.Comments
            .Where(comment => ids.Contains(comment.MomentId) && comment.IsApproved)
            .GroupBy(comment => comment.MomentId)
            .Select(group => new { MomentId = group.Key, Count = group.Count() })
            .ToDictionaryAsync(item => item.MomentId, item => item.Count, cancellationToken);
    }

    private MomentCard ToCard(Moment moment, MomentViewer viewer, SiteSettings site, Dictionary<int, int> commentCounts) {
        var locked = viewer.IsLockedFor(moment);
        var localDate = clock.ToLocal(moment.MomentDate);

        return new MomentCard {
            Id = moment.Id,
            Title = moment.Title,
            Slug = moment.Slug,
            Excerpt = locked ? "这段回忆已上锁，输入密码后才能查看" : moment.Summary ?? string.Empty,
            CoverUrl = locked ? string.Empty : moment.CoverUrl ?? string.Empty,
            Mood = Fallback(moment.Mood, "日常"),
            Location = moment.Location ?? string.Empty,
            MomentDate = localDate,
            IsLocked = locked,
            IsProtected = moment.IsProtected,
            AuthorName = AuthorName(moment, site),
            CommentCount = commentCounts.GetValueOrDefault(moment.Id),
            LoveDay = LoveTimeline.ElapsedDays(localDate, site.LoveStartedAt)
        };
    }

    private static string AuthorName(Moment moment, SiteSettings site) =>
        moment.Author is null ? "我们" : site.RoleName(moment.Author.Role);

    private static string Fallback(string? value, string fallback) =>
        string.IsNullOrWhiteSpace(value) ? fallback : value;

    private static string? Trim(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string? NullIfEmpty(string value) =>
        string.IsNullOrWhiteSpace(value) ? null : value;

    private bool HappenedOnThisDay(DateTimeOffset instant, DateOnly today) {
        var date = DateOnly.FromDateTime(clock.ToLocal(instant));
        return date.Year < today.Year && IsSameMonthDay(date, today);
    }

    private static bool IsSameMonthDay(DateOnly date, DateOnly today) =>
        (date.Month == today.Month && date.Day == today.Day)
        || (IsLeapDayMovedToToday(today) && date is { Month: 2, Day: 29 });

    /// <summary>
    /// 平年没有 2 月 29 日，这天按 2 月 28 日回看闰日的记录；
    /// 闰年的 2 月 28 日不算，因为 29 日就在明天
    /// </summary>
    private static bool IsLeapDayMovedToToday(DateOnly today) =>
        today is { Month: 2, Day: 28 } && !DateTime.IsLeapYear(today.Year);

    private OnThisDayCard ToOnThisDayCard(Moment moment, DateOnly today) {
        var localDate = clock.ToLocal(moment.MomentDate);

        return new OnThisDayCard {
            Title = moment.Title,
            Slug = moment.Slug,
            CoverUrl = moment.CoverUrl ?? string.Empty,
            MomentDate = localDate,
            YearsAgo = today.Year - localDate.Year
        };
    }

    #endregion
}
