// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.HeartPoints;
using OurStory.Services.Shop;
using OurStory.Services.Storage;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 心意商城的 v1 接口：谁能用、列表和仓库的形状、兑换和核销的各种结果、后台发布与预设。
/// 事务和状态机的细节在 ShopServiceTests。
/// </summary>
public sealed class ApiV1ShopTests : IAsyncDisposable {
    private readonly SqliteHarness _harness = SqliteHarness.Create();
    private readonly ShopService _shop;
    private readonly HeartPointService _heartPoints;
    private int _boyId;
    private int _girlId;

    public ApiV1ShopTests() {
        (_boyId, _girlId) = _harness.SeedCoupleAsync().GetAwaiter().GetResult();
        var clock = TestDoubles.Clock();
        var settings = new SettingsStub();
        _heartPoints = new HeartPointService(_harness.Db, settings, clock);
        _shop = new ShopService(_harness.Db, settings, _heartPoints, TestDoubles.Notifications(), clock);
    }

    [Fact]
    public async Task 访客看商城只有公开的心愿看不到仓库也不能操作() {
        var publicId = await Publish("一起看一次日出", price: 20, isPrivate: false);
        _ = await Publish("做一顿不放辣椒的晚饭", price: 30, isPrivate: true);

        var (page, status) = await SendAsync(await ApiV1Shop.PageAsync(Context(null), null, null, null, _shop, _heartPoints, Media()), null);

        Assert.Equal(200, status);
        var items = page.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("title").GetString() ?? string.Empty).ToArray();
        Assert.Equal(["一起看一次日出"], items);
        Assert.Equal("guest", page.GetProperty("myRole").GetString());
        Assert.Equal(0, page.GetProperty("balance").GetInt32());
        Assert.Equal(publicId, page.GetProperty("items")[0].GetProperty("id").GetInt32());
        Assert.Equal("listed", page.GetProperty("items")[0].GetProperty("status").GetString());
        Assert.Equal("上架中", page.GetProperty("items")[0].GetProperty("statusName").GetString());
        Assert.StartsWith("/media/cover/", page.GetProperty("items")[0].GetProperty("cover").GetString(), StringComparison.Ordinal);

