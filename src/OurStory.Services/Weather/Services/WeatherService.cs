// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.Caching.Memory;
using OurStory.Core.Configuration;
using System.Collections.Concurrent;

namespace OurStory.Services.Weather;

/// <summary>进程内天气缓存与并发刷新；位置坐标只以粗化网格存在。</summary>
public sealed class WeatherService : IWeatherService {
    private static readonly TimeSpan FreshFor = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan RetainFor = TimeSpan.FromHours(6);
    private static readonly TimeSpan ProviderTimeout = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan FailureBackoff = TimeSpan.FromSeconds(30);

    private readonly IMemoryCache _cache;
    private readonly ActiveConfiguration _configuration;
    private readonly IWeatherProvider _provider;
    private readonly TimeProvider _time;
    private readonly ConcurrentDictionary<string, Lazy<Task<WeatherResult>>> _flights = new(StringComparer.Ordinal);

    public WeatherService(IMemoryCache cache, ActiveConfiguration configuration, IWeatherProvider provider)
        : this(cache, configuration, provider, TimeProvider.System) { }

    public WeatherService(
        IMemoryCache cache,
        ActiveConfiguration configuration,
        IWeatherProvider provider,
        TimeProvider time) {
        _cache = cache;
        _configuration = configuration;
        _provider = provider;
        _time = time;
    }

    public Task<WeatherResult> DefaultAsync(CancellationToken cancellationToken = default) {
        var options = _configuration.Weather;
        if (!options.Enabled) return Task.FromResult(WeatherResult.Disabled);
        return CityAsync(options.DefaultCity, cancellationToken);
    }

    public async Task<WeatherPairResult> DefaultPairAsync(CancellationToken cancellationToken = default) {
        var options = _configuration.Weather;
        if (!options.Enabled) return WeatherPairResult.Disabled;

        // 先同时发起两路任务再等待，确保两城并发刷新；相同城市复用同一缓存键与单飞。
        var boyTask = CityAsync(options.ResolvedBoyCity, cancellationToken);
        var girlTask = CityAsync(options.ResolvedGirlCity, cancellationToken);
        var results = await Task.WhenAll(boyTask, girlTask);
        return new WeatherPairResult(results[0], results[1]);
    }

    private Task<WeatherResult> CityAsync(string? city, CancellationToken cancellationToken) {
        var trimmed = (city ?? string.Empty).Trim();
        if (trimmed.Length == 0) return Task.FromResult(WeatherResult.Disabled);

        var key = "weather:default:" + trimmed.ToUpperInvariant();
        return GetAsync(
            key,
            trimmed,
            token => _provider.DefaultAsync(trimmed, token),
            cancellationToken);
    }

    public Task<WeatherResult> NearbyAsync(
        double latitude,
        double longitude,
        CancellationToken cancellationToken = default) {
        var options = _configuration.Weather;
        if (!options.Enabled || !options.NearbyEnabled) return Task.FromResult(WeatherResult.Disabled);
        if (!WeatherGrid.TryCreate(latitude, longitude, out var grid)) return Task.FromResult(WeatherResult.Invalid);

        return GetAsync(
            "weather:nearby:" + grid.Key,
            "附近",
            token => _provider.NearbyAsync(grid, token),
            cancellationToken);
    }

    private async Task<WeatherResult> GetAsync(
        string key,
        string locationLabel,
        Func<CancellationToken, Task<WeatherFacts?>> fetch,
        CancellationToken cancellationToken) {
        var now = _time.GetUtcNow();
        var cached = _cache.Get<WeatherSnapshot>(key);
        if (cached is not null && now - cached.FetchedAt >= RetainFor) {
            _cache.Remove(key);
            cached = null;
        }
        if (cached is not null && now - cached.FetchedAt < FreshFor) {
            return WeatherResult.Success(cached);
        }
        if (_cache.Get<DateTimeOffset?>(RetryKey(key)) is { } retryUntil && now < retryUntil) {
            return cached is null
                ? WeatherResult.Unavailable
                : WeatherResult.Success(cached with { Stale = true });
        }

        var flight = _flights.GetOrAdd(key, _ => new Lazy<Task<WeatherResult>>(
            () => RefreshAndRemoveAsync(key, locationLabel, cached, fetch),
            LazyThreadSafetyMode.ExecutionAndPublication));
        // 共享刷新使用自己的超时；一个访客断开只取消自己的等待。
        return await flight.Value.WaitAsync(cancellationToken);
    }

    private async Task<WeatherResult> RefreshAndRemoveAsync(
        string key,
        string locationLabel,
        WeatherSnapshot? cached,
        Func<CancellationToken, Task<WeatherFacts?>> fetch) {
        try {
            using var timeout = new CancellationTokenSource(ProviderTimeout, _time);
            WeatherFacts? facts;
            try {
                facts = await fetch(timeout.Token);
            } catch (OperationCanceledException) when (timeout.IsCancellationRequested) {
                facts = null;
            }

            if (facts is null) {
                _cache.Set(RetryKey(key), (DateTimeOffset?)_time.GetUtcNow().Add(FailureBackoff), new MemoryCacheEntryOptions {
                    AbsoluteExpirationRelativeToNow = FailureBackoff
                });
                return cached is null
                    ? WeatherResult.Unavailable
                    : WeatherResult.Success(cached with { Stale = true });
            }

            var snapshot = WeatherSnapshot.FromFacts(locationLabel, facts, _time.GetUtcNow());
            _cache.Remove(RetryKey(key));
            _cache.Set(key, snapshot, new MemoryCacheEntryOptions {
                AbsoluteExpirationRelativeToNow = RetainFor
            });
            return WeatherResult.Success(snapshot);
        } finally {
            _flights.TryRemove(key, out _);
        }
    }

    private static string RetryKey(string key) => "weather:retry:" + key;
}
