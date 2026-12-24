// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Reviews;
using OurStory.Web.Infrastructure;
using System.Security.Claims;
using Xunit;
using ReviewPage = OurStory.Web.Pages.Review.IndexModel;

namespace OurStory.Tests;

/// <summary>
/// 年度回顾页面怎么对待地址里的年份
/// </summary>
public class AnnualReviewPageTests {
    /// <summary>不带年份时看最近一个有记录的年份。</summary>
    [Fact]
    public async Task 不带年份时显示最近一个有记录的年份() {
        await using var db = TestDoubles.Database(nameof(不带年份时显示最近一个有记录的年份));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear - 1, 6, 1));
        Add(db, clock, new DateTime(thisYear, 6, 1));
        Add(db, clock, new DateTime(thisYear, 9, 1));
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock);

        var result = await page.OnGetAsync(null, default);

        Assert.IsType<PageResult>(result);
        Assert.Equal(thisYear, page.Year);
        Assert.Equal(new[] { thisYear, thisYear - 1 }, page.Years);
        Assert.Equal(2, page.Review.MomentCount);
    }

    /// <summary>带了年份就只看那一年，哪怕它不是最新的。</summary>
    [Fact]
    public async Task 带年份时显示那一年() {
        await using var db = TestDoubles.Database(nameof(带年份时显示那一年));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear - 1, 6, 1));
        Add(db, clock, new DateTime(thisYear, 6, 1));
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock);

        var result = await page.OnGetAsync(thisYear - 1, default);

        Assert.IsType<PageResult>(result);
        Assert.Equal(thisYear - 1, page.Year);
        Assert.Equal(1, page.Review.MomentCount);
    }

    [Fact]
    public async Task 一条记录都没有时默认看今年() {
        await using var db = TestDoubles.Database(nameof(一条记录都没有时默认看今年));
        var clock = TestDoubles.Clock();
        var page = Page(db, clock);

        var result = await page.OnGetAsync(null, default);

        Assert.IsType<PageResult>(result);
        Assert.Equal(clock.Today.Year, page.Year);
        Assert.Empty(page.Years);
        Assert.Equal(0, page.Review.MomentCount);
    }

    /// <summary>指定一个没有记录的年份，照常出页面，数字是 0。</summary>
    [Fact]
    public async Task 没有记录的年份照常显示不报错() {
        await using var db = TestDoubles.Database(nameof(没有记录的年份照常显示不报错));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear, 6, 1));
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock);

        var result = await page.OnGetAsync(thisYear - 10, default);

        Assert.IsType<PageResult>(result);
        Assert.Equal(thisYear - 10, page.Year);
        Assert.Equal(0, page.Review.MomentCount);
    }

    /// <summary>不是四位数字、或者还没到来的年份，都回到 /review。</summary>
    [Fact]
    public async Task 年份超出合理范围时回到默认() {
        await using var db = TestDoubles.Database(nameof(年份超出合理范围时回到默认));
        var page = Page(db, TestDoubles.Clock());

        var tooSmall = await page.OnGetAsync(999, default);
        var tooLarge = await page.OnGetAsync(10000, default);

        Assert.Equal("/review", Assert.IsType<RedirectResult>(tooSmall).Url);
        Assert.Equal("/review", Assert.IsType<RedirectResult>(tooLarge).Url);
    }

    [Fact]
    public async Task 访客的年度回顾不计上锁的记录() {
        await using var db = TestDoubles.Database(nameof(访客的年度回顾不计上锁的记录));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear, 4, 1));
        Add(db, clock, new DateTime(thisYear, 4, 2), password: "1234");
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock);

        _ = await page.OnGetAsync(thisYear, default);

        Assert.Equal(1, page.Review.MomentCount);
    }

    [Fact]
    public async Task 登录成员的年度回顾包含上锁的记录() {
        await using var db = TestDoubles.Database(nameof(登录成员的年度回顾包含上锁的记录));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear, 4, 1));
        Add(db, clock, new DateTime(thisYear, 4, 2), password: "1234");
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock, owner: true);

        _ = await page.OnGetAsync(thisYear, default);

        Assert.Equal(2, page.Review.MomentCount);
    }

    [Fact]
    public async Task 个人模式会隐藏年度页情侣指标() {
        await using var db = TestDoubles.Database(nameof(个人模式会隐藏年度页情侣指标));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear, 4, 1));
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock, personal: true);

        _ = await page.OnGetAsync(thisYear, default);

        Assert.True(page.PersonalMode);
        Assert.Equal(1, page.Review.MomentCount);
    }

    #region 搭页面

    // 「今年」现读时钟，造数据和断言都相对它写，和 CycleInsightTests 的做法一样
    private static ReviewPage Page(OurStoryDbContext db, SiteClock clock, bool owner = false, bool personal = false) {
        var httpContext = new DefaultHttpContext();
        if (owner) {
            httpContext.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, "Boy")], "Test"));
        }

        var unlockStore = new MomentUnlockStore(new HttpContextAccessor(), new EphemeralDataProtectionProvider());

        return new ReviewPage(
            new AnnualReviewService(db, new SettingsStub(), clock),
            unlockStore,
            clock,
            new SettingsStub(new SiteSettings { PersonalMode = personal })) {
            PageContext = new PageContext { HttpContext = httpContext }
        };
    }

    private static void Add(OurStoryDbContext db, SiteClock clock, DateTime localDate, string? password = null) {
        _ = db.Moments.Add(new Moment {
            Title = "记录",
            Slug = Guid.NewGuid().ToString("N"),
            ContentHtml = "<p>正文</p>",
            Password = password,
            MomentDate = clock.ToUtc(localDate)
        });
    }

    #endregion
}
