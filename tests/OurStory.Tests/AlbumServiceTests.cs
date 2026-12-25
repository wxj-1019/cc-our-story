// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Data;
using OurStory.Services.Albums;
using OurStory.Services.Moments;
using Xunit;

namespace OurStory.Tests;

/// <summary>独立照片墙的图片提取、去重、可见性和分页</summary>
public class AlbumServiceTests {
    private static readonly MomentViewer Owner = new(true, new HashSet<int>());

    [Fact]
    public async Task 正文里的图片和封面都会收集且同一张不重复() {
        await using var db = TestDoubles.Database(nameof(正文里的图片和封面都会收集且同一张不重复));
        _ = db.Moments.Add(Entry("beach", "海边", "<p><img src=\"/uploads/a.png\"><img src=\"/uploads/b.png\"></p>", "/uploads/a.png"));
        _ = await db.SaveChangesAsync();

        var result = await Service(db).GetPageAsync(1, IAlbumService.PageSize, Owner, AlbumFilter.None);

        Assert.Equal(2, result.Items.TotalCount);
        Assert.Equal(["/uploads/a.png", "/uploads/b.png"], result.Items.Items.Select(photo => photo.ImageUrl));
    }

    [Fact]
    public async Task 访客看不到上锁照片草稿和私密纪念日() {
        await using var db = TestDoubles.Database(nameof(访客看不到上锁照片草稿和私密纪念日));
        _ = db.Moments.Add(Entry("public", "公开", "<img src=\"/uploads/public.png\">", null));
        _ = db.Moments.Add(Entry("locked", "上锁", "<img src=\"/uploads/locked.png\">", null, password: "1234"));
        _ = db.Moments.Add(Entry("draft", "草稿", "<img src=\"/uploads/draft.png\">", null, status: MomentStatus.Draft));
        _ = db.Anniversaries.Add(Anniversary("public-day", "<img src=\"/uploads/day.png\">", false));
        _ = db.Anniversaries.Add(Anniversary("private-day", "<img src=\"/uploads/private.png\">", true));
        _ = await db.SaveChangesAsync();

        var result = await Service(db).GetPageAsync(1, IAlbumService.PageSize, MomentViewer.Anonymous, AlbumFilter.None);

        Assert.Equal(2, result.Items.TotalCount);
        Assert.Equal(["/uploads/public.png", "/uploads/day.png"], result.Items.Items.Select(photo => photo.ImageUrl));
        Assert.DoesNotContain(result.Items.Items, photo => photo.ImageUrl.Contains("locked") || photo.ImageUrl.Contains("draft") || photo.ImageUrl.Contains("private"));
    }

    [Fact]
    public async Task 登录成员能看到上锁和草稿照片() {
        await using var db = TestDoubles.Database(nameof(登录成员能看到上锁和草稿照片));
        _ = db.Moments.Add(Entry("locked", "上锁", "<img src=\"/uploads/locked.png\">", null, password: "1234"));
        _ = db.Moments.Add(Entry("draft", "草稿", "<img src=\"/uploads/draft.png\">", null, status: MomentStatus.Draft));
        _ = await db.SaveChangesAsync();

        var result = await Service(db).GetPageAsync(1, IAlbumService.PageSize, Owner, AlbumFilter.None);

        Assert.Equal(2, result.Items.TotalCount);
    }

    [Fact]
    public async Task 访客输对密码解锁了上锁的那一篇以后它的照片也上墙草稿还是看不到() {
        await using var db = TestDoubles.Database(nameof(访客输对密码解锁了上锁的那一篇以后它的照片也上墙草稿还是看不到));
        var locked = Entry("locked", "上锁", "<img src=\"/uploads/locked.png\">", null, password: "1234");
        _ = db.Moments.Add(locked);
        _ = db.Moments.Add(Entry("draft", "草稿", "<img src=\"/uploads/draft.png\">", null, status: MomentStatus.Draft));
        _ = await db.SaveChangesAsync();

        var unlocked = new MomentViewer(false, new HashSet<int> { locked.Id });
        var result = await Service(db).GetPageAsync(1, IAlbumService.PageSize, unlocked, AlbumFilter.None);

        Assert.Equal("/uploads/locked.png", Assert.Single(result.Items.Items).ImageUrl);
        Assert.Equal(1, result.Items.TotalCount);
    }

    [Fact]
    public async Task 没有图片的记录不会进入照片墙() {
        await using var db = TestDoubles.Database(nameof(没有图片的记录不会进入照片墙));
        _ = db.Moments.Add(Entry("plain", "只有文字", "<p>没有图</p>", null));
        _ = await db.SaveChangesAsync();

        var result = await Service(db).GetPageAsync(1, IAlbumService.PageSize, Owner, AlbumFilter.None);

        Assert.Equal(0, result.Items.TotalCount);
        Assert.Empty(result.Items.Items);
    }

