// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Anniversaries;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>后台纪念日的 v1 接口：列表、读取、创建/更新/删除、农历级联。</summary>
public sealed class ApiV1AdminAnniversariesTests : IAsyncDisposable {
    private readonly SqliteHarness _harness = SqliteHarness.Create();
    private readonly AnniversaryService _anniversaries;
    private int _boyId;

    public ApiV1AdminAnniversariesTests() {
        (_boyId, _) = _harness.SeedCoupleAsync().GetAwaiter().GetResult();
        _anniversaries = new AnniversaryService(_harness.Db, TestDoubles.Clock(), TestDoubles.Markdown(), TestDoubles.NoPoints(), TestDoubles.Notifications(), new SettingsStub());
    }

    [Fact]
    public async Task 列表和详情带着字段访客不能进() {
        var love = await _anniversaries.CreateAsync(new AnniversaryEditModel {
            Title = "在一起纪念日",
            AnniversaryDate = new DateOnly(2020, 4, 20),
            Kind = AnniversaryKind.Love,
            Note = "从这一天起"
        }, _boyId);
        _ = await _anniversaries.CreateAsync(new AnniversaryEditModel {
            Title = "七夕",
            AnniversaryDate = ChineseLunarCalendar.ToSolar(new ChineseLunarDate(2020, 7, 7)),
            CalendarType = AnniversaryCalendarType.Lunar,
            Kind = AnniversaryKind.Festival,
            IsPrivate = true
        }, _boyId);

        var (page, status) = await SendAsync(await ApiV1AdminAnniversaries.PageAsync(Context(), null, _anniversaries));
        Assert.Equal(200, status);
        Assert.Equal(2, page.GetProperty("totalCount").GetInt32());
        Assert.Equal("love", page.GetProperty("items")[0].GetProperty("kind").GetString());
        Assert.Equal("恋爱纪念", page.GetProperty("items")[0].GetProperty("kindName").GetString());
        Assert.Equal("solar", page.GetProperty("items")[0].GetProperty("calendarType").GetString());
        Assert.True(page.GetProperty("items")[1].GetProperty("isPrivate").GetBoolean());

        var (detail, detailStatus) = await SendAsync(await ApiV1AdminAnniversaries.GetAsync(Context(), love.Id, _anniversaries));
        Assert.Equal(200, detailStatus);
        Assert.Equal("在一起纪念日", detail.GetProperty("title").GetString());
        Assert.Equal("2020-04-20", detail.GetProperty("anniversaryDate").GetString());
        Assert.Equal(JsonValueKind.Null, detail.GetProperty("lunarYear").ValueKind);
        Assert.Equal(401, (await SendAsync(await ApiV1AdminAnniversaries.PageAsync(Context(null), null, _anniversaries), null)).Status);

        // 农历的详情拆出农历的年月日
        var lunar = _harness.Db.Anniversaries.Single(item => item.CalendarType == AnniversaryCalendarType.Lunar);
        var lunarDetail = (await SendAsync(await ApiV1AdminAnniversaries.GetAsync(Context(), lunar.Id, _anniversaries))).Json;
        Assert.Equal(2020, lunarDetail.GetProperty("lunarYear").GetInt32());
        Assert.Equal(7, lunarDetail.GetProperty("lunarDay").GetInt32());
        Assert.Equal("7", lunarDetail.GetProperty("lunarMonthKey").GetString());
        Assert.Equal(404, (await SendAsync(await ApiV1AdminAnniversaries.GetAsync(Context(), 999, _anniversaries))).Status);
    }

