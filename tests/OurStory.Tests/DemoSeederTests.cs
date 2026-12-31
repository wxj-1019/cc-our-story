// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Anniversaries;
using OurStory.Services.Moments;
using OurStory.Services;
using OurStory.Services.Settings;
using OurStory.Services.Shop;
using OurStory.Services.Storage;
using SkiaSharp;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>开发环境的演示内容：什么时候写、写进去的东西能不能直接被页面用</summary>
public class DemoSeederTests {
    [Theory]
    [InlineData(false, false, false)]
    // 生产环境哪怕配置里写了也不生效：演示内容绝不能跟着上线。
    [InlineData(false, true, false)]
    [InlineData(true, false, false)]
    [InlineData(true, true, true)]
    public void 只有开发环境并且显式打开才写(bool isDevelopment, bool enabled, bool expected) {
        Assert.Equal(expected, DemoSeeder.ShouldRun(isDevelopment, enabled));
    }

    [Fact]
    public async Task 空库写入一整套内容且图片是真的存进上传目录的JPEG() {
        await WithRoot(async (harness, paths, settings) => {
            _ = await harness.SeedCoupleAsync();

            Assert.True(await Seeder(harness.Db, paths, settings).SeedAsync());

            var moments = await harness.Db.Moments.AsNoTracking().ToListAsync();
            Assert.Equal(8, moments.Count);
            Assert.Equal(7, moments.Count(moment => moment.Status == MomentStatus.Published));
            var draft = Assert.Single(moments, moment => moment.Status == MomentStatus.Draft);
            Assert.Equal(DemoSeeder.DraftSlug, draft.Slug);

            var locked = Assert.Single(moments, moment => !string.IsNullOrEmpty(moment.Password));
            Assert.Equal(DemoSeeder.LockedSlug, locked.Slug);
            Assert.Equal(DemoSeeder.LockedPassword, locked.Password);

            // 正文里留的图片占位已经换成真实的上传地址。
            Assert.DoesNotContain(moments, moment => moment.Content.Contains("{{photo}}", StringComparison.Ordinal));
            Assert.Equal(3, await harness.Db.Anniversaries.CountAsync());
            Assert.Equal(3, await harness.Db.ShopItems.CountAsync());
            // 塔罗占卜：两个人都抽过、牌面是牌库里有的下标、还没有安排解读
            var readings = await harness.Db.TarotReadings.AsNoTracking().OrderBy(reading => reading.CreatedAt).ToListAsync();
            Assert.Equal(3, readings.Count);
            Assert.Equal([UserRole.Boy, UserRole.Girl, UserRole.Boy], readings.Select(reading => reading.Role));
            Assert.Equal([TarotSpread.Timeline, TarotSpread.Single, TarotSpread.Us], readings.Select(reading => reading.Spread));
            Assert.All(readings, reading => Assert.Equal(TarotAiStatus.None, reading.AiStatus));
            var cards = readings.SelectMany(reading => JsonSerializer.Deserialize<List<TarotDrawnCard>>(reading.CardsJson, new JsonSerializerOptions(JsonSerializerDefaults.Web))!).ToList();
            Assert.Equal(7, cards.Count);
            Assert.All(cards, card => Assert.InRange(card.Index, 0, 77));

            // 8 张封面、3 张正文配图、2 张头像；同一种画面复用时（纪念日封面、心愿封面）不重复存。
            var files = Directory.GetFiles(paths.UploadsRoot, "*", SearchOption.AllDirectories);
            Assert.Equal(13, files.Length);
            foreach (var file in files) {
                using var codec = SKCodec.Create(file);
                Assert.NotNull(codec);
                Assert.Equal(SKEncodedImageFormat.Jpeg, codec.EncodedFormat);
                Assert.Contains(codec.Info.Width, new[] { 480, 1600 });
            }

            foreach (var moment in moments.Where(moment => !string.IsNullOrEmpty(moment.CoverUrl))) {
                Assert.True(File.Exists(LocalPath(paths, moment.CoverUrl!)), moment.CoverUrl);
            }
            foreach (var item in await harness.Db.ShopItems.AsNoTracking().Where(item => item.CoverUrl != null).ToListAsync()) {
                Assert.True(File.Exists(LocalPath(paths, item.CoverUrl!)), item.CoverUrl);
            }
        });
    }

