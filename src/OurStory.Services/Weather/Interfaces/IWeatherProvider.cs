// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Weather;

/// <summary>天气数据源；返回模型不包含经纬度或第三方原始内容。</summary>
public interface IWeatherProvider {
    Task<WeatherFacts?> DefaultAsync(string city, CancellationToken cancellationToken = default);
    Task<WeatherFacts?> NearbyAsync(WeatherGrid grid, CancellationToken cancellationToken = default);
}
