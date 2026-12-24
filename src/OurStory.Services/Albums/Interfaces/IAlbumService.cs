// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;
using OurStory.Services.Moments;

namespace OurStory.Services.Albums;

/// <summary>提供独立照片墙所需的图片查询</summary>
public interface IAlbumService {
    /// <summary>照片墙每页的照片数</summary>
    public const int PageSize = 12;

    /// <summary>按日期倒序获取照片并分页；上锁照片和私密纪念日不对访客返回</summary>
    Task<PagedList<AlbumPhoto>> GetPageAsync(int page, MomentViewer viewer, CancellationToken cancellationToken = default);
}