        Assert.Equal(401, (await SendAsync(await ApiV1Shop.WarehouseAsync(Context(null), null, _shop, _heartPoints, Media()), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Shop.PurchaseAsync(Context(null), publicId, _shop, new AntiforgeryStub()), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Shop.UseAsync(Context(null), publicId, _shop, new AntiforgeryStub()), null)).Status);
    }

    [Fact]
    public async Task 自己发布的心愿不能自己兑换() {
        var id = await Publish("一起看一次日出");

        var (json, status) = await SendAsync(await ApiV1Shop.PurchaseAsync(Context(), id, _shop, new AntiforgeryStub()));

        Assert.Equal(400, status);
        Assert.Equal("自己发布的心愿不能自己兑换", json.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 心意不够时说得清清楚楚() {
        var id = await Publish("一起看一次日出", price: 20);

        var (json, status) = await SendAsync(await ApiV1Shop.PurchaseAsync(Context(_girlId), id, _shop, new AntiforgeryStub()), _girlId);

        Assert.Equal(400, status);
        Assert.Equal("心意还差一点，这件需要 20，你现在有 0。", json.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 兑换以后进仓库用掉以后要对方确认确认了才算完成() {
        var id = await Publish("一起看一次日出", price: 20);
        // 心意奖励每次最多 20（HeartPointRules.MaxReward），分两笔补上，免得被夹回一笔
        await Award(_girlId, 20, "seed-a");
        await Award(_girlId, 20, "seed-b");

        var (bought, boughtStatus) = await SendAsync(await ApiV1Shop.PurchaseAsync(Context(_girlId), id, _shop, new AntiforgeryStub()), _girlId);
        Assert.Equal(200, boughtStatus);
        Assert.True(bought.GetProperty("success").GetBoolean());
        Assert.Contains("已放入心愿仓库", bought.GetProperty("message").GetString());

        var (warehouse, _) = await SendAsync(await ApiV1Shop.WarehouseAsync(Context(_girlId), null, _shop, _heartPoints, Media()), _girlId);
        Assert.Equal(20, warehouse.GetProperty("balance").GetInt32());
        var holding = Assert.Single(warehouse.GetProperty("holdings").EnumerateArray());
        Assert.Equal("一起看一次日出", holding.GetProperty("title").GetString());
        Assert.Equal("redeemed", holding.GetProperty("status").GetString());
        Assert.Equal("可使用", holding.GetProperty("statusName").GetString());
        Assert.Equal(3, warehouse.GetProperty("ledger").GetProperty("totalCount").GetInt32());
        Assert.Equal(-20, warehouse.GetProperty("ledger").GetProperty("items")[0].GetProperty("changeAmount").GetInt32());

        // 默认是双方确认：先变成待履约，发布者确认后才完成
        var (used, usedStatus) = await SendAsync(await ApiV1Shop.UseAsync(Context(_girlId), id, _shop, new AntiforgeryStub()), _girlId);
        Assert.Equal(200, usedStatus);
        Assert.Contains("待对方确认", used.GetProperty("message").GetString());

        var pending = (await SendAsync(await ApiV1Shop.WarehouseAsync(Context(_girlId), null, _shop, _heartPoints, Media()), _girlId)).Json;
        Assert.Equal("pendingConfirm", pending.GetProperty("holdings")[0].GetProperty("status").GetString());
        var promises = (await SendAsync(await ApiV1Shop.WarehouseAsync(Context(), null, _shop, _heartPoints, Media()), _boyId)).Json;
        Assert.Equal("pendingConfirm", promises.GetProperty("promises")[0].GetProperty("status").GetString());

        // 发布者撤回：退回可以使用；再确认一次就是终态
        _ = await ApiV1Shop.CancelAsync(Context(), id, _shop, new AntiforgeryStub());
        _ = await ApiV1Shop.UseAsync(Context(_girlId), id, _shop, new AntiforgeryStub());
        var (confirmed, confirmedStatus) = await SendAsync(await ApiV1Shop.ConfirmAsync(Context(), id, _shop, new AntiforgeryStub()));
        Assert.Equal(200, confirmedStatus);
        Assert.Contains("已确认完成", confirmed.GetProperty("message").GetString());
        var final = (await SendAsync(await ApiV1Shop.WarehouseAsync(Context(_girlId), null, _shop, _heartPoints, Media()), _girlId)).Json;
        Assert.Equal("used", final.GetProperty("holdings")[0].GetProperty("status").GetString());
    }

    [Fact]
    public async Task 后台列表带着全部状态预设和两个人的余额发布也走同一套校验() {
        _ = await Publish("一起看一次日出", price: 20);
        _ = await Publish("做一顿不放辣椒的晚饭", price: 30, isPrivate: true);
        await Award(_boyId, 12, "seed-boy");

        var (json, status) = await SendAsync(await ApiV1Shop.AdminPageAsync(Context(), null, null, null, _shop, _heartPoints, Media()));

        Assert.Equal(200, status);
        Assert.Equal(2, json.GetProperty("totalCount").GetInt32());
        Assert.Equal("boy", json.GetProperty("balances")[0].GetProperty("role").GetString());
        Assert.Equal(12, json.GetProperty("balances")[0].GetProperty("balance").GetInt32());

        // 标题不能为空；价格超出范围按字段回
        var (noTitle, noTitleStatus) = await SendAsync(await ApiV1Shop.PublishAsync(Context(), new(" ", null, null, 20, false, "mutualConfirm", 30, 30, null), _shop, new AntiforgeryStub()));
        Assert.Equal(422, noTitleStatus);
        Assert.True(noTitle.GetProperty("errors").TryGetProperty("title", out _));
        var (badPrice, badPriceStatus) = await SendAsync(await ApiV1Shop.PublishAsync(Context(), new("一起看日出", null, null, 0, false, "mutualConfirm", 30, 30, null), _shop, new AntiforgeryStub()));
        Assert.Equal(422, badPriceStatus);
        Assert.True(badPrice.GetProperty("errors").TryGetProperty("price", out _));

        var (created, createdStatus) = await SendAsync(await ApiV1Shop.PublishAsync(Context(), new("牵手逛一圈旧书市集", "各挑一本送给对方", null, 15, false, "instant", 30, 30, null), _shop, new AntiforgeryStub()));
        Assert.Equal(201, createdStatus);
        Assert.True(created.GetProperty("success").GetBoolean());
        Assert.Contains("已经上架", created.GetProperty("message").GetString());

        // 立即使用的那件带着核销方式的中文名
        var after = (await SendAsync(await ApiV1Shop.AdminPageAsync(Context(), null, null, null, _shop, _heartPoints, Media()))).Json;
        var instant = after.GetProperty("items").EnumerateArray().First(item => item.GetProperty("title").GetString() == "牵手逛一圈旧书市集");
        Assert.Equal("instant", instant.GetProperty("redeemMode").GetString());
        Assert.Equal("立即使用", instant.GetProperty("redeemName").GetString());
    }

    [Fact]
    public async Task 预设能建能停能删() {
        var (created, createdStatus) = await SendAsync(await ApiV1Shop.CreatePresetAsync(Context(), new("电影之夜", "一起安安静静看完", null, "mutualConfirm", 10), _shop, new AntiforgeryStub()));
        Assert.Equal(201, createdStatus);
        var id = created.GetProperty("id").GetInt32();

        Assert.Equal(200, (await SendAsync(await ApiV1Shop.TogglePresetAsync(Context(), id, new(false), _shop, new AntiforgeryStub()))).Status);
        Assert.Equal(200, (await SendAsync(await ApiV1Shop.DeletePresetAsync(Context(), id, _shop, new AntiforgeryStub()))).Status);
        // 不存在的预设是 404
        Assert.Equal(404, (await SendAsync(await ApiV1Shop.DeletePresetAsync(Context(), 9999, _shop, new AntiforgeryStub()))).Status);
        // 没登录不能动预设
        Assert.Equal(401, (await SendAsync(await ApiV1Shop.CreatePresetAsync(Context(null), new("电影之夜", null, null, "mutualConfirm", 10), _shop, new AntiforgeryStub()), null)).Status);
    }

    public async ValueTask DisposeAsync() => await _harness.DisposeAsync();

    private async Task<int> Publish(string title, int price = 20, bool isPrivate = false) {
        var result = await _shop.PublishAsync(new ShopPublishModel {
            Title = title,
            Description = "描述",
            Price = price,
            IsPrivate = isPrivate,
            CoverUrl = "/uploads/demo/cover.jpg"
        }, _boyId);
        Assert.True(result.Success, result.Message);
        return _harness.Db.ShopItems.OrderByDescending(item => item.Id).First().Id;
    }

    private async Task Award(int userId, int amount, string sourceKey) {
        _ = await _heartPoints.AwardOnceAsync(userId, HeartPointReason.MomentPublished, sourceKey, amount, "测试心意");
    }

    private static MediaUrls Media() =>
        new(new StoragePaths("/data/uploads", "/data/thumbs", "/uploads"), TestDoubles.Configuration());

    private DefaultHttpContext Context(int? userId = -1) {
        var id = userId == -1 ? _boyId : userId;
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (id is > 0) {
            var identity = new GenericIdentity(id == _girlId ? "girl" : "boy", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, id.Value.ToString(CultureInfo.InvariantCulture)));
            identity.AddClaim(new Claim(ClaimTypes.Role, id == _girlId ? "Girl" : "Boy"));
            context.User = new ClaimsPrincipal(identity);
        }

        return context;
    }

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result, int? userId = null) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (userId is { } id && id > 0) {
            var identity = new GenericIdentity("member", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, id.ToString(CultureInfo.InvariantCulture)));
            identity.AddClaim(new Claim(ClaimTypes.Role, id == 11 ? "Girl" : "Boy"));
            context.User = new ClaimsPrincipal(identity);
        }
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        return (JsonDocument.Parse(await reader.ReadToEndAsync()).RootElement, context.Response.StatusCode);
    }

    private sealed class AntiforgeryStub : IAntiforgery {
        public bool Valid { get; init; } = true;

        public AntiforgeryTokenSet GetAndStoreTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");

        public AntiforgeryTokenSet GetTokens(HttpContext context) => GetAndStoreTokens(context);

        public Task<bool> IsRequestValidAsync(HttpContext context) => Task.FromResult(Valid);

        public Task ValidateRequestAsync(HttpContext context) =>
            Valid ? Task.CompletedTask : throw new AntiforgeryValidationException("invalid");

        public void SetCookieTokenAndHeader(HttpContext context) { }
    }
}
