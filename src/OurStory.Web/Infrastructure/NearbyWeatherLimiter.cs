// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.Caching.Memory;

namespace OurStory.Web.Infrastructure;

/// <summary>附近天气按访客地址限制调用；分区由 MemoryCache 自动过期清理。</summary>
public sealed class NearbyWeatherLimiter {
    private const int MaximumRequests = 30;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);
    private readonly IMemoryCache _cache;
    private readonly TimeProvider _time;
    private readonly Lock _gate = new();

    public NearbyWeatherLimiter(IMemoryCache cache) : this(cache, TimeProvider.System) { }

    public NearbyWeatherLimiter(IMemoryCache cache, TimeProvider time) {
        _cache = cache;
        _time = time;
    }

    public bool TryAcquire(string key, out int retryAfterSeconds) {
        lock (_gate) {
            var now = _time.GetUtcNow();
            var cacheKey = "weather:nearby:limit:" + key;
            var current = _cache.Get<AttemptWindow>(cacheKey);
            if (current is null || now >= current.ResetAt) {
                current = new AttemptWindow(0, now.Add(Window));
            }

            if (current.Count >= MaximumRequests) {
                retryAfterSeconds = Math.Max(1, (int)Math.Ceiling((current.ResetAt - now).TotalSeconds));
                return false;
            }

            current = current with { Count = current.Count + 1 };
            _cache.Set(cacheKey, current, new MemoryCacheEntryOptions {
                AbsoluteExpirationRelativeToNow = current.ResetAt - now
            });
            retryAfterSeconds = 0;
            return true;
        }
    }

    private sealed record AttemptWindow(int Count, DateTimeOffset ResetAt);
}
