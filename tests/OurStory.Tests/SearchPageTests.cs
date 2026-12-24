// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Services.Moments;
using OurStory.Services.Search;
using OurStory.Web.Infrastructure;
using System.Security.Claims;
using Xunit;
using SearchPage = OurStory.Web.Pages.Search.IndexModel;

namespace OurStory.Tests;

/// <summary>搜索页怎么读取查询串</summary>
public class SearchPageTests {
    /// <summary>关键词和页码都从查询串里读出来，原样交给搜索服务。</summary>
    [Fact]
    public async Task 关键词和页码从查询串里读进来() {
        var (page, spy) = Build(new QueryString().Add("q", "海边 日落").Add("page", "3"));

        await page.OnGetAsync(default);

        Assert.Equal("海边 日落", page.Query);
        Assert.Equal(3, page.PageNumber);
        Assert.Equal("海边 日落", spy.Query);
        Assert.Equal(3, spy.Page);
        Assert.False(spy.Viewer.IsOwner);
    }

    /// <summary>关键词只去掉首尾空白；页码不是大于 1 的整数时当作第一页。</summary>
    [Fact]
    public async Task 首尾空白和非法页码会被整理() {
        var (page, spy) = Build(new QueryString().Add("q", "  海边  ").Add("page", "abc"));

        await page.OnGetAsync(default);

        Assert.Equal("海边", page.Query);
        Assert.Equal(1, page.PageNumber);
        Assert.Equal(1, spy.Page);
    }

    /// <summary>没有关键词时不去查库，页面按「还没搜」显示。</summary>
    [Theory]
    [InlineData("?")]
    [InlineData("?q=&page=2")]
    [InlineData("?q=%20%20")]
    public async Task 没有关键词时不查询(string url) {
        var (page, spy) = Build(QueryString.FromUriComponent(url));

        await page.OnGetAsync(default);

        Assert.Equal(string.Empty, page.Query);
        Assert.False(page.HasQuery);
        Assert.Equal(0, spy.Calls);
        Assert.Equal(0, page.Items.TotalCount);
    }

    /// <summary>登录成员搜的时候带着主人身份，所以能搜到上锁记录的正文和草稿。</summary>
    [Fact]
    public async Task 登录成员以主人身份搜索() {
        var (page, spy) = Build(new QueryString().Add("q", "看海"), owner: true);

        await page.OnGetAsync(default);

        Assert.True(spy.Viewer.IsOwner);
    }

    /// <summary>翻页链接始终带着关键词，第一页只留 q。</summary>
    [Fact]
    public async Task 翻页链接带着关键词() {
        var (page, _) = Build(new QueryString().Add("q", "海边 日落").Add("page", "2"));

        await page.OnGetAsync(default);

        Assert.Equal("/search?q=%E6%B5%B7%E8%BE%B9%20%E6%97%A5%E8%90%BD", page.Pager.UrlFor(1));
        Assert.Equal("/search?q=%E6%B5%B7%E8%BE%B9%20%E6%97%A5%E8%90%BD&page=3", page.Pager.UrlFor(3));
    }

    private static (SearchPage Page, SearchSpy Spy) Build(QueryString query, bool owner = false) {
        var httpContext = new DefaultHttpContext();
        httpContext.Request.QueryString = query;

        if (owner) {
            httpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
                [
                    new Claim(ClaimTypes.NameIdentifier, "1"),
                    new Claim(ClaimTypes.Role, nameof(UserRole.Boy))
                ],
                "test"));
        }

        var spy = new SearchSpy();
        var page = new SearchPage(spy, new MomentUnlockStore(
            new HttpContextAccessor { HttpContext = httpContext },
            new EphemeralDataProtectionProvider())) {
            PageContext = new PageContext { HttpContext = httpContext }
        };

        return (page, spy);
    }

    /// <summary>只记下入参的搜索服务：固定回 25 条，够翻出三页。</summary>
    private sealed class SearchSpy : ISearchService {
        public int Calls { get; private set; }

        public string? Query { get; private set; }

        public int Page { get; private set; }

        public MomentViewer Viewer { get; private set; }

        public Task<PagedList<SearchHit>> SearchAsync(
            string? query,
            int page,
            MomentViewer viewer,
            CancellationToken cancellationToken = default) {
            Calls++;
            Query = query;
            Page = page;
            Viewer = viewer;
            return Task.FromResult(new PagedList<SearchHit>([], page, ISearchService.PageSize, 25));
        }
    }
}
