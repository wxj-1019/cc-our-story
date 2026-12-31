// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Services.Settings;
using OurStory.Services.Tarot;
using OurStory.Services.Tarot.Services;
using OurStory.Web.Infrastructure;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 塔罗占卜的流程规矩：洗牌归属、点选校验、每日次数、存档范围，以及 AI 解读的排队与落库
/// </summary>
public sealed class TarotServiceTests : IAsyncDisposable {
    private const string ModelText = "模型写的一段解读，语气像朋友聊天，不下定论，把决定权交还给对方，慢慢往前走就好。";
    private readonly SqliteHarness _harness = SqliteHarness.Create();
    private readonly MemoryCache _cache = new(new MemoryCacheOptions());
    private int _boyId;
    private int _girlId;

    public TarotServiceTests() {
        (_boyId, _girlId) = _harness.SeedCoupleAsync().GetAwaiter().GetResult();
    }

    [Fact]
    public async Task 洗好的牌摊开二十二张只有洗的人能取而且只能取一次() {
        var service = Service();
        var shuffle = await service.CreateShuffleAsync(_boyId);

        Assert.Equal(TarotShuffleStore.CardCount, shuffle.CardCount);
        Assert.Equal(24, shuffle.ShuffleId.Length);
        // 牌序留在服务器上，编号是不透明的
        var order = Order(shuffle.ShuffleId);
        Assert.Equal(22, order.Length);
        Assert.Equal(22, order.Distinct().Count());
        Assert.All(order, index => Assert.InRange(index, 0, 77));

        // 女主拿男主的编号来抽：不行，而且这副牌还在
        var stolen = await Assert.ThrowsAsync<TarotException>(() =>
            service.DrawAsync(_girlId, shuffle.ShuffleId, string.Empty, TarotSpread.Single, [0]));
        Assert.Equal(409, stolen.StatusCode);
        Assert.Equal(0, await _harness.Db.TarotReadings.CountAsync());

        var reading = await service.DrawAsync(_boyId, shuffle.ShuffleId, "  最近顺利吗  ", TarotSpread.Single, [5]);
        Assert.Equal("最近顺利吗", reading.Question);
        Assert.Equal(_boyId, reading.UserId);
        Assert.Equal("男主", reading.AuthorName);
        Assert.Equal(TarotSpread.Single, reading.Spread);
        Assert.Equal(TestDoubles.Clock().TodayKey, reading.Day);

        // 同一副牌再抽一次：不行
        var again = await Assert.ThrowsAsync<TarotException>(() =>
            service.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, TarotSpread.Single, [1]));
        Assert.Equal(409, again.StatusCode);
        Assert.Equal(1, await _harness.Db.TarotReadings.CountAsync());