    [Fact]
    public async Task 照片按日期倒序并分页() {
        await using var db = TestDoubles.Database(nameof(照片按日期倒序并分页));
        foreach (var day in Enumerable.Range(1, 15)) {
            _ = db.Moments.Add(Entry(
                $"day-{day}",
                $"第 {day} 天",
                $"<img src=\"/uploads/{day}.png\">",
                null,
                date: new DateTimeOffset(2026, 8, day, 10, 0, 0, TimeSpan.Zero)));
        }
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        var first = await service.GetPageAsync(1, IAlbumService.PageSize, Owner, AlbumFilter.None);
        var second = await service.GetPageAsync(2, IAlbumService.PageSize, Owner, AlbumFilter.None);
        var beyond = await service.GetPageAsync(99, IAlbumService.PageSize, Owner, AlbumFilter.None);

        Assert.Equal(15, first.Items.TotalCount);
        Assert.Equal(2, first.Items.TotalPages);
        Assert.Equal(12, first.Items.Items.Count);
        Assert.Equal("/uploads/15.png", first.Items.Items[0].ImageUrl);
        Assert.Equal(3, second.Items.Items.Count);
        Assert.Equal(2, second.Items.Page);
        Assert.Equal(3, beyond.Items.Items.Count);
    }

    // ---------- 筛选 ----------

