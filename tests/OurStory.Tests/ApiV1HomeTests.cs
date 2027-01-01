// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Services.Heartbeats;
using OurStory.Services.Shop;
using OurStory.Web.Api.V1;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>首页聚合响应不能因个人模式或访客状态泄露互动能力，也不外发页面用不到的设置</summary>
public class ApiV1HomeTests {
    [Fact]
    public async Task 个人模式不签发心动令牌也不带出双人信息() {
        var site = new SiteSettings {
            PersonalMode = true,
            BoyName = "他",
            GirlName = "她",
            BoySentence = "他的一句话",
            GirlAvatar = "/uploads/girl.jpg",
            LoveLetters = ["一句情话"],
            LoveStartedAt = new DateTime(2024, 5, 20, 20, 0, 0, DateTimeKind.Unspecified)
        };

        var json = await JsonAsync(Build(site, "server-token", "一句情话", loveDays: 100, startedAt: 500));

        Assert.True(json.GetProperty("site").GetProperty("personalMode").GetBoolean());
        Assert.Equal(string.Empty, json.GetProperty("heartbeatToken").GetString());
        Assert.True(json.GetProperty("isGuest").GetBoolean());
        // 个人模式下站点对访客表现成「一个人的记录」，相恋天数、开始日期和双人信息都不能从接口里读到
        Assert.Equal(0, json.GetProperty("loveDays").GetInt32());
        Assert.Equal(0, json.GetProperty("loveStartedAtUnixMs").GetInt64());
        Assert.Equal(string.Empty, json.GetProperty("site").GetProperty("boyName").GetString());
        Assert.Equal(string.Empty, json.GetProperty("site").GetProperty("girlAvatar").GetString());
        Assert.Empty(json.GetProperty("site").GetProperty("loveLetters").EnumerateArray());
        // 塔罗在个人模式下照常可用，首页入口的状态不能被一起清掉
        Assert.Equal("今天还没抽牌", json.GetProperty("tarotStatus").GetString());
    }

    [Fact]
    public async Task 双人模式包含服务端令牌和站点时间戳() {
        var json = await JsonAsync(Build(new SiteSettings { BoyName = "阿明" }, "server-token", "一句情话", loveDays: 100, startedAt: 500));

        Assert.Equal("server-token", json.GetProperty("heartbeatToken").GetString());
        Assert.Equal("一句情话", json.GetProperty("loveLetter").GetString());
        Assert.Equal(100, json.GetProperty("loveDays").GetInt32());
        Assert.Equal(1000, json.GetProperty("nowUnixMs").GetInt64());
        Assert.Equal(500, json.GetProperty("loveStartedAtUnixMs").GetInt64());
        Assert.Equal("阿明", json.GetProperty("site").GetProperty("boyName").GetString());
        Assert.Equal("今天还没抽牌", json.GetProperty("tarotStatus").GetString());
    }

