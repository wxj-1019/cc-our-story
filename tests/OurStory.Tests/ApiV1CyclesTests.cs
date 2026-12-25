// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Cycles;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 花信如期的 v1 接口：谁能用、页面的形状、幂等与二次确认、后台的小结配置（密钥只写）。
/// 统计、预测和月历怎么算由 CycleServiceTests 覆盖。
/// </summary>
public sealed class ApiV1CyclesTests : IAsyncDisposable {
    private readonly SqliteHarness _harness = SqliteHarness.Create();
    private readonly string _configRoot = Path.Combine(Path.GetTempPath(), "ourstory-cycle-api", Guid.NewGuid().ToString("n"));
    private readonly CycleInsightStub _insight = new("这次记录很规律，继续保持。");
    private readonly CycleService _cycles;
    private int _boyId;
    private int _girlId;

    public ApiV1CyclesTests() {
        (_boyId, _girlId) = _harness.SeedCoupleAsync().GetAwaiter().GetResult();
        _cycles = new CycleService(
            _harness.Db,
            TestDoubles.Clock(),
            new SettingsStub(),
            new RuleBasedCycleAnalysisService(new CycleAnalysisOptions()),
            _insight,
            new CycleAnalysisOptions(),
            new CycleWriteCoordinator(),
            TestDoubles.Notifications());
    }

    [Fact]
    public async Task 访客拿不到花信和它的配置() {
        Assert.Equal(401, (await SendAsync(await ApiV1Cycles.DashboardAsync(Context(null), null, null, null, _cycles, Clock()), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Cycles.CalendarAsync(Context(null), null, null, _cycles, Clock()), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Cycles.StartAsync(Context(null), new(Guid.NewGuid().ToString(), false), _cycles, new AntiforgeryStub()), null)).Status);
        Assert.Equal(401, (await SendAsync(ApiV1Cycles.Settings(Context(null), Configuration(), _insight), null)).Status);
    }

    [Fact]
    public async Task 没有情侣关系的账号不能看也不能写() {
        _harness.Db.Users.Add(new User { Id = 99, UserName = "someone", Role = UserRole.Boy, IsActive = true });
        _harness.Db.SaveChanges();

        var (page, pageStatus) = await SendAsync(await ApiV1Cycles.DashboardAsync(Context(99), null, null, null, _cycles, Clock()), 99);
        Assert.Equal(403, pageStatus);
        Assert.Equal("花信如期仅对当前情侣关系中的双方开放。", page.GetProperty("message").GetString());
        var (_, writeStatus) = await SendAsync(await ApiV1Cycles.StartAsync(Context(99), new(Guid.NewGuid().ToString(), false), _cycles, new AntiforgeryStub()), 99);
        Assert.Equal(403, writeStatus);
    }

