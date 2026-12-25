// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using System.Globalization;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Text;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Moments;

namespace OurStory.Services.Albums;

/// <summary>
/// 独立照片墙：从点点滴滴和纪念日里提取正文图片与封面，按日期倒序分页，可以按年份、心情、地点筛
/// </summary>
/// <remarks>
/// 能放在墙上的照片一共也就几百张，所以每次整个取回来在内存里筛和分页。
/// </remarks>
internal class AlbumService(OurStoryDbContext db, SiteClock clock) : IAlbumService {
    /// <summary>一页最多给几张，免得一个地址把整个库都要走</summary>
    public const int MaxPageSize = 60;

    public async Task<AlbumResult> GetPageAsync(
        int page,
        int pageSize,
        MomentViewer viewer,
        AlbumFilter filter,
        CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(filter);

        var photos = await PhotosAsync(viewer, cancellationToken);
        var matching = photos.Where(photo => Matches(photo, filter)).ToList();

        pageSize = Math.Clamp(pageSize, 1, MaxPageSize);
        var lastPage = Math.Max(1, (matching.Count + pageSize - 1) / pageSize);
        page = Math.Clamp(page, 1, lastPage);
        var items = matching.Skip((page - 1) * pageSize).Take(pageSize).ToList();

        return new AlbumResult(
            new PagedList<AlbumPhoto>(items, page, pageSize, matching.Count),
            Options(photos, filter));
    }

    private async Task<List<AlbumPhoto>> PhotosAsync(MomentViewer viewer, CancellationToken cancellationToken) {
        var moments = await VisibleMoments(viewer)
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var anniversaries = await VisibleAnniversaries(viewer)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        return [.. moments
            .Where(moment => !viewer.IsLockedFor(moment))
            .SelectMany(moment => Photos(moment, clock))
            .Concat(anniversaries.SelectMany(item => Photos(item)))
            .OrderByDescending(photo => photo.Date)
            .ThenByDescending(photo => photo.SourceId)];
    }

    private static bool Matches(AlbumPhoto photo, AlbumFilter filter) =>
        (filter.Year is not { } year || photo.Date.Year == year)
        && (filter.Mood is not { } mood || string.Equals(photo.Mood, mood, StringComparison.Ordinal))
        && (filter.Location is not { } location || string.Equals(photo.Location, location, StringComparison.Ordinal));

    /// <summary>
    /// 三个下拉各自能选的值。算某一个下拉时另外两个条件照常生效，所以列出来的都是「选了以后还有照片」的值
    /// </summary>
    private static AlbumOptions Options(List<AlbumPhoto> photos, AlbumFilter filter) => new(
        // 年份从新到旧排
        Count(photos, photo => photo.Date.Year.ToString(CultureInfo.InvariantCulture), filter with { Year = null }, filter.Year?.ToString(CultureInfo.InvariantCulture))
            .OrderByDescending(option => option.Value, StringComparer.Ordinal)
            .ToArray(),
        Count(photos, photo => photo.Mood, filter with { Mood = null }, filter.Mood),
        Count(photos, photo => photo.Location, filter with { Location = null }, filter.Location));

    // 同一个值数出几张，从多到少；没填这一项的照片（没有心情、没有地点）不进下拉
    private static List<AlbumCount> Count(
        List<AlbumPhoto> photos,
        Func<AlbumPhoto, string> valueOf,
        AlbumFilter filter,
        string? selected) {
        var counts = photos
            .Where(photo => Matches(photo, filter))
            .GroupBy(valueOf, StringComparer.Ordinal)
            .Where(group => group.Key.Length > 0)
            .Select(group => new AlbumCount(group.Key, group.Count()))
            .OrderByDescending(option => option.Count)
            .ThenBy(option => option.Value, StringComparer.Ordinal)
            .ToList();

        // 当前选中的值哪怕一张也不剩也列出来，不然下拉框显示不出它
        if (!string.IsNullOrEmpty(selected) && counts.All(option => option.Value != selected)) {
            counts.Add(new AlbumCount(selected, 0));
        }

        return counts;
    }

    private IQueryable<Moment> VisibleMoments(MomentViewer viewer) =>
        viewer.IsOwner
            ? db.Moments
            : db.Moments.Where(moment => moment.Status == MomentStatus.Published);

    private IQueryable<Anniversary> VisibleAnniversaries(MomentViewer viewer) =>
        viewer.IsOwner
            ? db.Anniversaries
            : db.Anniversaries.Where(item => !item.IsPrivate);

    private static IEnumerable<AlbumPhoto> Photos(Moment moment, SiteClock clock) {
        var localDate = DateOnly.FromDateTime(clock.ToLocal(moment.MomentDate));
        foreach (var image in Images(moment.ContentHtml, moment.CoverUrl)) {
            yield return new AlbumPhoto {
                Source = SearchSource.Moment,
                SourceId = moment.Id,
                Title = moment.Title,
                Url = "/moments/" + moment.Slug,
                ImageUrl = image,
                Date = localDate,
                Location = moment.Location ?? string.Empty,
                Mood = moment.Mood ?? string.Empty
            };
        }
    }

    private static IEnumerable<AlbumPhoto> Photos(Anniversary item) {
        foreach (var image in Images(item.NoteHtml, item.CoverUrl)) {
            yield return new AlbumPhoto {
                Source = SearchSource.Anniversary,
                SourceId = item.Id,
                Title = item.Title,
                Url = $"/anniversaries/{item.Id}",
                ImageUrl = image,
                Date = item.AnniversaryDate
            };
        }
    }

    private static IReadOnlyList<string> Images(string? html, string? coverUrl) {
        var urls = new List<string>();
        if (!string.IsNullOrWhiteSpace(coverUrl)) {
            urls.Add(coverUrl);
        }
        urls.AddRange(HtmlText.Images(html));
        return [.. urls.Distinct(StringComparer.Ordinal)];
    }
}
