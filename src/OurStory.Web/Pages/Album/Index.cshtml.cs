// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core.Models;
using OurStory.Services.Albums;
using OurStory.Services.Moments;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Pages.Album;

/// <summary>独立照片墙页面</summary>
public class IndexModel(IAlbumService albums, MomentUnlockStore unlockStore) : PageModel {
    /// <summary>当前页码，非法或缺失时为 1</summary>
    public int PageNumber { get; private set; } = 1;

    /// <summary>当前页的照片</summary>
    public PagedList<AlbumPhoto> Items { get; private set; } = PagedList<AlbumPhoto>.Empty(IAlbumService.PageSize);

    /// <summary>分页链接</summary>
    public PaginationModel Pager => new(Items.Page, Items.TotalPages, "/album");

    /// <summary>处理 GET 请求</summary>
    public async Task OnGetAsync(CancellationToken cancellationToken) {
        PageNumber = Request.PageNumber();
        var viewer = new MomentViewer(User.IsOwner(), unlockStore.UnlockedIds());
        Items = (await albums.GetPageAsync(PageNumber, IAlbumService.PageSize, viewer, AlbumFilter.None, cancellationToken)).Items;
    }
}
