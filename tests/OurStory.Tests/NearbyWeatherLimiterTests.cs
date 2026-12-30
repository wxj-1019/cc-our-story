// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.Caching.Memory;
using OurStory.Web.Infrastructure;
using Xunit;

namespace OurStory.Tests;

/// <summary>附近天气是匿名能力，也要有独立、可过期的调用额度。</summary>
public sealed class NearbyWeatherLimiterTests {
    [Fact]
    public void 每分钟每个地址最多三十次并给出重试秒数() {
        var time = TestDoubles.Time();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var limiter = new NearbyWeatherLimiter(cache, time);

        for (var attempt = 0; attempt < 30; attempt++) {
            Assert.True(limiter.TryAcquire("192.0.2.1", out _));
        }

        Assert.False(limiter.TryAcquire("192.0.2.1", out var retryAfter));
        Assert.Equal(60, retryAfter);
        Assert.True(limiter.TryAcquire("192.0.2.2", out _));

        time.Advance(TimeSpan.FromSeconds(30));
        Assert.False(limiter.TryAcquire("192.0.2.1", out retryAfter));
        Assert.Equal(30, retryAfter);

        time.Advance(TimeSpan.FromSeconds(30));
        Assert.True(limiter.TryAcquire("192.0.2.1", out _));
    }
}
