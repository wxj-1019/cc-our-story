// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core.Configuration;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Services.Settings;
using OurStory.Services.Weather;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>首页天气、附近天气和独立的天气氛围设置。</summary>
public static class ApiV1Weather {
    private const string NoStore = "private, no-store";

    public sealed record NearbyRequest(double Latitude, double Longitude);

    public sealed record SettingsRequest(
        bool Enabled,
        string? DefaultCity,
        string? BoyCity,
        string? GirlCity,
        bool AmbientEnabled,
        bool NearbyEnabled,
        string? AnimationIntensity);

    public static async Task<IResult> DefaultAsync(
        HttpContext context,
        IWeatherService weather,
        ActiveConfiguration configuration,
        ISettingsService settings,
        SiteClock? clock = null) {
        context.Response.Headers.CacheControl = NoStore;
        var site = await settings.GetAsync(context.RequestAborted);
        var options = configuration.Weather;

        if (site.PersonalMode) {
            var single = await weather.DefaultAsync(context.RequestAborted);
            if (single.Status == WeatherResultStatus.Success) {
                return Results.Json(new ApiV1Contracts.HomeWeatherData(
                    options.DefaultCity.Trim(),
                    string.Empty,
                    Data(single.Snapshot!, configuration, clock),
                    null),
                    statusCode: StatusCodes.Status200OK);
            }

            if (single.Status == WeatherResultStatus.Disabled) {
                return Results.StatusCode(StatusCodes.Status204NoContent);
            }

            return ApiV1Contracts.Fail("天气暂时不可用，请稍后再试。", StatusCodes.Status503ServiceUnavailable);
        }

        var pair = await weather.DefaultPairAsync(context.RequestAborted);

        if (pair.Boy.Status == WeatherResultStatus.Success || pair.Girl.Status == WeatherResultStatus.Success) {
            clock ??= new SiteClock(configuration);
            return Results.Json(new ApiV1Contracts.HomeWeatherData(
                options.ResolvedBoyCity,
                options.ResolvedGirlCity,
                pair.Boy.Status == WeatherResultStatus.Success ? Data(pair.Boy.Snapshot!, configuration, clock) : null,
                pair.Girl.Status == WeatherResultStatus.Success ? Data(pair.Girl.Snapshot!, configuration, clock) : null),
                statusCode: StatusCodes.Status200OK);
        }

        if (pair.Boy.Status == WeatherResultStatus.Disabled && pair.Girl.Status == WeatherResultStatus.Disabled) {
            return Results.StatusCode(StatusCodes.Status204NoContent);
        }

        return ApiV1Contracts.Fail("天气暂时不可用，请稍后再试。", StatusCodes.Status503ServiceUnavailable);
    }

    public static async Task<IResult> NearbyAsync(
        HttpContext context,
        NearbyRequest request,
        IWeatherService weather,
        ActiveConfiguration configuration,
        IAntiforgery antiforgery,
        NearbyWeatherLimiter limiter,
        SiteClock? clock = null) {
        context.Response.Headers.CacheControl = NoStore;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var visitor = context.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        if (!limiter.TryAcquire(visitor, out var retryAfter)) {
            context.Response.Headers.RetryAfter = retryAfter.ToString(System.Globalization.CultureInfo.InvariantCulture);
            return ApiV1Contracts.Fail("附近天气请求有些频繁，请稍后再试。", StatusCodes.Status429TooManyRequests);
        }

        var result = await weather.NearbyAsync(request.Latitude, request.Longitude, context.RequestAborted);
        return result.Status switch {
            WeatherResultStatus.Success => Success(result.Snapshot!, configuration, clock),
            WeatherResultStatus.Disabled => ApiV1Contracts.Fail("附近天气当前未开启。", StatusCodes.Status404NotFound),
            WeatherResultStatus.Invalid => ApiV1Contracts.Fail(
                "定位信息不正确。",
                StatusCodes.Status422UnprocessableEntity,
                new Dictionary<string, string> { ["latitude"] = "请重新授权定位。" }),
            _ => ApiV1Contracts.Fail("附近天气暂时不可用，请继续使用默认城市。", StatusCodes.Status503ServiceUnavailable)
        };
    }

