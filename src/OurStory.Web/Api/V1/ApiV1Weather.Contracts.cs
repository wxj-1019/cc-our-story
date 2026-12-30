// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Web.Api.V1;

public static partial class ApiV1Contracts {
    /// <summary>首页天气；刻意不包含坐标、provider 地址或缓存键。</summary>
    public sealed record WeatherData(
        string LocationLabel,
        double TemperatureC,
        double ApparentTemperatureC,
        int HumidityPercent,
        double WindSpeedKph,
        int WmoCode,
        string Condition,
        string ConditionText,
        int Intensity,
        bool IsDay,
        DateTimeOffset ObservedAt,
        string ObservedAtText,
        DateTimeOffset FetchedAt,
        bool Stale,
        bool AmbientEnabled,
        string AnimationIntensity,
        bool NearbyEnabled) : ApiResponse;

    /// <summary>首页双城天气；解析后的双方城市名始终给出，失败或未配置的槽位为 null，不含坐标与 provider 地址。</summary>
    public sealed record HomeWeatherData(
        string BoyCity,
        string GirlCity,
        WeatherData? Boy,
        WeatherData? Girl) : ApiResponse;

    /// <summary>后台天气配置；provider 地址仅供服务器配置，不从这里读取。</summary>
    public sealed record WeatherSettingsData(
        bool Enabled,
        string DefaultCity,
        string BoyCity,
        string GirlCity,
        bool AmbientEnabled,
        bool NearbyEnabled,
        string AnimationIntensity,
        bool IsUsable) : ApiResponse;
}
