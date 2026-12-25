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
using OurStory.Services.Affinity;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 心有灵犀的 v1 接口：谁能用、交出去的字段、答题的各种结果、后台出题的校验。
/// 服务层自己的规矩（跨天不换题、连击怎么算）在 AffinityServiceTests。
/// </summary>
public sealed class ApiV1AffinityTests : IDisposable {
    private const int Boy = 10;
    private const int Girl = 11;

    private readonly OurStoryDbContext _db;
    private readonly AffinityService _affinity;
    private readonly SettingsStub _settings = new();

    public ApiV1AffinityTests() {
        _db = TestDoubles.Database("api-affinity");
        _db.Users.AddRange(
            new User { Id = Boy, UserName = "boy", Role = UserRole.Boy, IsActive = true },
            new User { Id = Girl, UserName = "girl", Role = UserRole.Girl, IsActive = true });
        _db.SaveChanges();
        _affinity = new AffinityService(_db, TestDoubles.Clock(), TestDoubles.Notifications(), TestDoubles.NoPoints(), _settings);
    }

    [Fact]
    public async Task 访客拿不到心有灵犀和后台题库() {
        Assert.Equal(401, (await SendAsync(await ApiV1Affinity.DashboardAsync(Context(null), null, _affinity, _settings), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Affinity.AnswerAsync(Context(null), new(1, [0], null), _affinity, new AntiforgeryStub()), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Affinity.AdminPageAsync(Context(null), null, null, _affinity), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Affinity.CreateQuestionAsync(Context(null), new("今晚吃什么", "日常", "openEnded", null), _affinity, new AntiforgeryStub()), null)).Status);
    }

    [Fact]
    public async Task 今天的题带题干选项和出题人还没有任何人的答案() {
        await SeedQuestionAsync();

        var (json, status) = await SendAsync(await ApiV1Affinity.DashboardAsync(Context(), null, _affinity, _settings));

        Assert.Equal(200, status);
        Assert.Equal("男主", json.GetProperty("myName").GetString());
        Assert.Equal("女主", json.GetProperty("partnerName").GetString());
        var today = json.GetProperty("today");
        Assert.Equal("周末更想做什么？", today.GetProperty("question").GetString());
        Assert.Equal("singleChoice", today.GetProperty("type").GetString());
        Assert.Equal(["在家做饭", "出门走走"], Strings(today.GetProperty("options")));
        Assert.Equal("日常", today.GetProperty("category").GetString());
        Assert.Equal("男主", today.GetProperty("creatorName").GetString());
        Assert.Equal(JsonValueKind.Null, today.GetProperty("myAnswer").ValueKind);
        Assert.Equal(JsonValueKind.Null, today.GetProperty("partnerAnswer").ValueKind);
        Assert.False(today.GetProperty("hasSameAnswer").GetBoolean());
        Assert.Equal(0, json.GetProperty("stats").GetProperty("totalAnswers").GetInt32());
        Assert.Empty(json.GetProperty("history").EnumerateArray());
        Assert.Equal(0, json.GetProperty("totalCount").GetInt32());
    }

