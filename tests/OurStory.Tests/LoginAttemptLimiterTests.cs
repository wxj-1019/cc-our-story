// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See the LICENSE file in the project root for full license information.

using Microsoft.Extensions.Caching.Memory;
using OurStory.Web.Infrastructure;
using Xunit;

namespace OurStory.Tests;

/// <summary>登录不能被用来无限次猜密码；锁定窗口里连正确的密码也不给过。</summary>
public sealed class LoginAttemptLimiterTests {
    private static LoginAttemptLimiter Create(out FakeTimeProvider time) {
        time = TestDoubles.Time();
        return new LoginAttemptLimiter(new MemoryCache(new MemoryCacheOptions()), time);
    }

    [Fact]
    public void 同一账号窗口内失败五次后拒绝_十五分钟后恢复() {
        var limiter = Create(out var time);

        for (var attempt = 0; attempt < 5; attempt++) {
            Assert.True(limiter.TryEnter("wxj", "203.0.113.9", out _));
            limiter.RecordFailure("wxj", "203.0.113.9");
        }

        Assert.False(limiter.TryEnter("wxj", "203.0.113.9", out var retryAfter));
        Assert.Equal(15 * 60, retryAfter);

        time.Advance(TimeSpan.FromMinutes(10));
        Assert.False(limiter.TryEnter("wxj", "203.0.113.9", out retryAfter));
        Assert.Equal(5 * 60, retryAfter);

        time.Advance(TimeSpan.FromMinutes(5));
        Assert.True(limiter.TryEnter("wxj", "203.0.113.9", out _));
    }

    [Fact]
    public void 登录成功只清账号的计数_来源地址的计数留着() {
        var limiter = Create(out _);

        for (var attempt = 0; attempt < 5; attempt++) {
            limiter.RecordFailure("wxj", "203.0.113.9");
        }

        limiter.ResetAccount("wxj");
        Assert.True(limiter.TryEnter("wxj", "203.0.113.9", out _));

        for (var attempt = 0; attempt < 15; attempt++) {
            limiter.RecordFailure($"guess-{attempt}", "203.0.113.9");
        }

        Assert.False(limiter.TryEnter("gzj", "203.0.113.9", out var retryAfter));
        Assert.True(retryAfter > 0);
    }

    [Fact]
    public void 同一地址换着账号猜_二十次后拒绝_别的地址不受影响() {
        var limiter = Create(out var time);

        for (var attempt = 0; attempt < 20; attempt++) {
            Assert.True(limiter.TryEnter($"guess-{attempt}", "198.51.100.7", out _));
            limiter.RecordFailure($"guess-{attempt}", "198.51.100.7");
        }

        Assert.False(limiter.TryEnter("wxj", "198.51.100.7", out _));
        Assert.True(limiter.TryEnter("wxj", "198.51.100.8", out _));
    }

    [Fact]
    public void 账号名不分大小写并忽略首尾空格() {
        var limiter = Create(out _);

        for (var attempt = 0; attempt < 5; attempt++) {
            limiter.RecordFailure("  WXJ ", "203.0.113.9");
        }

        Assert.False(limiter.TryEnter("wxj", "203.0.113.9", out _));
        Assert.False(limiter.TryEnter("Wxj", "203.0.113.10", out _));
    }

    [Fact]
    public void 不同账号和不同地址各自计算() {
        var limiter = Create(out _);

        for (var attempt = 0; attempt < 5; attempt++) {
            limiter.RecordFailure("wxj", "203.0.113.9");
        }

        Assert.True(limiter.TryEnter("gzj", "203.0.113.9", out _));
        Assert.False(limiter.TryEnter("wxj", "203.0.113.9", out _));
    }

    [Fact]
    public void 重试时间向上取整到整秒_提示语按分钟说() {
        var limiter = Create(out var time);
        for (var attempt = 0; attempt < 5; attempt++) {
            limiter.RecordFailure("wxj", "203.0.113.9");
        }

        time.Advance(TimeSpan.FromMinutes(14.5));
        Assert.False(limiter.TryEnter("wxj", "203.0.113.9", out var retryAfter));
        Assert.Equal(30, retryAfter);

        Assert.Equal("尝试次数太多，请 1 分钟后再试。", LoginAttemptLimiter.Describe(30));
        Assert.Equal("尝试次数太多，请 2 分钟后再试。", LoginAttemptLimiter.Describe(61));
        Assert.Equal("尝试次数太多，请 15 分钟后再试。", LoginAttemptLimiter.Describe(900));
    }
}