    [Fact]
    public async Task 还没有记录时页面是空的有月历和一句等待() {
        var (json, status) = await SendAsync(await ApiV1Cycles.DashboardAsync(Context(), null, null, null, _cycles, Clock()));

        Assert.Equal(200, status);
        Assert.False(json.GetProperty("current").GetProperty("isActive").GetBoolean());
        Assert.Equal(0, json.GetProperty("statistics").GetProperty("totalRecords").GetInt32());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("statistics").GetProperty("nextPrediction").ValueKind);
        Assert.Empty(json.GetProperty("history").EnumerateArray());
        Assert.Equal(0, json.GetProperty("totalCount").GetInt32());
        var calendar = json.GetProperty("calendar");
        Assert.Equal(Clock().Today.Year, calendar.GetProperty("year").GetInt32());
        Assert.Equal(Clock().Today.Month, calendar.GetProperty("month").GetInt32());
        Assert.True(calendar.GetProperty("days").GetArrayLength() >= 28);
        // 今天这一格标出来
        Assert.Single(calendar.GetProperty("days").EnumerateArray(), day => day.GetProperty("isToday").GetBoolean());
    }

    [Fact]
    public async Task 登记一次完整记录后历史统计和月历都对得上() {
        var today = Clock().Today;
        var start = today.AddDays(-30);
        var (saved, savedStatus) = await SendAsync(await ApiV1Cycles.CreateAsync(
            Context(),
            new(start.ToString("yyyy-MM-dd"), start.AddDays(4).ToString("yyyy-MM-dd"), "这次有点累", Guid.NewGuid().ToString(), false),
            _cycles,
            new AntiforgeryStub()));

        Assert.Equal(200, savedStatus);
        Assert.Equal("saved", saved.GetProperty("status").GetString());
        var recordId = saved.GetProperty("recordId").GetInt32();
        Assert.True(recordId > 0);

        var (json, _) = await SendAsync(await ApiV1Cycles.DashboardAsync(Context(), null, null, null, _cycles, Clock()));
        var history = Assert.Single(json.GetProperty("history").EnumerateArray());
        Assert.Equal(start.ToString("yyyy-MM-dd"), history.GetProperty("start").GetString());
        Assert.Equal(5, history.GetProperty("duration").GetInt32());
        Assert.Equal("这次有点累", history.GetProperty("note").GetString());
        Assert.Equal(1, json.GetProperty("statistics").GetProperty("totalRecords").GetInt32());
        // 月历里这一次的开始那天标成经期开始
        var month = await SendAsync(await ApiV1Cycles.CalendarAsync(Context(), start.Year.ToString(), start.Month.ToString(), _cycles, Clock()));
        var day = month.Json.GetProperty("days").EnumerateArray().Single(day => day.GetProperty("date").GetString() == start.ToString("yyyy-MM-dd"));
        Assert.True(day.GetProperty("periodStart").GetBoolean());
        Assert.Equal("period", day.GetProperty("phase").GetString());
        Assert.Equal(recordId, day.GetProperty("record").GetProperty("id").GetInt32());
    }

    [Fact]
    public async Task 同一个幂等键提交两次只写一次() {
        var key = Guid.NewGuid().ToString();
        var start = Clock().Today.AddDays(-30).ToString("yyyy-MM-dd");
        var first = await ApiV1Cycles.CreateAsync(Context(), new(start, null, "", key, false), _cycles, new AntiforgeryStub());
        var second = await ApiV1Cycles.CreateAsync(Context(), new(start, null, "", key, false), _cycles, new AntiforgeryStub());

        Assert.Equal(200, (await SendAsync(first)).Status);
        var (json, status) = await SendAsync(second);
        Assert.Equal(200, status);
        Assert.Equal("alreadyProcessed", json.GetProperty("status").GetString());
        Assert.Equal(1, _harness.Db.CycleRecords.Count());
    }

    [Fact]
    public async Task 和已有记录重叠时先要求二次确认确认了才写() {
        var start = Clock().Today.AddDays(-30);
        // 先补一条已经结束的记录（进行中的记录会先撞上「请先登记结束日期」，到不了重叠这一步）
        var first = await ApiV1Cycles.CreateAsync(
            Context(),
            new(start.ToString("yyyy-MM-dd"), start.AddDays(4).ToString("yyyy-MM-dd"), "", Guid.NewGuid().ToString(), false),
            _cycles,
            new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(first)).Status);

        // 同一时段再补一条：先问一句
        var (doubt, doubtStatus) = await SendAsync(await ApiV1Cycles.CreateAsync(
            Context(), new(start.ToString("yyyy-MM-dd"), start.AddDays(2).ToString("yyyy-MM-dd"), "", Guid.NewGuid().ToString(), false), _cycles, new AntiforgeryStub()));
        Assert.Equal(409, doubtStatus);
        Assert.Equal("requiresConfirmation", doubt.GetProperty("status").GetString());
        Assert.Contains("重叠", doubt.GetProperty("message").GetString());

        // 带了确认标记才写得进去
        var (confirmed, confirmedStatus) = await SendAsync(await ApiV1Cycles.CreateAsync(
            Context(), new(start.ToString("yyyy-MM-dd"), start.AddDays(2).ToString("yyyy-MM-dd"), "", Guid.NewGuid().ToString(), true), _cycles, new AntiforgeryStub()));
        Assert.Equal(200, confirmedStatus);
        Assert.Equal("saved", confirmed.GetProperty("status").GetString());
    }

    [Fact]
    public async Task 日期和幂等键不对时回字段能看懂的话() {
        var today = Clock().Today;
        // 未来日期
        var future = today.AddDays(1).ToString("yyyy-MM-dd");
        var (invalid, invalidStatus) = await SendAsync(await ApiV1Cycles.CreateAsync(
            Context(), new(future, null, "", Guid.NewGuid().ToString(), false), _cycles, new AntiforgeryStub()));
        Assert.Equal(422, invalidStatus);
        Assert.Equal("不能登记未来日期。", invalid.GetProperty("message").GetString());

        // 结束早于开始
        var start = today.AddDays(-10).ToString("yyyy-MM-dd");
        var end = today.AddDays(-20).ToString("yyyy-MM-dd");
        var (order, orderStatus) = await SendAsync(await ApiV1Cycles.CreateAsync(
            Context(), new(start, end, "", Guid.NewGuid().ToString(), false), _cycles, new AntiforgeryStub()));
        Assert.Equal(422, orderStatus);
        Assert.Equal("结束日期不能早于开始日期。", order.GetProperty("message").GetString());

        // 不是 GUID 的幂等键
        var (key, keyStatus) = await SendAsync(await ApiV1Cycles.CreateAsync(
            Context(), new(start, null, "", "not-a-guid", false), _cycles, new AntiforgeryStub()));
        Assert.Equal(422, keyStatus);
        Assert.Equal("请求已失效，请刷新页面后重试。", key.GetProperty("message").GetString());

        // 开始日期根本没填
        var (missing, missingStatus) = await SendAsync(await ApiV1Cycles.CreateAsync(
            Context(), new(null, null, "", Guid.NewGuid().ToString(), false), _cycles, new AntiforgeryStub()));
        Assert.Equal(422, missingStatus);
        Assert.Equal("请填写开始日期。", missing.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 今天开始以后今天结束进行中不能再开始结束了不能再结束() {
        var started = await ApiV1Cycles.StartAsync(Context(), new(Guid.NewGuid().ToString(), false), _cycles, new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(started)).Status);

        // 进行中：再开始是冲突
        var (again, againStatus) = await SendAsync(await ApiV1Cycles.StartAsync(Context(), new(Guid.NewGuid().ToString(), false), _cycles, new AntiforgeryStub()));
        Assert.Equal(409, againStatus);
        Assert.Equal("conflict", again.GetProperty("status").GetString());

        // 页面上显示进行中，天数是 1
        var page = (await SendAsync(await ApiV1Cycles.DashboardAsync(Context(), null, null, null, _cycles, Clock()))).Json;
        Assert.True(page.GetProperty("current").GetProperty("isActive").GetBoolean());
        Assert.Equal(1, page.GetProperty("current").GetProperty("activeDay").GetInt32());

        var ended = await ApiV1Cycles.EndAsync(Context(), _cycles, new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(ended)).Status);
        var (twice, twiceStatus) = await SendAsync(await ApiV1Cycles.EndAsync(Context(), _cycles, new AntiforgeryStub()));
        Assert.Equal(409, twiceStatus);
        Assert.Equal("当前没有正在进行的记录。", twice.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 每日补充至少填一项月历里读得出来() {
        var today = Clock().Today;
        // 什么都不填不行
        var (empty, emptyStatus) = await SendAsync(await ApiV1Cycles.SaveDayAsync(
            Context(), new(today.ToString("yyyy-MM-dd"), 0, 0, 0, [], "", false, 1, 0, 0), _cycles, new AntiforgeryStub()));
        Assert.Equal(422, emptyStatus);
        Assert.Equal("至少填写一项状态", empty.GetProperty("message").GetString());

        // 写一条心情和一句说明
        var (saved, savedStatus) = await SendAsync(await ApiV1Cycles.SaveDayAsync(
            Context(), new(today.ToString("yyyy-MM-dd"), 0, 1, 0, [], "下午休息后舒服了一些", false, 1, 0, 0), _cycles, new AntiforgeryStub()));
        Assert.Equal(200, savedStatus);
        Assert.Equal("saved", saved.GetProperty("status").GetString());

        var calendar = (await SendAsync(await ApiV1Cycles.CalendarAsync(Context(), null, null, _cycles, Clock()))).Json;
        var day = calendar.GetProperty("days").EnumerateArray().Single(day => day.GetProperty("isToday").GetBoolean());
        var log = Assert.Single(day.GetProperty("logs").EnumerateArray());
        Assert.Equal("下午休息后舒服了一些", log.GetProperty("note").GetString());
        Assert.Equal("男主", log.GetProperty("recordedBy").GetString());
        // 未来日期不行
        var (future, futureStatus) = await SendAsync(await ApiV1Cycles.SaveDayAsync(
            Context(), new(today.AddDays(1).ToString("yyyy-MM-dd"), 0, 1, 0, [], "", false, 1, 0, 0), _cycles, new AntiforgeryStub()));
        Assert.Equal(422, futureStatus);
        Assert.Equal("不能补充未来日期的记录。", future.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 小结配置的密钥只写不读保存以后只告诉有没有() {
        var configuration = Configuration();
        var (before, beforeStatus) = await SendAsync(ApiV1Cycles.Settings(Context(), configuration, _insight));
        Assert.Equal(200, beforeStatus);
        Assert.False(before.GetProperty("hasApiKey").GetBoolean());
        Assert.False(before.TryGetProperty("apiKey", out _));

        var saved = await ApiV1Cycles.SaveSettings(
            Context(),
            new(true, "https://llm.example.com/v1", "model-x", "secret-key-1", "温柔一点", 45, 1024, 12),
            configuration,
            new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(saved)).Status);

        var (after, _) = await SendAsync(ApiV1Cycles.Settings(Context(), configuration, _insight));
        Assert.True(after.GetProperty("hasApiKey").GetBoolean());
        Assert.Equal("model-x", after.GetProperty("model").GetString());
        Assert.Equal(45, after.GetProperty("timeoutSeconds").GetInt32());
        Assert.False(after.TryGetProperty("apiKey", out _));
        Assert.DoesNotContain("secret-key-1", after.ToString(), StringComparison.Ordinal);

        // 再保存一次不带密钥：原来的那一份留着
        _ = await ApiV1Cycles.SaveSettings(Context(), new(true, "https://llm.example.com/v1", "model-y", "", "温柔一点", 45, 1024, 12), configuration, new AntiforgeryStub());
        Assert.Equal("secret-key-1", configuration.CycleInsight.ApiKey);
        Assert.Equal("model-y", configuration.CycleInsight.Model);

        // 超出范围的参数按字段回
        var (invalid, invalidStatus) = await SendAsync(await ApiV1Cycles.SaveSettings(
            Context(), new(true, "", "", "", "", 1, 1024, 12), configuration, new AntiforgeryStub()));
        Assert.Equal(422, invalidStatus);
        Assert.True(invalid.GetProperty("errors").TryGetProperty("timeoutSeconds", out _));
    }

    [Fact]
    public async Task 试写小结只回给调用方不写进任何记录() {
        var (json, status) = await SendAsync(await ApiV1Cycles.ProbeAsync(Context(), _cycles, _insight, new AntiforgeryStub()));

        Assert.Equal(200, status);
        Assert.True(json.GetProperty("ok").GetBoolean());
        Assert.Equal("这次记录很规律，继续保持。", json.GetProperty("text").GetString());
        Assert.Equal(0, _harness.Db.CycleRecords.Count());
        // 防伪不对时不试写
        Assert.Equal(400, (await SendAsync(await ApiV1Cycles.ProbeAsync(Context(), _cycles, _insight, new AntiforgeryStub { Valid = false }))).Status);
    }

    public async ValueTask DisposeAsync() {
        await _harness.DisposeAsync();
        try {
            if (Directory.Exists(_configRoot)) Directory.Delete(_configRoot, true);
        } catch (IOException) {
            // 临时目录留着就留着
        }
    }

    private ActiveConfiguration Configuration() {
        _ = Directory.CreateDirectory(_configRoot);
        return new ActiveConfiguration(new ConfigurationStore(_configRoot), new OurStoryConfiguration());
    }

    private static SiteClock Clock() => TestDoubles.Clock();

    /// <summary>默认是男主；传 null 是访客，传别人的编号就是那个人。</summary>
    private DefaultHttpContext Context(int? userId = -1) {
        var id = userId == -1 ? _boyId : userId;
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (id is > 0) {
            var identity = new GenericIdentity(id == _girlId ? "girl" : "boy", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, id.Value.ToString(CultureInfo.InvariantCulture)));
            identity.AddClaim(new Claim(ClaimTypes.Role, id == _girlId ? "Girl" : "Boy"));
            context.User = new ClaimsPrincipal(identity);
        }

        return context;
    }

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result, int? userId = null) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (userId is { } id && id > 0) {
            var identity = new GenericIdentity("member", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, id.ToString(CultureInfo.InvariantCulture)));
            identity.AddClaim(new Claim(ClaimTypes.Role, "Boy"));
            context.User = new ClaimsPrincipal(identity);
        }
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
