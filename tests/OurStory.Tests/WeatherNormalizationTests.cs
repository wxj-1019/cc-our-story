// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Weather;
using Xunit;

namespace OurStory.Tests;

/// <summary>天气码和附近定位在进入缓存或第三方请求前就有稳定、安全的含义。</summary>
public sealed class WeatherNormalizationTests {
    [Theory]
    [InlineData(0, WeatherCondition.Clear, "晴", 0)]
    [InlineData(1, WeatherCondition.Clear, "大部晴朗", 0)]
    [InlineData(2, WeatherCondition.Cloudy, "多云", 1)]
    [InlineData(3, WeatherCondition.Cloudy, "阴", 1)]
    [InlineData(45, WeatherCondition.Fog, "雾", 1)]
    [InlineData(48, WeatherCondition.Fog, "雾凇", 1)]
    [InlineData(51, WeatherCondition.Rain, "小毛毛雨", 1)]
    [InlineData(55, WeatherCondition.Rain, "浓毛毛雨", 2)]
    [InlineData(57, WeatherCondition.Rain, "浓冻毛毛雨", 2)]
    [InlineData(61, WeatherCondition.Rain, "小雨", 1)]
    [InlineData(65, WeatherCondition.Rain, "大雨", 3)]
    [InlineData(67, WeatherCondition.Rain, "强冻雨", 3)]
    [InlineData(71, WeatherCondition.Snow, "小雪", 1)]
    [InlineData(75, WeatherCondition.Snow, "大雪", 3)]
    [InlineData(77, WeatherCondition.Snow, "雪粒", 1)]
    [InlineData(80, WeatherCondition.Rain, "小阵雨", 1)]
    [InlineData(82, WeatherCondition.Rain, "强阵雨", 3)]
    [InlineData(85, WeatherCondition.Snow, "小阵雪", 1)]
    [InlineData(86, WeatherCondition.Snow, "强阵雪", 3)]
    [InlineData(95, WeatherCondition.Thunderstorm, "雷暴", 2)]
    [InlineData(96, WeatherCondition.Thunderstorm, "雷暴伴小冰雹", 2)]
    [InlineData(99, WeatherCondition.Thunderstorm, "强雷暴伴冰雹", 3)]
    [InlineData(999, WeatherCondition.Unknown, "天气未知", 0)]
    public void Wmo天气码映射为有限场景(int code, WeatherCondition condition, string text, int intensity) {
        var result = WmoWeather.Describe(code);

        Assert.Equal(condition, result.Condition);
        Assert.Equal(text, result.Text);
        Assert.Equal(intensity, result.Intensity);
    }

    [Theory]
    [InlineData(31.230416, 121.473701, 31.2, 121.5, "31.2,121.5")]
    [InlineData(-31.230416, -121.473701, -31.2, -121.5, "-31.2,-121.5")]
    [InlineData(-0.01, 0.01, 0, 0, "0.0,0.0")]
    [InlineData(90, -180, 90, -180, "90.0,-180.0")]
    public void 附近坐标只保留一位小数并规范缓存键(
        double latitude,
        double longitude,
        double expectedLatitude,
        double expectedLongitude,
        string key) {
        Assert.True(WeatherGrid.TryCreate(latitude, longitude, out var grid));

        Assert.Equal(expectedLatitude, grid.Latitude, 5);
        Assert.Equal(expectedLongitude, grid.Longitude, 5);
        Assert.Equal(key, grid.Key);
        Assert.Equal(expectedLatitude.ToString("F1", System.Globalization.CultureInfo.InvariantCulture), grid.LatitudeText);
        Assert.Equal(expectedLongitude.ToString("F1", System.Globalization.CultureInfo.InvariantCulture), grid.LongitudeText);
    }

    [Theory]
    [InlineData(double.NaN, 0)]
    [InlineData(double.PositiveInfinity, 0)]
    [InlineData(0, double.NegativeInfinity)]
    [InlineData(90.01, 0)]
    [InlineData(-90.01, 0)]
    [InlineData(0, 180.01)]
    [InlineData(0, -180.01)]
    public void 非有限或越界坐标不能进入天气服务(double latitude, double longitude) {
        Assert.False(WeatherGrid.TryCreate(latitude, longitude, out _));
    }
}
