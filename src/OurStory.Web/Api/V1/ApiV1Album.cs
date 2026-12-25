// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Globalization;
using OurStory.Services.Albums;
using OurStory.Services.Storage;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>照片墙一页的安全响应形状。</summary>
public static class ApiV1Album {
    /// <summary>照片墙一页给几张：铺满几列瀑布流要二十来张</summary>
    public const int PageSize = 24;

    /// <summary>
    /// 组装照片墙的一页
    /// </summary>
    /// <param name="result">服务给出的一页照片和筛选项</param>
    /// <param name="filter">这次生效的筛选条件</param>
    /// <param name="media">图片地址换算</param>
    /// <param name="measure">读出一张图的像素尺寸；读不出来给 null（存在别处的图、或者文件没了）</param>
    /// <param name="cancellationToken">取消令牌</param>
    public static async Task<ApiV1Contracts.AlbumPage> BuildAsync(
        AlbumResult result,
        AlbumFilter filter,
        MediaUrls media,
        Func<string, CancellationToken, Task<ImageSize?>> measure,
        CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(result);
        ArgumentNullException.ThrowIfNull(filter);
        ArgumentNullException.ThrowIfNull(media);
        ArgumentNullException.ThrowIfNull(measure);

        var items = new List<ApiV1Contracts.AlbumPhotoData>(result.Items.Items.Count);
        foreach (var photo in result.Items.Items) {
            items.Add(ToData(photo, await measure(photo.ImageUrl, cancellationToken), media));
        }

        return new ApiV1Contracts.AlbumPage(
            items,
            result.Items.Page,
            result.Items.PageSize,
            result.Items.TotalCount,
            result.Items.TotalPages,
            result.Items.HasPrevious,
            result.Items.HasNext,
            new ApiV1Contracts.AlbumFilters(filter.Year, filter.Mood, filter.Location),
            new ApiV1Contracts.AlbumOptionsData(
                [.. result.Options.Years.Select(option => new ApiV1Contracts.AlbumCountData(option.Value, option.Count))],
                [.. result.Options.Moods.Select(option => new ApiV1Contracts.AlbumCountData(option.Value, option.Count))],
                [.. result.Options.Locations.Select(option => new ApiV1Contracts.AlbumCountData(option.Value, option.Count))]));
    }

    private static ApiV1Contracts.AlbumPhotoData ToData(AlbumPhoto photo, ImageSize? size, MediaUrls media) => new(
        photo.Source.Key(),
        photo.SourceName,
        photo.SourceId,
        photo.Title,
        photo.Url,
        photo.ImageUrl,
        media.For(photo.ImageUrl, ImageVariant.Thumb),
        media.Preview(photo.ImageUrl),
        size?.Width,
        size?.Height,
        photo.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        photo.Mood,
        photo.Location);
}
