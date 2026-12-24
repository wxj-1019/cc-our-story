// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Services.Moments;
using OurStory.Services.Search;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 全文搜索的范围、交集、转义和可见性
/// </summary>
/// <remarks>
/// 匹配靠 SQLite 的 LIKE，EF 的内存数据库翻译不了它，
/// 所以这里用 TestDoubles 里现成的 SQLite 内存库
/// </remarks>
public class SearchServiceTests {
    private static readonly MomentViewer Owner = new(true, new HashSet<int>());

    [Theory]
    [InlineData("看海", "see-sea")]
    [InlineData("BEACH", "beach-day")]
    public async Task 标题里的词能搜到(string keyword, string expectedSlug) {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        harness.Db.Moments.AddRange(
            Entry(boyId, "see-sea", "第一次一起看海", "那天风很大"),
            Entry(boyId, "beach-day", "Beach Day", "sand and sun"),
            Entry(boyId, "ordinary", "寻常的一天", "上班，下班，吃饭"));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync(keyword, 1, Owner);

        var hit = Assert.Single(result.Items);
        Assert.Equal($"/moments/{expectedSlug}", hit.Url);
        Assert.Equal(SearchSource.Moment, hit.Source);
        Assert.Equal(string.Empty, hit.Snippet.Match);
    }

    [Fact]
    public async Task 正文里的词能搜到并给出去掉语法的片段() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        _ = harness.Db.Moments.Add(Entry(boyId, "sea", "普通的一天", "## 海边的一天\n\n今天**很开心**，我们去了海边，浪很大。"));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync("海边", 1, Owner);

        var hit = Assert.Single(result.Items);
        var shown = hit.Snippet.Before + hit.Snippet.Match + hit.Snippet.After;

