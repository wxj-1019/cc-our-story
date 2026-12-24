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

        var result = await Service(db).GetPageAsync(1, Owner);

        Assert.Equal(2, result.TotalCount);
        Assert.Equal(["/uploads/a.png", "/uploads/b.png"], result.Items.Select(photo => photo.ImageUrl));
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

        var result = await Service(db).GetPageAsync(1, MomentViewer.Anonymous);

        Assert.Equal(2, result.TotalCount);
        Assert.Equal(["/uploads/public.png", "/uploads/day.png"], result.Items.Select(photo => photo.ImageUrl));
        Assert.DoesNotContain(result.Items, photo => photo.ImageUrl.Contains("locked") || photo.ImageUrl.Contains("draft") || photo.ImageUrl.Contains("private"));
    }

    [Fact]
    public async Task 登录成员能看到上锁和草稿照片() {
        await using var db = TestDoubles.Database(nameof(登录成员能看到上锁和草稿照片));
        _ = db.Moments.Add(Entry("locked", "上锁", "<img src=\"/uploads/locked.png\">", null, password: "1234"));
        _ = db.Moments.Add(Entry("draft", "草稿", "<img src=\"/uploads/draft.png\">", null, status: MomentStatus.Draft));
        _ = await db.SaveChangesAsync();

        var result = await Service(db).GetPageAsync(1, Owner);

        Assert.Equal(2, result.TotalCount);
    }

    [Fact]
    public async Task 没有图片的记录不会进入照片墙() {
        await using var db = TestDoubles.Database(nameof(没有图片的记录不会进入照片墙));
        _ = db.Moments.Add(Entry("plain", "只有文字", "<p>没有图</p>", null));
        _ = await db.SaveChangesAsync();

        var result = await Service(db).GetPageAsync(1, Owner);

        Assert.Equal(0, result.TotalCount);
        Assert.Empty(result.Items);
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

        var first = await service.GetPageAsync(1, Owner);
        var second = await service.GetPageAsync(2, Owner);
        var beyond = await service.GetPageAsync(99, Owner);

        Assert.Equal(15, first.TotalCount);
        Assert.Equal(2, first.TotalPages);
        Assert.Equal(12, first.Items.Count);
        Assert.Equal("/uploads/15.png", first.Items[0].ImageUrl);
        Assert.Equal(3, second.Items.Count);
        Assert.Equal(2, second.Page);
        Assert.Equal(3, beyond.Items.Count);
    }

    private static AlbumService Service(OurStoryDbContext db) => new(db, TestDoubles.Clock());

    private static Moment Entry(
        string slug,
        string title,
        string html,
        string? coverUrl,
        string? password = null,
        MomentStatus status = MomentStatus.Published,
        DateTimeOffset? date = null) => new() {
        Title = title,
        Slug = slug,
        ContentHtml = html,
        CoverUrl = coverUrl,
        Password = password,
        Status = status,
        MomentDate = date ?? new DateTimeOffset(2026, 8, 14, 10, 0, 0, TimeSpan.Zero)
    };

    private static Anniversary Anniversary(string title, string html, bool isPrivate) => new() {
        Title = title,
        NoteHtml = html,
        IsPrivate = isPrivate,
        AnniversaryDate = new DateOnly(2026, 8, 14)
    };
}