    public static async Task<IResult> SettingsAsync(
        HttpContext context,
        ActiveConfiguration configuration,
        ISettingsService settings) {
        var denied = ApiV1Admin.Deny(context);
        context.Response.Headers.CacheControl = NoStore;
        if (denied is not null) return denied;

        var site = await settings.GetAsync(context.RequestAborted);
        var options = configuration.Weather;
        var isUsable = site.PersonalMode
            ? options.Enabled && options.DefaultCity.Trim().Length > 0
            : options.IsUsable;
        return Results.Json(new ApiV1Contracts.WeatherSettingsData(
            options.Enabled,
            options.DefaultCity,
            options.BoyCity,
            options.GirlCity,
            options.AmbientEnabled,
            options.NearbyEnabled,
            Intensity(options.AnimationIntensity),
            isUsable), statusCode: StatusCodes.Status200OK);
    }

    public static async Task<IResult> SaveSettingsAsync(
        HttpContext context,
        SettingsRequest request,
        ActiveConfiguration configuration,
        ISettingsService settings,
        IAntiforgery antiforgery) {
        var denied = ApiV1Admin.Deny(context);
        context.Response.Headers.CacheControl = NoStore;
        if (denied is not null) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var site = await settings.GetAsync(context.RequestAborted);
        var errors = new Dictionary<string, string>(StringComparer.Ordinal);
        var city = (request.DefaultCity ?? string.Empty).Trim();
        var boyCity = (request.BoyCity ?? string.Empty).Trim();
        var girlCity = (request.GirlCity ?? string.Empty).Trim();
        if (request.Enabled) {
            if (site.PersonalMode) {
                if (city.Length == 0) errors["defaultCity"] = "启用天气前请填写默认城市。";
            } else if (city.Length == 0) {
                if (boyCity.Length == 0) errors["boyCity"] = "启用天气前请填写男生城市。";
                if (girlCity.Length == 0) errors["girlCity"] = "启用天气前请填写女生城市。";
            }
        }
        if (city.Length > 120) errors["defaultCity"] = "默认城市最多 120 个字符。";
        if (boyCity.Length > 120) errors["boyCity"] = "男生城市最多 120 个字符。";
        if (girlCity.Length > 120) errors["girlCity"] = "女生城市最多 120 个字符。";
        var intensity = ParseIntensity(request.AnimationIntensity);
        if (intensity is null) errors["animationIntensity"] = "请选择柔和或标准动画强度。";
        if (errors.Count > 0) {
            return ApiV1Contracts.Fail("天气设置还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        var selectedIntensity = intensity.GetValueOrDefault();
        if (!configuration.Update(next => {
            next.Weather.Enabled = request.Enabled;
            next.Weather.DefaultCity = city;
            // 个人模式下双城只是切回双人时的配置记忆，不能被只提交默认城市的保存清空。
            if (!site.PersonalMode) {
                next.Weather.BoyCity = boyCity;
                next.Weather.GirlCity = girlCity;
            }
            next.Weather.AmbientEnabled = request.AmbientEnabled;
            next.Weather.NearbyEnabled = request.NearbyEnabled;
            next.Weather.AnimationIntensity = selectedIntensity;
        }, out _)) {
            return ApiV1Contracts.Fail("天气设置暂时无法保存，请稍后重试。", StatusCodes.Status500InternalServerError);
        }

        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    private static IResult Success(WeatherSnapshot snapshot, ActiveConfiguration configuration, SiteClock? clock) =>
        Results.Json(Data(snapshot, configuration, clock), statusCode: StatusCodes.Status200OK);

    private static ApiV1Contracts.WeatherData Data(WeatherSnapshot snapshot, ActiveConfiguration configuration, SiteClock? clock) {
        var options = configuration.Weather;
        clock ??= new SiteClock(configuration);
        return new ApiV1Contracts.WeatherData(
            snapshot.LocationLabel,
            snapshot.TemperatureC,
            snapshot.ApparentTemperatureC,
            snapshot.HumidityPercent,
            snapshot.WindSpeedKph,
            snapshot.WmoCode,
            snapshot.Condition.ToString().ToLowerInvariant(),
            snapshot.ConditionText,
            snapshot.Intensity,
            snapshot.IsDay,
            snapshot.ObservedAt,
            clock.ToLocal(snapshot.ObservedAt).ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture),
            snapshot.FetchedAt,
            snapshot.Stale,
            options.AmbientEnabled,
            Intensity(options.AnimationIntensity),
            options.NearbyEnabled);
    }

    private static string Intensity(WeatherAnimationIntensity intensity) =>
        intensity == WeatherAnimationIntensity.Standard ? "standard" : "subtle";

    private static WeatherAnimationIntensity? ParseIntensity(string? value) => value?.Trim().ToLowerInvariant() switch {
        "subtle" => WeatherAnimationIntensity.Subtle,
        "standard" => WeatherAnimationIntensity.Standard,
        _ => null
    };
}
