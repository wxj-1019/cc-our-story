// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Services.Weather;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Net;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>天气 API 的双城契约、权限、防伪、限流、缓存头和无坐标隐私约束。</summary>
public sealed class ApiV1WeatherTests : IDisposable {
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ourstory-weather-api-" + Guid.NewGuid().ToString("n"));

    public ApiV1WeatherTests() => Directory.CreateDirectory(_root);

    [Fact]
    public async Task 匿名双城天气成功且响应含双方城市且无坐标或服务地址() {
        var context = Context();
        var service = new WeatherStub {
            Pair = new WeatherPairResult(
                WeatherResult.Success(Snapshot("北京")),
                WeatherResult.Success(Snapshot("深圳") with { Condition = WeatherCondition.Clear, ConditionText = "晴", Stale = true }))
        };
        var configuration = Configuration(new WeatherOptions {
            Enabled = true,
            DefaultCity = "上海",
            BoyCity = " 北京 ",
            GirlCity = "深圳",
            ForecastBaseUrl = "https://forecast.internal.example",
            GeocodingBaseUrl = "https://geo.internal.example"
        });

        var response = await SendAsync(context, await ApiV1Weather.DefaultAsync(context, service, configuration, SiteStub()));

        Assert.Equal(200, response.Status);
        Assert.Equal("private, no-store", response.CacheControl);
        Assert.True(response.Json.GetProperty("ok").GetBoolean());
        Assert.Equal("北京", response.Json.GetProperty("boyCity").GetString());
        Assert.Equal("深圳", response.Json.GetProperty("girlCity").GetString());
        Assert.Equal(
            ["boy", "boyCity", "girl", "girlCity", "ok"],
            response.Json.EnumerateObject().Select(property => property.Name).Order().ToArray());

        var boy = response.Json.GetProperty("boy");
        var girl = response.Json.GetProperty("girl");
        Assert.Equal("北京", boy.GetProperty("locationLabel").GetString());
        Assert.Equal("rain", boy.GetProperty("condition").GetString());
        Assert.Equal("subtle", boy.GetProperty("animationIntensity").GetString());
        Assert.Equal("07:20", boy.GetProperty("observedAtText").GetString());
        Assert.True(boy.GetProperty("nearbyEnabled").GetBoolean());
        Assert.False(boy.GetProperty("stale").GetBoolean());
        Assert.Equal("深圳", girl.GetProperty("locationLabel").GetString());
        Assert.Equal("clear", girl.GetProperty("condition").GetString());
        Assert.True(girl.GetProperty("stale").GetBoolean());

        AssertNoPrivateFields(response.Json);
        AssertNoPrivateFields(boy);
        AssertNoPrivateFields(girl);
        Assert.Equal(1, service.PairCalls);
        Assert.Equal(0, service.DefaultCalls);
    }

    [Fact]
    public async Task 旧配置只有默认城市时首页返回回退后的双方城市() {
        var context = Context();
        var service = new WeatherStub {
            Pair = new WeatherPairResult(
                WeatherResult.Success(Snapshot("上海, 中国")),
                WeatherResult.Success(Snapshot("上海, 中国")))
        };
        var configuration = Configuration(new WeatherOptions { Enabled = true, DefaultCity = " 上海, 中国 " });

        var response = await SendAsync(context, await ApiV1Weather.DefaultAsync(context, service, configuration, SiteStub()));

        Assert.Equal(200, response.Status);
        Assert.Equal("上海, 中国", response.Json.GetProperty("boyCity").GetString());
        Assert.Equal("上海, 中国", response.Json.GetProperty("girlCity").GetString());
        Assert.Equal("上海, 中国", response.Json.GetProperty("boy").GetProperty("locationLabel").GetString());
        Assert.Equal("上海, 中国", response.Json.GetProperty("girl").GetProperty("locationLabel").GetString());
    }

    [Fact]
    public async Task 真实天气服务下双城部分失败与旧配置回退贯通() {
        var calls = 0;
        var provider = new CityProviderStub((city, _) => {
            calls++;
            return Task.FromResult(city == "深圳" ? null : new WeatherFacts(
                8.5, 6.25, 72, 12.4, 61, WeatherCondition.Rain, "小雨", 1, true,
                DateTimeOffset.FromUnixTimeSeconds(1767223200)));
        });

        using var pairCache = new MemoryCache(new MemoryCacheOptions());
        var pairConfiguration = Configuration(new WeatherOptions { Enabled = true, BoyCity = "北京", GirlCity = "深圳" });
        var pairService = new WeatherService(pairCache, pairConfiguration, provider, TestDoubles.Time());
        var partialContext = Context();
        var partial = await SendAsync(
            partialContext, await ApiV1Weather.DefaultAsync(partialContext, pairService, pairConfiguration, SiteStub()));

        Assert.Equal(200, partial.Status);
        Assert.Equal("北京", partial.Json.GetProperty("boyCity").GetString());
        Assert.Equal("深圳", partial.Json.GetProperty("girlCity").GetString());
        Assert.Equal("北京", partial.Json.GetProperty("boy").GetProperty("locationLabel").GetString());
        Assert.Equal(JsonValueKind.Null, partial.Json.GetProperty("girl").ValueKind);

        calls = 0;
        using var legacyCache = new MemoryCache(new MemoryCacheOptions());
        var legacyConfiguration = Configuration(new WeatherOptions { Enabled = true, DefaultCity = " 上海 " });
        var legacyService = new WeatherService(legacyCache, legacyConfiguration, provider, TestDoubles.Time());
        var legacyContext = Context();
        var legacy = await SendAsync(
            legacyContext, await ApiV1Weather.DefaultAsync(legacyContext, legacyService, legacyConfiguration, SiteStub()));

        Assert.Equal(200, legacy.Status);
        Assert.Equal("上海", legacy.Json.GetProperty("boyCity").GetString());
        Assert.Equal("上海", legacy.Json.GetProperty("girlCity").GetString());
        Assert.Equal("上海", legacy.Json.GetProperty("boy").GetProperty("locationLabel").GetString());
        Assert.Equal("上海", legacy.Json.GetProperty("girl").GetProperty("locationLabel").GetString());
        Assert.Equal(1, calls);
    }

