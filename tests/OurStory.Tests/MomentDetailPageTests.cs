// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.AspNetCore.Mvc.ViewFeatures;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using OurStory.Core.Entities;
using OurStory.Data;
using OurStory.Services.Comments;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Services.Storage;
using OurStory.Web.Infrastructure;
using System.Text.Encodings.Web;
using Xunit;
using DetailPage = OurStory.Web.Pages.Moments.DetailModel;

namespace OurStory.Tests;

/// <summary>
/// 点点滴滴详情页什么时候算「被看过一次」
/// </summary>
public class MomentDetailPageTests {
    /// <summary>每打开一次详情页，这条记录的浏览次数加一。</summary>
    [Fact]
    public async Task 打开一次详情页浏览次数就加一() {
        await using var harness = SqliteHarness.Create();
        var moment = await SeedAsync(harness);
        var page = Page(harness.Db);

        _ = await page.OnGetAsync(moment.Slug, 0, default);
        _ = await page.OnGetAsync(moment.Slug, 0, default);

        Assert.Equal(2, await ViewsAsync(harness.Db, moment.Id));
    }

    /// <summary>上锁又没解开时访客只看到密码框，不算看过。</summary>
    [Fact]
    public async Task 上锁又没解开时不算浏览() {
        await using var harness = SqliteHarness.Create();
        var moment = await SeedAsync(harness, password: "1234");
        var page = Page(harness.Db);

        _ = await page.OnGetAsync(moment.Slug, 0, default);

        Assert.True(page.Detail.IsLocked);
        Assert.Equal(0, await ViewsAsync(harness.Db, moment.Id));
    }

    #region 搭页面

    private static DetailPage Page(OurStoryDbContext db) {
        // 详情页会读 TempData，照 MomentEditPageTests 的样子给它一套存在内存里的提供程序
        var httpContext = new DefaultHttpContext {
            RequestServices = new ServiceCollection()
                .AddSingleton<ITempDataProvider, MemoryTempDataProvider>()
                .AddSingleton<ITempDataDictionaryFactory, TempDataDictionaryFactory>()
                .BuildServiceProvider()
        };

        // 正文里没有图片，ArticleMedia 不会去碰磁盘，路径指到临时目录就够了
        var root = Path.GetTempPath();
        var paths = new StoragePaths(root, root, "/uploads");
        var settings = new SettingsStub();
        var clock = TestDoubles.Clock();
        var configuration = TestDoubles.Configuration();

        return new DetailPage(
            settings,
            new MomentService(db, settings, new MarkdownRenderer(), TestDoubles.NoPoints(), TestDoubles.Notifications(), TestDoubles.Atmosphere(), clock),
            new CommentService(db, settings, configuration, TestDoubles.Atmosphere(), TestDoubles.Notifications(), clock),
            new ArticleMedia(
                new MediaUrls(paths, configuration),
                new ThumbnailService(paths, new MemoryCache(new MemoryCacheOptions()), NullLogger<ThumbnailService>.Instance),
                HtmlEncoder.Default),
            new MomentUnlockStore(new HttpContextAccessor(), new EphemeralDataProtectionProvider()),
            new VisitorIdentityAccessor(new HttpContextAccessor(), settings),
            new AnnualReviewService(db, settings, clock)) {
            PageContext = new PageContext { HttpContext = httpContext }
        };
    }

    private static async Task<Moment> SeedAsync(SqliteHarness harness, string? password = null) {
        var (boyId, _) = await harness.SeedCoupleAsync();
        var moment = new Moment {
            Title = "被翻开",
            Slug = "opened",
            AuthorId = boyId,
            ContentHtml = "<p>正文</p>",
            Password = password
        };

        _ = harness.Db.Moments.Add(moment);
        _ = await harness.Db.SaveChangesAsync();
        return moment;
    }

    // ExecuteUpdate 不经过变更跟踪，要重新读一次才是库里的新值
    private static Task<int> ViewsAsync(OurStoryDbContext db, int momentId) =>
        db.Moments.AsNoTracking().Where(item => item.Id == momentId).Select(item => item.ViewCount).SingleAsync();

    private sealed class MemoryTempDataProvider : ITempDataProvider {
        public IDictionary<string, object> LoadTempData(HttpContext context) => new Dictionary<string, object>();

        public void SaveTempData(HttpContext context, IDictionary<string, object> values) { }
    }

    #endregion
}
