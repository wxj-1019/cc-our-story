// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Globalization;

namespace OurStory.Services.Weather;

/// <summary>前端只需要理解的有限天气场景。</summary>
public enum WeatherCondition {
    Clear,
    Cloudy,
    Fog,
    Rain,
    Snow,
    Thunderstorm,
    Unknown
}

/// <summary>一组已经脱离第三方原始响应的天气展示信息。</summary>
public readonly record struct WeatherDescription(WeatherCondition Condition, string Text, int Intensity);

/// <summary>provider 返回的实时天气事实，位置名称由站内服务另外添加。</summary>
public sealed record WeatherFacts(
    double TemperatureC,
    double ApparentTemperatureC,
    int HumidityPercent,
    double WindSpeedKph,
    int WmoCode,
    WeatherCondition Condition,
    string ConditionText,
    int Intensity,
    bool IsDay,
    DateTimeOffset ObservedAt);

/// <summary>天气查询的结构化结果，API 不需要理解 provider 异常。</summary>
public enum WeatherResultStatus {
    Success,
    Disabled,
    Invalid,
    Unavailable
}

/// <summary>可直接交给 API 的天气快照，不含坐标。</summary>
public sealed record WeatherSnapshot(
    string LocationLabel,
    double TemperatureC,
    double ApparentTemperatureC,
    int HumidityPercent,
    double WindSpeedKph,
    int WmoCode,
    WeatherCondition Condition,
    string ConditionText,
    int Intensity,
    bool IsDay,
    DateTimeOffset ObservedAt,
    DateTimeOffset FetchedAt,
    bool Stale) {
    public static WeatherSnapshot FromFacts(string locationLabel, WeatherFacts facts, DateTimeOffset fetchedAt) => new(
        locationLabel,
        facts.TemperatureC,
        facts.ApparentTemperatureC,
        facts.HumidityPercent,
        facts.WindSpeedKph,
        facts.WmoCode,
        facts.Condition,
        facts.ConditionText,
        facts.Intensity,
        facts.IsDay,
        facts.ObservedAt,
        fetchedAt,
        false);
}

public sealed record WeatherResult(WeatherResultStatus Status, WeatherSnapshot? Snapshot = null) {
    public static WeatherResult Disabled => new(WeatherResultStatus.Disabled);
    public static WeatherResult Invalid => new(WeatherResultStatus.Invalid);
    public static WeatherResult Unavailable => new(WeatherResultStatus.Unavailable);
    public static WeatherResult Success(WeatherSnapshot snapshot) => new(WeatherResultStatus.Success, snapshot);
}

/// <summary>首页双方城市的天气结果；两城各自缓存与回退，一城失败不影响另一城。</summary>
public sealed record WeatherPairResult(WeatherResult Boy, WeatherResult Girl) {
    public static WeatherPairResult Disabled => new(WeatherResult.Disabled, WeatherResult.Disabled);
}

/// <summary>附近天气使用的粗化坐标；文本形式固定为不变文化下的一位小数。</summary>
public readonly record struct WeatherGrid {
    private WeatherGrid(double latitude, double longitude) {
        Latitude = latitude;
        Longitude = longitude;
        LatitudeText = latitude.ToString("F1", CultureInfo.InvariantCulture);
        LongitudeText = longitude.ToString("F1", CultureInfo.InvariantCulture);
        Key = $"{LatitudeText},{LongitudeText}";
    }

    public double Latitude { get; }
    public double Longitude { get; }
    public string LatitudeText { get; } = string.Empty;
    public string LongitudeText { get; } = string.Empty;
    public string Key { get; } = string.Empty;

    /// <summary>校验并粗化附近定位；拒绝非有限值和超出经纬度范围的输入。</summary>
    public static bool TryCreate(double latitude, double longitude, out WeatherGrid grid) {
        if (!double.IsFinite(latitude) || !double.IsFinite(longitude)
            || latitude is < -90 or > 90 || longitude is < -180 or > 180) {
            grid = default;
            return false;
        }

        latitude = Math.Round(latitude, 1, MidpointRounding.AwayFromZero);
        longitude = Math.Round(longitude, 1, MidpointRounding.AwayFromZero);
        // Math.Round 可能留下 -0；它不该产生另一个缓存分区。
        if (latitude == 0) latitude = 0;
        if (longitude == 0) longitude = 0;
        grid = new WeatherGrid(latitude, longitude);
        return true;
    }
}
