// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using OurStory.Core.Entities;
using OurStory.Data;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Services.Settings;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using Xunit;
using JsonOptions = Microsoft.AspNetCore.Http.Json.JsonOptions;

namespace OurStory.Tests;

/// <summary>记录浏览接口的计数、可见性和防伪约束；不依赖 Razor PageModel。</summary>
public class MomentDetailPageTests {
    [Fact]
    public async Task 显式浏览两次就计两次() {
        await using var harness = SqliteHarness.Create();
        var moment = await SeedAsync(harness);
        var fixture = CreateFixture(harness);

        Assert.Equal(200, await SendAsync(await fixture.Write(moment.Slug)));
        Assert.Equal(200, await SendAsync(await fixture.Write(moment.Slug)));
        Assert.Equal(2, await ViewsAsync(harness.Db, moment.Id));
    }

    [Fact]
    public async Task 上锁没解开或记录不存在时不计浏览() {
        await using var harness = SqliteHarness.Create();
        var moment = await SeedAsync(harness, password: "1234");
        var fixture = CreateFixture(harness);

        Assert.Equal(403, await SendAsync(await fixture.Write(moment.Slug)));
        Assert.Equal(404, await SendAsync(await fixture.Write("missing")));
        Assert.Equal(0, await ViewsAsync(harness.Db, moment.Id));
    }

    [Fact]
    public async Task 防伪失败不计浏览解开后才计() {
        await using var harness = SqliteHarness.Create();
        var moment = await SeedAsync(harness, password: "1234");
        var fixture = CreateFixture(harness);
        fixture.Antiforgery.Valid = false;
        Assert.Equal(400, await SendAsync(await fixture.Write(moment.Slug)));
        Assert.Equal(0, await ViewsAsync(harness.Db, moment.Id));

        fixture.Antiforgery.Valid = true;
        fixture.Unlocks.Remember(moment.Id);
        // 模拟浏览器在下一次请求里带回刚写入的签名 Cookie。
        fixture.Context.Request.Headers.Cookie = fixture.Context.Response.Headers.SetCookie.ToString().Split(';', 2)[0];
        Assert.Equal(200, await SendAsync(await fixture.Write(moment.Slug)));
        Assert.Equal(1, await ViewsAsync(harness.Db, moment.Id));
    }

    private static Fixture CreateFixture(SqliteHarness harness) {
        var settings = new SettingsStub();
        var clock = TestDoubles.Clock();
        var configuration = TestDoubles.Configuration();
        var accessor = new HttpContextAccessor();
        var context = Context();
        accessor.HttpContext = context;
        return new Fixture(
            settings,
            new MomentService(harness.Db, settings, TestDoubles.Markdown(), TestDoubles.NoPoints(), TestDoubles.Notifications(), TestDoubles.Atmosphere(), clock),
            new MomentUnlockStore(accessor, new EphemeralDataProtectionProvider()),
            new AnnualReviewService(harness.Db, settings, clock),
            new AntiforgeryStub(),
            context);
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

    private static DefaultHttpContext Context() {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection()
                .Configure<JsonOptions>(_ => { })
                .AddLogging()
                .BuildServiceProvider()
        };
        context.Response.Body = new MemoryStream();
        return context;
    }

    private static async Task<int> SendAsync(IResult result) {
        var context = Context();
        await result.ExecuteAsync(context);
        return context.Response.StatusCode;
    }

    private static Task<int> ViewsAsync(OurStoryDbContext db, int momentId) =>
        db.Moments.AsNoTracking().Where(item => item.Id == momentId).Select(item => item.ViewCount).SingleAsync();

    private sealed record Fixture(
        ISettingsService Settings,
        IMomentService Moments,
        MomentUnlockStore Unlocks,
        IAnnualReviewService Reviews,
        AntiforgeryStub Antiforgery,
        DefaultHttpContext Context) {
        public Task<IResult> Write(string slug) =>
            ApiV1Moments.RecordViewAsync(Context, slug, Settings, Moments, Unlocks, Reviews, Antiforgery);
    }

    private sealed class AntiforgeryStub : IAntiforgery {
        public bool Valid { get; set; } = true;
        public AntiforgeryTokenSet GetAndStoreTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");
        public AntiforgeryTokenSet GetTokens(HttpContext context) => GetAndStoreTokens(context);
        public Task<bool> IsRequestValidAsync(HttpContext context) => Task.FromResult(Valid);
        public Task ValidateRequestAsync(HttpContext context) => Valid ? Task.CompletedTask : throw new AntiforgeryValidationException("invalid");
        public void SetCookieTokenAndHeader(HttpContext context) { }
    }
}
