// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.Logging;
using OurStory.Core.Configuration;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace OurStory.Services.Weather;

/// <summary>Open-Meteo 的薄 HTTP 客户端；日志不记录 URL、坐标或响应正文。</summary>
public sealed class OpenMeteoWeatherProvider(
    IHttpClientFactory clients,
    ActiveConfiguration configuration,
    ILogger<OpenMeteoWeatherProvider> logger) : IWeatherProvider {
    public const string HttpClientName = "ourstory.weather";

    private const string CurrentFields =
        "temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m";

    public async Task<WeatherFacts?> DefaultAsync(string city, CancellationToken cancellationToken = default) {
        if (string.IsNullOrWhiteSpace(city)) return null;

        var options = configuration.Weather;
        var search = $"{options.GeocodingBaseUrl.Trim().TrimEnd('/')}/v1/search" +
            $"?name={Uri.EscapeDataString(city.Trim())}&count=1&language=zh&format=json";
        var geocoding = await GetAsync<GeocodingResponse>(search, "城市搜索", cancellationToken);
        var place = geocoding?.Results is { Count: > 0 } results ? results[0] : null;
        if (place?.Latitude is not { } latitude || place.Longitude is not { } longitude
            || !double.IsFinite(latitude) || !double.IsFinite(longitude)
            || latitude is < -90 or > 90 || longitude is < -180 or > 180) {
            return null;
        }

        return await CurrentAsync(
            options.ForecastBaseUrl,
            latitude.ToString("G17", CultureInfo.InvariantCulture),
            longitude.ToString("G17", CultureInfo.InvariantCulture),
            cancellationToken);
    }

    public Task<WeatherFacts?> NearbyAsync(WeatherGrid grid, CancellationToken cancellationToken = default) {
        if (string.IsNullOrEmpty(grid.Key)) return Task.FromResult<WeatherFacts?>(null);
        return CurrentAsync(configuration.Weather.ForecastBaseUrl, grid.LatitudeText, grid.LongitudeText, cancellationToken);
    }

    private async Task<WeatherFacts?> CurrentAsync(
        string baseUrl,
        string latitude,
        string longitude,
        CancellationToken cancellationToken) {
        var address = $"{baseUrl.Trim().TrimEnd('/')}/v1/forecast" +
            $"?latitude={latitude}&longitude={longitude}&current={CurrentFields}" +
            "&temperature_unit=celsius&wind_speed_unit=kmh&timezone=UTC&timeformat=unixtime";
        var forecast = await GetAsync<ForecastResponse>(address, "实时天气", cancellationToken);
        var current = forecast?.Current;
        if (current?.Time is not { } time
            || current.TemperatureC is not { } temperature
            || current.ApparentTemperatureC is not { } apparent
            || current.HumidityPercent is not { } humidity
            || current.WindSpeedKph is not { } wind
            || current.WmoCode is not { } code
            || current.IsDay is not (0 or 1)
            || time is < -62135596800L or > 253402300799L
            || !double.IsFinite(temperature) || !double.IsFinite(apparent) || !double.IsFinite(wind)) {
            return null;
        }

        var description = WmoWeather.Describe(code);
        return new WeatherFacts(
            temperature,
            apparent,
            humidity,
            wind,
            code,
            description.Condition,
            description.Text,
            description.Intensity,
            current.IsDay == 1,
            DateTimeOffset.FromUnixTimeSeconds(time));
    }

    private async Task<T?> GetAsync<T>(string address, string operation, CancellationToken cancellationToken) where T : class {
        try {
            using var request = new HttpRequestMessage(HttpMethod.Get, address);
            using var response = await clients.CreateClient(HttpClientName).SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode) {
                logger.LogWarning("Open-Meteo {Operation}请求失败，HTTP 状态为 {StatusCode}。", operation, (int)response.StatusCode);
                return null;
            }

            await using var content = await response.Content.ReadAsStreamAsync(cancellationToken);
            return await JsonSerializer.DeserializeAsync<T>(content, cancellationToken: cancellationToken);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            throw;
        } catch (Exception exception) when (exception is HttpRequestException or OperationCanceledException or JsonException) {
            // 不把异常消息写日志：HttpRequestException 等类型可能带完整请求 URL。
            logger.LogWarning("Open-Meteo {Operation}暂时不可用。", operation);
            return null;
        }
    }

    private sealed class GeocodingResponse {
        [JsonPropertyName("results")]
        public List<GeocodingPlace>? Results { get; set; }
    }

    private sealed class GeocodingPlace {
        [JsonPropertyName("latitude")]
        public double? Latitude { get; set; }

        [JsonPropertyName("longitude")]
        public double? Longitude { get; set; }
    }

    private sealed class ForecastResponse {
        [JsonPropertyName("current")]
        public CurrentResponse? Current { get; set; }
    }

    private sealed class CurrentResponse {
        [JsonPropertyName("time")]
        public long? Time { get; set; }

        [JsonPropertyName("temperature_2m")]
        public double? TemperatureC { get; set; }

        [JsonPropertyName("apparent_temperature")]
        public double? ApparentTemperatureC { get; set; }

        [JsonPropertyName("relative_humidity_2m")]
        public int? HumidityPercent { get; set; }

        [JsonPropertyName("is_day")]
        public int? IsDay { get; set; }

        [JsonPropertyName("weather_code")]
        public int? WmoCode { get; set; }

        [JsonPropertyName("wind_speed_10m")]
        public double? WindSpeedKph { get; set; }
    }
}
