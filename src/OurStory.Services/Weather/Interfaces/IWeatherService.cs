// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Weather;

/// <summary>首页天气查询；所有位置隐私和缓存规则都集中在这里。</summary>
public interface IWeatherService {
    Task<WeatherResult> DefaultAsync(CancellationToken cancellationToken = default);
    Task<WeatherPairResult> DefaultPairAsync(CancellationToken cancellationToken = default);
    Task<WeatherResult> NearbyAsync(double latitude, double longitude, CancellationToken cancellationToken = default);
}