        // 编号不存在或者长得不像编号：都当作失效
        Assert.Equal(409, (await Assert.ThrowsAsync<TarotException>(() =>
            service.DrawAsync(_boyId, "nope", string.Empty, TarotSpread.Single, [0]))).StatusCode);
        Assert.Equal(409, (await Assert.ThrowsAsync<TarotException>(() =>
            service.DrawAsync(_boyId, new string('a', 65), string.Empty, TarotSpread.Single, [0]))).StatusCode);
        Assert.Equal(409, (await Assert.ThrowsAsync<TarotException>(() =>
            service.DrawAsync(_boyId, null, string.Empty, TarotSpread.Single, [0]))).StatusCode);
    }

    [Fact]
    public async Task 点的是第几张翻开的就是那张顺序就是位置的顺序() {
        var service = Service();
        var shuffle = await service.CreateShuffleAsync(_girlId);
        var order = Order(shuffle.ShuffleId);

        var reading = await service.DrawAsync(_girlId, shuffle.ShuffleId, string.Empty, TarotSpread.Timeline, [3, 0, 21]);

        Assert.Equal("女主", reading.AuthorName);
        Assert.Equal([order[3], order[0], order[21]], reading.Cards.Select(card => card.Index));
        Assert.Equal(["过去", "现在", "未来"], reading.Interpretation.Cards.Select(card => card.PositionName));
        Assert.Equal(
            reading.Cards.Select(card => card.Index),
            reading.Interpretation.Cards.Select(card => card.Card.Index));
        Assert.NotEmpty(reading.Interpretation.Summary);
    }

    [Fact]
    public async Task 选的牌数不对重复或者超出范围都不算这副牌也不会被用掉() {
        var service = Service();
        var shuffle = await service.CreateShuffleAsync(_boyId);

        async Task<int> RejectedAsync(params int[] picks) {
            var exception = await Assert.ThrowsAsync<TarotException>(() =>
                service.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, TarotSpread.Timeline, picks));
            return exception.StatusCode;
        }

        Assert.Equal(422, await RejectedAsync(0, 1));
        Assert.Equal(422, await RejectedAsync(0, 1, 2, 3));
        Assert.Equal(422, await RejectedAsync(0, 1, 1));
        Assert.Equal(422, await RejectedAsync(0, 1, 22));
        Assert.Equal(422, await RejectedAsync(0, 1, -1));
        Assert.Equal(0, await _harness.Db.TarotReadings.CountAsync());

        // 校验没过的牌还在，选对了照样能抽
        var reading = await service.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, TarotSpread.Timeline, [0, 1, 2]);
        Assert.Equal(3, reading.Cards.Count);
    }

    [Fact]
    public async Task 问题太长或者个人模式下抽心与君都会被拒绝() {
        var service = Service();
        var shuffle = await service.CreateShuffleAsync(_boyId);

        var personal = Service(settings: new SettingsStub(new SiteSettings { PersonalMode = true, BoyName = "他" }));
        var tooLong = await Assert.ThrowsAsync<TarotException>(() =>
            personal.DrawAsync(_boyId, shuffle.ShuffleId, new string('问', TarotService.QuestionMax + 1), TarotSpread.Single, [0]));
        Assert.Equal(422, tooLong.StatusCode);
        var coupleOnly = await Assert.ThrowsAsync<TarotException>(() =>
            personal.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, TarotSpread.Us, [0, 1, 2]));
        Assert.Equal(422, coupleOnly.StatusCode);
        Assert.Equal(0, await _harness.Db.TarotReadings.CountAsync());

        // 刚好两百个字可以
        var exact = await service.DrawAsync(_boyId, shuffle.ShuffleId, new string('问', TarotService.QuestionMax), TarotSpread.Single, [0]);
        Assert.Equal(TarotService.QuestionMax, exact.Question.Length);
    }

    [Fact]
    public async Task 不存在的牌阵被拒绝() {
        var service = Service();
        var shuffle = await service.CreateShuffleAsync(_boyId);

        var exception = await Assert.ThrowsAsync<TarotException>(() =>
            service.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, (TarotSpread)42, [0]));

        Assert.Equal(422, exception.StatusCode);
        Assert.Equal("没有这种牌阵。", exception.Message);
    }

    [Fact]
    public async Task 不在当前情侣关系里的账号不能洗牌抽牌也看不到记录() {
        var service = Service();
        _harness.Db.Users.Add(new User { Id = 99, UserName = "someone", Role = UserRole.Boy, IsActive = true, PasswordHash = "test" });
        _harness.Db.Users.Add(new User {
            Id = 98,
            UserName = "ex",
            Role = UserRole.Girl,
            IsActive = true,
            PasswordHash = "test",
            CoupleRelationship = new CoupleRelationship { IsActive = false }
        });
        _ = await _harness.Db.SaveChangesAsync();

        async Task<int> DeniedAsync(Func<Task> action) =>
            (await Assert.ThrowsAsync<TarotException>(action)).StatusCode;

        Assert.Equal(403, await DeniedAsync(() => service.CreateShuffleAsync(99)));
        Assert.Equal(403, await DeniedAsync(() => service.GetPageAsync(99, 1)));
        Assert.Equal(403, await DeniedAsync(() => service.DrawAsync(99, null, string.Empty, TarotSpread.Single, [0])));
        Assert.Equal(403, await DeniedAsync(() => service.GetReadingAsync(1, 99)));
        Assert.Equal(403, await DeniedAsync(() => service.RequestInterpretationAsync(99, 1)));
        // 关系已经结束的也一样
        Assert.Equal(403, await DeniedAsync(() => service.GetPageAsync(98, 1)));
        Assert.Equal(0, await _harness.Db.TarotReadings.CountAsync());
    }

    [Fact]
    public async Task 每天最多抽二十次超了要等明天() {
        var service = Service();
        var today = TestDoubles.Clock().TodayKey;
        _harness.Db.TarotReadings.AddRange(Enumerable.Range(0, TarotService.MaxDrawsPerDay)
            .Select(_ => new TarotReading {
                UserId = _boyId,
                Role = UserRole.Boy,
                Day = today,
                Spread = TarotSpread.Single,
                CardsJson = "[{\"index\":0,\"reversed\":false}]",
                CreatedAt = DateTimeOffset.UtcNow
            }));
        _ = await _harness.Db.SaveChangesAsync();
        var shuffle = await service.CreateShuffleAsync(_boyId);

        var limited = await Assert.ThrowsAsync<TarotException>(() =>
            service.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, TarotSpread.Single, [0]));

        Assert.Equal(429, limited.StatusCode);
        Assert.Contains("20 次", limited.Message, StringComparison.Ordinal);
        Assert.Equal(TarotService.MaxDrawsPerDay, await _harness.Db.TarotReadings.CountAsync());
        // 女主不受影响
        var hers = await service.DrawAsync(_girlId, (await service.CreateShuffleAsync(_girlId)).ShuffleId, string.Empty, TarotSpread.Single, [0]);
        Assert.Equal(_girlId, hers.UserId);
    }

    [Fact]
    public async Task 没有模型时抽完就是_none_有模型时抽完就排队等后台写() {
        var plain = Service();
        var shuffle = await plain.CreateShuffleAsync(_boyId);
        var withoutModel = await plain.DrawAsync(_boyId, shuffle.ShuffleId, "问题", TarotSpread.Single, [0]);
        Assert.Equal(TarotAiStatus.None, withoutModel.AiStatus);
        Assert.Null(withoutModel.AiText);
        Assert.Equal(0, await plain.RefreshInterpretationsAsync(3));

        var interpreter = new TarotInterpreterStub(ModelText);
        var withModel = Service(interpreter);
        var shuffle2 = await withModel.CreateShuffleAsync(_girlId);
        var queued = await withModel.DrawAsync(_girlId, shuffle2.ShuffleId, "问题", TarotSpread.Single, [0]);
        Assert.Equal(TarotAiStatus.Pending, queued.AiStatus);
        Assert.Null(queued.AiText);
        // 还没写：解读不显示
        Assert.Equal(TarotAiStatus.Pending, (await withModel.GetReadingAsync(queued.Id, _boyId))!.AiStatus);

        Assert.Equal(1, await withModel.RefreshInterpretationsAsync(3));
        var written = (await withModel.GetReadingAsync(queued.Id, _boyId))!;
        Assert.Equal(TarotAiStatus.Ready, written.AiStatus);
        Assert.Equal(ModelText, written.AiText);
        Assert.NotNull(written.AiUpdatedAt);
        Assert.Equal(1, interpreter.Calls);
        Assert.Equal(queued.Id, Assert.Single(interpreter.Readings).Id);
        // 写完就没有待写的了
        Assert.Equal(0, await withModel.RefreshInterpretationsAsync(3));
    }

    [Fact]
    public async Task 模型写不出来时记成失败并且可以重新安排() {
        var service = Service(new FailingInterpreter());
        var shuffle = await service.CreateShuffleAsync(_boyId);
        var reading = await service.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, TarotSpread.Single, [0]);
        Assert.Equal(TarotAiStatus.Pending, reading.AiStatus);

        Assert.Equal(1, await service.RefreshInterpretationsAsync(3));
        var failed = (await service.GetReadingAsync(reading.Id, _girlId))!;
        Assert.Equal(TarotAiStatus.Failed, failed.AiStatus);
        Assert.Null(failed.AiText);

        // 情侣模式下另一半也能看到这次占卜，也能替它重新安排解读
        var requested = await service.RequestInterpretationAsync(_girlId, reading.Id);
        Assert.Equal(TarotAiStatus.Pending, requested.AiStatus);
        Assert.Equal(1, await service.RefreshInterpretationsAsync(3));
        Assert.Equal(TarotAiStatus.Failed, (await service.GetReadingAsync(reading.Id, _girlId))!.AiStatus);
    }

    [Fact]
    public async Task 每天最多写十段解读超了照常抽牌只是不排队() {
        var interpreter = new TarotInterpreterStub(ModelText);
        var service = Service(interpreter);
        var today = TestDoubles.Clock().TodayKey;
        var seeded = Enumerable.Range(0, TarotService.MaxAiPerDay)
            .Select(index => Reading(
                _boyId, UserRole.Boy, today, TarotSpread.Single, string.Empty, [0, 0],
                TarotAiStatus.Failed, null, minutesAgo: 30 - index))
            .ToList();
        _harness.Db.TarotReadings.AddRange(seeded);
        _ = await _harness.Db.SaveChangesAsync();
        var shuffle = await service.CreateShuffleAsync(_boyId);

        var reading = await service.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, TarotSpread.Single, [0]);

        Assert.Equal(TarotAiStatus.None, reading.AiStatus);
        // 想给旧的记录补写也不行
        var limited = await Assert.ThrowsAsync<TarotException>(() => service.RequestInterpretationAsync(_boyId, seeded[0].Id));
        Assert.Equal(429, limited.StatusCode);
        // 额度按抽牌的人算：另一半来点也一样
        Assert.Equal(429, (await Assert.ThrowsAsync<TarotException>(() => service.RequestInterpretationAsync(_girlId, seeded[0].Id))).StatusCode);
        Assert.Equal(0, interpreter.Calls);
    }

    [Fact]
    public async Task 没有模型时不能安排解读写好的和排队中的也不用再排() {
        var plain = Service();
        var shuffle = await plain.CreateShuffleAsync(_boyId);
        var reading = await plain.DrawAsync(_boyId, shuffle.ShuffleId, string.Empty, TarotSpread.Single, [0]);

        var exception = await Assert.ThrowsAsync<TarotException>(() => plain.RequestInterpretationAsync(_boyId, reading.Id));
        Assert.Equal(409, exception.StatusCode);
        Assert.Equal(404, (await Assert.ThrowsAsync<TarotException>(() => plain.RequestInterpretationAsync(_boyId, 9999))).StatusCode);

        var interpreter = new TarotInterpreterStub(ModelText);
        var service = Service(interpreter);
        var ready = await SeedAsync(TarotAiStatus.Ready, ModelText);
        var pending = await SeedAsync(TarotAiStatus.Pending, null);

        Assert.Equal(TarotAiStatus.Ready, (await service.RequestInterpretationAsync(_boyId, ready)).AiStatus);
        Assert.Equal(TarotAiStatus.Pending, (await service.RequestInterpretationAsync(_boyId, pending)).AiStatus);
        Assert.Equal(0, interpreter.Calls);
    }

    [Fact]
    public async Task 标成写好却没有正文的记录按没写过处理() {
        var service = Service(new TarotInterpreterStub(ModelText));
        var blank = await SeedAsync(TarotAiStatus.Ready, "   ");

        var view = (await service.GetReadingAsync(blank, _girlId))!;

        Assert.Equal(TarotAiStatus.None, view.AiStatus);
        Assert.Null(view.AiText);
    }

    [Fact]
    public async Task 个人模式下只看得到自己的记录情侣模式下两个人的都看得到() {
        var couple = Service();
        var shuffle = await couple.CreateShuffleAsync(_boyId);
        var his = await couple.DrawAsync(_boyId, shuffle.ShuffleId, "他的问题", TarotSpread.Single, [0]);
        var hers = await couple.DrawAsync(_girlId, (await couple.CreateShuffleAsync(_girlId)).ShuffleId, "她的问题", TarotSpread.Single, [0]);

        var couplePage = await couple.GetPageAsync(_boyId, 1);
        Assert.Equal(["她的问题", "他的问题"], couplePage.History.Items.Select(item => item.Question));
        Assert.NotNull(await couple.GetReadingAsync(hers.Id, _boyId));

        var personal = Service(settings: new SettingsStub(new SiteSettings { PersonalMode = true, BoyName = "他", GirlName = "她" }));
        var hisPage = await personal.GetPageAsync(_boyId, 1);
        Assert.Equal(["他的问题"], hisPage.History.Items.Select(item => item.Question));
        Assert.Equal(1, hisPage.Stats.Total);
        Assert.Equal("他", hisPage.History.Items[0].AuthorName);
        Assert.Null(await personal.GetReadingAsync(hers.Id, _boyId));
        Assert.NotNull(await personal.GetReadingAsync(hers.Id, _girlId));
        // 个人模式没有「心与君」阵
        Assert.Equal(["single", "timeline"], hisPage.Spreads.Select(spread => spread.Key.Key()));
    }

    [Fact]
    public async Task 塔罗页带牌阵牌库分页的历史和两个人的统计() {
        var service = Service(new TarotInterpreterStub(ModelText));
        var today = TestDoubles.Clock().TodayKey;
        // 昨天两次、今天一次；牌面写死，方便核对统计
        _harness.Db.TarotReadings.AddRange(
            Reading(_boyId, UserRole.Boy, today, TarotSpread.Timeline, "今天的问题", [0, 17, 19], TarotAiStatus.Ready, ModelText, minutesAgo: 5),
            Reading(_girlId, UserRole.Girl, "2000-01-01", TarotSpread.Single, string.Empty, [0, 0], TarotAiStatus.None, null, minutesAgo: 1440),
            Reading(_boyId, UserRole.Boy, "2000-01-01", TarotSpread.Us, "旧问题", [21, 10, 0], TarotAiStatus.None, null, minutesAgo: 2880));
        _ = await _harness.Db.SaveChangesAsync();

        var page = await service.GetPageAsync(_boyId, 1);

        Assert.Equal(["single", "timeline", "us"], page.Spreads.Select(spread => spread.Key.Key()));
        Assert.Equal(78, page.Cards.Count);
        Assert.Equal(3, page.History.TotalCount);
        Assert.Equal(1, page.History.Page);
        Assert.Equal(TarotService.HistoryPageSize, page.History.PageSize);
        Assert.False(page.History.HasNext);
        // 新的在前
        Assert.Equal(["今天的问题", string.Empty, "旧问题"], page.History.Items.Select(item => item.Question));
        Assert.Equal(TarotAiStatus.Ready, page.History.Items[0].AiStatus);
        Assert.Equal(ModelText, page.History.Items[0].AiText);
        Assert.True(page.AiEnabled);
        Assert.Equal("今日已抽「愚者」", page.TodayStatus);

        // 统计：共 3 次、今天 1 次；愚者出现 4 次（今天 1、她 2、旧记录 1），其余各 1 次按次数和下标排；
        // 大阿卡纳：今天 3 张、她 2 张、旧记录 3 张
        Assert.Equal(3, page.Stats.Total);
        Assert.Equal(1, page.Stats.Today);
        Assert.Equal(8, page.Stats.MajorCount);
        Assert.Equal([(0, 4), (10, 1), (17, 1)], page.Stats.TopCards.Select(top => (top.Card.Index, top.Count)));
    }

    [Fact]
    public async Task 历史一页八条按时间倒序分页() {
        var service = Service();
        _harness.Db.TarotReadings.AddRange(Enumerable.Range(1, 9).Select(index =>
            Reading(_boyId, UserRole.Boy, $"2000-01-0{index}", TarotSpread.Single, $"第 {index} 次", [index % 78, 0], TarotAiStatus.None, null, minutesAgo: 1000 - index)));
        _ = await _harness.Db.SaveChangesAsync();

        var first = await service.GetPageAsync(_boyId, 1);
        var second = await service.GetPageAsync(_boyId, 2);
        var beyond = await service.GetPageAsync(_boyId, 9);
        var zero = await service.GetPageAsync(_boyId, 0);

        Assert.Equal(9, first.History.TotalCount);
        Assert.Equal(2, first.History.TotalPages);
        Assert.True(first.History.HasNext);
        Assert.False(first.History.HasPrevious);
        Assert.Equal(["第 9 次", "第 8 次", "第 7 次", "第 6 次", "第 5 次", "第 4 次", "第 3 次", "第 2 次"], first.History.Items.Select(item => item.Question));
        Assert.Equal(["第 1 次"], second.History.Items.Select(item => item.Question));
        Assert.True(second.History.HasPrevious);
        Assert.Empty(beyond.History.Items);
        Assert.Equal(1, zero.History.Page);
    }

    [Fact]
    public async Task 首页入口的一句话跟着今天有没有抽牌变() {
        var service = Service();

        Assert.Equal("登录后抽一张", await service.GetHomeStatusAsync(null));
        Assert.Equal("今天还没抽牌", await service.GetHomeStatusAsync(_boyId));

        var today = TestDoubles.Clock().TodayKey;
        _harness.Db.TarotReadings.AddRange(
            Reading(_girlId, UserRole.Girl, today, TarotSpread.Single, string.Empty, [5, 0], TarotAiStatus.None, null, minutesAgo: 10),
            Reading(_boyId, UserRole.Boy, today, TarotSpread.Single, string.Empty, [0, 0], TarotAiStatus.None, null, minutesAgo: 3));
        _ = await _harness.Db.SaveChangesAsync();

        // 取今天最新的那一次；访客在任何时候都只是「登录后抽一张」
        Assert.Equal("今日已抽「愚者」", await service.GetHomeStatusAsync(_boyId));
        Assert.Equal("登录后抽一张", await service.GetHomeStatusAsync(null));
    }

    public async ValueTask DisposeAsync() {
        await _harness.DisposeAsync();
        _cache.Dispose();
    }

    private TarotService Service(ITarotInterpreter? interpreter = null, ISettingsService? settings = null) =>
        TestDoubles.Tarot(_harness.Db, interpreter, settings, new TarotShuffleStore(_cache));

    private int[] Order(string shuffleId) {
        Assert.True(_cache.TryGetValue(TarotShuffleStore.Prefix + shuffleId, out TarotShuffleStore.Entry? entry));
        return entry!.Order;
    }

    private async Task<long> SeedAsync(TarotAiStatus status, string? aiText) {
        var reading = Reading(_boyId, UserRole.Boy, "2000-01-01", TarotSpread.Single, "旧问题", [0, 0], status, aiText, minutesAgo: 60);
        _harness.Db.TarotReadings.Add(reading);
        _ = await _harness.Db.SaveChangesAsync();
        return reading.Id;
    }

    private static TarotReading Reading(
        int userId,
        UserRole role,
        string day,
        TarotSpread spread,
        string question,
        int[] cards,
        TarotAiStatus aiStatus,
        string? aiText,
        int minutesAgo) =>
        new() {
            UserId = userId,
            Role = role,
            Day = day,
            Spread = spread,
            Question = question,
            CardsJson = System.Text.Json.JsonSerializer.Serialize(cards.Select(index => new TarotDrawnCard(index, false))),
            AiStatus = aiStatus,
            AiText = aiText,
            CreatedAt = DateTimeOffset.UtcNow.AddMinutes(-minutesAgo)
        };

    /// <summary>报「可用」却总是写不出的通道。</summary>
    private sealed class FailingInterpreter : ITarotInterpreter {
        public int Calls { get; private set; }

        public bool IsUsable => true;

        public TarotEndpointInfo Describe() => new("tarot", "tarot-model", true, true);

        public Task<TarotAiText> WriteAsync(TarotReadingView reading, CancellationToken cancellationToken = default) {
            Calls++;
            return Task.FromResult(new TarotAiText(string.Empty, false));
        }
    }
}