    [Fact]
    public async Task 按年份筛选() {
        await using var db = TestDoubles.Database(nameof(按年份筛选));
        _ = db.Moments.Add(Entry("this-year", "今年", "<img src=\"/uploads/a.png\">", null, date: new DateTimeOffset(2026, 8, 14, 10, 0, 0, TimeSpan.Zero)));
        _ = db.Moments.Add(Entry("last-year", "去年", "<img src=\"/uploads/b.png\"><img src=\"/uploads/c.png\">", null, date: new DateTimeOffset(2025, 1, 1, 10, 0, 0, TimeSpan.Zero)));
        var day = Anniversary("前年的日子", "<img src=\"/uploads/d.png\">", false);
        day.AnniversaryDate = new DateOnly(2024, 5, 1);
        _ = db.Anniversaries.Add(day);
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        var lastYear = await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Year: 2025));
        var all = await service.GetPageAsync(1, 12, Owner, AlbumFilter.None);
        var none = await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Year: 2000));

        Assert.Equal(["/uploads/b.png", "/uploads/c.png"], lastYear.Items.Items.Select(photo => photo.ImageUrl));
        Assert.Equal(2, lastYear.Items.TotalCount);
        Assert.Empty(none.Items.Items);
        Assert.Equal(1, none.Items.Page);
        // 年份下拉从新到旧，每个年份带着张数
        Assert.Equal(
            new[] { ("2026", 1), ("2025", 2), ("2024", 1) },
            all.Options.Years.Select(option => (option.Value, option.Count)).ToArray());
    }

    [Fact]
    public async Task 按心情和地点筛选() {
        await using var db = TestDoubles.Database(nameof(按心情和地点筛选));
        _ = db.Moments.Add(Entry("happy-home", "开心在家", "<img src=\"/uploads/a.png\"><img src=\"/uploads/b.png\">", null, mood: "开心", location: "家"));
        _ = db.Moments.Add(Entry("happy-sea", "开心看海", "<img src=\"/uploads/c.png\">", null, mood: "开心", location: "青岛"));
        _ = db.Moments.Add(Entry("calm-home", "平静在家", "<img src=\"/uploads/d.png\">", null, mood: "平静", location: "家"));
        // 没填心情和地点的记录也进照片墙，只是不出现在下拉里
        _ = db.Moments.Add(Entry("plain", "什么都没填", "<img src=\"/uploads/e.png\">", null));
        // 纪念日没有心情和地点
        _ = db.Anniversaries.Add(Anniversary("纪念日", "<img src=\"/uploads/f.png\">", false));
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        var happy = await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Mood: "开心"));
        var home = await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Location: "家"));
        var both = await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Mood: "开心", Location: "家"));

        // 几条记录是同一天的，按编号从大到小排，所以「开心看海」那一张排在最前
        Assert.Equal(["/uploads/c.png", "/uploads/a.png", "/uploads/b.png"], happy.Items.Items.Select(photo => photo.ImageUrl));
        Assert.Equal(["/uploads/d.png", "/uploads/a.png", "/uploads/b.png"], home.Items.Items.Select(photo => photo.ImageUrl));
        Assert.Equal(["/uploads/a.png", "/uploads/b.png"], both.Items.Items.Select(photo => photo.ImageUrl));
        Assert.Equal("开心", happy.Items.Items[0].Mood);
        Assert.Equal("家", home.Items.Items[0].Location);
        var all = await service.GetPageAsync(1, 12, Owner, AlbumFilter.None);
        Assert.Equal(6, all.Items.TotalCount);
        Assert.Empty(all.Items.Items.Single(photo => photo.ImageUrl == "/uploads/f.png").Mood);
    }

    [Fact]
    public async Task 筛选条件按原样比较() {
        await using var db = TestDoubles.Database(nameof(筛选条件按原样比较));
        _ = db.Moments.Add(Entry("one", "开心", "<img src=\"/uploads/a.png\">", null, mood: "开心", location: "青岛"));
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        // 不是模糊匹配
        Assert.Empty((await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Mood: "开"))).Items.Items);
        Assert.Empty((await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Location: "青"))).Items.Items);
        // 带着首尾空白的条件不是同一个值：去空白是 AlbumFilter.Parse 的事，服务不做
        Assert.Empty((await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Mood: " 开心 "))).Items.Items);
        Assert.Single((await service.GetPageAsync(1, 12, Owner, AlbumFilter.Parse(null, " 开心 ", null))).Items.Items);
    }

    [Fact]
    public void 地址里的筛选值整理后才用() {
        var filter = AlbumFilter.Parse(2026, "  开心 ", "");

        Assert.Equal(new AlbumFilter(2026, "开心", null), filter);
        Assert.Equal(AlbumFilter.None, AlbumFilter.Parse(null, "  ", null));
        Assert.Equal(new AlbumFilter(null, null, null), AlbumFilter.None);
    }

    // ---------- 可选项 ----------

    [Fact]
    public async Task 下拉只列换个条件也还有照片的值() {
        await using var db = TestDoubles.Database(nameof(下拉只列换个条件也还有照片的值));
        _ = db.Moments.Add(Entry("happy-home", "开心在家", "<img src=\"/uploads/a.png\"><img src=\"/uploads/b.png\">", null, mood: "开心", location: "家"));
        _ = db.Moments.Add(Entry("happy-sea", "开心看海", "<img src=\"/uploads/c.png\">", null, mood: "开心", location: "青岛"));
        _ = db.Moments.Add(Entry("calm-home", "平静在家", "<img src=\"/uploads/d.png\">", null, mood: "平静", location: "家"));
        _ = db.Moments.Add(Entry("plain", "什么都没填", "<img src=\"/uploads/e.png\">", null));
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        var all = await service.GetPageAsync(1, 12, Owner, AlbumFilter.None);
        var happy = await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Mood: "开心"));
        var sea = await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Location: "青岛"));

        // 不筛选时：心情从多到少，没填心情的不出现；地点同理
        Assert.Equal([("开心", 3), ("平静", 1)], all.Options.Moods.Select(option => (option.Value, option.Count)).ToArray());
        Assert.Equal([("家", 3), ("青岛", 1)], all.Options.Locations.Select(option => (option.Value, option.Count)).ToArray());
        // 选了「开心」以后，地点只剩开心记录去过的；心情下拉自己不变
        Assert.Equal([("家", 2), ("青岛", 1)], happy.Options.Locations.Select(option => (option.Value, option.Count)).ToArray());
        Assert.Equal([("开心", 3), ("平静", 1)], happy.Options.Moods.Select(option => (option.Value, option.Count)).ToArray());
        // 选了「青岛」以后，心情只剩开心
        Assert.Equal([("开心", 1)], sea.Options.Moods.Select(option => (option.Value, option.Count)).ToArray());
    }

    [Fact]
    public async Task 当前选中的值一张不剩时也留在下拉里() {
        await using var db = TestDoubles.Database(nameof(当前选中的值一张不剩时也留在下拉里));
        _ = db.Moments.Add(Entry("one", "开心在家", "<img src=\"/uploads/a.png\">", null, mood: "开心", location: "家"));
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        // 「青岛」一张都没有，但地址里选了它：下拉要显示得出这个值
        var result = await service.GetPageAsync(1, 12, Owner, new AlbumFilter(Location: "青岛"));

        Assert.Empty(result.Items.Items);
        // 其余能选的照常列着，地址里选中的那个值跟在后面
        Assert.Equal([("家", 1), ("青岛", 0)], result.Options.Locations.Select(option => (option.Value, option.Count)).ToArray());
        // 另外两个下拉是「在青岛的前提下」算的：那里一张都没有，所以是空的
        Assert.Empty(result.Options.Moods);
        Assert.Empty(result.Options.Years);
    }

    [Fact]
    public async Task 访客看不到的照片不进下拉() {
        await using var db = TestDoubles.Database(nameof(访客看不到的照片不进下拉));
        _ = db.Moments.Add(Entry("public", "公开", "<img src=\"/uploads/public.png\">", null, mood: "开心", location: "青岛"));
        _ = db.Moments.Add(Entry("locked", "上锁", "<img src=\"/uploads/locked.png\">", null, password: "1234", mood: "秘密心情", location: "秘密地点"));
        _ = db.Moments.Add(Entry("draft", "草稿", "<img src=\"/uploads/draft.png\">", null, status: MomentStatus.Draft, mood: "草稿心情"));
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        var guest = await service.GetPageAsync(1, 12, MomentViewer.Anonymous, AlbumFilter.None);
        var guestByMood = await service.GetPageAsync(1, 12, MomentViewer.Anonymous, new AlbumFilter(Mood: "秘密心情"));
        var owner = await service.GetPageAsync(1, 12, Owner, AlbumFilter.None);

        Assert.Equal([("开心", 1)], guest.Options.Moods.Select(option => (option.Value, option.Count)).ToArray());
        Assert.Equal([("青岛", 1)], guest.Options.Locations.Select(option => (option.Value, option.Count)).ToArray());
        // 就算照着地址去问上锁记录的心情，也什么都问不出来：一张照片都没有。
        // 下拉里除了看得见的值，只有地址里那个值被原样带回、张数是 0 —— 看不出库里有没有这种心情
        Assert.Empty(guestByMood.Items.Items);
        Assert.Equal([("开心", 1), ("秘密心情", 0)], guestByMood.Options.Moods.Select(option => (option.Value, option.Count)).ToArray());
        // 登录成员看得到全部；一样多的时候按值的先后排
        Assert.Equal([("开心", 1), ("秘密心情", 1), ("草稿心情", 1)], owner.Options.Moods.Select(option => (option.Value, option.Count)).ToArray());
    }

    [Fact]
    public async Task 每页张数由调用方定() {
        await using var db = TestDoubles.Database(nameof(每页张数由调用方定));
        foreach (var day in Enumerable.Range(1, 7)) {
            _ = db.Moments.Add(Entry($"day-{day}", $"第 {day} 天", $"<img src=\"/uploads/{day}.png\">", null,
                date: new DateTimeOffset(2026, 8, day, 10, 0, 0, TimeSpan.Zero)));
        }
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        var second = await service.GetPageAsync(2, 3, Owner, AlbumFilter.None);
        var last = await service.GetPageAsync(3, 3, Owner, AlbumFilter.None);
        var everything = await service.GetPageAsync(1, 1000, Owner, AlbumFilter.None);
        var minimum = await service.GetPageAsync(1, 0, Owner, AlbumFilter.None);

        Assert.Equal(3, second.Items.PageSize);
        Assert.Equal(["/uploads/4.png", "/uploads/3.png", "/uploads/2.png"], second.Items.Items.Select(photo => photo.ImageUrl));
        Assert.True(second.Items.HasNext);
        Assert.Single(last.Items.Items);
        Assert.False(last.Items.HasNext);
        Assert.Equal(3, last.Items.TotalPages);
        Assert.Equal(AlbumService.MaxPageSize, everything.Items.PageSize);
        Assert.Equal(7, everything.Items.Items.Count);
        Assert.Equal(1, minimum.Items.PageSize);
        Assert.Single(minimum.Items.Items);
        // 筛选后的总数变小了，页码跟着停在最后一页
        var filtered = await service.GetPageAsync(5, 3, Owner, new AlbumFilter(Year: 2026));
        Assert.Equal(3, filtered.Items.Page);
    }

    private static AlbumService Service(OurStoryDbContext db) => new(db, TestDoubles.Clock());

    private static Moment Entry(
        string slug,
        string title,
        string html,
        string? coverUrl,
        string? password = null,
        MomentStatus status = MomentStatus.Published,
        DateTimeOffset? date = null,
        string? mood = null,
        string? location = null) => new() {
        Title = title,
        Slug = slug,
        ContentHtml = html,
        CoverUrl = coverUrl,
        Password = password,
        Status = status,
        Mood = mood,
        Location = location,
        MomentDate = date ?? new DateTimeOffset(2026, 8, 14, 10, 0, 0, TimeSpan.Zero)
    };

    private static Anniversary Anniversary(string title, string html, bool isPrivate) => new() {
        Title = title,
        NoteHtml = html,
        IsPrivate = isPrivate,
        AnniversaryDate = new DateOnly(2026, 8, 14)
    };
}
