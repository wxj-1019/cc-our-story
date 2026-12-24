// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;
using OurStory.Services.Moments;

namespace OurStory.Services.Search;

/// <summary>
/// 提供全文搜索能力
/// </summary>
public interface ISearchService {
    /// <summary>
    /// 搜索结果每页的条数
    /// </summary>
    public const int PageSize = 10;

    /// <summary>
    /// 在点点滴滴和纪念日里按关键词搜索，两类结果按日期混在一起分页
    /// </summary>
    /// <param name="query">关键词，多个关键词用空格隔开，取「并且」关系</param>
    /// <param name="page">页码，从 1 开始；超出了就停在最后一页</param>
    /// <param name="viewer">当前访问者身份及权限信息</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>异步操作任务结果，分页后的搜索结果；关键词为空时返回空的一页</returns>
    Task<PagedList<SearchHit>> SearchAsync(
        string? query,
        int page,
        MomentViewer viewer,
        CancellationToken cancellationToken = default);
}
