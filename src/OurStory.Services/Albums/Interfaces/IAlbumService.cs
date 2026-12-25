// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;
using OurStory.Services.Moments;

namespace OurStory.Services.Albums;

/// <summary>提供独立照片墙所需的图片查询</summary>
public interface IAlbumService {
    /// <summary>旧的前台页面每页的照片数</summary>
    public const int PageSize = 12;

    /// <summary>
    /// 按日期倒序获取一页照片，外加筛选下拉的可选值；上锁照片和私密纪念日不对访客返回
    /// </summary>
    /// <param name="page">页码，从 1 开始；超出了就停在最后一页</param>
    /// <param name="pageSize">每页几张；夹在 1 到上限之间</param>
    /// <param name="viewer">当前访问者身份及权限信息</param>
    /// <param name="filter">筛选条件</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>这一页的照片和筛选项的可选值</returns>
    Task<AlbumResult> GetPageAsync(
        int page,
        int pageSize,
        MomentViewer viewer,
        AlbumFilter filter,
        CancellationToken cancellationToken = default);
}
