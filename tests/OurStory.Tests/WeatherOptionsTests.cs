// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Configuration;
using OurStory.Core.Options;
using Xunit;

namespace OurStory.Tests;

/// <summary>天气配置向后兼容，并且不会在未配置时猜测用户所在城市。</summary>
public sealed class WeatherOptionsTests : IDisposable {
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ourstory-weather-config-" + Guid.NewGuid().ToString("n"));

    public WeatherOptionsTests() => Directory.CreateDirectory(_root);

    [Fact]
    public void 未配置时天气关闭且不预填城市() {
        var options = new OurStoryConfiguration().Weather;

        Assert.False(options.Enabled);
        Assert.Equal(string.Empty, options.DefaultCity);
        Assert.Equal(string.Empty, options.BoyCity);
        Assert.Equal(string.Empty, options.GirlCity);
        Assert.Equal(string.Empty, options.ResolvedBoyCity);
        Assert.Equal(string.Empty, options.ResolvedGirlCity);
        Assert.True(options.AmbientEnabled);
        Assert.True(options.NearbyEnabled);
        Assert.Equal(WeatherAnimationIntensity.Subtle, options.AnimationIntensity);
        Assert.False(options.IsUsable);
        Assert.Equal("https://api.open-meteo.com", options.ForecastBaseUrl);
        Assert.Equal("https://geocoding-api.open-meteo.com", options.GeocodingBaseUrl);
    }

    [Fact]
    public void 天气配置可以保存并重新读取() {
        var store = new ConfigurationStore(_root);
        var configuration = new OurStoryConfiguration {
            Weather = new WeatherOptions {
                Enabled = true,
                DefaultCity = "上海, 中国",
                BoyCity = "北京, 中国",
                GirlCity = "深圳, 中国",
                AmbientEnabled = false,
                NearbyEnabled = false,
                AnimationIntensity = WeatherAnimationIntensity.Standard,
                ForecastBaseUrl = "http://127.0.0.1:6190",
                GeocodingBaseUrl = "http://127.0.0.1:6190"
            }
        };

        Assert.True(store.TrySave(configuration, out var error));
        Assert.Null(error);
        var loaded = store.Load(_ => null).Configuration.Weather;

        Assert.True(loaded.Enabled);
        Assert.Equal("上海, 中国", loaded.DefaultCity);
        Assert.Equal("北京, 中国", loaded.BoyCity);
        Assert.Equal("深圳, 中国", loaded.GirlCity);
        Assert.Equal("北京, 中国", loaded.ResolvedBoyCity);
        Assert.Equal("深圳, 中国", loaded.ResolvedGirlCity);
        Assert.False(loaded.AmbientEnabled);
        Assert.False(loaded.NearbyEnabled);
        Assert.Equal(WeatherAnimationIntensity.Standard, loaded.AnimationIntensity);
        Assert.Equal("http://127.0.0.1:6190", loaded.ForecastBaseUrl);
        Assert.True(loaded.IsUsable);

        // 解析后的城市只是运行期视图，不写入配置文件。
        var json = File.ReadAllText(store.FilePath);
        Assert.DoesNotContain("ResolvedBoyCity", json, StringComparison.Ordinal);
        Assert.DoesNotContain("ResolvedGirlCity", json, StringComparison.Ordinal);
        Assert.DoesNotContain("IsUsable", json, StringComparison.Ordinal);
    }

    [Fact]
    public void 旧配置只有默认城市时双方槽位都回退到它() {
        var store = new ConfigurationStore(_root);
        File.WriteAllText(store.FilePath, """
            {
              "Weather": {
                "Enabled": true,
                "DefaultCity": " 上海, 中国 "
              }
            }
            """);

        var loaded = store.Load(_ => null).Configuration.Weather;

        Assert.Equal(" 上海, 中国 ", loaded.DefaultCity);
        Assert.Equal(string.Empty, loaded.BoyCity);
        Assert.Equal(string.Empty, loaded.GirlCity);
        Assert.Equal("上海, 中国", loaded.ResolvedBoyCity);
        Assert.Equal("上海, 中国", loaded.ResolvedGirlCity);
        Assert.True(loaded.IsUsable);
    }

    [Theory]
    [InlineData("上海", " 北京 ", " 深圳 ", "北京", "深圳")]
    [InlineData(" 上海 ", "北京", "  ", "北京", "上海")]
    [InlineData(" 上海 ", " ", "", "上海", "上海")]
    public void 解析城市优先用槽位城市空白时回退默认城市(
        string defaultCity, string boyCity, string girlCity, string expectedBoy, string expectedGirl) {
        var options = new WeatherOptions {
            Enabled = true,
            DefaultCity = defaultCity,
            BoyCity = boyCity,
            GirlCity = girlCity
        };

        Assert.Equal(expectedBoy, options.ResolvedBoyCity);
        Assert.Equal(expectedGirl, options.ResolvedGirlCity);
        Assert.True(options.IsUsable);
    }

    [Theory]
    [InlineData(false, "上海", "北京", "深圳", false, "北京", "深圳")]
    [InlineData(true, "  ", " ", "", false, "", "")]
    [InlineData(true, "", " 北京 ", " ", true, "北京", "")]
    [InlineData(true, "", " ", "深圳", true, "", "深圳")]
    public void 可用性要求启用且至少一个解析后城市非空(
        bool enabled, string defaultCity, string boyCity, string girlCity,
        bool expectedUsable, string expectedBoy, string expectedGirl) {
        var options = new WeatherOptions {
            Enabled = enabled,
            DefaultCity = defaultCity,
            BoyCity = boyCity,
            GirlCity = girlCity
        };

        Assert.Equal(expectedUsable, options.IsUsable);
        Assert.Equal(expectedBoy, options.ResolvedBoyCity);
        Assert.Equal(expectedGirl, options.ResolvedGirlCity);
    }

    public void Dispose() {
        GC.SuppressFinalize(this);
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
