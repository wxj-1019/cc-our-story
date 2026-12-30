// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Affinity;
using OurStory.Services.Anniversaries;
using OurStory.Services.Moments;
using OurStory.Services.Settings;
using OurStory.Services.Shop;
using OurStory.Services.Storage;
using SkiaSharp;
using System.Globalization;
using System.Text.Json;

namespace OurStory.Services;

/// <summary>
/// 给空库放一组演示内容：几篇点点滴滴（带现画的封面）、三个纪念日、几件心愿和心有灵犀的几道题。
/// </summary>
/// <remarks>
/// 只在开发环境、并且配置里显式打开 <c>Site:DemoSeed</c> 时由启动流程调用；库里已经有记录时什么都不做。
/// 图片是程序现画的色块风景，不依赖任何外部素材，所以首次打开页面时每张图都是一个真的图片文件。
/// </remarks>
public class DemoSeeder(
    OurStoryDbContext db,
    ISettingsService settings,
    IMomentService moments,
    IAnniversaryService anniversaries,
    IShopService shop,
    IAttachmentService attachments,
    IAffinityService affinity,
    SiteClock clock) {
    /// <summary>演示内容里上了锁的那一篇；端到端测试靠它验证「匿名访客读不到正文」。</summary>
    public const string LockedSlug = "letter-to-future";

    /// <summary><see cref="LockedSlug"/> 这一篇的口令。只给本地和测试环境用。</summary>
    public const string LockedPassword = "demo-lock";

    /// <summary>演示内容里唯一的一篇草稿，匿名访客和列表页都不该看到它。</summary>
    public const string DraftSlug = "new-year-fireworks";

    private const string PhotoToken = "{{photo}}";

    /// <summary>演示内容要不要写：必须是开发环境，并且配置里显式打开。生产环境哪怕配了也不写。</summary>
    public static bool ShouldRun(bool isDevelopment, bool enabledInConfiguration) =>
        isDevelopment && enabledInConfiguration;

    public async Task<bool> SeedAsync(CancellationToken cancellationToken = default) {
        // 已经有记录的库一律不动，哪怕开关开着：这个开关只管「空库变成演示库」。
        if (await db.Moments.AnyAsync(cancellationToken)) {
            return false;
        }

        var boy = await db.Users.AsNoTracking().SingleAsync(user => user.Role == UserRole.Boy, cancellationToken);
        var girl = await db.Users.AsNoTracking().SingleAsync(user => user.Role == UserRole.Girl, cancellationToken);

        var uploaded = new Dictionary<string, string>();

        // 每个文件只画一次、只传一次，后面的记录复用同一个地址。
        // scene 是画面（用哪套颜色），file 是文件：同一种画面可以存成封面和正文配图两个不同的文件。
        async Task<string> Photo(string scene, string file, int width = 1600, int height = 1100) {
            if (uploaded.TryGetValue(file, out var url)) {
                return url;
            }

            var bytes = DrawScene(width, height, Scenes[scene]);
            var result = await attachments.UploadAsync(new MemoryStream(bytes, writable: false), $"demo-{file}.jpg", bytes.Length, cancellationToken);
            if (!result.Success) {
                throw new InvalidOperationException($"演示图片 {file} 没能存进去：{result.Error}");
            }

            uploaded[file] = result.Url;
            return result.Url;
        }

        // 站点名还是出厂默认值时才换成本子；已经改过名字的站点不动它的设置。
        if ((await settings.GetAsync(cancellationToken)).SiteTitle == new SiteSettings().SiteTitle) {
            await settings.SaveAsync(new SiteSettings {
                SiteTitle = "阿明和小予",
                SiteDescription = "两个人的小宇宙",
                BoyName = "阿明",
                GirlName = "小予",
                BoyAvatar = await Photo("avatar-boy", "avatar-boy", 480, 480),
                GirlAvatar = await Photo("avatar-girl", "avatar-girl", 480, 480),
                LoveStartedAt = new DateTime(2020, 4, 20, 20, 0, 0, DateTimeKind.Unspecified)
            }, cancellationToken);
        }

        var now = clock.LocalNow;
        foreach (var demo in Moments) {
            string? cover = demo.Scene is null ? null : await Photo(demo.Scene, demo.Scene);
            var content = demo.Body;
            if (content.Contains(PhotoToken, StringComparison.Ordinal)) {
                content = content.Replace(PhotoToken, $"![{demo.Title}]({await Photo(demo.Scene!, $"{demo.Scene}-photo")})", StringComparison.Ordinal);
            }

            _ = await moments.CreateAsync(new MomentEditModel {
                Title = demo.Title,
                Slug = demo.Slug,
                Content = content,
                CoverUrl = cover,
                Mood = demo.Mood,
                Location = demo.Location,
                // 日期按站点时区给，所以「最近」「那年今日」在任何时区、任何一天打开都对得上。
                MomentDate = now.AddYears(-demo.YearsAgo).AddDays(-demo.DaysAgo).Date.AddHours(demo.Hour).AddMinutes(demo.Minute),
                Password = demo.Locked ? LockedPassword : null,
                Status = demo.Draft ? MomentStatus.Draft : MomentStatus.Published
            }, demo.Author == UserRole.Boy ? boy.Id : girl.Id, cancellationToken);
        }

        _ = await anniversaries.CreateAsync(new AnniversaryEditModel {
            Title = "在一起纪念日",
            AnniversaryDate = new DateOnly(2020, 4, 20),
            Kind = AnniversaryKind.Love,
            Note = "从这一天起，日历有了另一种数法。"
        }, boy.Id, cancellationToken);
        _ = await anniversaries.CreateAsync(new AnniversaryEditModel {
            Title = "小予的生日",
            AnniversaryDate = new DateOnly(1999, 6, 15),
            Kind = AnniversaryKind.Birthday
        }, boy.Id, cancellationToken);
        _ = await anniversaries.CreateAsync(new AnniversaryEditModel {
            Title = "第一次一起旅行",
            AnniversaryDate = new DateOnly(2022, 10, 3),
            Kind = AnniversaryKind.Travel,
            CoverUrl = await Photo("dawn", "dawn"),
            Note = "两张站票，一袋橘子，摇了一夜的绿皮火车。"
        }, girl.Id, cancellationToken);

        await SeedAffinityAsync(boy, girl, now, cancellationToken);

        await PublishAsync(new ShopPublishModel {
            Title = "一起看一次日出",
            Description = "挑一个周末，凌晨四点出发，去东边等天亮。",
            CoverUrl = await Photo("dawn", "dawn"),
            Price = 20
        }, boy.Id, cancellationToken);
        await PublishAsync(new ShopPublishModel {
            Title = "牵手逛一圈旧书市集",
            Description = "各挑一本送给对方，回家互相读一段。",
            Price = 15
        }, girl.Id, cancellationToken);
        await PublishAsync(new ShopPublishModel {
            Title = "做一顿不放辣椒的晚饭",
            Description = "你总是嘴上说随便，那就都听我的这一次。",
            CoverUrl = await Photo("kitchen", "kitchen"),
            Price = 30,
            IsPrivate = true
        }, girl.Id, cancellationToken);

        return true;
    }

    /// <summary>
    /// 心有灵犀的演示内容：今天这道还没人答（第一次打开页面时才定下来），
    /// 一道还没启封的题，以及昨天一道两个人都答完的题——前台的「答题足迹」里因此有一条。
    /// </summary>
    private async Task SeedAffinityAsync(User boy, User girl, DateTime now, CancellationToken cancellationToken) {
        var site = await settings.GetAsync(cancellationToken);
        // 最早创建的一道会成为「今天的题」，所以把要留给今天的那道放在最前面
        _ = await affinity.CreateQuestionAsync(new AffinityQuestionCreateModel {
            Text = "周末的早上，你更想怎么过？",
            Category = "日常",
            Type = AffinityQuestionType.SingleChoice,
            Options = ["睡到自然醒，再一起做顿早午餐", "早点出门，去江边走一圈", "窝在沙发里看一部电影"]
        }, boy.Id, cancellationToken);
        _ = await affinity.CreateQuestionAsync(new AffinityQuestionCreateModel {
            Text = "最近最想对我说的一句话是什么？",
            Category = "爱情",
            Type = AffinityQuestionType.OpenEnded
        }, girl.Id, cancellationToken);
        var answered = await affinity.CreateQuestionAsync(new AffinityQuestionCreateModel {
            Text = "下雨天，你最想和我一起做什么？",
            Category = "相处方式",
            Type = AffinityQuestionType.SingleChoice,
            Options = ["在家煮一锅热汤", "撑一把伞去散步"]
        }, boy.Id, cancellationToken);

        var day = clock.Today.AddDays(-1);
        var daily = new AffinityDailyQuestion {
            Day = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            LoveDay = LoveTimeline.DayNumber(now.AddDays(-1), site.LoveStartedAt),
            QuestionId = answered.Id,
            QuestionText = "下雨天，你最想和我一起做什么？",
            Category = "相处方式",
            Type = AffinityQuestionType.SingleChoice,
            OptionsJson = JsonSerializer.Serialize(new[] { "在家煮一锅热汤", "撑一把伞去散步" }),
            RewardPoints = site.RewardAffinity,
            CreatedAt = now.AddDays(-2)
        };
        _ = db.AffinityDailyQuestions.Add(daily);
        db.AffinityAnswers.AddRange(
            new AffinityAnswer {
                DailyQuestion = daily,
                UserId = boy.Id,
                Role = UserRole.Boy,
                SelectedOptionIndexesJson = "[0]",
                AnsweredAt = now.AddDays(-1).AddHours(-3)
            },
            new AffinityAnswer {
                DailyQuestion = daily,
                UserId = girl.Id,
                Role = UserRole.Girl,
                SelectedOptionIndexesJson = "[0]",
                AnsweredAt = now.AddDays(-1).AddHours(-1)
            });
        _ = await db.SaveChangesAsync(cancellationToken);
    }

    private async Task PublishAsync(ShopPublishModel model, int sellerId, CancellationToken cancellationToken) {
        var result = await shop.PublishAsync(model, sellerId, cancellationToken);
        if (!result.Success) {
            throw new InvalidOperationException($"演示心愿「{model.Title}」没能发布：{result.Message}");
        }
    }

    private sealed record DemoMoment(
        string Slug,
        UserRole Author,
        string Title,
        string Mood,
        string Location,
        int YearsAgo,
        int DaysAgo,
        int Hour,
        int Minute,
        string? Scene,
        bool Locked = false,
        bool Draft = false,
        string Body = "");

    // 按时间从近到远。YearsAgo + DaysAgo 都是 0 的两篇落在往年同一天，「那年今日」才一直有东西可看。
    private static readonly DemoMoment[] Moments = [
        new("seaside-afternoon", UserRole.Girl, "海边的下午", "开心", "青岛", 0, 3, 15, 40, "sea", Body: """
            风很大，头发乱得没有一张照片是体面的，但我们笑得都很大声。

            """ + PhotoToken + """

            你说海水比去年凉了，我说是因为今年我们来得早。其实海没变，变的是站在身边的人越来越熟了。

            > 下次还来，带一把不那么容易被吹跑的伞。
            """),
        new("weekend-kitchen", UserRole.Boy, "周末的厨房实验", "满足", "家", 0, 9, 18, 20, "kitchen", Body: """
            照着视频学了番茄牛腩，切洋葱的时候两个人轮流哭。

            """ + PhotoToken + """

            ## 成品

            牛腩炖得很烂，汤拌饭吃了两碗。厨房像打过仗，但谁也没抱怨洗碗。

            - 下次少放一粒八角
            - 洋葱提前冻十分钟
            """),
        new("spring-picnic", UserRole.Girl, "春日野餐", "惬意", "城郊公园", 0, 24, 11, 5, "picnic", Body: """
            一块格子布，一篮子水果，一本谁也没翻几页的书。

            风把樱花吹到三明治上，你说这叫「季节限定」。下午就在草地上睡了一觉，醒来的时候阳光已经斜了。
            """),
        new("rainy-cafe", UserRole.Boy, "雨天的咖啡馆", "慵懒", "上海", 0, 150, 14, 10, "rain", Body: """
            雨下了一整场，我们就坐了一整场。

            你在窗边画玻璃上的水痕，我把没写完的话都写进了本子里。店里的歌单一首都没听过，却每一首都像在说我们。
            """),
        new("letter-to-future", UserRole.Girl, "写给未来的一封信", "认真", "家", 0, 100, 22, 0, "dusk", Locked: true, Body: """
            这封信写给五年以后的我们。

            那时候的你们，还会为了谁去关灯拌嘴吗？还会在下雨天故意不打伞吗？

            我希望答案是：会。那些小事一件都没少，人还是一个都没换。
            """),
        // 往年的今天，各一篇。
        new("snow-night", UserRole.Boy, "雪夜散步", "平静", "杭州", 1, 0, 20, 40, "snow", Body: """
            今年的第一场雪来得比预报早。路灯下面雪片看得特别清楚，一路走一路数。

            回家路上你说手冷，我说那正好。那双手现在还在这，真好。
            """),
        new("first-sea", UserRole.Girl, "第一次一起看海", "心动", "厦门", 2, 0, 16, 30, "dawn", Body: """
            第一次一起看海，你比我还兴奋，鞋里灌满了沙子也不肯上岸。

            """ + PhotoToken + """

            后来我们约定，每年都要来一次，哪怕只是站一分钟。
            """),
        new(DraftSlug, UserRole.Boy, "跨年夜的烟花", "兴奋", "外滩", 0, 20, 23, 50, "night", Draft: true, Body: """
            人很多，烟花很响，你在我耳边说了一句话，我没听清，但点头了。

            这一篇还没写完。
            """)
    ];

    private readonly record struct Palette(Rgb SkyTop, Rgb SkyBottom, Rgb GroundTop, Rgb GroundBottom, Rgb Sun);

    private static readonly Dictionary<string, Palette> Scenes = new() {
        ["sea"] = new(Hex("7ec8e3"), Hex("fbe6c2"), Hex("2f8fb5"), Hex("1c5f80"), Hex("fff2c6")),
        ["dawn"] = new(Hex("f3b58f"), Hex("fde8d6"), Hex("4a6f9a"), Hex("2a4468"), Hex("fff1dc")),
        ["kitchen"] = new(Hex("f6c9a0"), Hex("fbe9d7"), Hex("b97a56"), Hex("8f5a3c"), Hex("fff3d6")),
        ["picnic"] = new(Hex("bfe8d2"), Hex("f3fbe9"), Hex("74b06a"), Hex("4c8a4a"), Hex("fff6c9")),
        ["rain"] = new(Hex("8fa3b5"), Hex("d9e2e8"), Hex("55697a"), Hex("3a4b5a"), Hex("f2f2f0")),
        ["dusk"] = new(Hex("6d5b8e"), Hex("e7a5a0"), Hex("3f3560"), Hex("241d3b"), Hex("ffd9a0")),
        ["snow"] = new(Hex("b9c6d6"), Hex("eef3f8"), Hex("dfe7ef"), Hex("b8c6d4"), Hex("f7f4ea")),
        ["night"] = new(Hex("1b1f3b"), Hex("4a3b78"), Hex("141730"), Hex("0b0d20"), Hex("ffd27f")),
        ["avatar-boy"] = new(Hex("7e92a6"), Hex("b8cbd2"), Hex("93a9bc"), Hex("b8cbd2"), Hex("e6f0f4")),
        ["avatar-girl"] = new(Hex("d98da0"), Hex("f0bdaf"), Hex("e2a0b0"), Hex("f0bdaf"), Hex("fde9ea"))
    };

    private readonly record struct Rgb(byte R, byte G, byte B);

    private static Rgb Hex(string value) {
        var bytes = Convert.FromHexString(value);
        return new Rgb(bytes[0], bytes[1], bytes[2]);
    }

    /// <summary>画一张上天下地的风景：两段渐变加一轮边缘柔和的太阳。</summary>
    private static byte[] DrawScene(int width, int height, Palette palette) {
        using var bitmap = new SKBitmap(width, height, SKColorType.Rgba8888, SKAlphaType.Unpremul);
        var pixels = bitmap.GetPixelSpan();
        var horizon = height * 0.62f;
        var sunX = width * 0.70f;
        var sunY = height * 0.36f;
        var reach = width * 0.085f + 12f;
        var left = Math.Max(0, (int)(sunX - reach));
        var right = Math.Min(width - 1, (int)(sunX + reach));
        var top = Math.Max(0, (int)(sunY - reach));
        var bottom = Math.Min(height - 1, (int)(sunY + reach));

        for (var y = 0; y < height; y++) {
            var color = y < horizon
                ? Mix(palette.SkyTop, palette.SkyBottom, y / horizon)
                : Mix(palette.GroundTop, palette.GroundBottom, (y - horizon) / (height - horizon));
            for (var x = 0; x < width; x++) {
                var index = (y * width + x) * 4;
                pixels[index] = color.R;
                pixels[index + 1] = color.G;
                pixels[index + 2] = color.B;
                pixels[index + 3] = byte.MaxValue;
            }
        }

        // 太阳只在它自己的范围里画，不用对每个像素算一次距离。
        for (var y = top; y <= bottom; y++) {
            for (var x = left; x <= right; x++) {
                var offsetX = x - sunX;
                var offsetY = y - sunY;
                var distance = MathF.Sqrt(offsetX * offsetX + offsetY * offsetY);
                if (distance >= reach) {
                    continue;
                }

                // 圆心往外 24 像素是渐隐的边，不画成生硬的圆片。
                var index = (y * width + x) * 4;
                var current = new Rgb(pixels[index], pixels[index + 1], pixels[index + 2]);
                var color = Mix(current, palette.Sun, (reach - distance) / 24f);
                pixels[index] = color.R;
                pixels[index + 1] = color.G;
                pixels[index + 2] = color.B;
                pixels[index + 3] = byte.MaxValue;
            }
        }

        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Jpeg, 80);
        return data.ToArray();
    }

    private static Rgb Mix(Rgb from, Rgb to, float amount) {
        var t = Math.Clamp(amount, 0f, 1f);
        return new Rgb(
            (byte)MathF.Round(from.R + (to.R - from.R) * t),
            (byte)MathF.Round(from.G + (to.G - from.G) * t),
            (byte)MathF.Round(from.B + (to.B - from.B) * t));
    }
}
