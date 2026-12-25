// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Web.Infrastructure;
using Xunit;

namespace OurStory.Tests;

/// <summary>记录密码尝试不能被用来无限暴力猜测</summary>
public class UnlockAttemptLimiterTests {
    [Fact]
    public void 窗口内最多尝试五次() {
        var limiter = new UnlockAttemptLimiter();
        var now = DateTimeOffset.Parse("2026-12-24T10:00:00Z");

        for (var attempt = 0; attempt < 5; attempt++) {
            Assert.True(limiter.TryAcquire("visitor:sea", now.AddMinutes(attempt)));
        }

        Assert.False(limiter.TryAcquire("visitor:sea", now.AddMinutes(4)));
        Assert.True(limiter.TryAcquire("visitor:sea", now.AddMinutes(16)));
    }

    [Fact]
    public void 成功解锁后清空计数() {
        var limiter = new UnlockAttemptLimiter();
        var now = DateTimeOffset.Parse("2026-12-24T10:00:00Z");

        for (var attempt = 0; attempt < 5; attempt++) {
            _ = limiter.TryAcquire("visitor:sea", now);
        }

        limiter.Reset("visitor:sea");

        Assert.True(limiter.TryAcquire("visitor:sea", now.AddMinutes(1)));
    }

    [Fact]
    public void 不同访客和记录分别计算() {
        var limiter = new UnlockAttemptLimiter();
        var now = DateTimeOffset.Parse("2026-12-24T10:00:00Z");

        for (var attempt = 0; attempt < 5; attempt++) {
            _ = limiter.TryAcquire("visitor-a:sea", now);
        }

        Assert.False(limiter.TryAcquire("visitor-a:sea", now));
        Assert.True(limiter.TryAcquire("visitor-b:sea", now));
        Assert.True(limiter.TryAcquire("visitor-a:summer", now));
    }
}
