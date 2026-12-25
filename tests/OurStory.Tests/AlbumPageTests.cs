// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core.Models;
using OurStory.Services.Albums;
using OurStory.Services.Moments;
using OurStory.Web.Infrastructure;
using Xunit;
using AlbumPage = OurStory.Web.Pages.Album.IndexModel;

namespace OurStory.Tests;

/// <summary>照片墙页面模型怎么读取页码并保留分页链接</summary>
public class AlbumPageTests {
    [Fact]
    public async Task 页码和访客身份交给相册服务() {
        var spy = new AlbumSpy();
        var page = new AlbumPage(spy, new MomentUnlockStore(
            new HttpContextAccessor(),
            new EphemeralDataProtectionProvider())) {
            PageContext = new PageContext { HttpContext = new DefaultHttpContext() }
        };
        page.Request.QueryString = new QueryString("?page=2");

        await page.OnGetAsync(default);

        Assert.Equal(2, spy.Page);
        Assert.Equal(2, page.PageNumber);
        Assert.False(spy.Viewer.IsOwner);
        Assert.Equal(25, page.Items.TotalCount);
        Assert.Equal("/album", page.Pager.UrlFor(1));
        Assert.Equal("/album?page=2", page.Pager.UrlFor(2));
        // 旧页面不筛选，每页还是 12 张
        Assert.Equal(12, spy.PageSize);
        Assert.Equal(AlbumFilter.None, spy.Filter);
    }

    private sealed class AlbumSpy : IAlbumService {
        public int Page { get; private set; }

        public MomentViewer Viewer { get; private set; }

        public int PageSize { get; private set; }

        public AlbumFilter Filter { get; private set; } = AlbumFilter.None;

        public Task<AlbumResult> GetPageAsync(
            int page,
            int pageSize,
            MomentViewer viewer,
            AlbumFilter filter,
            CancellationToken cancellationToken = default) {
            Page = page;
            PageSize = pageSize;
            Viewer = viewer;
            Filter = filter;
            return Task.FromResult(new AlbumResult(new PagedList<AlbumPhoto>([], page, pageSize, 25), new AlbumOptions([], [], [])));
        }
    }
}