        Assert.Equal("海边", hit.Snippet.Match);
        Assert.Equal(string.Empty, hit.Snippet.Before);
        Assert.StartsWith("的一天", hit.Snippet.After);
        Assert.Contains("很开心", shown);
        Assert.DoesNotContain("#", shown);
        Assert.DoesNotContain("**", shown);
        Assert.DoesNotContain("<", shown);
    }

    [Theory]
    [InlineData("颐和园", "with-location")]
    [InlineData("想念", "with-mood")]
    [InlineData("手写", "with-summary")]
    public async Task 地点心情和摘要里的词能搜到(string keyword, string expectedSlug) {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        var withLocation = Entry(boyId, "with-location", "去公园", "走了很久");
        withLocation.Location = "北京 · 颐和园";
        var withMood = Entry(boyId, "with-mood", "在家", "看了一下午书");
        withMood.Mood = "想念";
        var withSummary = Entry(boyId, "with-summary", "周末", "睡到中午");
        withSummary.Summary = "一句手写的摘要";
        harness.Db.Moments.AddRange(withLocation, withMood, withSummary);
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync(keyword, 1, Owner);

        var hit = Assert.Single(result.Items);
        Assert.Equal($"/moments/{expectedSlug}", hit.Url);
        Assert.Equal(string.Empty, hit.Snippet.Match);
    }

    [Theory]
    [InlineData("海边 日落")]
    [InlineData("海边　日落")]
    [InlineData("  海边   日落  ")]
    public async Task 多个关键词取交集(string query) {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        harness.Db.Moments.AddRange(
            Entry(boyId, "both", "海边的日落", "美极了"),
            Entry(boyId, "only-sea", "海边散步", "风有点大"),
            Entry(boyId, "only-sunset", "屋顶", "屋顶上看到了日落"));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync(query, 1, Owner);

        var hit = Assert.Single(result.Items);
        Assert.Equal("/moments/both", hit.Url);
    }

    [Theory]
    [InlineData("100%")]
    [InlineData("%")]
    public async Task 关键词里的百分号按字面匹配(string query) {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        harness.Db.Moments.AddRange(
            Entry(boyId, "percent", "进度 100% 完成", "继续加油"),
            Entry(boyId, "plain", "进度 100 分完成", "继续加油"));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync(query, 1, Owner);

        var hit = Assert.Single(result.Items);
        Assert.Equal("/moments/percent", hit.Url);
    }

    [Theory]
    [InlineData("my_photo")]
    [InlineData("_")]
    public async Task 关键词里的下划线按字面匹配(string query) {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        harness.Db.Moments.AddRange(
            Entry(boyId, "underscore", "my_photo", "相册目录"),
            Entry(boyId, "no-underscore", "my photos", "相册目录"));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync(query, 1, Owner);

        var hit = Assert.Single(result.Items);
        Assert.Equal("/moments/underscore", hit.Url);
    }

    [Theory]
    [InlineData(@"C:\照片")]
    [InlineData(@"\")]
    public async Task 关键词里的反斜杠按字面匹配(string query) {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        harness.Db.Moments.AddRange(
            Entry(boyId, "backslash", @"C:\照片\海边", "电脑里的文件夹"),
            Entry(boyId, "no-backslash", "C 盘里的照片和海边", "电脑里的文件夹"));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync(query, 1, Owner);

        var hit = Assert.Single(result.Items);
        Assert.Equal("/moments/backslash", hit.Url);
    }

    [Fact]
    public async Task 转义符加通配符不会变成通配符() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        harness.Db.Moments.AddRange(
            Entry(boyId, "escaped", @"折扣 \% 结束", "活动说明"),
            Entry(boyId, "half-price", "折扣 50% 结束", "活动说明"));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync(@"\%", 1, Owner);

        var hit = Assert.Single(result.Items);
        Assert.Equal("/moments/escaped", hit.Url);
    }

    [Fact]
    public async Task 访客搜不到上锁记录的正文() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        _ = harness.Db.Moments.Add(LockedEntry(boyId));
        _ = await harness.Db.SaveChangesAsync();

        var visitor = await Service(harness).SearchAsync("猫", 1, MomentViewer.Anonymous);
        var owner = await Service(harness).SearchAsync("猫", 1, Owner);

        Assert.Equal(0, visitor.TotalCount);
        Assert.Equal("猫", Assert.Single(owner.Items).Snippet.Match);
    }

    [Fact]
    public async Task 访客搜到上锁记录时只看到标题和上锁标记() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        _ = harness.Db.Moments.Add(LockedEntry(boyId));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync("小秘密", 1, MomentViewer.Anonymous);

        var hit = Assert.Single(result.Items);
        Assert.Equal("小秘密", hit.Title);
        Assert.True(hit.IsProtected);
        Assert.True(hit.IsLocked);
        Assert.Equal("这段回忆已上锁，输入密码后才能查看", hit.Excerpt);
        Assert.Equal(string.Empty, hit.Snippet.Match);
        Assert.Equal(string.Empty, hit.CoverUrl);
        Assert.Equal("输入密码打开", hit.ActionHint);
    }

    [Fact]
    public async Task 访客解开密码后能搜到上锁记录的正文() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        var locked = LockedEntry(boyId);
        _ = harness.Db.Moments.Add(locked);
        _ = await harness.Db.SaveChangesAsync();
        var viewer = new MomentViewer(false, new HashSet<int> { locked.Id });

        var result = await Service(harness).SearchAsync("猫", 1, viewer);

        var hit = Assert.Single(result.Items);
        Assert.False(hit.IsLocked);
        Assert.Equal("猫", hit.Snippet.Match);
    }

    [Fact]
    public async Task 访客搜不到草稿() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        var draft = Entry(boyId, "draft", "草稿里的计划", "还没写完的计划");
        draft.Status = MomentStatus.Draft;
        _ = harness.Db.Moments.Add(draft);
        _ = await harness.Db.SaveChangesAsync();

        var visitor = await Service(harness).SearchAsync("计划", 1, MomentViewer.Anonymous);
        var owner = await Service(harness).SearchAsync("计划", 1, Owner);

        Assert.Equal(0, visitor.TotalCount);
        Assert.Equal(1, owner.TotalCount);
    }

    [Fact]
    public async Task 纪念日能按标题和故事搜到() {
        await using var harness = SqliteHarness.Create();
        var item = Item("领证纪念日", "那天起了个大早，去民政局排第一个", new DateOnly(2026, 5, 20));
        _ = harness.Db.Anniversaries.Add(item);
        _ = await harness.Db.SaveChangesAsync();

        var byNote = await Service(harness).SearchAsync("民政局", 1, MomentViewer.Anonymous);
        var hit = Assert.Single(byNote.Items);

        Assert.Equal(SearchSource.Anniversary, hit.Source);
        Assert.Equal($"/anniversaries/{item.Id}", hit.Url);
        Assert.Equal<AnniversaryKind?>(AnniversaryKind.Love, hit.Kind);
        Assert.Equal("民政局", hit.Snippet.Match);
        Assert.Equal("那天起了个大早，去", hit.Snippet.Before);

        var byTitle = await Service(harness).SearchAsync("领证", 1, MomentViewer.Anonymous);
        Assert.Equal(string.Empty, Assert.Single(byTitle.Items).Snippet.Match);
    }

    [Fact]
    public async Task 访客搜不到私密纪念日() {
        await using var harness = SqliteHarness.Create();
        _ = harness.Db.Anniversaries.Add(Item("两个人的秘密", "只属于我们的约定", new DateOnly(2026, 5, 20), isPrivate: true));
        _ = await harness.Db.SaveChangesAsync();

        var visitor = await Service(harness).SearchAsync("约定", 1, MomentViewer.Anonymous);
        var owner = await Service(harness).SearchAsync("约定", 1, Owner);

        Assert.Equal(0, visitor.TotalCount);
        Assert.True(Assert.Single(owner.Items).IsPrivate);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task 空关键词返回空的一页(string? query) {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        _ = harness.Db.Moments.Add(Entry(boyId, "sea", "海边", "海边"));
        _ = await harness.Db.SaveChangesAsync();

        var result = await Service(harness).SearchAsync(query, 1, MomentViewer.Anonymous);

        Assert.Equal(0, result.TotalCount);
        Assert.Empty(result.Items);
        Assert.Equal(1, result.Page);
    }

    [Fact]
    public async Task 两类结果按日期混在一起分页() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        var diary = Enumerable.Range(1, 12)
            .Select(day => Entry(
                boyId,
                $"diary-{day}",
                $"日记 {day}",
                "平平常常的一天",
                new DateTimeOffset(2026, 8, day, 10, 0, 0, TimeSpan.Zero)))
            .ToList();
        diary.Add(Entry(boyId, "other", "别的一天", "上班"));
        harness.Db.Moments.AddRange(diary.ToArray());
        harness.Db.Anniversaries.AddRange(
            Item("纪念日", "一起写日记", new DateOnly(2026, 8, 5)),
            Item("纪念日", "一起写日记", new DateOnly(2026, 8, 20)));
        _ = await harness.Db.SaveChangesAsync();

        var service = Service(harness);
        var first = await service.SearchAsync("日记", 1, Owner);
        var second = await service.SearchAsync("日记", 2, Owner);
        var beyond = await service.SearchAsync("日记", 99, Owner);

        Assert.Equal(14, first.TotalCount);
        Assert.Equal(2, first.TotalPages);
        Assert.Equal(10, first.Items.Count);
        Assert.Equal(SearchSource.Anniversary, first.Items[0].Source);
        Assert.Equal(SearchSource.Anniversary, first.Items[9].Source);
        Assert.Equal(4, second.Items.Count);
        Assert.Equal(2, second.Page);
        Assert.All(second.Items, hit => Assert.Equal(SearchSource.Moment, hit.Source));
        Assert.Equal(2, beyond.Page);
        Assert.Equal(4, beyond.Items.Count);
    }

    #region 私有方法

    private static SearchService Service(SqliteHarness harness) =>
        new(harness.Db, new SettingsStub(), TestDoubles.Clock());

    private static Moment Entry(int authorId, string slug, string title, string content, DateTimeOffset? momentDate = null) => new() {
        Title = title,
        Slug = slug,
        Content = content,
        ContentHtml = TestDoubles.Markdown().ToHtml(content),
        AuthorId = authorId,
        MomentDate = momentDate ?? new DateTimeOffset(2026, 8, 14, 10, 0, 0, TimeSpan.Zero)
    };

    /// <summary>一条上了锁的记录：正文和摘要里都有「猫」，标题里没有。</summary>
    private static Moment LockedEntry(int authorId) {
        var moment = Entry(authorId, "locked", "小秘密", "藏着一句悄悄话：我们养了一只猫");
        moment.Password = "1234";
        moment.Summary = "正文里有一只猫";
        moment.CoverUrl = "/uploads/secret.jpg";
        return moment;
    }

    private static Anniversary Item(string title, string note, DateOnly date, bool isPrivate = false) => new() {
        Title = title,
        Note = note,
        NoteHtml = TestDoubles.Markdown().ToHtml(note),
        AnniversaryDate = date,
        IsPrivate = isPrivate
    };

    #endregion
}