    [Fact]
    public async Task 站点信息只发首页用得到的字段() {
        var site = new SiteSettings {
            RewardVisit = 3,
            RewardHeartbeat = 2,
            ShopPriceMin = 5,
            ShopPriceMax = 500,
            HeartbeatDailyLimit = 99,
            MomentsPageSize = 10,
            CommentsRequireMail = true
        };

        var raw = (await JsonAsync(Build(site, string.Empty, string.Empty, loveDays: 0, startedAt: 0))).GetRawText();

        foreach (var hidden in new[] { "rewardVisit", "rewardHeartbeat", "shopPriceMin", "shopPriceMax", "heartbeatDailyLimit", "momentsPageSize", "commentsRequireMail" }) {
            Assert.DoesNotContain(hidden, raw, StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task 封面地址已经换算成缩略图() {
        var card = new MomentCard { Id = 1, Title = "海边", Slug = "sea", CoverUrl = "/uploads/2026/sea.jpg" };
        var wish = new ShopItemCard(4, "看海", "", "/uploads/wish.jpg", 20, false,
            ShopRedeemMode.Instant, ShopItemStatus.ListingExpired, UserRole.Boy, "阿明", null, null,
            new DateTime(2026, 12, 1), null, null, null);

        var json = await JsonAsync(Results.Json(ApiV1Home.Build(new SiteSettings(), [card], [], 1, 0, null, Today, 1, [wish],
            new HeartbeatSummary(), string.Empty, string.Empty, string.Empty, string.Empty, 0, 0, 0, Cover)));

        var moment = json.GetProperty("latestMoments")[0];
        Assert.Equal("/uploads/2026/sea.jpg", moment.GetProperty("coverUrl").GetString());
        Assert.Equal("/media/cover/2026/sea.jpg", moment.GetProperty("cover").GetString());

        var item = json.GetProperty("latestShopItems")[0];
        Assert.Equal("/media/cover/wish.jpg", item.GetProperty("cover").GetString());
        Assert.Equal("listingExpired", item.GetProperty("status").GetString());
        Assert.DoesNotContain("redeemMode", item.GetRawText(), StringComparison.Ordinal);
        Assert.DoesNotContain("buyerName", item.GetRawText(), StringComparison.Ordinal);
        // 没有「下一个日子」时是 null，不是缺字段
        Assert.Equal(JsonValueKind.Null, json.GetProperty("nextAnniversary").ValueKind);
    }

    [Fact]
    public async Task 首页带出下一个日子的预告() {
        var birthday = Item(4, "小子的生日", new DateOnly(2000, 8, 28), daysUntil: 12);
        var json = await JsonAsync(Results.Json(ApiV1Home.Build(new SiteSettings(), [], [], 0, 1, birthday, Today, 0, [],
            new HeartbeatSummary(), string.Empty, string.Empty, string.Empty, string.Empty, 0, 0, 0, Cover)));

        var next = json.GetProperty("nextAnniversary");
        Assert.Equal(4, next.GetProperty("id").GetInt32());
        Assert.Equal("小子的生日", next.GetProperty("title").GetString());
        Assert.Equal("/anniversaries/4", next.GetProperty("url").GetString());
        Assert.Equal(12, next.GetProperty("daysUntil").GetInt32());
        Assert.False(next.GetProperty("isToday").GetBoolean());
        // 「第几天」按站点时区的今天算，和纪念日页是同一个口径
        Assert.Equal(Today.DayNumber - new DateOnly(2000, 8, 28).DayNumber + 1, next.GetProperty("dayNumber").GetInt32());
    }

    [Fact]
    public void 下一个日子是还会再来的日子里最近的那个今天也算() {
        var today = Item(1, "相识", new DateOnly(2026, 12, 17), daysUntil: 0);
        var soon = Item(2, "生日", new DateOnly(2000, 8, 28), daysUntil: 12);
        var far = Item(3, "定好的婚期", new DateOnly(2027, 10, 1), repeatYearly: false, daysUntil: 280);
        var archived = Item(5, "已经过去的一次性日子", new DateOnly(2025, 1, 1), null, repeatYearly: false, archived: true);

        Assert.Same(today, ApiV1Anniversaries.Next([soon, far, archived, today]));
        Assert.Same(soon, ApiV1Anniversaries.Next([far, soon, archived]));
        // 只发生一次、还没到的日子也算「下一个」
        Assert.Same(far, ApiV1Anniversaries.Next([far, archived]));
        // 已经成为历史的一次性日子不会被当成「下一个」
        Assert.Null(ApiV1Anniversaries.Next([archived]));
        Assert.Null(ApiV1Anniversaries.Next([]));
        // 同一天的按标题排，顺序稳定
        var b = Item(6, "乙", new DateOnly(2020, 1, 1), daysUntil: 12);
        Assert.Same(soon, ApiV1Anniversaries.Next([b, soon]));
    }

    private static readonly DateOnly Today = new(2027, 1, 1);

    private static AnniversaryOccurrence Item(int id, string title, DateOnly original, int? daysUntil, bool repeatYearly = true, bool archived = false) =>
        new(id, title, string.Empty, string.Empty, string.Empty, AnniversaryKind.Custom, AnniversaryCalendarType.Solar,
            original, archived || daysUntil is null ? null : original.AddDays(daysUntil.Value), archived ? null : daysUntil, 0, repeatYearly, false, "我们");

    private static IResult Build(SiteSettings site, string token, string loveLetter, int loveDays, long startedAt) =>
        Results.Json(ApiV1Home.Build(site, [], [], 2, 1, null, Today, 0, [], new HeartbeatSummary(), token, loveLetter,
            "进行中", "今天还没抽牌", loveDays, 1000, startedAt, Cover));

    private static string Cover(string? url) => string.IsNullOrEmpty(url)
        ? string.Empty
        : url.Replace("/uploads/", "/media/cover/", StringComparison.Ordinal);

    private static async Task<JsonElement> JsonAsync(IResult result) {
        var context = new DefaultHttpContext();
        context.RequestServices = new ServiceCollection()
            .Configure<JsonOptions>(options => { })
            .AddLogging().BuildServiceProvider();
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        return JsonDocument.Parse(await reader.ReadToEndAsync()).RootElement;
    }
}
