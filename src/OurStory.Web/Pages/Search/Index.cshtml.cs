// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core.Models;
using OurStory.Services.Moments;
using OurStory.Services.Search;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Pages.Search;

/// <summary>
/// 搜索页
/// </summary>
public class IndexModel(ISearchService search, MomentUnlockStore unlockStore) : PageModel {
    /// <summary>
    /// 获取查询串里的关键词，去掉首尾空白后原样带回页面和翻页链接
    /// </summary>
    public string Query { get; private set; } = string.Empty;

    /// <summary>
    /// 获取查询串里的页码，取不到或不合法时为 1
    /// </summary>
    public int PageNumber { get; private set; } = 1;

    /// <summary>
    /// 获取当前这一页的搜索结果
    /// </summary>
    public PagedList<SearchHit> Items { get; private set; } = PagedList<SearchHit>.Empty(ISearchService.PageSize);

    /// <summary>
    /// 获取有没有在搜：关键词去掉首尾空白后还有内容才算
    /// </summary>
    public bool HasQuery => Query.Length > 0;

    /// <summary>
    /// 获取翻页条的参数，翻页时把关键词一起带上
    /// </summary>
    public PaginationModel Pager => new(Items.Page, Items.TotalPages, "/search?q=" + Uri.EscapeDataString(Query));

    /// <summary>
    /// 处理 GET 请求
    /// </summary>
    public async Task OnGetAsync(CancellationToken cancellationToken) {
        // 关键词和页码都直接从查询串里取，和其它列表页读页码的办法一致：
        // page 是 Razor Pages 的保留路由键，不适合做成处理方法的参数
        Query = Request.Query["q"].ToString().Trim();
        PageNumber = Request.PageNumber();

        if (!HasQuery) {
            return;
        }

        Items = await search.SearchAsync(
            Query,
            PageNumber,
            new MomentViewer(User.IsOwner(), unlockStore.UnlockedIds()),
            cancellationToken);
    }
}
