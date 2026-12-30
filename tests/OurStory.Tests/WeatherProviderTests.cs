// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.Logging;
using OurStory.Core.Configuration;
using OurStory.Core.Options;
using OurStory.Services.Weather;
using System.Net;
using System.Text;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>Open-Meteo 协议测试完全使用假 HTTP，不访问真实天气服务。</summary>
public sealed class WeatherProviderTests {
    private const string ForecastJson = """
        {
          "current": {
            "time": 1767223200,
            "temperature_2m": 8.5,
            "apparent_temperature": 6.25,
            "relative_humidity_2m": 72,
            "is_day": 1,
            "weather_code": 61,
            "wind_speed_10m": 12.4
          }
        }
        """;

    [Fact]
    public async Task 默认城市先搜索再读取标准化天气() {
        var handler = new Handler(request => request.RequestUri!.AbsolutePath == "/v1/search"
            ? Json(HttpStatusCode.OK, """
                { "results": [ { "latitude": 31.230416, "longitude": 121.473701 } ] }
                """)
            : Json(HttpStatusCode.OK, ForecastJson));
        var provider = Provider(handler);

        var result = await provider.DefaultAsync("上海, 中国", CancellationToken.None);

        Assert.NotNull(result);
        Assert.Equal(8.5, result.TemperatureC);
        Assert.Equal(6.25, result.ApparentTemperatureC);
        Assert.Equal(72, result.HumidityPercent);
        Assert.Equal(12.4, result.WindSpeedKph);
        Assert.Equal(61, result.WmoCode);
        Assert.Equal(WeatherCondition.Rain, result.Condition);
        Assert.Equal("小雨", result.ConditionText);
        Assert.True(result.IsDay);
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1767223200), result.ObservedAt);
        Assert.Equal(2, handler.Requests.Count);
        Assert.Contains("name=上海, 中国", Uri.UnescapeDataString(handler.Requests[0].Query), StringComparison.Ordinal);
        Assert.Contains("latitude=31.230416", handler.Requests[1].Query, StringComparison.Ordinal);
        Assert.Contains("timeformat=unixtime", handler.Requests[1].Query, StringComparison.Ordinal);

        var serialized = JsonSerializer.Serialize(result);
        Assert.DoesNotContain("latitude", serialized, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("longitude", serialized, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task 附近天气只发一次请求且只带粗化坐标() {
        var handler = new Handler(_ => Json(HttpStatusCode.OK, ForecastJson));
        var provider = Provider(handler);
        Assert.True(WeatherGrid.TryCreate(31.230416, 121.473701, out var grid));

        var result = await provider.NearbyAsync(grid, CancellationToken.None);

        Assert.NotNull(result);
        var request = Assert.Single(handler.Requests);
        Assert.Equal("/v1/forecast", request.AbsolutePath);
        Assert.Contains("latitude=31.2", request.Query, StringComparison.Ordinal);
        Assert.Contains("longitude=121.5", request.Query, StringComparison.Ordinal);
        Assert.DoesNotContain("31.230416", request.Query, StringComparison.Ordinal);
        Assert.DoesNotContain("121.473701", request.Query, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError, "{ \"error\": true }")]
    [InlineData(HttpStatusCode.OK, "not-json")]
    [InlineData(HttpStatusCode.OK, "{ \"current\": { \"time\": 1767223200 } }")]
    [InlineData(HttpStatusCode.OK, "{ \"current\": { \"time\": 9223372036854775807, \"temperature_2m\": 8, \"apparent_temperature\": 7, \"relative_humidity_2m\": 60, \"is_day\": 1, \"weather_code\": 0, \"wind_speed_10m\": 5 } }")]
    public async Task 异常响应只返回不可用不向外抛第三方细节(HttpStatusCode status, string body) {
        var handler = new Handler(_ => Json(status, body));
        var logger = new ListLogger<OpenMeteoWeatherProvider>();
        var provider = Provider(handler, logger);
        Assert.True(WeatherGrid.TryCreate(31.230416, 121.473701, out var grid));

        var result = await provider.NearbyAsync(grid, CancellationToken.None);

        Assert.Null(result);
        Assert.DoesNotContain(logger.Messages, message => message.Contains("31.230416", StringComparison.Ordinal));
        Assert.DoesNotContain(logger.Messages, message => message.Contains("121.473701", StringComparison.Ordinal));
        Assert.DoesNotContain(logger.Messages, message => message.Contains(body, StringComparison.Ordinal));
    }

    [Fact]
    public async Task 网络失败返回不可用() {
        var handler = new Handler(_ => throw new HttpRequestException("模拟断网"));
        var provider = Provider(handler);
        Assert.True(WeatherGrid.TryCreate(31.2, 121.5, out var grid));

        Assert.Null(await provider.NearbyAsync(grid, CancellationToken.None));
    }

    [Fact]
    public async Task 调用方取消不会被吞成天气不可用() {
        var handler = new Handler(async (_, cancellationToken) => {
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            return Json(HttpStatusCode.OK, ForecastJson);
        });
        var provider = Provider(handler);
        Assert.True(WeatherGrid.TryCreate(31.2, 121.5, out var grid));
        using var cancellation = new CancellationTokenSource();
        cancellation.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => provider.NearbyAsync(grid, cancellation.Token));
    }

    private static OpenMeteoWeatherProvider Provider(Handler handler, ILogger<OpenMeteoWeatherProvider>? logger = null) {
        var configuration = new OurStoryConfiguration {
            Weather = new WeatherOptions {
                ForecastBaseUrl = "https://weather.test",
                GeocodingBaseUrl = "https://geocoding.test"
            }
        };
        return new OpenMeteoWeatherProvider(
            new Clients(handler),
            new ActiveConfiguration(new ConfigurationStore("."), configuration),
            logger ?? new ListLogger<OpenMeteoWeatherProvider>());
    }

    private static HttpResponseMessage Json(HttpStatusCode status, string body) =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

    private sealed class Clients(HttpMessageHandler handler) : IHttpClientFactory {
        public HttpClient CreateClient(string name) {
            Assert.Equal(OpenMeteoWeatherProvider.HttpClientName, name);
            return new HttpClient(handler, disposeHandler: false) { Timeout = TimeSpan.FromMilliseconds(100) };
        }
    }

    private sealed class Handler : HttpMessageHandler {
        private readonly Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _response;

        public Handler(Func<HttpRequestMessage, HttpResponseMessage> response) =>
            _response = (request, _) => Task.FromResult(response(request));

        public Handler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> response) => _response = response;

        public List<Uri> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            Requests.Add(request.RequestUri!);
            return _response(request, cancellationToken);
        }
    }

    private sealed class ListLogger<T> : ILogger<T> {
        private sealed class Scope : IDisposable {
            public void Dispose() { }
        }

        public List<string> Messages { get; } = [];
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => new Scope();
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            Messages.Add(formatter(state, exception));
    }
}