    [Fact]
    public async Task 先答的人看不到对方的答案还没答的人那里也不会漏出自己的选择() {
        await SeedQuestionAsync();
        var daily = await TodayIdAsync();

        var (accepted, acceptedStatus) = await SendAsync(await ApiV1Affinity.AnswerAsync(
            Context(), new(daily, [1], null), _affinity, new AntiforgeryStub()));
        Assert.Equal(200, acceptedStatus);
        Assert.True(accepted.GetProperty("ok").GetBoolean());

        var mine = (await SendAsync(await ApiV1Affinity.DashboardAsync(Context(), null, _affinity, _settings))).Json.GetProperty("today");
        Assert.Equal([1], Ints(mine.GetProperty("myAnswer").GetProperty("selectedOptionIndexes")));
        Assert.Equal(JsonValueKind.Null, mine.GetProperty("partnerAnswer").ValueKind);
        Assert.Equal(JsonValueKind.Null, mine.GetProperty("partnerAnsweredAt").ValueKind);

        // 对方还没答：她那边同样看不到任何一方的答案，整份响应里连「选了第几项」的字段都不出现
        var hers = (await SendAsync(await ApiV1Affinity.DashboardAsync(Context(Girl), null, _affinity, _settings), Girl)).Json.GetProperty("today");
        Assert.Equal(JsonValueKind.Null, hers.GetProperty("myAnswer").ValueKind);
        Assert.Equal(JsonValueKind.Null, hers.GetProperty("partnerAnswer").ValueKind);
        Assert.DoesNotContain("selectedOptionIndexes", hers.ToString(), StringComparison.Ordinal);
        Assert.Contains("selectedOptionIndexes", mine.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task 两个人都答完才一起揭晓并留下答题足迹() {
        await SeedQuestionAsync();
        var daily = await TodayIdAsync();
        _ = await ApiV1Affinity.AnswerAsync(Context(), new(daily, [0], null), _affinity, new AntiforgeryStub());
        _ = await ApiV1Affinity.AnswerAsync(Context(Girl), new(daily, [0], null), _affinity, new AntiforgeryStub());

        var (json, _) = await SendAsync(await ApiV1Affinity.DashboardAsync(Context(), null, _affinity, _settings));

        var today = json.GetProperty("today");
        Assert.Equal([0], Ints(today.GetProperty("myAnswer").GetProperty("selectedOptionIndexes")));
        Assert.Equal([0], Ints(today.GetProperty("partnerAnswer").GetProperty("selectedOptionIndexes")));
        Assert.True(today.GetProperty("hasSameAnswer").GetBoolean());

        var stats = json.GetProperty("stats");
        Assert.Equal(1, stats.GetProperty("totalAnswers").GetInt32());
        Assert.Equal(1, stats.GetProperty("sameChoiceAnswerDays").GetInt32());
        Assert.Equal(1, stats.GetProperty("createdQuestions").GetInt32());

        var history = Assert.Single(json.GetProperty("history").EnumerateArray());
        Assert.Equal("在家做饭", history.GetProperty("myAnswer").GetString());
        Assert.Equal("在家做饭", history.GetProperty("partnerAnswer").GetString());
        Assert.True(history.GetProperty("hasSameAnswer").GetBoolean());
        Assert.Equal(1, json.GetProperty("totalCount").GetInt32());
    }

    [Fact]
    public async Task 同一个人一天只能答一次() {
        await SeedQuestionAsync();
        var daily = await TodayIdAsync();
        _ = await ApiV1Affinity.AnswerAsync(Context(), new(daily, [0], null), _affinity, new AntiforgeryStub());

        var (json, status) = await SendAsync(await ApiV1Affinity.AnswerAsync(Context(), new(daily, [1], null), _affinity, new AntiforgeryStub()));

        Assert.Equal(409, status);
        Assert.Equal("今天已经回答过啦，每个人每天只能提交一次。", json.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 选择题的答案要按题型来() {
        await SeedQuestionAsync();
        var daily = await TodayIdAsync();

        // 单选：不选、选两项、选不存在的选项都不行
        Assert.Equal(422, (await SendAsync(await ApiV1Affinity.AnswerAsync(Context(), new(daily, [], null), _affinity, new AntiforgeryStub()))).Status);
        Assert.Equal(422, (await SendAsync(await ApiV1Affinity.AnswerAsync(Context(), new(daily, [0, 1], null), _affinity, new AntiforgeryStub()))).Status);
        Assert.Equal(422, (await SendAsync(await ApiV1Affinity.AnswerAsync(Context(), new(daily, [9], null), _affinity, new AntiforgeryStub()))).Status);
        // 答错了不占用作答资格：改成只选一项就能提交
        Assert.Equal(200, (await SendAsync(await ApiV1Affinity.AnswerAsync(Context(), new(daily, [0], null), _affinity, new AntiforgeryStub()))).Status);
    }

    [Fact]
    public async Task 多选题选几项都行答案按选项的顺序排() {
        await SeedQuestionAsync("周末想一起做什么？", "日常", AffinityQuestionType.MultipleChoice, ["在家做饭", "出门走走", "看一场电影"]);
        var daily = await TodayIdAsync();

        // 一个都不选不行
        Assert.Equal(422, (await SendAsync(await ApiV1Affinity.AnswerAsync(
            Context(), new(daily, [], null), _affinity, new AntiforgeryStub()))).Status);
        // 选两项（顺序打乱）可以；同一个人再答一次是 409
        Assert.Equal(200, (await SendAsync(await ApiV1Affinity.AnswerAsync(
            Context(), new(daily, [2, 0], null), _affinity, new AntiforgeryStub()))).Status);
        Assert.Equal(409, (await SendAsync(await ApiV1Affinity.AnswerAsync(Context(), new(daily, [1], null), _affinity, new AntiforgeryStub()))).Status);

        var today = (await SendAsync(await ApiV1Affinity.DashboardAsync(Context(), null, _affinity, _settings))).Json.GetProperty("today");
        Assert.Equal([0, 2], Ints(today.GetProperty("myAnswer").GetProperty("selectedOptionIndexes")));
    }

    [Fact]
    public async Task 开放题写了字才算答了() {
        await SeedQuestionAsync("最近有什么想对我说的话？", "爱情", AffinityQuestionType.OpenEnded, []);
        var daily = await TodayIdAsync();

        // 空白不行
        Assert.Equal(422, (await SendAsync(await ApiV1Affinity.AnswerAsync(Context(), new(daily, null, "   "), _affinity, new AntiforgeryStub()))).Status);
        // 写了字就行，交出的是去掉首尾空白的那一份
        Assert.Equal(200, (await SendAsync(await ApiV1Affinity.AnswerAsync(
            Context(), new(daily, [], "  今天也很想你。  "), _affinity, new AntiforgeryStub()))).Status);
        var today = (await SendAsync(await ApiV1Affinity.DashboardAsync(Context(), null, _affinity, _settings))).Json.GetProperty("today");
        Assert.Equal("今天也很想你。", today.GetProperty("myAnswer").GetProperty("text").GetString());

        // 两个人写的不一样就不是相同答案
        _ = await ApiV1Affinity.AnswerAsync(Context(Girl), new(daily, [], "我也是。"), _affinity, new AntiforgeryStub());
        var revealed = (await SendAsync(await ApiV1Affinity.DashboardAsync(Context(), null, _affinity, _settings))).Json.GetProperty("today");
        Assert.Equal("我也是。", revealed.GetProperty("partnerAnswer").GetProperty("text").GetString());
        Assert.False(revealed.GetProperty("hasSameAnswer").GetBoolean());
    }

    [Fact]
    public async Task 题号不对时提示重新打开页面() {
        await SeedQuestionAsync();

        var (json, status) = await SendAsync(await ApiV1Affinity.AnswerAsync(Context(), new(999, [0], null), _affinity, new AntiforgeryStub()));

        Assert.Equal(409, status);
        Assert.Equal("今日题目已经更新，请重新打开页面。", json.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 后台的封存题库不带题干和选项共同作答记录链到前台足迹() {
        await SeedQuestionAsync();
        var daily = await TodayIdAsync();
        _ = await ApiV1Affinity.AnswerAsync(Context(), new(daily, [0], null), _affinity, new AntiforgeryStub());
        _ = await ApiV1Affinity.AnswerAsync(Context(Girl), new(daily, [0], null), _affinity, new AntiforgeryStub());
        // 今天这道已经被用掉了，待启封的只剩后来出的这道（后台只列还没被使用的题）
        await SeedQuestionAsync("下一道还没用到的题");

        var (json, status) = await SendAsync(await ApiV1Affinity.AdminPageAsync(Context(), null, null, _affinity));

        Assert.Equal(200, status);
        Assert.Contains("日常", Strings(json.GetProperty("categories")));
        var sealedItem = json.GetProperty("questions").GetProperty("items")[0];
        Assert.Equal(2, sealedItem.GetProperty("optionCount").GetInt32());
        Assert.Equal("singleChoice", sealedItem.GetProperty("type").GetString());
        Assert.Equal("男主", sealedItem.GetProperty("creatorName").GetString());
        Assert.False(sealedItem.TryGetProperty("question", out _));
        Assert.False(sealedItem.TryGetProperty("text", out _));
        Assert.False(sealedItem.TryGetProperty("options", out _));

        var answered = json.GetProperty("answered").GetProperty("items")[0];
        Assert.Equal("周末更想做什么？", answered.GetProperty("question").GetString());
        Assert.Equal($"/affinity#affinity-history-{daily}", answered.GetProperty("historyUrl").GetString());
    }

    [Fact]
    public async Task 出题校验和封存() {
        // 题干太短、分类不在清单里、题型不认识、选项太少、开放题给了选项
        foreach (var (request, field) in new (ApiV1Affinity.QuestionRequest, string)[] {
            (new("短", "日常", "openEnded", null), "text"),
            (new("今晚吃什么", "不存在", "openEnded", null), "category"),
            (new("今晚吃什么", "日常", "essay", null), "type"),
            (new("今晚吃什么", "日常", "singleChoice", ["只有一个"]), "options"),
            (new("今晚吃什么", "日常", "openEnded", ["不该有选项"]), "options")
        }) {
            var (json, status) = await SendAsync(await ApiV1Affinity.CreateQuestionAsync(Context(), request, _affinity, new AntiforgeryStub()));
            Assert.Equal(422, status);
            Assert.True(json.GetProperty("errors").TryGetProperty(field, out _), $"{field} 应当有字段错误：{json}");
        }

        // 开放题正常创建：创建即封存，列表里看不到题干
        var (created, createdStatus) = await SendAsync(await ApiV1Affinity.CreateQuestionAsync(
            Context(), new("最近有什么想对我说的话？", "爱情", "openEnded", null), _affinity, new AntiforgeryStub()));
        Assert.Equal(201, createdStatus);
        var id = created.GetProperty("id").GetInt32();
        Assert.True(id > 0);

        var page = (await SendAsync(await ApiV1Affinity.AdminPageAsync(Context(), null, null, _affinity))).Json;
        Assert.Equal(id, page.GetProperty("questions").GetProperty("items")[0].GetProperty("id").GetInt32());
        Assert.Equal("openEnded", page.GetProperty("questions").GetProperty("items")[0].GetProperty("type").GetString());
        Assert.Equal(0, page.GetProperty("questions").GetProperty("items")[0].GetProperty("optionCount").GetInt32());
        // 防伪令牌不对时不创建
        Assert.Equal(400, (await SendAsync(await ApiV1Affinity.CreateQuestionAsync(
            Context(), new("再出一道", "日常", "openEnded", null), _affinity, new AntiforgeryStub { Valid = false }))).Status);
    }

    public void Dispose() => _db.Dispose();

    /// <summary>和真实的答题流程一样：先打开页面，今天的题才定下来，再拿到它的编号。</summary>
    private async Task<int> TodayIdAsync() {
        var (json, _) = await SendAsync(await ApiV1Affinity.DashboardAsync(Context(), null, _affinity, _settings));
        return json.GetProperty("today").GetProperty("dailyQuestionId").GetInt32();
    }

    private async Task SeedQuestionAsync(
        string text = "周末更想做什么？",
        string category = "日常",
        AffinityQuestionType type = AffinityQuestionType.SingleChoice,
        string[]? options = null) {
        _ = await _affinity.CreateQuestionAsync(new AffinityQuestionCreateModel {
            Text = text,
            Category = category,
            Type = type,
            Options = options ?? ["在家做饭", "出门走走"]
        }, Boy);
    }

    private static DefaultHttpContext Context(int? userId = Boy) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (userId is { } id) {
            var identity = new GenericIdentity(id == Boy ? "boy" : "girl", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, id.ToString(CultureInfo.InvariantCulture)));
            identity.AddClaim(new Claim(ClaimTypes.Role, id == Boy ? "Boy" : "Girl"));
            context.User = new ClaimsPrincipal(identity);
        }

        return context;
    }

    private static string[] Strings(JsonElement array) => [.. array.EnumerateArray().Select(item => item.GetString()!)];

    private static int[] Ints(JsonElement array) => [.. array.EnumerateArray().Select(item => item.GetInt32())];

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result, int? userId = Boy) {
        var context = Context(userId);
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