    [Fact]
    public async Task 部分失败时仍返回二零零且失败槽位为空并保留城市名() {
        var options = new WeatherOptions { Enabled = true, DefaultCity = "", BoyCity = "北京", GirlCity = "深圳" };

        // 女方不可用、男方成功：按钮和城市名仍可从 boyCity / girlCity 读取。
        var boyOnly = await SendPair(
            new WeatherPairResult(WeatherResult.Success(Snapshot("北京")), WeatherResult.Unavailable),
            options);
        Assert.Equal(200, boyOnly.Status);
        Assert.Equal("private, no-store", boyOnly.CacheControl);
        Assert.Equal("北京", boyOnly.Json.GetProperty("boyCity").GetString());
        Assert.Equal("深圳", boyOnly.Json.GetProperty("girlCity").GetString());
        Assert.Equal(JsonValueKind.Object, boyOnly.Json.GetProperty("boy").ValueKind);
        Assert.Equal(JsonValueKind.Null, boyOnly.Json.GetProperty("girl").ValueKind);
        AssertNoPrivateFields(boyOnly.Json);

        // 男方不可用、女方成功。
        var girlOnly = await SendPair(
            new WeatherPairResult(WeatherResult.Unavailable, WeatherResult.Success(Snapshot("深圳"))),
            options);
        Assert.Equal(200, girlOnly.Status);
        Assert.Equal("北京", girlOnly.Json.GetProperty("boyCity").GetString());
        Assert.Equal("深圳", girlOnly.Json.GetProperty("girlCity").GetString());
        Assert.Equal(JsonValueKind.Null, girlOnly.Json.GetProperty("boy").ValueKind);
        Assert.Equal(JsonValueKind.Object, girlOnly.Json.GetProperty("girl").ValueKind);

        // 空槽位禁用同样只把对应槽位置空；手改配置里城市为空的槽位仍返回解析后的空串。
        var girlDisabled = await SendPair(
            new WeatherPairResult(WeatherResult.Success(Snapshot("北京")), WeatherResult.Disabled),
            options);
        Assert.Equal(200, girlDisabled.Status);
        Assert.Equal("深圳", girlDisabled.Json.GetProperty("girlCity").GetString());
        Assert.Equal(JsonValueKind.Null, girlDisabled.Json.GetProperty("girl").ValueKind);

        var emptyGirl = await SendPair(
            new WeatherPairResult(WeatherResult.Success(Snapshot("北京")), WeatherResult.Disabled),
            new WeatherOptions { Enabled = true, BoyCity = "北京", GirlCity = "" });
        Assert.Equal(200, emptyGirl.Status);
        Assert.Equal("北京", emptyGirl.Json.GetProperty("boyCity").GetString());
        Assert.Equal(string.Empty, emptyGirl.Json.GetProperty("girlCity").GetString());
        Assert.Equal(JsonValueKind.Null, emptyGirl.Json.GetProperty("girl").ValueKind);
    }

    [Fact]
    public async Task 双方禁用返回二零四() {
        var context = Context();
        var service = new WeatherStub { Pair = new WeatherPairResult(WeatherResult.Disabled, WeatherResult.Disabled) };

        var response = await SendAsync(context, await ApiV1Weather.DefaultAsync(context, service, Configuration(), SiteStub()));

        Assert.Equal(204, response.Status);
        Assert.Equal("private, no-store", response.CacheControl);
        Assert.Equal(JsonValueKind.Undefined, response.Json.ValueKind);
        Assert.Equal(1, service.PairCalls);
        Assert.Equal(0, service.DefaultCalls);
    }

    [Fact]
    public async Task 没有成功且至少一方不可用返回五零三() {
        foreach (var pair in new[] {
            new WeatherPairResult(WeatherResult.Unavailable, WeatherResult.Unavailable),
            new WeatherPairResult(WeatherResult.Disabled, WeatherResult.Unavailable),
            new WeatherPairResult(WeatherResult.Unavailable, WeatherResult.Disabled)
        }) {
            var response = await SendPair(pair, Enabled());

            Assert.Equal(503, response.Status);
            Assert.Equal("private, no-store", response.CacheControl);
            Assert.False(response.Json.GetProperty("ok").GetBoolean());
            Assert.Equal(JsonValueKind.Null, response.Json.GetProperty("errors").ValueKind);
            AssertNoPrivateFields(response.Json);
        }
    }

    [Fact]
    public async Task 陈旧天气仍然是成功响应并明确标记() {
        var context = Context();
        var service = new WeatherStub {
            Pair = new WeatherPairResult(
                WeatherResult.Success(Snapshot("上海") with { Stale = true }),
                WeatherResult.Unavailable)
        };

        var response = await SendAsync(context, await ApiV1Weather.DefaultAsync(context, service, Configuration(Enabled()), SiteStub()));

        Assert.Equal(200, response.Status);
        Assert.True(response.Json.GetProperty("boy").GetProperty("stale").GetBoolean());
        Assert.Equal("2026-01-01T00:00:00+00:00", response.Json.GetProperty("boy").GetProperty("fetchedAt").GetString());
        Assert.Equal(JsonValueKind.Null, response.Json.GetProperty("girl").ValueKind);
    }

    [Fact]
    public async Task 附近天气防伪失败时不能调用服务() {
        var context = Context();
        var service = new WeatherStub();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var limiter = new NearbyWeatherLimiter(cache, TestDoubles.Time());

        var response = await SendAsync(context, await ApiV1Weather.NearbyAsync(
            context,
            new ApiV1Weather.NearbyRequest(31.230416, 121.473701),
            service,
            Configuration(Enabled()),
            new AntiforgeryStub { Valid = false },
            limiter));

        Assert.Equal(400, response.Status);
        Assert.Equal(0, service.NearbyCalls);
    }

