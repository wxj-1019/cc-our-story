// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Moments;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 首页「那年今日」的取数规则：往年同一天、站点时区、闰日、上锁和条数上限
/// </summary>
public class OnThisDayTests {
    private static readonly DateOnly Today = new(2026, 12, 24);

    /// <summary>往年同一天的记录按年份从新到旧列出，带上站点时区下的日期和「N 年前」。</summary>
    [Fact]
    public async Task 往年同一天的记录会被列出() {
        await using var db = TestDoubles.Database(nameof(往年同一天的记录会被列出));
        db.Moments.AddRange(
            Item(1, "前年的今天", new DateTimeOffset(2024, 12, 24, 10, 0, 0, TimeSpan.Zero), coverUrl: "/uploads/old.jpg"),
            Item(2, "去年的今天", new DateTimeOffset(2025, 12, 24, 8, 0, 0, TimeSpan.Zero)),
            Item(3, "前年的前一天", new DateTimeOffset(2024, 12, 23, 10, 0, 0, TimeSpan.Zero)),
            Item(4, "前年的后一天", new DateTimeOffset(2024, 12, 25, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["去年的今天", "前年的今天"], items.Select(item => item.Title));
        Assert.Equal([1, 2], items.Select(item => item.YearsAgo));
        Assert.Equal(new DateTime(2025, 12, 24, 8, 0, 0), items[0].MomentDate);
        Assert.Equal("/moments/slug-2", items[0].Url);
        Assert.Equal("/uploads/old.jpg", items[1].CoverUrl);
        Assert.Equal(string.Empty, items[0].CoverUrl);
    }

    /// <summary>今年和以后的同一天不算「那年」。</summary>
    [Fact]
    public async Task 今年的记录不算() {
        await using var db = TestDoubles.Database(nameof(今年的记录不算));
        db.Moments.AddRange(
            Item(1, "今年的今天", new DateTimeOffset(2026, 12, 24, 0, 30, 0, TimeSpan.Zero)),
            Item(2, "明年的今天", new DateTimeOffset(2027, 12, 24, 10, 0, 0, TimeSpan.Zero)),
            Item(3, "去年的今天", new DateTimeOffset(2025, 12, 24, 23, 30, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["去年的今天"], items.Select(item => item.Title));
    }

    /// <summary>草稿对谁都不出现，连登录成员也一样。</summary>
    [Fact]
    public async Task 草稿不会出现() {
        await using var db = TestDoubles.Database(nameof(草稿不会出现));
        db.Moments.AddRange(
            Item(1, "去年的草稿", new DateTimeOffset(2025, 12, 24, 10, 0, 0, TimeSpan.Zero), MomentStatus.Draft),
            Item(2, "去年的今天", new DateTimeOffset(2025, 12, 24, 15, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();
        var owner = new MomentViewer(true, new HashSet<int>());

        var items = await Service(db).GetOnThisDayAsync(owner, Today);

        Assert.Equal(["去年的今天"], items.Select(item => item.Title));
    }

    /// <summary>按站点时区换算后再比月日：UTC 还是昨天、本地已经是今天的要算；UTC 是今天、本地已经跨到明天的不要算。</summary>
    [Fact]
    public async Task 按站点时区判断是不是同一天() {
        await using var db = TestDoubles.Database(nameof(按站点时区判断是不是同一天));
        db.Moments.AddRange(
            Item(1, "今天的最后一刻", new DateTimeOffset(2022, 12, 24, 15, 30, 0, TimeSpan.Zero)),
            Item(2, "换算后差了一天", new DateTimeOffset(2023, 12, 24, 16, 30, 0, TimeSpan.Zero)),
            Item(3, "换算后正好是今天", new DateTimeOffset(2024, 12, 23, 16, 30, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db, "Asia/Shanghai").GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["换算后正好是今天", "今天的最后一刻"], items.Select(item => item.Title));
        Assert.Equal(new DateTime(2024, 12, 24, 0, 30, 0), items[0].MomentDate);
    }

    /// <summary>超过 6 条时留年份最新的 6 条，同一年里晚的排在前面。</summary>
    [Fact]
    public async Task 超过六条时只取年份最新的六条() {
        await using var db = TestDoubles.Database(nameof(超过六条时只取年份最新的六条));
        db.Moments.AddRange([.. Enumerable.Range(0, 9).Select(index => Item(
            index + 1,
            $"{2025 - index} 年的记录",
            new DateTimeOffset(2025 - index, 12, 24, 10, 0, 0, TimeSpan.Zero))),
            Item(10, "去年的第二条", new DateTimeOffset(2025, 12, 24, 18, 0, 0, TimeSpan.Zero))]);
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(6, items.Count);
        Assert.Equal(
            ["去年的第二条", "2025 年的记录", "2024 年的记录", "2023 年的记录", "2022 年的记录", "2021 年的记录"],
            items.Select(item => item.Title));
    }

    /// <summary>库里的草稿不算「最早的一条」，只有草稿时什么都不返回。</summary>
    [Fact]
    public async Task 没有已发布的记录时返回空列表() {
        await using var db = TestDoubles.Database(nameof(没有已发布的记录时返回空列表));
        _ = db.Moments.Add(Item(1, "去年的草稿", new DateTimeOffset(2025, 12, 24, 10, 0, 0, TimeSpan.Zero), MomentStatus.Draft));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Empty(items);
    }

    /// <summary>上锁的记录对访客整条不露，标题和封面都不给。</summary>
    [Fact]
    public async Task 访客看不到上锁的记录() {
        await using var db = TestDoubles.Database(nameof(访客看不到上锁的记录));
        db.Moments.AddRange(
            Item(1, "上锁的记录", new DateTimeOffset(2025, 12, 24, 10, 0, 0, TimeSpan.Zero), password: "1234", coverUrl: "/uploads/secret.jpg"),
            Item(2, "公开的记录", new DateTimeOffset(2024, 12, 24, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["公开的记录"], items.Select(item => item.Title));
    }

    /// <summary>登录成员能看全部；访客这次会话里刚解开的那条也能看，解开的是别的记录则不算。</summary>
    [Fact]
    public async Task 登录成员和刚解锁过的访客能看到上锁的记录() {
        await using var db = TestDoubles.Database(nameof(登录成员和刚解锁过的访客能看到上锁的记录));
        db.Moments.AddRange(
            Item(1, "上锁的记录", new DateTimeOffset(2025, 12, 24, 10, 0, 0, TimeSpan.Zero), password: "1234", coverUrl: "/uploads/secret.jpg"),
            Item(2, "公开的记录", new DateTimeOffset(2024, 12, 24, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        var owner = await service.GetOnThisDayAsync(new MomentViewer(true, new HashSet<int>()), Today);
        var unlocked = await service.GetOnThisDayAsync(new MomentViewer(false, new HashSet<int> { 1 }), Today);
        var otherUnlocked = await service.GetOnThisDayAsync(new MomentViewer(false, new HashSet<int> { 99 }), Today);

        Assert.Equal(["上锁的记录", "公开的记录"], owner.Select(item => item.Title));
        Assert.Equal(["上锁的记录", "公开的记录"], unlocked.Select(item => item.Title));
        Assert.Equal("/uploads/secret.jpg", unlocked[0].CoverUrl);
        Assert.Equal(["公开的记录"], otherUnlocked.Select(item => item.Title));
    }

    private static Moment Item(
        int id,
        string title,
        DateTimeOffset momentDate,
        MomentStatus status = MomentStatus.Published,
        string? password = null,
        string? coverUrl = null) => new() {
        Id = id,
        Title = title,
        Slug = "slug-" + id,
        Status = status,
        Password = password,
        CoverUrl = coverUrl,
        MomentDate = momentDate,
        CreatedAt = momentDate
    };

    private static MomentService Service(OurStoryDbContext db, string timeZone = "UTC") =>
        new(db, new SettingsStub(), new MarkdownRenderer(), TestDoubles.NoPoints(), TestDoubles.Notifications(), TestDoubles.Atmosphere(), Clock(timeZone));

    private static SiteClock Clock(string timeZone) =>
        new(new ActiveConfiguration(new ConfigurationStore("."), new OurStoryConfiguration {
            Site = new SiteOptions { TimeZone = timeZone }
        }));
}