    [Fact]
    public async Task 页面读到两篇那年今日且草稿不出现上锁的那篇带着锁() {
        await WithRoot(async (harness, paths, settings) => {
            _ = await harness.SeedCoupleAsync();
            var clock = TestDoubles.Clock();

            Assert.True(await Seeder(harness.Db, paths, settings, clock).SeedAsync());

            var service = new MomentService(harness.Db, settings, TestDoubles.Markdown(), TestDoubles.NoPoints(), TestDoubles.Notifications(), TestDoubles.Atmosphere(), clock);

            var onThisDay = await service.GetOnThisDayAsync(MomentViewer.Anonymous, clock.Today);
            Assert.Equal([1, 2], onThisDay.Select(item => item.YearsAgo).Order().ToArray());

            var latest = await service.GetLatestAsync(20, MomentViewer.Anonymous);
            Assert.Equal(7, latest.Count);
            Assert.DoesNotContain(latest, card => card.Slug == DemoSeeder.DraftSlug);
            var lockedCard = Assert.Single(latest, card => card.IsProtected);
            Assert.Equal(DemoSeeder.LockedSlug, lockedCard.Slug);
            Assert.True(lockedCard.IsLocked);

            var detail = await service.GetDetailAsync(DemoSeeder.LockedSlug, MomentViewer.Anonymous);
            Assert.NotNull(detail);
            Assert.True(detail.IsLocked);
        });
    }

    [Fact]
    public async Task 库里已经有记录时一个字都不动() {
        await WithRoot(async (harness, paths, settings) => {
            var (boyId, _) = await harness.SeedCoupleAsync();
            harness.Db.Moments.Add(new Moment { Title = "我自己的记录", Slug = "mine", AuthorId = boyId, ContentHtml = "<p>正文</p>" });
            _ = await harness.Db.SaveChangesAsync();

            Assert.False(await Seeder(harness.Db, paths, settings).SeedAsync());

            var moment = Assert.Single(await harness.Db.Moments.AsNoTracking().ToListAsync());
            Assert.Equal("mine", moment.Slug);
            Assert.Null(settings.Saved);
            Assert.Empty(await harness.Db.Anniversaries.AsNoTracking().ToListAsync());
            Assert.Empty(await harness.Db.ShopItems.AsNoTracking().ToListAsync());
            Assert.False(Directory.Exists(paths.UploadsRoot) && Directory.EnumerateFileSystemEntries(paths.UploadsRoot, "*", SearchOption.AllDirectories).Any());
        });
    }

    [Fact]
    public async Task 写过一次之后再启动不会重复写() {
        await WithRoot(async (harness, paths, settings) => {
            _ = await harness.SeedCoupleAsync();

            Assert.True(await Seeder(harness.Db, paths, settings).SeedAsync());
            Assert.False(await Seeder(harness.Db, paths, settings).SeedAsync());

            Assert.Equal(8, await harness.Db.Moments.CountAsync());
            Assert.Equal(3, await harness.Db.Anniversaries.CountAsync());
            Assert.Equal(3, await harness.Db.ShopItems.CountAsync());
            Assert.Equal(3, await harness.Db.TarotReadings.CountAsync());
            Assert.Equal(13, Directory.GetFiles(paths.UploadsRoot, "*", SearchOption.AllDirectories).Length);
        });
    }