    [Fact]
    public async Task 附近天气成功但序列化不回显原始精确坐标() {
        var context = Context();
        var service = new WeatherStub { Nearby = WeatherResult.Success(Snapshot("附近")) };
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var limiter = new NearbyWeatherLimiter(cache, TestDoubles.Time());

        var response = await SendAsync(context, await ApiV1Weather.NearbyAsync(
            context,
            new ApiV1Weather.NearbyRequest(31.230416, 121.473701),
            service,
            Configuration(Enabled()),
            new AntiforgeryStub(),
            limiter));

        Assert.Equal(200, response.Status);
        Assert.Equal(1, service.NearbyCalls);
        Assert.Equal(31.230416, service.Latitude);
        Assert.DoesNotContain("31.230416", response.Json.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain("121.473701", response.Json.ToString(), StringComparison.Ordinal);
        Assert.Equal("附近", response.Json.GetProperty("locationLabel").GetString());
    }

    [Fact]
    public async Task 非法坐标返回字段错误且不泄露输入值() {
        var context = Context();
        var service = new WeatherStub { Nearby = WeatherResult.Invalid };
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var limiter = new NearbyWeatherLimiter(cache, TestDoubles.Time());

        var response = await SendAsync(context, await ApiV1Weather.NearbyAsync(
            context,
            new ApiV1Weather.NearbyRequest(999, 121.473701),
            service,
            Configuration(Enabled()),
            new AntiforgeryStub(),
            limiter));

        Assert.Equal(422, response.Status);
        Assert.True(response.Json.GetProperty("errors").TryGetProperty("latitude", out _));
        Assert.DoesNotContain("999", response.Json.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain("121.473701", response.Json.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task 超过附近天气额度返回四二九和重试头() {
        var context = Context();
        var service = new WeatherStub { Nearby = WeatherResult.Success(Snapshot("附近")) };
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var limiter = new NearbyWeatherLimiter(cache, TestDoubles.Time());
        for (var attempt = 0; attempt < 30; attempt++) {
            Assert.True(limiter.TryAcquire("192.0.2.1", out _));
        }

        var response = await SendAsync(context, await ApiV1Weather.NearbyAsync(
            context,
            new ApiV1Weather.NearbyRequest(31.2, 121.5),
            service,
            Configuration(Enabled()),
            new AntiforgeryStub(),
            limiter));

        Assert.Equal(429, response.Status);
        Assert.Equal("60", response.RetryAfter);
        Assert.Equal(0, service.NearbyCalls);
    }

    [Fact]
    public async Task 后台设置只给成员且返回三项城市不含服务地址() {
        var configuration = Configuration(new WeatherOptions {
            Enabled = true,
            DefaultCity = "上海",
            BoyCity = "北京",
            GirlCity = "",
            ForecastBaseUrl = "https://forecast.internal.example",
            GeocodingBaseUrl = "https://geo.internal.example"
        });

        var anonymous = Context(null);
        var denied = await ApiV1Weather.SettingsAsync(anonymous, configuration, SiteStub());
        Assert.Equal(401, await StatusAsync(anonymous, denied));
        Assert.Equal("private, no-store", anonymous.Response.Headers.CacheControl.ToString());

        foreach (var role in new[] { UserRole.Boy, UserRole.Girl }) {
            var context = Context(role);
            var response = await SendAsync(context, await ApiV1Weather.SettingsAsync(context, configuration, SiteStub()));

            Assert.Equal(200, response.Status);
            Assert.Equal("private, no-store", response.CacheControl);
            Assert.Equal("上海", response.Json.GetProperty("defaultCity").GetString());
            Assert.Equal("北京", response.Json.GetProperty("boyCity").GetString());
            Assert.Equal(string.Empty, response.Json.GetProperty("girlCity").GetString());
            Assert.True(response.Json.GetProperty("isUsable").GetBoolean());
            AssertNoPrivateFields(response.Json);
            Assert.DoesNotContain("internal.example", response.Json.ToString(), StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task 后台保存会清理三项城市空白并写回全部三项() {
        var configuration = Configuration(new WeatherOptions {
            DefaultCity = "旧默认",
            BoyCity = "旧男",
            GirlCity = "旧女"
        });
        var context = Context(UserRole.Boy);

        var response = await SendAsync(context, await ApiV1Weather.SaveSettingsAsync(
            context,
            new ApiV1Weather.SettingsRequest(true, "  杭州, 中国  ", " 北京 ", " 深圳 ", false, false, "standard"),
            configuration,
            SiteStub(),
            new AntiforgeryStub()));

        Assert.Equal(200, response.Status);
        Assert.True(configuration.Weather.Enabled);
        Assert.Equal("杭州, 中国", configuration.Weather.DefaultCity);
        Assert.Equal("北京", configuration.Weather.BoyCity);
        Assert.Equal("深圳", configuration.Weather.GirlCity);
        Assert.False(configuration.Weather.AmbientEnabled);
        Assert.False(configuration.Weather.NearbyEnabled);
        Assert.Equal(WeatherAnimationIntensity.Standard, configuration.Weather.AnimationIntensity);

        var persisted = new ConfigurationStore(_root).Load(_ => null).Configuration.Weather;
        Assert.Equal("杭州, 中国", persisted.DefaultCity);
        Assert.Equal("北京", persisted.BoyCity);
        Assert.Equal("深圳", persisted.GirlCity);

        var readContext = Context(UserRole.Boy);
        var readBack = await SendAsync(readContext, await ApiV1Weather.SettingsAsync(readContext, configuration, SiteStub()));
        Assert.Equal("北京", readBack.Json.GetProperty("boyCity").GetString());
        Assert.Equal("深圳", readBack.Json.GetProperty("girlCity").GetString());
        Assert.True(readBack.Json.GetProperty("isUsable").GetBoolean());
    }

    [Fact]
    public async Task 旧双人配置只填默认城市即可保存并回退双方城市() {
        var configuration = Configuration();

        var personalContext = Context(UserRole.Boy);
        var personal = await SendAsync(personalContext, await ApiV1Weather.SaveSettingsAsync(
            personalContext,
            new ApiV1Weather.SettingsRequest(true, " 上海 ", null, null, true, true, "subtle"),
            configuration,
            SiteStub(),
            new AntiforgeryStub()));
        Assert.Equal(200, personal.Status);
        Assert.Equal("上海", configuration.Weather.DefaultCity);
        Assert.Equal(string.Empty, configuration.Weather.BoyCity);
        Assert.Equal(string.Empty, configuration.Weather.GirlCity);
        Assert.True(configuration.Weather.IsUsable);
        Assert.Equal("上海", configuration.Weather.ResolvedBoyCity);
        Assert.Equal("上海", configuration.Weather.ResolvedGirlCity);

        // 旧前端不带 boyCity/girlCity 字段（反序列化为 null）也能继续保存旧配置。
        var legacyContext = Context(UserRole.Boy);
        var legacy = await SendAsync(legacyContext, await ApiV1Weather.SaveSettingsAsync(
            legacyContext,
            new ApiV1Weather.SettingsRequest(true, " 成都 ", null, null, true, true, "subtle"),
            configuration,
            SiteStub(),
            new AntiforgeryStub()));
        Assert.Equal(200, legacy.Status);
        Assert.Equal("成都", configuration.Weather.DefaultCity);
        Assert.Equal(string.Empty, configuration.Weather.BoyCity);
        Assert.Equal(string.Empty, configuration.Weather.GirlCity);
        Assert.True(configuration.Weather.IsUsable);
    }

    [Fact]
    public async Task 启用且默认城市为空时双方城市分别必填并对应各自错误键() {
        var configuration = Configuration(Enabled());

        // 两方都空：报 boyCity / girlCity，不报 defaultCity。
        var bothContext = Context(UserRole.Boy);
        var both = await SendAsync(bothContext, await ApiV1Weather.SaveSettingsAsync(
            bothContext,
            new ApiV1Weather.SettingsRequest(true, "  ", " ", " ", true, true, "subtle"),
            configuration,
            SiteStub(),
            new AntiforgeryStub()));
        Assert.Equal(422, both.Status);
        Assert.Equal("private, no-store", both.CacheControl);
        var bothErrors = both.Json.GetProperty("errors");
        Assert.True(bothErrors.TryGetProperty("boyCity", out _));
        Assert.True(bothErrors.TryGetProperty("girlCity", out _));
        Assert.False(bothErrors.TryGetProperty("defaultCity", out _));

        // 只缺一方时只报对应的一方。
        var missingBoy = await SendSettings(configuration, new ApiV1Weather.SettingsRequest(true, "", " ", "深圳", true, true, "subtle"));
        Assert.Equal(422, missingBoy.Status);
        Assert.True(missingBoy.Json.GetProperty("errors").TryGetProperty("boyCity", out _));
        Assert.False(missingBoy.Json.GetProperty("errors").TryGetProperty("girlCity", out _));
        Assert.False(missingBoy.Json.GetProperty("errors").TryGetProperty("defaultCity", out _));

        var missingGirl = await SendSettings(configuration, new ApiV1Weather.SettingsRequest(true, "", "北京", null, true, true, "subtle"));
        Assert.Equal(422, missingGirl.Status);
        Assert.False(missingGirl.Json.GetProperty("errors").TryGetProperty("boyCity", out _));
        Assert.True(missingGirl.Json.GetProperty("errors").TryGetProperty("girlCity", out _));
        Assert.False(missingGirl.Json.GetProperty("errors").TryGetProperty("defaultCity", out _));

        // 校验失败不能污染原配置。
        Assert.Equal("上海", configuration.Weather.DefaultCity);
        Assert.Equal(string.Empty, configuration.Weather.BoyCity);
        Assert.Equal(string.Empty, configuration.Weather.GirlCity);

        // 双城都填上后即使默认城市留空也可保存。
        var valid = await SendSettings(configuration, new ApiV1Weather.SettingsRequest(true, "", " 北京 ", " 上海 ", true, true, "subtle"));
        Assert.Equal(200, valid.Status);
        Assert.Equal(string.Empty, configuration.Weather.DefaultCity);
        Assert.Equal("北京", configuration.Weather.BoyCity);
        Assert.Equal("上海", configuration.Weather.GirlCity);
        Assert.True(configuration.Weather.IsUsable);
    }

    [Fact]
    public async Task 三项城市各限制一百二十字且关闭时允许全空() {
        var configuration = Configuration();

        foreach (var (field, request) in new[] {
            ("defaultCity", new ApiV1Weather.SettingsRequest(true, new string('甲', 121), "北京", "深圳", true, true, "subtle")),
            ("boyCity", new ApiV1Weather.SettingsRequest(true, "上海", "  " + new string('乙', 121) + "  ", "深圳", true, true, "subtle")),
            ("girlCity", new ApiV1Weather.SettingsRequest(true, "上海", "北京", new string('丙', 121), true, true, "subtle"))
        }) {
            var response = await SendSettings(configuration, request);
            Assert.Equal(422, response.Status);
            var errors = response.Json.GetProperty("errors");
            Assert.True(errors.TryGetProperty(field, out _));
            Assert.Single(errors.EnumerateObject());
            Assert.Equal(string.Empty, configuration.Weather.BoyCity);
        }

        // 去空白后正好 120 字可通过。
        var exact = new string('丁', 120);
        var ok = await SendSettings(configuration, new ApiV1Weather.SettingsRequest(true, " " + exact + " ", exact, exact, true, true, "subtle"));
        Assert.Equal(200, ok.Status);
        Assert.Equal(exact, configuration.Weather.DefaultCity);
        Assert.Equal(exact, configuration.Weather.BoyCity);
        Assert.Equal(exact, configuration.Weather.GirlCity);

        // 关闭天气时三项都留空也可保存。
        var off = await SendSettings(configuration, new ApiV1Weather.SettingsRequest(false, null, null, "", true, true, "subtle"));
        Assert.Equal(200, off.Status);
        Assert.False(configuration.Weather.Enabled);
        Assert.Equal(string.Empty, configuration.Weather.DefaultCity);
        Assert.Equal(string.Empty, configuration.Weather.BoyCity);
        Assert.Equal(string.Empty, configuration.Weather.GirlCity);
        Assert.False(configuration.Weather.IsUsable);
    }

    [Fact]
    public async Task 后台保存保留权限与防伪校验且拒绝时不改配置() {
        var configuration = Configuration(Enabled());
        var request = new ApiV1Weather.SettingsRequest(true, "杭州", "北京", "深圳", true, true, "subtle");

        var anonymous = Context(null);
        var denied = await ApiV1Weather.SaveSettingsAsync(anonymous, request, configuration, SiteStub(), new AntiforgeryStub());
        Assert.Equal(401, await StatusAsync(anonymous, denied));
        Assert.Equal("private, no-store", anonymous.Response.Headers.CacheControl.ToString());

        var csrfContext = Context(UserRole.Boy);
        var rejected = await SendAsync(csrfContext, await ApiV1Weather.SaveSettingsAsync(
            csrfContext, request, configuration, SiteStub(), new AntiforgeryStub { Valid = false }));
        Assert.Equal(400, rejected.Status);
        Assert.Equal("private, no-store", rejected.CacheControl);

        Assert.True(configuration.Weather.Enabled);
        Assert.Equal("上海", configuration.Weather.DefaultCity);
        Assert.Equal(string.Empty, configuration.Weather.BoyCity);
        Assert.Equal(string.Empty, configuration.Weather.GirlCity);
    }

    [Fact]
    public async Task 个人模式残留双城时只调默认天气且响应不泄露旧城市() {
        var context = Context();
        var service = new WeatherStub {
            Default = WeatherResult.Success(Snapshot("上海, 中国")),
            Pair = new WeatherPairResult(
                WeatherResult.Success(Snapshot("北京")),
                WeatherResult.Success(Snapshot("深圳")))
        };
        var configuration = Configuration(new WeatherOptions {
            Enabled = true,
            DefaultCity = "  上海, 中国  ",
            BoyCity = "北京",
            GirlCity = "深圳",
            ForecastBaseUrl = "https://forecast.internal.example",
            GeocodingBaseUrl = "https://geo.internal.example"
        });

        var response = await SendAsync(context, await ApiV1Weather.DefaultAsync(
            context, service, configuration, SiteStub(personalMode: true)));

        Assert.Equal(200, response.Status);
        Assert.Equal("private, no-store", response.CacheControl);
        Assert.True(response.Json.GetProperty("ok").GetBoolean());
        Assert.Equal("上海, 中国", response.Json.GetProperty("boyCity").GetString());
        Assert.Equal(string.Empty, response.Json.GetProperty("girlCity").GetString());
        Assert.Equal(JsonValueKind.Null, response.Json.GetProperty("girl").ValueKind);
        Assert.Equal(
            ["boy", "boyCity", "girl", "girlCity", "ok"],
            response.Json.EnumerateObject().Select(property => property.Name).Order().ToArray());

        var boy = response.Json.GetProperty("boy");
        Assert.Equal(JsonValueKind.Object, boy.ValueKind);
        Assert.Equal("上海, 中国", boy.GetProperty("locationLabel").GetString());
        Assert.Equal("rain", boy.GetProperty("condition").GetString());
        Assert.Equal("subtle", boy.GetProperty("animationIntensity").GetString());
        AssertNoPrivateFields(response.Json);
        AssertNoPrivateFields(boy);

        var raw = response.Json.GetRawText();
        Assert.DoesNotContain("北京", raw, StringComparison.Ordinal);
        Assert.DoesNotContain("深圳", raw, StringComparison.Ordinal);
        Assert.DoesNotContain("internal.example", raw, StringComparison.Ordinal);
        Assert.Equal(1, service.DefaultCalls);
        Assert.Equal(0, service.PairCalls);
    }

    [Fact]
    public async Task 真实天气服务下个人模式只请求默认城市() {
        var requested = new List<string>();
        var provider = new CityProviderStub((city, _) => {
            requested.Add(city);
            return Task.FromResult<WeatherFacts?>(new WeatherFacts(
                18.5, 16.25, 72, 12.4, 61, WeatherCondition.Rain, "小雨", 1, true,
                DateTimeOffset.FromUnixTimeSeconds(1767223200)));
        });

        using var cache = new MemoryCache(new MemoryCacheOptions());
        var configuration = Configuration(new WeatherOptions {
            Enabled = true,
            DefaultCity = " 上海 ",
            BoyCity = "北京",
            GirlCity = "深圳"
        });
        var service = new WeatherService(cache, configuration, provider, TestDoubles.Time());
        var context = Context();

        var response = await SendAsync(context, await ApiV1Weather.DefaultAsync(
            context, service, configuration, SiteStub(personalMode: true)));

        Assert.Equal(200, response.Status);
        Assert.Equal("上海", response.Json.GetProperty("boyCity").GetString());
        Assert.Equal(string.Empty, response.Json.GetProperty("girlCity").GetString());
        Assert.Equal(JsonValueKind.Null, response.Json.GetProperty("girl").ValueKind);
        Assert.Equal("上海", response.Json.GetProperty("boy").GetProperty("locationLabel").GetString());
        Assert.Equal(["上海"], requested);
    }

    [Fact]
    public async Task 个人模式按请求读取模式切换不缓存() {
        var site = new SiteSettings { PersonalMode = true };
        var settings = new SettingsStub(site);
        var service = new WeatherStub {
            Default = WeatherResult.Success(Snapshot("上海")),
            Pair = new WeatherPairResult(WeatherResult.Success(Snapshot("北京")), WeatherResult.Success(Snapshot("深圳")))
        };
        var configuration = Configuration(new WeatherOptions {
            Enabled = true, DefaultCity = "上海", BoyCity = "北京", GirlCity = "深圳"
        });

        var firstContext = Context();
        var first = await SendAsync(firstContext, await ApiV1Weather.DefaultAsync(firstContext, service, configuration, settings));
        Assert.Equal("上海", first.Json.GetProperty("boyCity").GetString());
        Assert.Equal(0, service.PairCalls);

        site.PersonalMode = false;
        var secondContext = Context();
        var second = await SendAsync(secondContext, await ApiV1Weather.DefaultAsync(secondContext, service, configuration, settings));
        Assert.Equal("北京", second.Json.GetProperty("boyCity").GetString());
        Assert.Equal("深圳", second.Json.GetProperty("girlCity").GetString());
        Assert.Equal(1, service.DefaultCalls);
        Assert.Equal(1, service.PairCalls);
    }

    [Fact]
    public async Task 个人模式默认天气禁用返回二零四且不回退双人() {
        var service = new WeatherStub {
            Default = WeatherResult.Disabled,
            Pair = new WeatherPairResult(WeatherResult.Success(Snapshot("北京")), WeatherResult.Success(Snapshot("深圳")))
        };
        var configuration = Configuration(new WeatherOptions {
            Enabled = true, DefaultCity = "上海", BoyCity = "北京", GirlCity = "深圳"
        });
        var context = Context();

        var response = await SendAsync(context, await ApiV1Weather.DefaultAsync(
            context, service, configuration, SiteStub(personalMode: true)));

        Assert.Equal(204, response.Status);
        Assert.Equal("private, no-store", response.CacheControl);
        Assert.Equal(JsonValueKind.Undefined, response.Json.ValueKind);
        Assert.Equal(1, service.DefaultCalls);
        Assert.Equal(0, service.PairCalls);
    }

    [Fact]
    public async Task 个人模式默认天气不可用返回五零三且不回退双人() {
        var service = new WeatherStub {
            Default = WeatherResult.Unavailable,
            Pair = new WeatherPairResult(WeatherResult.Success(Snapshot("北京")), WeatherResult.Success(Snapshot("深圳")))
        };
        var configuration = Configuration(new WeatherOptions {
            Enabled = true, DefaultCity = "上海", BoyCity = "北京", GirlCity = "深圳"
        });
        var context = Context();

        var response = await SendAsync(context, await ApiV1Weather.DefaultAsync(
            context, service, configuration, SiteStub(personalMode: true)));

        Assert.Equal(503, response.Status);
        Assert.Equal("private, no-store", response.CacheControl);
        Assert.False(response.Json.GetProperty("ok").GetBoolean());
        Assert.Equal(JsonValueKind.Null, response.Json.GetProperty("errors").ValueKind);
        AssertNoPrivateFields(response.Json);
        Assert.Equal(1, service.DefaultCalls);
        Assert.Equal(0, service.PairCalls);
    }

    [Fact]
    public async Task 个人模式后台可用性只看启用与默认城市() {
        var personal = SiteStub(personalMode: true);

        // 旧 BoyCity 非空但 DefaultCity 为空白时，个人模式不能按回退后的 ResolvedBoyCity 假报可用。
        var emptyDefaultConfig = Configuration(new WeatherOptions {
            Enabled = true, DefaultCity = "   ", BoyCity = "北京", GirlCity = "深圳"
        });
        Assert.True(emptyDefaultConfig.Weather.IsUsable);
        var emptyContext = Context(UserRole.Boy);
        var emptyDefault = await SendAsync(emptyContext, await ApiV1Weather.SettingsAsync(emptyContext, emptyDefaultConfig, personal));
        Assert.Equal(200, emptyDefault.Status);
        Assert.False(emptyDefault.Json.GetProperty("isUsable").GetBoolean());
        Assert.Equal("   ", emptyDefault.Json.GetProperty("defaultCity").GetString());
        Assert.Equal("北京", emptyDefault.Json.GetProperty("boyCity").GetString());
        Assert.Equal("深圳", emptyDefault.Json.GetProperty("girlCity").GetString());

        // 默认城市去空白后非空即可用。
        var usableConfig = Configuration(new WeatherOptions {
            Enabled = true, DefaultCity = " 上海 ", BoyCity = "", GirlCity = ""
        });
        var usableContext = Context(UserRole.Boy);
        var usable = await SendAsync(usableContext, await ApiV1Weather.SettingsAsync(usableContext, usableConfig, personal));
        Assert.True(usable.Json.GetProperty("isUsable").GetBoolean());

        // 未启用即使默认城市非空也不可用。
        var disabledConfig = Configuration(new WeatherOptions {
            Enabled = false, DefaultCity = "上海", BoyCity = "北京", GirlCity = "深圳"
        });
        var disabledContext = Context(UserRole.Boy);
        var disabled = await SendAsync(disabledContext, await ApiV1Weather.SettingsAsync(disabledContext, disabledConfig, personal));
        Assert.False(disabled.Json.GetProperty("isUsable").GetBoolean());

        // 双人模式继续沿用 options.IsUsable 的回退规则。
        var pairContext = Context(UserRole.Boy);
        var pairUsable = await SendAsync(pairContext, await ApiV1Weather.SettingsAsync(pairContext, emptyDefaultConfig, SiteStub()));
        Assert.True(pairUsable.Json.GetProperty("isUsable").GetBoolean());
    }

    [Fact]
    public async Task 个人模式空默认城市即使旧男城非空保存也四二二且错误只有默认城市() {
        var configuration = Configuration(new WeatherOptions {
            Enabled = false, DefaultCity = "原默认", BoyCity = "北京", GirlCity = "深圳"
        });
        Assert.True(configuration.Update(_ => { }, out _));

        // 请求里 boy/girl 都填了（双人模式下会成功回退），个人模式仍只认 defaultCity。
        var withBoyGirl = await SendSettings(
            configuration,
            new ApiV1Weather.SettingsRequest(true, "  ", "北京", "深圳", true, true, "subtle"),
            personalMode: true);
        AssertOnlyDefaultCityError(withBoyGirl);

        // 请求不带 boy/girl 时也只报 defaultCity，不能报 boyCity/girlCity。
        var withoutBoyGirl = await SendSettings(
            configuration,
            new ApiV1Weather.SettingsRequest(true, null, null, null, true, true, "subtle"),
            personalMode: true);
        AssertOnlyDefaultCityError(withoutBoyGirl);

        // 校验失败不能污染内存或落盘配置。
        Assert.False(configuration.Weather.Enabled);
        Assert.Equal("原默认", configuration.Weather.DefaultCity);
        Assert.Equal("北京", configuration.Weather.BoyCity);
        Assert.Equal("深圳", configuration.Weather.GirlCity);
        var persisted = new ConfigurationStore(_root).Load(_ => null).Configuration.Weather;
        Assert.False(persisted.Enabled);
        Assert.Equal("原默认", persisted.DefaultCity);
        Assert.Equal("北京", persisted.BoyCity);
        Assert.Equal("深圳", persisted.GirlCity);

        // 个人模式未启用天气时允许默认城市留空。
        var off = await SendSettings(
            configuration,
            new ApiV1Weather.SettingsRequest(false, " ", null, null, true, true, "subtle"),
            personalMode: true);
        Assert.Equal(200, off.Status);
        Assert.False(configuration.Weather.Enabled);
        Assert.Equal(string.Empty, configuration.Weather.DefaultCity);
        Assert.Equal("北京", configuration.Weather.BoyCity);
        Assert.Equal("深圳", configuration.Weather.GirlCity);
    }

    [Fact]
    public async Task 个人模式保存只写默认城市并落盘保留旧双城记忆() {
        var configuration = Configuration(new WeatherOptions {
            Enabled = false, DefaultCity = "旧默认", BoyCity = "北京", GirlCity = "深圳"
        });
        var context = Context(UserRole.Boy);

        var response = await SendAsync(context, await ApiV1Weather.SaveSettingsAsync(
            context,
            new ApiV1Weather.SettingsRequest(true, "  杭州, 中国  ", null, "  ", true, false, "standard"),
            configuration,
            SiteStub(personalMode: true),
            new AntiforgeryStub()));

        Assert.Equal(200, response.Status);
        Assert.True(configuration.Weather.Enabled);
        Assert.Equal("杭州, 中国", configuration.Weather.DefaultCity);
        Assert.Equal("北京", configuration.Weather.BoyCity);
        Assert.Equal("深圳", configuration.Weather.GirlCity);
        Assert.False(configuration.Weather.NearbyEnabled);
        Assert.Equal(WeatherAnimationIntensity.Standard, configuration.Weather.AnimationIntensity);

        var persisted = new ConfigurationStore(_root).Load(_ => null).Configuration.Weather;
        Assert.Equal("杭州, 中国", persisted.DefaultCity);
        Assert.Equal("北京", persisted.BoyCity);
        Assert.Equal("深圳", persisted.GirlCity);

        // 切回双人模式后旧 BoyCity/GirlCity 记忆仍在，双人首页继续按双人规则取双城。
        var pairContext = Context(UserRole.Boy);
        var pairSettings = await SendAsync(pairContext, await ApiV1Weather.SettingsAsync(
            pairContext, configuration, SiteStub(personalMode: false)));
        Assert.Equal("北京", pairSettings.Json.GetProperty("boyCity").GetString());
        Assert.Equal("深圳", pairSettings.Json.GetProperty("girlCity").GetString());
        Assert.True(pairSettings.Json.GetProperty("isUsable").GetBoolean());

        // 双人模式保存仍按请求写回 boy/girl（不被个人模式保留逻辑误伤）。
        var pairSave = await SendSettings(
            configuration,
            new ApiV1Weather.SettingsRequest(true, "杭州, 中国", "广州", "成都", true, false, "standard"));
        Assert.Equal(200, pairSave.Status);
        Assert.Equal("广州", configuration.Weather.BoyCity);
        Assert.Equal("成都", configuration.Weather.GirlCity);
    }

    [Fact]
    public async Task 个人模式城市长度与动画强度校验不变() {
        var configuration = Configuration(new WeatherOptions {
            DefaultCity = "旧默认", BoyCity = "北京", GirlCity = "深圳"
        });

        foreach (var (field, request) in new[] {
            ("defaultCity", new ApiV1Weather.SettingsRequest(true, new string('甲', 121), null, null, true, true, "subtle")),
            ("boyCity", new ApiV1Weather.SettingsRequest(true, "上海", new string('乙', 121), null, true, true, "subtle")),
            ("girlCity", new ApiV1Weather.SettingsRequest(true, "上海", null, new string('丙', 121), true, true, "subtle")),
            ("animationIntensity", new ApiV1Weather.SettingsRequest(true, "上海", null, null, true, true, "loud"))
        }) {
            var response = await SendSettings(configuration, request, personalMode: true);
            Assert.Equal(422, response.Status);
            var errors = response.Json.GetProperty("errors");
            Assert.Single(errors.EnumerateObject());
            Assert.True(errors.TryGetProperty(field, out _));
        }

        Assert.Equal("北京", configuration.Weather.BoyCity);
        Assert.Equal("深圳", configuration.Weather.GirlCity);
    }

    private static void AssertOnlyDefaultCityError(Response response) {
        Assert.Equal(422, response.Status);
        Assert.Equal("private, no-store", response.CacheControl);
        Assert.False(response.Json.GetProperty("ok").GetBoolean());
        var errors = response.Json.GetProperty("errors");
        var only = Assert.Single(errors.EnumerateObject());
        Assert.Equal("defaultCity", only.Name);
        Assert.False(string.IsNullOrWhiteSpace(only.Value.GetString()));
    }

    private async Task<Response> SendPair(WeatherPairResult pair, WeatherOptions options) {
        var context = Context();
        var service = new WeatherStub { Pair = pair };
        return await SendAsync(context, await ApiV1Weather.DefaultAsync(context, service, Configuration(options), SiteStub()));
    }

    private async Task<Response> SendSettings(
        ActiveConfiguration configuration,
        ApiV1Weather.SettingsRequest request,
        bool personalMode = false) {
        var context = Context(UserRole.Boy);
        return await SendAsync(context, await ApiV1Weather.SaveSettingsAsync(
            context, request, configuration, SiteStub(personalMode), new AntiforgeryStub()));
    }

    private static SettingsStub SiteStub(bool personalMode = false) =>
        new(new SiteSettings { PersonalMode = personalMode });

    private static void AssertNoPrivateFields(JsonElement element) {
        Assert.DoesNotContain(element.EnumerateObject(), property =>
            property.Name.Contains("latitude", StringComparison.OrdinalIgnoreCase)
            || property.Name.Contains("longitude", StringComparison.OrdinalIgnoreCase)
            || property.Name.Contains("url", StringComparison.OrdinalIgnoreCase)
            || property.Name.Contains("forecastBaseUrl", StringComparison.OrdinalIgnoreCase)
            || property.Name.Contains("geocodingBaseUrl", StringComparison.OrdinalIgnoreCase));
    }

    private ActiveConfiguration Configuration(WeatherOptions? options = null) =>
        new(new ConfigurationStore(_root), new OurStoryConfiguration { Weather = options ?? new WeatherOptions() });

    private static WeatherOptions Enabled() => new() { Enabled = true, DefaultCity = "上海" };

    private static WeatherSnapshot Snapshot(string location) => new(
        location,
        8.5,
        6.25,
        72,
        12.4,
        61,
        WeatherCondition.Rain,
        "小雨",
        1,
        true,
        DateTimeOffset.FromUnixTimeSeconds(1767223200),
        new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero),
        false);

    private static DefaultHttpContext Context(UserRole? role = null) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        context.Connection.RemoteIpAddress = IPAddress.Parse("192.0.2.1");
        if (role is { } userRole) {
            var identity = new GenericIdentity(userRole == UserRole.Boy ? "boy" : "girl", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, userRole == UserRole.Boy ? "10" : "11"));
            identity.AddClaim(new Claim(ClaimTypes.Role, userRole.ToString()));
            context.User = new ClaimsPrincipal(identity);
        }
        return context;
    }

    private static async Task<int> StatusAsync(DefaultHttpContext context, IResult result) {
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        return context.Response.StatusCode;
    }

    private static async Task<Response> SendAsync(DefaultHttpContext context, IResult result) {
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        var body = await reader.ReadToEndAsync();
        return new Response(
            string.IsNullOrWhiteSpace(body) ? default : JsonDocument.Parse(body).RootElement.Clone(),
            context.Response.StatusCode,
            context.Response.Headers.CacheControl.ToString(),
            context.Response.Headers.RetryAfter.ToString());
    }

    private sealed record Response(JsonElement Json, int Status, string CacheControl, string RetryAfter);

    private sealed class WeatherStub : IWeatherService {
        public WeatherResult Default { get; set; } = WeatherResult.Unavailable;
        public WeatherPairResult Pair { get; set; } = new(WeatherResult.Unavailable, WeatherResult.Unavailable);
        public WeatherResult Nearby { get; set; } = WeatherResult.Unavailable;
        public int DefaultCalls { get; private set; }
        public int PairCalls { get; private set; }
        public int NearbyCalls { get; private set; }
        public double Latitude { get; private set; }

        public Task<WeatherResult> DefaultAsync(CancellationToken cancellationToken = default) {
            DefaultCalls++;
            return Task.FromResult(Default);
        }

        public Task<WeatherPairResult> DefaultPairAsync(CancellationToken cancellationToken = default) {
            PairCalls++;
            return Task.FromResult(Pair);
        }

        public Task<WeatherResult> NearbyAsync(double latitude, double longitude, CancellationToken cancellationToken = default) {
            NearbyCalls++;
            Latitude = latitude;
            return Task.FromResult(Nearby);
        }
    }

    private sealed class CityProviderStub(Func<string, CancellationToken, Task<WeatherFacts?>> handler) : IWeatherProvider {
        public Task<WeatherFacts?> DefaultAsync(string city, CancellationToken cancellationToken = default) =>
            handler(city, cancellationToken);

        public Task<WeatherFacts?> NearbyAsync(WeatherGrid grid, CancellationToken cancellationToken = default) =>
            Task.FromResult<WeatherFacts?>(null);
    }

    private sealed class AntiforgeryStub : IAntiforgery {
        public bool Valid { get; init; } = true;
        public AntiforgeryTokenSet GetAndStoreTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");
        public AntiforgeryTokenSet GetTokens(HttpContext context) => GetAndStoreTokens(context);
        public Task<bool> IsRequestValidAsync(HttpContext context) => Task.FromResult(Valid);
        public Task ValidateRequestAsync(HttpContext context) => Valid ? Task.CompletedTask : throw new AntiforgeryValidationException("invalid");
        public void SetCookieTokenAndHeader(HttpContext context) { }
    }

    public void Dispose() {
        GC.SuppressFinalize(this);
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