    [Fact]
    public async Task 创建更新删除以及农历换算和校验() {
        // 标题不能为空
        var (missing, missingStatus) = await SendAsync(await ApiV1AdminAnniversaries.SaveAsync(Context(), new(null, " ", "solar", "2020-04-20", null, null, null, null, null, "love", true, false), _anniversaries, new AntiforgeryStub()));
        Assert.Equal(422, missingStatus);
        Assert.True(missing.GetProperty("errors").TryGetProperty("title", out _));

        var (created, createdStatus) = await SendAsync(await ApiV1AdminAnniversaries.SaveAsync(Context(), new(null, "在一起纪念日", "solar", "2020-04-20", null, null, null, "从这一天起", null, "love", true, false), _anniversaries, new AntiforgeryStub()));
        Assert.Equal(201, createdStatus);
        var id = created.GetProperty("id").GetInt32();

        // 农历：2020 年七月初七
        var (lunar, lunarStatus) = await SendAsync(await ApiV1AdminAnniversaries.SaveAsync(Context(), new(null, "七夕", "lunar", null, 2020, "7", 7, null, null, "festival", true, true), _anniversaries, new AntiforgeryStub()));
        Assert.Equal(201, lunarStatus);
        var lunarId = lunar.GetProperty("id").GetInt32();
        var stored = _harness.Db.Anniversaries.Single(item => item.Id == lunarId);
        Assert.Equal(ChineseLunarCalendar.ToSolar(new ChineseLunarDate(2020, 7, 7)), stored.AnniversaryDate);
        Assert.Equal(AnniversaryCalendarType.Lunar, stored.CalendarType);
        Assert.True(stored.IsPrivate);

        // 更新：改名字
        Assert.Equal(200, (await SendAsync(await ApiV1AdminAnniversaries.SaveAsync(Context(), new(id, "在一起（改名）", "solar", "2020-04-20", null, null, null, null, null, "love", true, false), _anniversaries, new AntiforgeryStub()))).Status);
        Assert.Equal("在一起（改名）", _harness.Db.Anniversaries.Single(item => item.Id == id).Title);

        // 农历没有第 31 天：按字段回（农历一个月最多 30 天）
        var (badDay, badDayStatus) = await SendAsync(await ApiV1AdminAnniversaries.SaveAsync(Context(), new(null, "不存在的农历日", "lunar", null, 2020, "2", 31, null, null, "festival", true, false), _anniversaries, new AntiforgeryStub()));
        Assert.Equal(422, badDayStatus);
        Assert.True(badDay.GetProperty("errors").TryGetProperty("lunarDay", out _));

        // 枚举只接受具名键，不能把未定义的数字存进数据库
        var (badKind, badKindStatus) = await SendAsync(await ApiV1AdminAnniversaries.SaveAsync(Context(), new(null, "不合法的分类", "solar", "2020-04-20", null, null, null, null, null, "999", true, false), _anniversaries, new AntiforgeryStub()));
        Assert.Equal(422, badKindStatus);
        Assert.True(badKind.GetProperty("errors").TryGetProperty("kind", out _));

        // 删除和重复删除
        Assert.Equal(200, (await SendAsync(await ApiV1AdminAnniversaries.DeleteAsync(Context(), id, _anniversaries, new AntiforgeryStub()))).Status);
        Assert.Equal(404, (await SendAsync(await ApiV1AdminAnniversaries.DeleteAsync(Context(), id, _anniversaries, new AntiforgeryStub()))).Status);
    }

    [Fact]
    public async Task 农历年份的月份带着闰月() {
        var leap = (await SendAsync(ApiV1AdminAnniversaries.LunarMonths(Context(), "2025"))).Json;
        Assert.Equal(13, leap.GetProperty("months").GetArrayLength());
        Assert.Equal("6-leap", leap.GetProperty("months")[6].GetProperty("value").GetString());
        Assert.Equal("闰六月", leap.GetProperty("months")[6].GetProperty("label").GetString());

        var normal = (await SendAsync(ApiV1AdminAnniversaries.LunarMonths(Context(), "2026"))).Json;
        Assert.Equal(12, normal.GetProperty("months").GetArrayLength());
        Assert.Equal(401, (await SendAsync(ApiV1AdminAnniversaries.LunarMonths(Context(null), "2025"), null)).Status);
    }

    public async ValueTask DisposeAsync() => await _harness.DisposeAsync();

    private DefaultHttpContext Context(bool? signedIn = true) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (signedIn == true) {
            var identity = new GenericIdentity("boy", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, _boyId.ToString()));
            identity.AddClaim(new Claim(ClaimTypes.Role, "Boy"));
            context.User = new ClaimsPrincipal(identity);
        }

        return context;
    }

    private async Task<(JsonElement Json, int Status)> SendAsync(IResult result, bool? signedIn = true) {
        var context = Context(signedIn);
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        return (JsonDocument.Parse(await reader.ReadToEndAsync()).RootElement, context.Response.StatusCode);
    }

    private sealed class AntiforgeryStub : IAntiforgery {
        public bool Valid { get; init; } = true;

        public AntiforgeryTokenSet GetAndStoreTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");

        public AntiforgeryTokenSet GetTokens(HttpContext context) => GetAndStoreTokens(context);

        public Task<bool> IsRequestValidAsync(HttpContext context) => Task.FromResult(Valid);

        public Task ValidateRequestAsync(HttpContext context) =>
            Valid ? Task.CompletedTask : throw new AntiforgeryValidationException("invalid");

        public void SetCookieTokenAndHeader(HttpContext context) { }
    }
}