    [Fact]
    public async Task 站点名已经改过时不覆盖站点设置() {
        await WithRoot(async (harness, paths, settings) => {
            _ = await harness.SeedCoupleAsync();
            settings.Rename("我们自己起的名字");

            Assert.True(await Seeder(harness.Db, paths, settings).SeedAsync());

            Assert.Null(settings.Saved);
        });
    }

    [Fact]
    public async Task 站点还是出厂设置时换成演示用的名字头像和相恋起始时间() {
        await WithRoot(async (harness, paths, settings) => {
            _ = await harness.SeedCoupleAsync();

            Assert.True(await Seeder(harness.Db, paths, settings).SeedAsync());

            var saved = Assert.IsType<SiteSettings>(settings.Saved);
            Assert.NotEqual(new SiteSettings().SiteTitle, saved.SiteTitle);
            Assert.StartsWith("/uploads/", saved.BoyAvatar);
            Assert.StartsWith("/uploads/", saved.GirlAvatar);
            Assert.Equal(new DateTime(2020, 4, 20, 20, 0, 0, DateTimeKind.Unspecified), saved.LoveStartedAt);
            Assert.True(File.Exists(LocalPath(paths, saved.BoyAvatar)));
            Assert.True(File.Exists(LocalPath(paths, saved.GirlAvatar)));
        });
    }

    #region 搭环境

    /// <summary>给一个一次性的数据目录，测试结束整目录删掉。</summary>
    private static async Task WithRoot(Func<SqliteHarness, StoragePaths, RecordingSettings, Task> body) {
        var root = Path.Combine(Path.GetTempPath(), "ourstory-demo-" + Guid.NewGuid().ToString("n"));
        try {
            _ = Directory.CreateDirectory(root);
            await using var harness = SqliteHarness.Create();
            await body(harness, Paths(root), new RecordingSettings());
        } finally {
            if (Directory.Exists(root)) {
                Directory.Delete(root, recursive: true);
            }
        }
    }

    private static StoragePaths Paths(string root) =>
        new(Path.Combine(root, "uploads"), Path.Combine(root, "thumbs"), "/uploads");

    private static string LocalPath(StoragePaths paths, string url) =>
        Path.Combine(paths.UploadsRoot, url["/uploads/".Length..].Replace('/', Path.DirectorySeparatorChar));

    private static DemoSeeder Seeder(OurStoryDbContext db, StoragePaths paths, ISettingsService settings, SiteClock? clock = null) {
        var configuration = TestDoubles.Configuration();
        clock ??= TestDoubles.Clock();

        return new DemoSeeder(
            db,
            settings,
            new MomentService(db, settings, TestDoubles.Markdown(), TestDoubles.NoPoints(), TestDoubles.Notifications(), TestDoubles.Atmosphere(), clock),
            new AnniversaryService(db, clock, TestDoubles.Markdown(), TestDoubles.NoPoints(), TestDoubles.Notifications(), settings),
            new ShopService(db, settings, TestDoubles.NoPoints(), TestDoubles.Notifications(), clock),
            new AttachmentService(new LocalFileStorage(paths, configuration, NullLogger<LocalFileStorage>.Instance), configuration),
            clock);
    }

    /// <summary>不碰设置表；记下最后一次保存的内容，用来验证「有没有覆盖站点设置」。</summary>
    private sealed class RecordingSettings : ISettingsService {
        private SiteSettings _settings = new();

        public SiteSettings? Saved { get; private set; }

        public void Rename(string title) => _settings = new SiteSettings { SiteTitle = title };

        public Task<SiteSettings> GetAsync(CancellationToken cancellationToken = default) => Task.FromResult(_settings);

        public Task SaveAsync(SiteSettings value, CancellationToken cancellationToken = default) {
            Saved = value;
            return Task.CompletedTask;
        }

        public Task<string?> GetRawAsync(string key, CancellationToken cancellationToken = default) => Task.FromResult<string?>(null);

        public Task SetRawAsync(string key, string value, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    #endregion
}
