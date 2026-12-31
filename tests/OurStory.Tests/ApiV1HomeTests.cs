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

        var json = await JsonAsync(Results.Json(ApiV1Home.Build(new SiteSettings(), [card], [], 1, 0, 1, [wish],
            new HeartbeatSummary(), string.Empty, string.Empty, string.Empty, string.Empty, 0, 0, 0, Cover)));

        var moment = json.GetProperty("latestMoments")[0];
        Assert.Equal("/uploads/2026/sea.jpg", moment.GetProperty("coverUrl").GetString());
        Assert.Equal("/media/cover/2026/sea.jpg", moment.GetProperty("cover").GetString());

        var item = json.GetProperty("latestShopItems")[0];
        Assert.Equal("/media/cover/wish.jpg", item.GetProperty("cover").GetString());
        Assert.Equal("listingExpired", item.GetProperty("status").GetString());
        Assert.DoesNotContain("redeemMode", item.GetRawText(), StringComparison.Ordinal);
        Assert.DoesNotContain("buyerName", item.GetRawText(), StringComparison.Ordinal);
    }

    private static IResult Build(SiteSettings site, string token, string loveLetter, int loveDays, long startedAt) =>
        Results.Json(ApiV1Home.Build(site, [], [], 2, 1, 0, [], new HeartbeatSummary(), token, loveLetter,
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
