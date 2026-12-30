// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Text.Json.Serialization;

namespace OurStory.Core.Options;

/// <summary>首页天气氛围的强度。</summary>
public enum WeatherAnimationIntensity {
    Subtle,
    Standard
}

/// <summary>表示配置文件中的 <c>Weather</c> 节点。</summary>
public class WeatherOptions {
    /// <summary>是否启用首页天气；默认关闭，不猜测用户所在城市。</summary>
    public bool Enabled { get; set; }

    /// <summary>默认城市的搜索名称，例如“上海, 中国”；供个人模式使用和旧配置回退。</summary>
    public string DefaultCity { get; set; } = string.Empty;

    /// <summary>男生所在城市；留空时回退到默认城市。</summary>
    public string BoyCity { get; set; } = string.Empty;

    /// <summary>女生所在城市；留空时回退到默认城市。</summary>
    public string GirlCity { get; set; } = string.Empty;

    /// <summary>是否展示环境动画；关闭后仍保留天气文字与静态图标。</summary>
    public bool AmbientEnabled { get; set; } = true;

    /// <summary>是否允许访客主动授权后查看附近天气。</summary>
    public bool NearbyEnabled { get; set; } = true;

    /// <summary>环境动画强度。</summary>
    public WeatherAnimationIntensity AnimationIntensity { get; set; } = WeatherAnimationIntensity.Subtle;

    /// <summary>实时天气服务地址；仅供服务端配置和隔离测试使用。</summary>
    public string ForecastBaseUrl { get; set; } = "https://api.open-meteo.com";

    /// <summary>城市搜索服务地址；仅供服务端配置和隔离测试使用。</summary>
    public string GeocodingBaseUrl { get; set; } = "https://geocoding-api.open-meteo.com";

    /// <summary>男生槽位实际使用的城市：自身城市去空白后非空则用自己的，否则回退到默认城市。</summary>
    [JsonIgnore]
    public string ResolvedBoyCity => ResolveCity(BoyCity);

    /// <summary>女生槽位实际使用的城市：自身城市去空白后非空则用自己的，否则回退到默认城市。</summary>
    [JsonIgnore]
    public string ResolvedGirlCity => ResolveCity(GirlCity);

    /// <summary>启用且至少一个解析后城市非空时天气才可用。</summary>
    [JsonIgnore]
    public bool IsUsable => Enabled && (ResolvedBoyCity.Length > 0 || ResolvedGirlCity.Length > 0);

    private string ResolveCity(string? slotCity) {
        if (!string.IsNullOrWhiteSpace(slotCity)) return slotCity.Trim();
        return string.IsNullOrWhiteSpace(DefaultCity) ? string.Empty : DefaultCity.Trim();
    }
}
