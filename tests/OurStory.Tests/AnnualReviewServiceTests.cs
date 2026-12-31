// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Services.Settings;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 年度回顾每一项数字的口径
/// </summary>
public class AnnualReviewServiceTests {
    private static readonly MomentViewer Visitor = MomentViewer.Anonymous;
    private static readonly MomentViewer Owner = new(true, new HashSet<int>());

    /// <summary>访客只算已发布的，登录成员连草稿一起算。</summary>
    [Fact]
    public async Task 点点滴滴数量只算这一年当前访问者能看到的记录() {
        await using var db = TestDoubles.Database(nameof(点点滴滴数量只算这一年当前访问者能看到的记录));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 3, 1));
        Add(db, clock, new DateTime(2026, 11, 20));
        Add(db, clock, new DateTime(2025, 12, 31));
        Add(db, clock, new DateTime(2026, 6, 1), status: MomentStatus.Draft);
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        var visitorView = await service.GetAsync(2026, Visitor);
        var ownerView = await service.GetAsync(2026, Owner);

        Assert.Equal(2026, visitorView.Year);
        Assert.Equal(2, visitorView.MomentCount);
        Assert.Equal(3, ownerView.MomentCount);
    }

    /// <summary>照片数的是正文里嵌入的 img，别的年份的不算。</summary>
    [Fact]
    public async Task 照片数量按这一年记录的正文里嵌入的图片算() {
        await using var db = TestDoubles.Database(nameof(照片数量按这一年记录的正文里嵌入的图片算));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 5, 1, 8, 0, 0), html: """<p>海边</p><img src="/uploads/a.png" alt="海"><p><img src="/uploads/b.png" alt="沙滩"></p>""");
        Add(db, clock, new DateTime(2026, 5, 2, 8, 0, 0), html: "<p>没有图</p>");
        Add(db, clock, new DateTime(2025, 5, 1, 8, 0, 0), html: """<p><img src="/uploads/old.png" alt="去年"></p>""");
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(2, review.ImageCount);
    }

    /// <summary>字数是去掉标签和图片之后的字符数，这一年所有记录加起来。</summary>
    [Fact]
    public async Task 正文字数把这一年记录去掉标签后的字符加起来() {
        await using var db = TestDoubles.Database(nameof(正文字数把这一年记录去掉标签后的字符加起来));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 5, 1), html: "<p>今天 去看海</p>");
        Add(db, clock, new DateTime(2026, 5, 2), html: """<p>Hello world</p><img src="/uploads/a.png" alt="海">""");
        Add(db, clock, new DateTime(2025, 5, 1), html: "<p>去年的字不算</p>");
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(5 + 10, review.WordCount);
    }

    /// <summary>留言跟着所属记录走：只数这一年可见记录下面、通过了审核的那几条。</summary>
    [Fact]
    public async Task 留言数只算这一年可见记录下面已通过审核的留言() {
        await using var db = TestDoubles.Database(nameof(留言数只算这一年可见记录下面已通过审核的留言));
        var clock = TestDoubles.Clock();
        var opened = Add(db, clock, new DateTime(2026, 5, 1));
        var locked = Add(db, clock, new DateTime(2026, 5, 2), password: "1234");
        var lastYear = Add(db, clock, new DateTime(2025, 5, 1));
        _ = await db.SaveChangesAsync();

        db.Comments.AddRange(
            Message(opened.Id),
            Message(opened.Id),
            Message(opened.Id, approved: false),
            Message(locked.Id),
            Message(lastYear.Id));
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        Assert.Equal(2, (await service.GetAsync(2026, Visitor)).CommentCount);
        Assert.Equal(3, (await service.GetAsync(2026, Owner)).CommentCount);
    }

    /// <summary>心动按点击时间落在站点时区的哪一年来算。</summary>
    [Fact]
    public async Task 心动次数按站点时区的年份区间算() {
        await using var db = TestDoubles.Database(nameof(心动次数按站点时区的年份区间算));
        var clock = Clock("Asia/Shanghai");
        db.Heartbeats.AddRange(
            Beat(clock, new DateTime(2026, 1, 1, 0, 30, 0)),
            Beat(clock, new DateTime(2025, 12, 31, 23, 30, 0)),
            Beat(clock, new DateTime(2026, 12, 31, 23, 30, 0)));
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        Assert.Equal(2, (await service.GetAsync(2026, Visitor)).HeartbeatCount);
        Assert.Equal(1, (await service.GetAsync(2025, Visitor)).HeartbeatCount);
    }

    /// <summary>占卜次数按站点时区的年份区间算，而且只给登录的成员看。</summary>
    [Fact]
    public async Task 抽牌次数按站点时区的年份区间算并且访客看不到() {
        await using var db = TestDoubles.Database(nameof(抽牌次数按站点时区的年份区间算并且访客看不到));
        var clock = Clock("Asia/Shanghai");
        db.TarotReadings.AddRange(
            Reading(clock, new DateTime(2026, 1, 1, 0, 30, 0)),
            Reading(clock, new DateTime(2025, 12, 31, 23, 30, 0)),
            Reading(clock, new DateTime(2026, 12, 31, 23, 30, 0)));
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        Assert.Equal(2, (await service.GetAsync(2026, Owner)).TarotCount);
        Assert.Equal(1, (await service.GetAsync(2025, Owner)).TarotCount);
        // 访客是 0：占卜记录是两个人的私事
        Assert.Equal(0, (await service.GetAsync(2026, Visitor)).TarotCount);
        Assert.Equal(0, (await service.GetAsync(2025, Visitor)).TarotCount);
    }

    /// <summary>在一起当天算第 1 天，所以 2024-05-20 到 2024-12-31 是 226 天。</summary>
    [Fact]
    public async Task 在一起的天数算到当年十二月三十一日() {
        await using var db = TestDoubles.Database(nameof(在一起的天数算到当年十二月三十一日));
        var service = Service(db, TestDoubles.Clock(), new SettingsStub(new SiteSettings {
            LoveStartedAt = new DateTime(2024, 5, 20, 20, 0, 0)
        }));

        Assert.Equal(226, (await service.GetAsync(2024, Visitor)).LoveDays);
        Assert.Equal(591, (await service.GetAsync(2025, Visitor)).LoveDays);
        Assert.Equal(0, (await service.GetAsync(2023, Visitor)).LoveDays);
    }

    /// <summary>月份按站点时间归：站点时间 3 月 1 日 00:30 在 UTC 还是 2 月 28 日下午。</summary>
    [Fact]
    public async Task 十二个月的分布按站点时区归到各自的月份() {
        await using var db = TestDoubles.Database(nameof(十二个月的分布按站点时区归到各自的月份));
        var clock = Clock("Asia/Shanghai");
        Add(db, clock, new DateTime(2026, 3, 1, 0, 30, 0));
        Add(db, clock, new DateTime(2026, 7, 15, 12, 0, 0));
        Add(db, clock, new DateTime(2026, 7, 20, 12, 0, 0));
        Add(db, clock, new DateTime(2025, 12, 31, 23, 30, 0));
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(12, review.Months.Count);
        Assert.Equal(Enumerable.Range(1, 12), review.Months.Select(item => item.Month));
        Assert.Equal(1, review.Months[2].Count);
        Assert.Equal(2, review.Months[6].Count);
        Assert.Equal(0, review.Months[1].Count);
    }

    /// <summary>心情按条数排，没填的和列表页一样算「日常」。</summary>
    [Fact]
    public async Task 出现最多的三种心情按次数排序没填的算日常() {
        await using var db = TestDoubles.Database(nameof(出现最多的三种心情按次数排序没填的算日常));
        var clock = TestDoubles.Clock();
        foreach (var mood in new[] { "开心", "开心", "开心", "开心", "想念", "想念", "想念", null, null, "平静" }) {
            Add(db, clock, new DateTime(2026, 5, 1), mood: mood);
        }

        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(
            new[] { new MoodCount("开心", 4), new MoodCount("想念", 3), new MoodCount("日常", 2) },
            review.TopMoods);
    }

    [Fact]
    public async Task 心情不足三种时有几种列几种() {
        await using var db = TestDoubles.Database(nameof(心情不足三种时有几种列几种));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 5, 1), mood: "开心");
        Add(db, clock, new DateTime(2026, 5, 2), mood: "开心");
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(new[] { new MoodCount("开心", 2) }, review.TopMoods);
    }

    /// <summary>最常被看的一条取浏览次数最高的。</summary>
    [Fact]
    public async Task 最常被看的一条取浏览次数最高的() {
        await using var db = TestDoubles.Database(nameof(最常被看的一条取浏览次数最高的));
        var clock = TestDoubles.Clock();
        _ = Add(db, clock, new DateTime(2026, 5, 1), viewCount: 5);
        var popular = Add(db, clock, new DateTime(2026, 2, 1), viewCount: 9);
        _ = Add(db, clock, new DateTime(2026, 8, 1));
        _ = await db.SaveChangesAsync();

        var most = (await Service(db, clock).GetAsync(2026, Visitor)).MostViewed;

        Assert.NotNull(most);
        Assert.Equal(popular.Title, most.Title);
        Assert.Equal(9, most.ViewCount);
        Assert.Equal("/moments/" + popular.Slug, most.Url);
    }

    /// <summary>浏览次数一样多时，取记录日期更新的那条。</summary>
    [Fact]
    public async Task 浏览次数并列时取日期最新的那条() {
        await using var db = TestDoubles.Database(nameof(浏览次数并列时取日期最新的那条));
        var clock = TestDoubles.Clock();
        _ = Add(db, clock, new DateTime(2026, 2, 1), viewCount: 7);
        var newer = Add(db, clock, new DateTime(2026, 9, 1), viewCount: 7);
        _ = await db.SaveChangesAsync();

        var most = (await Service(db, clock).GetAsync(2026, Visitor)).MostViewed;

        Assert.NotNull(most);
        Assert.Equal(newer.Title, most.Title);
    }

    /// <summary>历史记录的浏览次数都是 0，这时不列任何一条。</summary>
    [Fact]
    public async Task 还没有记录被打开过时不列最常被看的一条() {
        await using var db = TestDoubles.Database(nameof(还没有记录被打开过时不列最常被看的一条));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 2, 1));
        _ = await db.SaveChangesAsync();

        Assert.Null((await Service(db, clock).GetAsync(2026, Visitor)).MostViewed);
    }

    /// <summary>站点时间 2026-01-01 00:30 属于 2026，前一天 23:30 属于 2025。</summary>
    [Fact]
    public async Task 跨年的记录按站点时区归到各自的年份() {
        await using var db = TestDoubles.Database(nameof(跨年的记录按站点时区归到各自的年份));
        var clock = Clock("Asia/Shanghai");
        Add(db, clock, new DateTime(2026, 1, 1, 0, 30, 0), html: "<p>新年快乐</p>");
        Add(db, clock, new DateTime(2025, 12, 31, 23, 30, 0), html: "<p>岁末</p>");
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        var review2026 = await service.GetAsync(2026, Visitor);
        var review2025 = await service.GetAsync(2025, Visitor);

        Assert.Equal(1, review2026.MomentCount);
        Assert.Equal(4, review2026.WordCount);
        Assert.Equal(1, review2025.MomentCount);
        Assert.Equal(2, review2025.WordCount);
    }

    /// <summary>闰年的 2 月 29 日归在 2 月；站点时间 3 月 1 日 00:30 在 UTC 还是 2 月 29 日，按站点时间算归 3 月。</summary>
    [Fact]
    public async Task 闰年二月二十九日的记录归在二月() {
        await using var db = TestDoubles.Database(nameof(闰年二月二十九日的记录归在二月));
        var clock = Clock("Asia/Shanghai");
        Add(db, clock, new DateTime(2024, 2, 29, 12, 0, 0));
        Add(db, clock, new DateTime(2024, 3, 1, 0, 30, 0));
        Add(db, clock, new DateTime(2025, 1, 1, 0, 30, 0));
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2024, Visitor);

        Assert.Equal(2, review.MomentCount);
        Assert.Equal(1, review.Months[1].Count);
        Assert.Equal(1, review.Months[2].Count);
    }

    /// <summary>访客的每一项数字都不含上锁的记录；输过密码的会话和登录成员照常算进去。</summary>
    [Fact]
    public async Task 访客的年度回顾不计上锁的记录() {
        await using var db = TestDoubles.Database(nameof(访客的年度回顾不计上锁的记录));
        var clock = TestDoubles.Clock();
        var opened = Add(db, clock, new DateTime(2026, 4, 1), html: "<p>出门</p>", mood: "开心", viewCount: 3);
        var locked = Add(db, clock, new DateTime(2026, 4, 2),
            html: """<p>悄悄话</p><img src="/uploads/secret.png" alt="悄悄话">""",
            mood: "想念",
            password: "1234",
            viewCount: 99);
        _ = await db.SaveChangesAsync();

        db.Comments.AddRange(Message(opened.Id), Message(locked.Id));
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        var visitorView = await service.GetAsync(2026, Visitor);
        var unlockedView = await service.GetAsync(2026, new MomentViewer(false, new HashSet<int> { locked.Id }));
        var ownerView = await service.GetAsync(2026, Owner);

        Assert.Equal(1, visitorView.MomentCount);
        Assert.Equal(0, visitorView.ImageCount);
        Assert.Equal(2, visitorView.WordCount);
        Assert.Equal(1, visitorView.CommentCount);
        Assert.Equal(new[] { new MoodCount("开心", 1) }, visitorView.TopMoods);
        var most = visitorView.MostViewed;
        Assert.NotNull(most);
        Assert.Equal(opened.Title, most.Title);
        Assert.Equal(3, most.ViewCount);

        Assert.Equal(2, unlockedView.MomentCount);
        Assert.Equal(1, unlockedView.ImageCount);
        Assert.Equal(2, ownerView.MomentCount);
    }

    /// <summary>查一个什么都没有的年份，各项是 0，不抛异常。</summary>
    [Fact]
    public async Task 没有记录的年份各项都是零且不报错() {
        await using var db = TestDoubles.Database(nameof(没有记录的年份各项都是零且不报错));

        var review = await Service(db, TestDoubles.Clock()).GetAsync(1999, Visitor);

        Assert.Equal(1999, review.Year);
        Assert.Equal(0, review.MomentCount);
        Assert.Equal(0, review.ImageCount);
        Assert.Equal(0, review.WordCount);
        Assert.Equal(0, review.CommentCount);
        Assert.Equal(0, review.HeartbeatCount);
        Assert.All(review.Months, item => Assert.Equal(0, item.Count));
        Assert.Empty(review.TopMoods);
        Assert.Null(review.MostViewed);
    }

    /// <summary>年份列表给页面切换用，从新到旧；访客看不到只有草稿的年份。</summary>
    [Fact]
    public async Task 有记录的年份从新到旧排列() {
        await using var db = TestDoubles.Database(nameof(有记录的年份从新到旧排列));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 3, 1));
        Add(db, clock, new DateTime(2026, 7, 1));
        Add(db, clock, new DateTime(2024, 1, 1));
        Add(db, clock, new DateTime(2023, 1, 1), status: MomentStatus.Draft);
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        Assert.Equal(new[] { 2026, 2024 }, await service.GetYearsAsync(Visitor));
        Assert.Equal(new[] { 2026, 2024, 2023 }, await service.GetYearsAsync(Owner));
    }

    [Fact]
    public async Task 一条记录都没有时没有年份() {
        await using var db = TestDoubles.Database(nameof(一条记录都没有时没有年份));

        Assert.Empty(await Service(db, TestDoubles.Clock()).GetYearsAsync(Visitor));
    }

    /// <summary>浏览次数在数据库里原地加一。ExecuteUpdate 内存库跑不了，所以用 SQLite。</summary>
    [Fact]
    public async Task 记一次浏览后浏览次数加一() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        var moment = new Moment { Title = "被翻开", Slug = "opened", AuthorId = boyId, ViewCount = 3 };
        _ = harness.Db.Moments.Add(moment);
        _ = await harness.Db.SaveChangesAsync();
        var service = Service(harness.Db, TestDoubles.Clock());

        await service.RecordViewAsync(moment.Id);
        await service.RecordViewAsync(moment.Id);

        var stored = await harness.Db.Moments.AsNoTracking().SingleAsync(item => item.Id == moment.Id);
        Assert.Equal(5, stored.ViewCount);
    }

    #region 造数据

    private static Moment Add(
        OurStoryDbContext db,
        SiteClock clock,
        DateTime localDate,
        string html = "<p>正文</p>",
        string? mood = null,
        string? password = null,
        int viewCount = 0,
        MomentStatus status = MomentStatus.Published) {
        var moment = new Moment {
            Title = "记录 " + localDate.ToString("yyyy-MM-dd HH:mm"),
            Slug = Guid.NewGuid().ToString("N"),
            ContentHtml = html,
            Mood = mood,
            Password = password,
            ViewCount = viewCount,
            Status = status,
            MomentDate = clock.ToUtc(localDate)
        };

        _ = db.Moments.Add(moment);
        return moment;
    }

    private static Comment Message(int momentId, bool approved = true) => new() {
        MomentId = momentId,
        AuthorName = "路人",
        Content = "写得真好",
        IsApproved = approved
    };

    private static Heartbeat Beat(SiteClock clock, DateTime localTime) {
        var instant = clock.ToUtc(localTime);
        return new Heartbeat {
            CreatedAt = instant,
            ClickDay = clock.DayKey(instant),
            VisitorHash = "test"
        };
    }

    private static TarotReading Reading(SiteClock clock, DateTime localTime) => new() {
        CreatedAt = clock.ToUtc(localTime),
        Day = clock.DayKey(clock.ToUtc(localTime)),
        CardsJson = "[{\"index\":0,\"reversed\":false}]"
    };

    /// <summary>把站点时区写死，断言不受运行机器影响。写法同 TestDoubles.Configuration。</summary>
    private static SiteClock Clock(string timeZone) =>
        new(new ActiveConfiguration(new ConfigurationStore("."), new OurStoryConfiguration {
            Site = new SiteOptions { TimeZone = timeZone }
        }));

    private static AnnualReviewService Service(OurStoryDbContext db, SiteClock clock, ISettingsService? settings = null) =>
        new(db, settings ?? new SettingsStub(), clock);

    #endregion
}
