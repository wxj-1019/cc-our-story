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
using OurStory.Services.Moments;
using OurStory.Services.Settings;

namespace OurStory.Services.Search;

internal class SearchService(
    OurStoryDbContext db,
    ISettingsService settings,
    SiteClock clock) : ISearchService {
    // LIKE 的转义符。用户输入里的 %、_ 和反斜杠前面补上它，这三个字符就按字面匹配
    private const string EscapeCharacter = "\\";

    // 最多认几个关键词，免得一长串关键词拼出一条过长的 SQL
    private const int MaxKeywords = 10;

    // 和点点滴滴列表页是同一句话
    private const string LockedExcerpt = "这段回忆已上锁，输入密码后才能查看";

    public async Task<PagedList<SearchHit>> SearchAsync(
        string? query,
        int page,
        MomentViewer viewer,
        CancellationToken cancellationToken = default) {
        var keywords = Keywords(query);
        if (keywords.Count == 0) {
            return PagedList<SearchHit>.Empty(ISearchService.PageSize);
        }

        var patterns = keywords.Select(ToPattern).ToList();

        // 先只把命中的编号和日期取回来，两类合成一串再排序分页；
        // 正文只取当前这一页用得上的那几条
        var momentRows = await MatchingMoments(viewer, patterns)
            .Select(moment => new { moment.Id, moment.MomentDate })
            .ToListAsync(cancellationToken);
        var anniversaryRows = await MatchingAnniversaries(viewer, patterns)
            .Select(item => new { item.Id, item.AnniversaryDate })
            .ToListAsync(cancellationToken);

        var ordered = momentRows
            .Select(row => (Source: SearchSource.Moment, row.Id, Date: DateOnly.FromDateTime(clock.ToLocal(row.MomentDate))))
            .Concat(anniversaryRows.Select(row => (Source: SearchSource.Anniversary, row.Id, Date: row.AnniversaryDate)))
            .OrderByDescending(row => row.Date)
            .ThenByDescending(row => row.Id)
            .ToList();

        // 页码超出了就停在最后一页，免得出现一页空结果
        var lastPage = Math.Max(1, (ordered.Count + ISearchService.PageSize - 1) / ISearchService.PageSize);
        page = Math.Clamp(page, 1, lastPage);

        var pageRows = ordered.Skip((page - 1) * ISearchService.PageSize).Take(ISearchService.PageSize).ToList();
        var momentIds = pageRows.Where(row => row.Source == SearchSource.Moment).Select(row => row.Id).ToList();
        var anniversaryIds = pageRows.Where(row => row.Source == SearchSource.Anniversary).Select(row => row.Id).ToList();

        var moments = new Dictionary<int, Moment>();
        if (momentIds.Count > 0) {
            moments = await db.Moments
                .Where(moment => momentIds.Contains(moment.Id))
                .Include(moment => moment.Author)
                .AsNoTracking()
                .ToDictionaryAsync(moment => moment.Id, cancellationToken);
        }

        var anniversaries = new Dictionary<int, Anniversary>();
        if (anniversaryIds.Count > 0) {
            anniversaries = await db.Anniversaries
                .Where(item => anniversaryIds.Contains(item.Id))
                .Include(item => item.Author)
                .AsNoTracking()
                .ToDictionaryAsync(item => item.Id, cancellationToken);
        }

        var site = await settings.GetAsync(cancellationToken);
        var hits = pageRows
            .Select(row => row.Source == SearchSource.Moment
                ? ToHit(moments[row.Id], viewer, keywords, site)
                : ToHit(anniversaries[row.Id], keywords, site))
            .ToList();

        return new PagedList<SearchHit>(hits, page, ISearchService.PageSize, ordered.Count);
    }

    #region 私有方法

    // 按空白切开关键词，重复的只留一个
    private static List<string> Keywords(string? query) {
        if (string.IsNullOrWhiteSpace(query)) {
            return [];
        }

        return [.. query.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(MaxKeywords)];
    }

    // 把关键词包成 LIKE 的样子。%、_ 和反斜杠前面补上转义符，按字面匹配；
    // 反斜杠要先处理，不然会给后面补上的转义符再补一次
    private static string ToPattern(string keyword) =>
        "%" + keyword.Replace(EscapeCharacter, EscapeCharacter + EscapeCharacter, StringComparison.Ordinal)
            .Replace("%", EscapeCharacter + "%", StringComparison.Ordinal)
            .Replace("_", EscapeCharacter + "_", StringComparison.Ordinal) + "%";

    // 能看到的范围和 MomentService.Visible 是一个口径：登录成员连草稿一起搜，访客只搜已发布的
    private IQueryable<Moment> MatchingMoments(MomentViewer viewer, IReadOnlyList<string> patterns) {
        var query = viewer.IsOwner
            ? db.Moments
            : db.Moments.Where(moment => moment.Status == MomentStatus.Published);
        var isOwner = viewer.IsOwner;
        var unlockedIds = (viewer.UnlockedIds ?? new HashSet<int>()).ToList();
        var escape = EscapeCharacter;

        foreach (var pattern in patterns) {
            // 对还没解锁的记录只搜露在外面的字段（标题、心情、地点）：
            // 正文和摘要要等能看了才参与匹配，免得用关键词一点点套出上锁内容
            query = query.Where(moment =>
                EF.Functions.Like(moment.Title, pattern, escape)
                || EF.Functions.Like(moment.Mood, pattern, escape)
                || EF.Functions.Like(moment.Location, pattern, escape)
                || ((isOwner || moment.Password == null || moment.Password == "" || unlockedIds.Contains(moment.Id))
                    && (EF.Functions.Like(moment.Content, pattern, escape)
                        || EF.Functions.Like(moment.Summary, pattern, escape))));
        }

        return query;
    }

    // 能看到的范围和 AnniversaryService 是一个口径：访客看不到私密纪念日
    private IQueryable<Anniversary> MatchingAnniversaries(MomentViewer viewer, IReadOnlyList<string> patterns) {
        var query = viewer.IsOwner
            ? db.Anniversaries
            : db.Anniversaries.Where(item => !item.IsPrivate);
        var escape = EscapeCharacter;

        foreach (var pattern in patterns) {
            query = query.Where(item =>
                EF.Functions.Like(item.Title, pattern, escape)
                || EF.Functions.Like(item.Note, pattern, escape));
        }

        return query;
    }

    private SearchHit ToHit(Moment moment, MomentViewer viewer, IReadOnlyList<string> keywords, SiteSettings site) {
        // 和列表页一个规矩：锁着的记录只露标题、心情和地点，摘要换成提示语，封面和片段都不给
        var locked = viewer.IsLockedFor(moment);
        var localDate = clock.ToLocal(moment.MomentDate);

        return new SearchHit {
            Id = moment.Id,
            Source = SearchSource.Moment,
            Title = moment.Title,
            Url = "/moments/" + moment.Slug,
            Snippet = locked
                ? SearchSnippet.None
                : SearchSnippet.Around(HtmlText.PlainText(moment.ContentHtml.Length > 0 ? moment.ContentHtml : moment.Content), keywords),
            Excerpt = locked ? LockedExcerpt : moment.Summary ?? string.Empty,
            CoverUrl = locked ? string.Empty : moment.CoverUrl ?? string.Empty,
            Mood = string.IsNullOrWhiteSpace(moment.Mood) ? "日常" : moment.Mood,
            Location = moment.Location ?? string.Empty,
            Date = DateOnly.FromDateTime(localDate),
            LoveDay = LoveTimeline.ElapsedDays(localDate, site.LoveStartedAt),
            IsProtected = moment.IsProtected,
            IsLocked = locked,
            AuthorName = moment.Author is null ? "我们" : site.RoleName(moment.Author.Role)
        };
    }

    private static SearchHit ToHit(Anniversary item, IReadOnlyList<string> keywords, SiteSettings site) {
        // 老数据可能没存渲染结果，这时拿 Markdown 原文凑合找一下
        var text = HtmlText.PlainText(item.NoteHtml.Length > 0 ? item.NoteHtml : item.Note);

        return new SearchHit {
            Id = item.Id,
            Source = SearchSource.Anniversary,
            Title = item.Title,
            Url = $"/anniversaries/{item.Id}",
            Snippet = SearchSnippet.Around(text, keywords),
            Excerpt = text.Length switch {
                0 => "这段回忆还等着我们一起补上描述。",
                <= 96 => text,
                _ => text[..96].TrimEnd() + "…"
            },
            CoverUrl = item.CoverUrl ?? string.Empty,
            Kind = item.Kind,
            Date = item.AnniversaryDate,
            IsPrivate = item.IsPrivate,
            AuthorName = item.Author is null ? "我们" : site.RoleName(item.Author.Role)
        };
    }

    #endregion
}
