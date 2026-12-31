// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.LlmAtmosphere;
using OurStory.Services.Settings;
using OurStory.Services.Tarot;
using OurStory.Services.Tarot.Services;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 塔罗占卜的 v1 接口：谁能用、页面的形状、洗牌抽牌读取的状态码、后台的解读配置（密钥只写）。
/// 流程本身的规矩由 TarotServiceTests 覆盖。
/// </summary>
public sealed class ApiV1TarotTests : IAsyncDisposable {
    private const string ModelText = "模型写的示例解读：愚者带着轻快的开头，星星在逆位提醒你先照顾好自己，太阳正位则说明前面有光。先别急着定结论，把想做的事拆成几小步，一步一步来。牌面只是一面镜子，怎么选仍在你们手里。";
    private readonly SqliteHarness _harness = SqliteHarness.Create();
    private readonly string _configRoot = Path.Combine(Path.GetTempPath(), "ourstory-tarot-api", Guid.NewGuid().ToString("n"));
    private int _boyId;
    private int _girlId;

    public ApiV1TarotTests() {
        (_boyId, _girlId) = _harness.SeedCoupleAsync().GetAwaiter().GetResult();
    }

    [Fact]
    public async Task 访客拿不到塔罗页也不能洗牌抽牌后台配置也要登录() {
        var service = Service();
        Assert.Equal(401, (await SendAsync(await ApiV1Tarot.PageAsync(Context(null), null, service, Clock()))).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Tarot.ShuffleAsync(Context(null), service, new AntiforgeryStub()))).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Tarot.DrawAsync(Context(null), new(null, null, "single", [0]), service, new AntiforgeryStub()))).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Tarot.ReadingAsync(Context(null), 1, service, Clock()))).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Tarot.InterpretAsync(Context(null), 1, service, Clock(), new AntiforgeryStub()))).Status);
        Assert.Equal(401, (await SendAsync(ApiV1Tarot.Settings(Context(null), Configuration(), new TarotInterpreterStub()))).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Tarot.SaveSettingsAsync(
            Context(null), new(true, null, null, null, null, 45, 1024), Configuration(), new AntiforgeryStub()))).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Tarot.ProbeAsync(Context(null), new TarotInterpreterStub(), new AntiforgeryStub()))).Status);
        Assert.Equal(0, await _harness.Db.TarotReadings.CountAsync());
    }

    [Fact]
    public async Task 没有情侣关系的账号不能看也不能抽() {
        _harness.Db.Users.Add(new User { Id = 99, UserName = "someone", Role = UserRole.Boy, IsActive = true, PasswordHash = "test" });
        _ = _harness.Db.SaveChanges();
        var service = Service();

        var (page, pageStatus) = await SendAsync(await ApiV1Tarot.PageAsync(Context(99), null, service, Clock()));
        Assert.Equal(403, pageStatus);
        Assert.Equal("塔罗占卜只对当前情侣关系中的双方开放。", page.GetProperty("message").GetString());

        // 光有登录票据里的角色不够：洗牌、抽牌、读记录都要是进行中的关系里的人
        var (_, drawStatus) = await SendAsync(await ApiV1Tarot.DrawAsync(Context(99), new(null, null, "single", [0]), service, new AntiforgeryStub()));
        Assert.Equal(403, drawStatus);
        Assert.Equal(403, (await SendAsync(await ApiV1Tarot.ShuffleAsync(Context(99), service, new AntiforgeryStub()))).Status);
        Assert.Equal(403, (await SendAsync(await ApiV1Tarot.ReadingAsync(Context(99), 1, service, Clock()))).Status);
        Assert.Equal(403, (await SendAsync(await ApiV1Tarot.InterpretAsync(Context(99), 1, service, Clock(), new AntiforgeryStub()))).Status);
    }

    [Fact]
    public async Task 防伪不对时写接口一律拒绝() {
        var service = Service();
        var bad = new AntiforgeryStub { Valid = false };

        Assert.Equal(400, (await SendAsync(await ApiV1Tarot.ShuffleAsync(Context(), service, bad))).Status);
        Assert.Equal(400, (await SendAsync(await ApiV1Tarot.DrawAsync(Context(), new(null, null, "single", [0]), service, bad))).Status);
        Assert.Equal(400, (await SendAsync(await ApiV1Tarot.InterpretAsync(Context(), 1, service, Clock(), bad))).Status);
        Assert.Equal(400, (await SendAsync(await ApiV1Tarot.SaveSettingsAsync(
            Context(), new(true, null, null, null, null, 45, 1024), Configuration(), bad))).Status);
        Assert.Equal(400, (await SendAsync(await ApiV1Tarot.ProbeAsync(Context(), new TarotInterpreterStub(), bad))).Status);
    }

    [Fact]
    public async Task 空页面带三个牌阵七十八张牌零统计和一句今天的状态() {
        var (json, status) = await SendAsync(await ApiV1Tarot.PageAsync(Context(), null, Service(), Clock()));

        Assert.Equal(200, status);
        Assert.True(json.GetProperty("ok").GetBoolean());
        Assert.Equal(["single", "timeline", "us"], json.GetProperty("spreads").EnumerateArray().Select(spread => spread.GetProperty("key").GetString()));
        var us = json.GetProperty("spreads")[2];
        Assert.Equal("心与君", us.GetProperty("name").GetString());
        Assert.Equal(["我", "你", "我们"], us.GetProperty("positions").EnumerateArray().Select(item => item.GetString()));
        Assert.True(us.GetProperty("coupleOnly").GetBoolean());

        var cards = json.GetProperty("cards");
        Assert.Equal(78, cards.GetArrayLength());
        Assert.Equal(0, cards[0].GetProperty("index").GetInt32());
        Assert.Equal("major-00", cards[0].GetProperty("key").GetString());
        Assert.Equal("愚者", cards[0].GetProperty("name").GetString());
        Assert.Equal("major", cards[0].GetProperty("arcana").GetString());
        Assert.NotEmpty(cards[0].GetProperty("upright").EnumerateArray());
        Assert.NotEmpty(cards[0].GetProperty("reversed").EnumerateArray());
        Assert.False(string.IsNullOrEmpty(cards[0].GetProperty("love").GetString()));

        Assert.Empty(json.GetProperty("history").EnumerateArray());
        Assert.Equal(1, json.GetProperty("page").GetInt32());
        Assert.Equal(8, json.GetProperty("pageSize").GetInt32());
        Assert.Equal(0, json.GetProperty("totalCount").GetInt32());
        // 空列表也算一页，页面靠 hasNext 决定要不要翻页
        Assert.Equal(1, json.GetProperty("totalPages").GetInt32());
        Assert.False(json.GetProperty("hasNext").GetBoolean());
        Assert.Equal(0, json.GetProperty("totalReadings").GetInt32());
        Assert.Equal(0, json.GetProperty("todayReadings").GetInt32());
        Assert.Equal(0, json.GetProperty("majorCardCount").GetInt32());
        Assert.Empty(json.GetProperty("topCards").EnumerateArray());
        Assert.False(json.GetProperty("aiEnabled").GetBoolean());
        Assert.Equal("今天还没抽牌", json.GetProperty("todayStatus").GetString());
    }

    [Fact]
    public async Task 洗牌只给编号抽牌成功后记录能读到并且状态是小驼峰的键() {
        var interpreter = new TarotInterpreterStub(ModelText);
        var service = Service(interpreter);

        var (shuffle, shuffleStatus) = await SendAsync(await ApiV1Tarot.ShuffleAsync(Context(), service, new AntiforgeryStub()));
        Assert.Equal(200, shuffleStatus);
        var shuffleId = shuffle.GetProperty("shuffleId").GetString();
        Assert.Equal(24, shuffleId!.Length);
        Assert.Equal(22, shuffle.GetProperty("cardCount").GetInt32());
        Assert.False(shuffle.TryGetProperty("order", out _));

        var (saved, savedStatus) = await SendAsync(await ApiV1Tarot.DrawAsync(
            Context(), new(shuffleId, "  新的一年会怎么走？  ", "TIMELINE", [2, 0, 1]), service, new AntiforgeryStub()));
        Assert.Equal(201, savedStatus);
        Assert.True(saved.GetProperty("ok").GetBoolean());
        var id = saved.GetProperty("id").GetInt64();
        Assert.True(id > 0);

        // 读回来：牌按位置的顺序，状态是 pending，还没有正文
        var (reading, readingStatus) = await SendAsync(await ApiV1Tarot.ReadingAsync(Context(_girlId), id, service, Clock()));
        Assert.Equal(200, readingStatus);
        var data = reading.GetProperty("reading");
        Assert.Equal(id, data.GetProperty("id").GetInt64());
        Assert.Equal(_boyId, data.GetProperty("userId").GetInt32());
        Assert.Equal("男主", data.GetProperty("authorName").GetString());
        Assert.Equal("timeline", data.GetProperty("spread").GetString());
        Assert.Equal("时间之流", data.GetProperty("spreadName").GetString());
        Assert.Equal("新的一年会怎么走？", data.GetProperty("question").GetString());
        // 时间是站点时区的墙上时钟，不带时区标记
        Assert.Matches(@"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$", data.GetProperty("createdAt").GetString());
        Assert.Equal(JsonValueKind.Null, data.GetProperty("aiUpdatedAt").ValueKind);
        Assert.Equal(["过去", "现在", "未来"], data.GetProperty("cards").EnumerateArray().Select(card => card.GetProperty("positionName").GetString()));
        Assert.Equal([0, 1, 2], data.GetProperty("cards").EnumerateArray().Select(card => card.GetProperty("position").GetInt32()));
        var first = data.GetProperty("cards")[0];
        foreach (var property in new[] { "index", "key", "name", "english", "arcana", "numeral", "reversed", "line" }) {
            Assert.True(first.TryGetProperty(property, out _), property);
        }
        Assert.Contains("过去是「", first.GetProperty("line").GetString(), StringComparison.Ordinal);
        Assert.False(string.IsNullOrEmpty(data.GetProperty("summary").GetString()));
        Assert.Equal("pending", data.GetProperty("aiStatus").GetString());
        Assert.Equal(JsonValueKind.Null, data.GetProperty("aiText").ValueKind);
        // 有模型：页面据此给「写一段解读」的入口
        Assert.True(reading.GetProperty("aiEnabled").GetBoolean());

        var row = await _harness.Db.TarotReadings.SingleAsync();
        Assert.Equal("新的一年会怎么走？", row.Question);
        Assert.Equal(TarotSpread.Timeline, row.Spread);
        Assert.Equal(TarotAiStatus.Pending, row.AiStatus);

        // 后台写完以后再读：正文在，状态是 ready
        Assert.Equal(1, await service.RefreshInterpretationsAsync(3));
        var (written, _) = await SendAsync(await ApiV1Tarot.ReadingAsync(Context(), id, service, Clock()));
        var ready = written.GetProperty("reading");
        Assert.Equal("ready", ready.GetProperty("aiStatus").GetString());
        Assert.Equal(ModelText, ready.GetProperty("aiText").GetString());
    }

    [Fact]
    public async Task 牌阵不对选牌不对时回四百二十二() {
        var service = Service();
        var shuffleId = (await SendAsync(await ApiV1Tarot.ShuffleAsync(Context(), service, new AntiforgeryStub())))
            .Json.GetProperty("shuffleId").GetString();

        var (spread, spreadStatus) = await SendAsync(await ApiV1Tarot.DrawAsync(Context(), new(shuffleId, null, "lovers", [0, 1]), service, new AntiforgeryStub()));
        Assert.Equal(422, spreadStatus);
        Assert.Equal("没有这种牌阵。", spread.GetProperty("message").GetString());
        // 数字字符串也不算牌阵
        Assert.Equal(422, (await SendAsync(await ApiV1Tarot.DrawAsync(Context(), new(shuffleId, null, "1", [0, 1, 2]), service, new AntiforgeryStub()))).Status);

        var (picks, picksStatus) = await SendAsync(await ApiV1Tarot.DrawAsync(Context(), new(shuffleId, null, "single", [0, 1]), service, new AntiforgeryStub()));
        Assert.Equal(422, picksStatus);
        Assert.Equal("选的牌数不对，请按牌阵重新选。", picks.GetProperty("message").GetString());

        var (question, questionStatus) = await SendAsync(await ApiV1Tarot.DrawAsync(
            Context(), new(shuffleId, new string('问', 201), "single", [0]), service, new AntiforgeryStub()));
        Assert.Equal(422, questionStatus);

        // 校验没过，这副牌还在：抽一张可以的
        var (ok, okStatus) = await SendAsync(await ApiV1Tarot.DrawAsync(Context(), new(shuffleId, null, "single", [0]), service, new AntiforgeryStub()));
        Assert.Equal(201, okStatus);
        Assert.Equal(1, await _harness.Db.TarotReadings.CountAsync());
    }

    [Fact]
    public async Task 同一副牌抽第二次回冲突每天二十次以后回太多请求() {
        var service = Service();
        var shuffleId = (await SendAsync(await ApiV1Tarot.ShuffleAsync(Context(), service, new AntiforgeryStub())))
            .Json.GetProperty("shuffleId").GetString();
        _ = await service.DrawAsync(_boyId, shuffleId, string.Empty, TarotSpread.Single, [0]);

        var (again, againStatus) = await SendAsync(await ApiV1Tarot.DrawAsync(Context(), new(shuffleId, null, "single", [1]), service, new AntiforgeryStub()));
        Assert.Equal(409, againStatus);
        Assert.Contains("重新洗一次", again.GetProperty("message").GetString(), StringComparison.Ordinal);

        var today = TestDoubles.Clock().TodayKey;
        _harness.Db.TarotReadings.AddRange(Enumerable.Range(0, TarotService.MaxDrawsPerDay - 1).Select(_ => new TarotReading {
            UserId = _boyId,
            Role = UserRole.Boy,
            Day = today,
            Spread = TarotSpread.Single,
            CardsJson = "[{\"index\":0,\"reversed\":false}]",
            CreatedAt = DateTimeOffset.UtcNow
        }));
        _ = await _harness.Db.SaveChangesAsync();
        var fresh = (await SendAsync(await ApiV1Tarot.ShuffleAsync(Context(), service, new AntiforgeryStub()))).Json.GetProperty("shuffleId").GetString();

        var (limited, limitedStatus) = await SendAsync(await ApiV1Tarot.DrawAsync(Context(), new(fresh, null, "single", [0]), service, new AntiforgeryStub()));
        Assert.Equal(429, limitedStatus);
        Assert.Equal(TarotService.MaxDrawsPerDay, await _harness.Db.TarotReadings.CountAsync());
    }

    [Fact]
    public async Task 读不到的记录回没找到没有模型时安排解读回冲突() {
        var plain = Service();
        var (missing, missingStatus) = await SendAsync(await ApiV1Tarot.ReadingAsync(Context(), 9999, plain, Clock()));
        Assert.Equal(404, missingStatus);
        Assert.Equal("没有这一次占卜。", missing.GetProperty("message").GetString());
        Assert.Equal(404, (await SendAsync(await ApiV1Tarot.InterpretAsync(Context(), 9999, plain, Clock(), new AntiforgeryStub()))).Status);

        var shuffleId = (await SendAsync(await ApiV1Tarot.ShuffleAsync(Context(), plain, new AntiforgeryStub()))).Json.GetProperty("shuffleId").GetString();
        var id = (await plain.DrawAsync(_boyId, shuffleId, string.Empty, TarotSpread.Single, [0])).Id;

        var (conflict, conflictStatus) = await SendAsync(await ApiV1Tarot.InterpretAsync(Context(), id, plain, Clock(), new AntiforgeryStub()));
        Assert.Equal(409, conflictStatus);
        Assert.Equal("还没有配置模型，暂时写不了 AI 解读。", conflict.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 有模型时安排解读回已接受() {
        var service = Service(new TarotInterpreterStub(ModelText));
        var shuffleId = (await service.CreateShuffleAsync(_girlId)).ShuffleId;
        var id = (await service.DrawAsync(_girlId, shuffleId, string.Empty, TarotSpread.Single, [0])).Id;
        _ = await service.RefreshInterpretationsAsync(3);

        // 已经写好的：不用再排，原样返回
        var (ready, readyStatus) = await SendAsync(await ApiV1Tarot.InterpretAsync(Context(), id, service, Clock(), new AntiforgeryStub()));
        Assert.Equal(202, readyStatus);
        Assert.Equal("ready", ready.GetProperty("reading").GetProperty("aiStatus").GetString());

        // 个人模式下别人的记录：当作不存在
        var personal = Service(new TarotInterpreterStub(ModelText), new SettingsStub(new SiteSettings { PersonalMode = true }));
        Assert.Equal(404, (await SendAsync(await ApiV1Tarot.InterpretAsync(Context(_boyId), id, personal, Clock(), new AntiforgeryStub()))).Status);
    }

    [Fact]
    public async Task 后台配置的密钥只写不读并说明当前用的是哪套通道() {
        var configuration = Configuration();
        var (before, beforeStatus) = await SendAsync(ApiV1Tarot.Settings(Context(), configuration, new TarotInterpreter(configuration, new ResponsesClientStub())));
        Assert.Equal(200, beforeStatus);
        Assert.True(before.GetProperty("enabled").GetBoolean());
        Assert.Equal("none", before.GetProperty("source").GetString());
        Assert.False(before.GetProperty("isUsable").GetBoolean());
        Assert.False(before.GetProperty("hasApiKey").GetBoolean());
        Assert.Equal("温和、克制，像朋友聊天，不故弄玄虚", before.GetProperty("tone").GetString());
        Assert.False(before.TryGetProperty("apiKey", out _));

        var saved = await ApiV1Tarot.SaveSettingsAsync(
            Context(),
            new(true, "https://llm.example.com/v1/", "model-x", "secret-key-1", " 温柔一点 ", 30, 512),
            configuration,
            new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(saved)).Status);

        var (after, _) = await SendAsync(ApiV1Tarot.Settings(Context(), configuration, new TarotInterpreter(configuration, new ResponsesClientStub())));
        Assert.Equal("https://llm.example.com/v1", after.GetProperty("baseUrl").GetString());
        Assert.Equal("model-x", after.GetProperty("model").GetString());
        Assert.Equal("温柔一点", after.GetProperty("tone").GetString());
        Assert.Equal(30, after.GetProperty("timeoutSeconds").GetInt32());
        Assert.Equal(512, after.GetProperty("maxOutputTokens").GetInt32());
        Assert.True(after.GetProperty("hasApiKey").GetBoolean());
        Assert.Equal("tarot", after.GetProperty("source").GetString());
        Assert.Equal("model-x", after.GetProperty("sourceModel").GetString());
        Assert.True(after.GetProperty("sourceHasApiKey").GetBoolean());
        Assert.True(after.GetProperty("isUsable").GetBoolean());
        Assert.False(after.TryGetProperty("apiKey", out _));
        Assert.DoesNotContain("secret-key-1", after.ToString(), StringComparison.Ordinal);

        // 再保存一次不带密钥：原来的那一份留着；地址和模型清空就是沿用花信小结
        _ = await ApiV1Tarot.SaveSettingsAsync(
            Context(), new(true, "", "", "", "", 30, 512), configuration, new AntiforgeryStub());
        Assert.Equal("secret-key-1", configuration.Tarot.ApiKey);
        Assert.Equal(string.Empty, configuration.Tarot.Model);
        var (fallback, _) = await SendAsync(ApiV1Tarot.Settings(Context(), configuration, new TarotInterpreter(configuration, new ResponsesClientStub())));
        Assert.Equal("none", fallback.GetProperty("source").GetString());

        // 关掉开关：配了也不用
        _ = await ApiV1Tarot.SaveSettingsAsync(
            Context(), new(false, "https://llm.example.com/v1", "model-x", null, null, 30, 512), configuration, new AntiforgeryStub());
        var (off, _) = await SendAsync(ApiV1Tarot.Settings(Context(), configuration, new TarotInterpreter(configuration, new ResponsesClientStub())));
        Assert.False(off.GetProperty("enabled").GetBoolean());
        Assert.Equal("tarot", off.GetProperty("source").GetString());
        Assert.False(off.GetProperty("isUsable").GetBoolean());
    }

    [Fact]
    public async Task 后台配置超出范围时按字段回错误() {
        var (invalid, invalidStatus) = await SendAsync(await ApiV1Tarot.SaveSettingsAsync(
            Context(),
            new(true, "ftp://llm.example.com", "model-x", new string('k', 301), new string('温', 201), 1, 100),
            Configuration(),
            new AntiforgeryStub()));

        Assert.Equal(422, invalidStatus);
        var errors = invalid.GetProperty("errors");
        foreach (var field in new[] { "baseUrl", "apiKey", "tone", "timeoutSeconds", "maxOutputTokens" }) {
            Assert.True(errors.TryGetProperty(field, out _), field);
        }

        // 地址和模型只填一个
        var (half, halfStatus) = await SendAsync(await ApiV1Tarot.SaveSettingsAsync(
            Context(), new(true, "https://llm.example.com/v1", "", null, null, 45, 1024), Configuration(), new AntiforgeryStub()));
        Assert.Equal(422, halfStatus);
        Assert.True(half.GetProperty("errors").TryGetProperty("baseUrl", out _));
    }

    [Fact]
    public async Task 试写只回给调用方不写进任何记录没有通道时说明原因() {
        _ = Directory.CreateDirectory(_configRoot);
        var (none, noneStatus) = await SendAsync(await ApiV1Tarot.ProbeAsync(Context(), new TarotInterpreterStub(), new AntiforgeryStub()));
        Assert.Equal(200, noneStatus);
        Assert.False(none.GetProperty("success").GetBoolean());
        Assert.Contains("模型通道", none.GetProperty("message").GetString(), StringComparison.Ordinal);
        Assert.Equal(string.Empty, none.GetProperty("text").GetString());

        var client = new ResponsesClientStub(ResponsesResult.Success("## " + ModelText));
        var configured = new ActiveConfiguration(new ConfigurationStore(_configRoot), new OurStoryConfiguration {
            Tarot = new TarotOptions { BaseUrl = "https://tarot.example.com/v1", Model = "tarot-model", ApiKey = "sk-tarot" }
        });
        var (probe, probeStatus) = await SendAsync(await ApiV1Tarot.ProbeAsync(
            Context(), new TarotInterpreter(configured, client), new AntiforgeryStub()));
        Assert.Equal(200, probeStatus);
        Assert.True(probe.GetProperty("success").GetBoolean());
        Assert.Equal(ModelText, probe.GetProperty("text").GetString());
        Assert.Equal(string.Empty, probe.GetProperty("message").GetString());
        Assert.Equal(0, await _harness.Db.TarotReadings.CountAsync());
        // 示例牌写死成时间之流：愚者正位、星星逆位、太阳正位
        Assert.Contains("牌阵：时间之流", Assert.Single(client.Requests).Text, StringComparison.Ordinal);
        Assert.Contains("- 现在：星星（逆位）", client.Requests[0].Text, StringComparison.Ordinal);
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

    private TarotService Service(ITarotInterpreter? interpreter = null, ISettingsService? settings = null) =>
        TestDoubles.Tarot(_harness.Db, interpreter, settings);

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

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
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
