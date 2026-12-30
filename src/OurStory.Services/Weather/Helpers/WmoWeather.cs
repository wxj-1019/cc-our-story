// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Weather;

/// <summary>把 Open-Meteo 的 WMO 天气码收敛成站内有限场景。</summary>
public static class WmoWeather {
    public static WeatherDescription Describe(int code) => code switch {
        0 => new(WeatherCondition.Clear, "晴", 0),
        1 => new(WeatherCondition.Clear, "大部晴朗", 0),
        2 => new(WeatherCondition.Cloudy, "多云", 1),
        3 => new(WeatherCondition.Cloudy, "阴", 1),
        45 => new(WeatherCondition.Fog, "雾", 1),
        48 => new(WeatherCondition.Fog, "雾凇", 1),
        51 => new(WeatherCondition.Rain, "小毛毛雨", 1),
        53 => new(WeatherCondition.Rain, "毛毛雨", 2),
        55 => new(WeatherCondition.Rain, "浓毛毛雨", 2),
        56 => new(WeatherCondition.Rain, "冻毛毛雨", 1),
        57 => new(WeatherCondition.Rain, "浓冻毛毛雨", 2),
        61 => new(WeatherCondition.Rain, "小雨", 1),
        63 => new(WeatherCondition.Rain, "中雨", 2),
        65 => new(WeatherCondition.Rain, "大雨", 3),
        66 => new(WeatherCondition.Rain, "冻雨", 2),
        67 => new(WeatherCondition.Rain, "强冻雨", 3),
        71 => new(WeatherCondition.Snow, "小雪", 1),
        73 => new(WeatherCondition.Snow, "中雪", 2),
        75 => new(WeatherCondition.Snow, "大雪", 3),
        77 => new(WeatherCondition.Snow, "雪粒", 1),
        80 => new(WeatherCondition.Rain, "小阵雨", 1),
        81 => new(WeatherCondition.Rain, "阵雨", 2),
        82 => new(WeatherCondition.Rain, "强阵雨", 3),
        85 => new(WeatherCondition.Snow, "小阵雪", 1),
        86 => new(WeatherCondition.Snow, "强阵雪", 3),
        95 => new(WeatherCondition.Thunderstorm, "雷暴", 2),
        96 => new(WeatherCondition.Thunderstorm, "雷暴伴小冰雹", 2),
        97 => new(WeatherCondition.Thunderstorm, "强雷暴", 3),
        99 => new(WeatherCondition.Thunderstorm, "强雷暴伴冰雹", 3),
        _ => new(WeatherCondition.Unknown, "天气未知", 0)
    };
}
