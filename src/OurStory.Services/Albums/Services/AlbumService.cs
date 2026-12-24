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

namespace OurStory.Services.Albums;

/// <summary>独立照片墙：从点点滴滴和纪念日里提取正文图片与封面，按日期倒序分页</summary>
internal class AlbumService(OurStoryDbContext db, SiteClock clock) : IAlbumService {
    public async Task<PagedList<AlbumPhoto>> GetPageAsync(int page, MomentViewer viewer, CancellationToken cancellationToken = default) {
        var moments = await VisibleMoments(viewer)
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var anniversaries = await VisibleAnniversaries(viewer)
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var photos = moments
            .Where(moment => !viewer.IsLockedFor(moment))
            .SelectMany(moment => Photos(moment, clock))
            .Concat(anniversaries.SelectMany(item => Photos(item)))
            .OrderByDescending(photo => photo.Date)
            .ThenByDescending(photo => photo.SourceId)
            .ToList();

        var lastPage = Math.Max(1, (photos.Count + IAlbumService.PageSize - 1) / IAlbumService.PageSize);
        page = Math.Clamp(page, 1, lastPage);
        var items = photos
            .Skip((page - 1) * IAlbumService.PageSize)
            .Take(IAlbumService.PageSize)
            .ToList();

        return new PagedList<AlbumPhoto>(items, page, IAlbumService.PageSize, photos.Count);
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
                Location = moment.Location ?? string.Empty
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
