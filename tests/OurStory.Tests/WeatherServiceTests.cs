// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.Caching.Memory;
using OurStory.Core.Configuration;
using OurStory.Core.Options;
using OurStory.Services.Weather;
using System.Collections.Concurrent;
using Xunit;

namespace OurStory.Tests;

/// <summary>天气缓存、并发刷新、陈旧回退和调用方取消都由测试时钟控制。</summary>
public sealed class WeatherServiceTests : IDisposable {
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ourstory-weather-service-" + Guid.NewGuid().ToString("n"));

    public WeatherServiceTests() => Directory.CreateDirectory(_root);

    [Fact]
    public async Task 未启用或没有默认城市时不访问数据源() {
        var provider = new ProviderStub();
        var service = Service(provider, new WeatherOptions());

        var result = await service.DefaultAsync(CancellationToken.None);

        Assert.Equal(WeatherResultStatus.Disabled, result.Status);
        Assert.Equal(0, provider.DefaultCalls);
    }

    [Fact]
    public async Task 默认城市在十五分钟内只取一次且名称经过清理() {
        var provider = new ProviderStub { DefaultHandler = (_, _) => Task.FromResult<WeatherFacts?>(Facts()) };
        var time = TestDoubles.Time();
        var service = Service(provider, new WeatherOptions { Enabled = true, DefaultCity = "  上海, 中国  " }, time, out _);

        var first = await service.DefaultAsync(CancellationToken.None);
        time.Advance(TimeSpan.FromMinutes(14));
        var second = await service.DefaultAsync(CancellationToken.None);

        Assert.Equal(WeatherResultStatus.Success, first.Status);
        Assert.Equal("上海, 中国", first.Snapshot!.LocationLabel);
        Assert.False(first.Snapshot.Stale);
        Assert.Equal(first.Snapshot.FetchedAt, second.Snapshot!.FetchedAt);
        Assert.Equal(1, provider.DefaultCalls);
        Assert.Equal("上海, 中国", Assert.Single(provider.Cities));
    }

    [Fact]
    public async Task 缓存过期才刷新且失败时保留原时间标记陈旧() {
        var answers = new Queue<WeatherFacts?>([Facts(), null]);
        var provider = new ProviderStub {
            DefaultHandler = (_, _) => Task.FromResult(answers.Dequeue())
        };
        var time = TestDoubles.Time();
        var service = Service(provider, Enabled(), time, out _);

        var fresh = await service.DefaultAsync(CancellationToken.None);
        time.Advance(TimeSpan.FromMinutes(16));
        var stale = await service.DefaultAsync(CancellationToken.None);

        Assert.Equal(2, provider.DefaultCalls);
        Assert.Equal(WeatherResultStatus.Success, stale.Status);
        Assert.True(stale.Snapshot!.Stale);
        Assert.Equal(fresh.Snapshot!.FetchedAt, stale.Snapshot.FetchedAt);
        Assert.Equal(fresh.Snapshot.ObservedAt, stale.Snapshot.ObservedAt);
    }

    [Fact]
    public async Task 刷新失败后有短暂退避不会每个请求都打第三方() {
        var answers = new Queue<WeatherFacts?>([Facts(), null, Facts()]);
        var provider = new ProviderStub {
            DefaultHandler = (_, _) => Task.FromResult(answers.Dequeue())
        };
        var time = TestDoubles.Time();
        var service = Service(provider, Enabled(), time, out _);

        await service.DefaultAsync(CancellationToken.None);
        time.Advance(TimeSpan.FromMinutes(16));
        var stale = await service.DefaultAsync(CancellationToken.None);
        var backedOff = await service.DefaultAsync(CancellationToken.None);

        Assert.Equal(2, provider.DefaultCalls);
        Assert.True(stale.Snapshot!.Stale);
        Assert.True(backedOff.Snapshot!.Stale);

        time.Advance(TimeSpan.FromSeconds(31));
        var recovered = await service.DefaultAsync(CancellationToken.None);
        Assert.Equal(3, provider.DefaultCalls);
        Assert.False(recovered.Snapshot!.Stale);
    }

    [Fact]
    public async Task 没有缓存或缓存太旧时失败就是不可用() {
        var provider = new ProviderStub { DefaultHandler = (_, _) => Task.FromResult<WeatherFacts?>(null) };
        var time = TestDoubles.Time();
        var service = Service(provider, Enabled(), time, out _);

        var missing = await service.DefaultAsync(CancellationToken.None);
        Assert.Equal(WeatherResultStatus.Unavailable, missing.Status);

        time.Advance(TimeSpan.FromSeconds(31));
        provider.DefaultHandler = Sequence([Facts(), null]);
        var fresh = await service.DefaultAsync(CancellationToken.None);
        time.Advance(TimeSpan.FromHours(6).Add(TimeSpan.FromMinutes(1)));
        var expired = await service.DefaultAsync(CancellationToken.None);

        Assert.Equal(WeatherResultStatus.Success, fresh.Status);
        Assert.Equal(WeatherResultStatus.Unavailable, expired.Status);
    }

    [Fact]
    public async Task 同一次并发未命中只发起一次共享刷新() {
        var answer = new TaskCompletionSource<WeatherFacts?>(TaskCreationOptions.RunContinuationsAsynchronously);
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var provider = new ProviderStub {
            DefaultHandler = (_, _) => {
                started.TrySetResult();
                return answer.Task;
            }
        };
        var service = Service(provider, Enabled(), TestDoubles.Time(), out _);

        var first = service.DefaultAsync(CancellationToken.None);
        await started.Task;
        var rest = Enumerable.Range(0, 15).Select(_ => service.DefaultAsync(CancellationToken.None)).ToArray();
        answer.SetResult(Facts());
        var results = await Task.WhenAll(new[] { first }.Concat(rest));

        Assert.Equal(1, provider.DefaultCalls);
        Assert.All(results, result => Assert.Equal(WeatherResultStatus.Success, result.Status));
    }

    [Fact]
    public async Task 一个调用方取消不会取消其他人的共享刷新() {
        var answer = new TaskCompletionSource<WeatherFacts?>(TaskCreationOptions.RunContinuationsAsynchronously);
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var provider = new ProviderStub {
            DefaultHandler = (_, cancellationToken) => {
                started.TrySetResult();
                return answer.Task.WaitAsync(cancellationToken);
            }
        };
        var service = Service(provider, Enabled(), TestDoubles.Time(), out _);
        using var cancellation = new CancellationTokenSource();

        var first = service.DefaultAsync(cancellation.Token);
        await started.Task;
        cancellation.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => first);
        var second = service.DefaultAsync(CancellationToken.None);
        answer.SetResult(Facts());
        var result = await second;

        Assert.Equal(1, provider.DefaultCalls);
        Assert.Equal(WeatherResultStatus.Success, result.Status);
    }

    [Fact]
    public async Task 附近坐标先粗化再共享缓存但不同网格互不影响() {
        var provider = new ProviderStub {
            NearbyHandler = (grid, _) => Task.FromResult<WeatherFacts?>(Facts())
        };
        var service = Service(provider, Enabled(), TestDoubles.Time(), out _);

        var first = await service.NearbyAsync(31.230416, 121.473701, CancellationToken.None);
        var second = await service.NearbyAsync(31.230001, 121.473999, CancellationToken.None);
        var other = await service.NearbyAsync(31.26, 121.5, CancellationToken.None);

        Assert.Equal(WeatherResultStatus.Success, first.Status);
        Assert.Equal("附近", first.Snapshot!.LocationLabel);
        Assert.Equal(2, provider.NearbyCalls);
        Assert.Equal(new[] { "31.2,121.5", "31.3,121.5" }, provider.Grids.Select(grid => grid.Key).Order().ToArray());
        Assert.Equal(WeatherResultStatus.Success, second.Status);
        Assert.Equal(WeatherResultStatus.Success, other.Status);
    }

    [Fact]
    public async Task 附近开关和坐标校验都在访问数据源之前() {
        var provider = new ProviderStub();
        var disabled = Service(provider, new WeatherOptions { Enabled = true, DefaultCity = "上海", NearbyEnabled = false }, TestDoubles.Time(), out _);
        var service = Service(provider, Enabled(), TestDoubles.Time(), out _);

        Assert.Equal(WeatherResultStatus.Disabled, (await disabled.NearbyAsync(31.2, 121.5, CancellationToken.None)).Status);
        Assert.Equal(WeatherResultStatus.Invalid, (await service.NearbyAsync(double.NaN, 121.5, CancellationToken.None)).Status);
        Assert.Equal(0, provider.NearbyCalls);
    }

    [Fact]
    public async Task 默认城市修改后无需重启就使用新缓存项() {
        var provider = new ProviderStub { DefaultHandler = (_, _) => Task.FromResult<WeatherFacts?>(Facts()) };
        var service = Service(provider, Enabled(), TestDoubles.Time(), out var configuration);

        await service.DefaultAsync(CancellationToken.None);
        Assert.True(configuration.Update(next => next.Weather.DefaultCity = "杭州", out var error));
        Assert.Null(error);
        var changed = await service.DefaultAsync(CancellationToken.None);

        Assert.Equal(2, provider.DefaultCalls);
        Assert.Equal(new[] { "上海", "杭州" }, provider.Cities.ToArray());
        Assert.Equal("杭州", changed.Snapshot!.LocationLabel);
    }

    [Fact]
    public async Task 整体未启用时双城都禁用且不访问数据源() {
        var provider = new ProviderStub();
        var service = Service(provider, new WeatherOptions {
            Enabled = false,
            DefaultCity = "上海",
            BoyCity = "北京",
            GirlCity = "深圳"
        });

        var pair = await service.DefaultPairAsync(CancellationToken.None);

        Assert.Equal(WeatherResultStatus.Disabled, pair.Boy.Status);
        Assert.Equal(WeatherResultStatus.Disabled, pair.Girl.Status);
        Assert.Null(pair.Boy.Snapshot);
        Assert.Null(pair.Girl.Snapshot);
        Assert.Equal(0, provider.DefaultCalls);
    }

    [Fact]
    public async Task 旧配置只有默认城市时双城回退同一城市并共享缓存() {
        var provider = new ProviderStub { DefaultHandler = (_, _) => Task.FromResult<WeatherFacts?>(Facts()) };
        var service = Service(provider, new WeatherOptions { Enabled = true, DefaultCity = " 上海, 中国 " });

        var pair = await service.DefaultPairAsync(CancellationToken.None);

        Assert.Equal(WeatherResultStatus.Success, pair.Boy.Status);
        Assert.Equal(WeatherResultStatus.Success, pair.Girl.Status);
        Assert.Equal("上海, 中国", pair.Boy.Snapshot!.LocationLabel);
        Assert.Equal("上海, 中国", pair.Girl.Snapshot!.LocationLabel);
        Assert.Equal(pair.Boy.Snapshot.FetchedAt, pair.Girl.Snapshot.FetchedAt);
        Assert.Equal(1, provider.DefaultCalls);
        Assert.Equal("上海, 中国", Assert.Single(provider.Cities));
    }

    [Fact]
    public async Task 双城并发获取且按清理后城市隔离缓存() {
        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var bothStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var started = 0;
        var provider = new ProviderStub {
            DefaultHandler = async (city, _) => {
                if (Interlocked.Increment(ref started) == 2) bothStarted.TrySetResult();
                await gate.Task;
                return Facts() with { TemperatureC = city == "北京" ? -2 : 26 };
            }
        };
        var service = Service(provider, new WeatherOptions {
            Enabled = true,
            DefaultCity = "上海",
            BoyCity = " 北京 ",
            GirlCity = "深圳"
        }, TestDoubles.Time(), out var configuration);

        var pending = service.DefaultPairAsync(CancellationToken.None);
        await bothStarted.Task.WaitAsync(TimeSpan.FromSeconds(5));
        gate.SetResult();
        var pair = await pending;

        Assert.Equal(WeatherResultStatus.Success, pair.Boy.Status);
        Assert.Equal("北京", pair.Boy.Snapshot!.LocationLabel);
        Assert.Equal(-2, pair.Boy.Snapshot.TemperatureC);
        Assert.Equal(WeatherResultStatus.Success, pair.Girl.Status);
        Assert.Equal("深圳", pair.Girl.Snapshot!.LocationLabel);
        Assert.Equal(26, pair.Girl.Snapshot.TemperatureC);
        Assert.Equal(2, provider.DefaultCalls);

        // 只改男方城市时，男方重新取新城市，女方继续命中自己的缓存。
        Assert.True(configuration.Update(next => next.Weather.BoyCity = "广州", out var error));
        Assert.Null(error);
        var changed = await service.DefaultPairAsync(CancellationToken.None);

        Assert.Equal("广州", changed.Boy.Snapshot!.LocationLabel);
        Assert.Equal("深圳", changed.Girl.Snapshot!.LocationLabel);
        Assert.Equal(pair.Girl.Snapshot.FetchedAt, changed.Girl.Snapshot.FetchedAt);
        Assert.Equal(3, provider.DefaultCalls);
        Assert.Equal(1, provider.CityCalls["北京"]);
        Assert.Equal(1, provider.CityCalls["深圳"]);
        Assert.Equal(1, provider.CityCalls["广州"]);
    }

    [Fact]
    public async Task 两槽位相同城市共享同一次单飞与缓存() {
        var answer = new TaskCompletionSource<WeatherFacts?>(TaskCreationOptions.RunContinuationsAsynchronously);
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var provider = new ProviderStub {
            DefaultHandler = (_, _) => {
                started.TrySetResult();
                return answer.Task;
            }
        };
        var service = Service(provider, new WeatherOptions {
            Enabled = true,
            BoyCity = " 北京 ",
            GirlCity = "北京"
        });

        var first = service.DefaultPairAsync(CancellationToken.None);
        await started.Task.WaitAsync(TimeSpan.FromSeconds(5));
        var second = service.DefaultPairAsync(CancellationToken.None);
        answer.SetResult(Facts());
        var pairs = await Task.WhenAll(first, second);

        Assert.Equal(1, provider.DefaultCalls);
        Assert.All(pairs, pair => {
            Assert.Equal(WeatherResultStatus.Success, pair.Boy.Status);
            Assert.Equal(WeatherResultStatus.Success, pair.Girl.Status);
            Assert.Equal("北京", pair.Boy.Snapshot!.LocationLabel);
            Assert.Equal("北京", pair.Girl.Snapshot!.LocationLabel);
        });
    }

    [Fact]
    public async Task 空槽位返回禁用且不访问该槽位数据源() {
        var partialProvider = new ProviderStub { DefaultHandler = (_, _) => Task.FromResult<WeatherFacts?>(Facts()) };
        var partial = Service(partialProvider, new WeatherOptions {
            Enabled = true,
            DefaultCity = "",
            BoyCity = " 北京 ",
            GirlCity = "  "
        });

        var partialPair = await partial.DefaultPairAsync(CancellationToken.None);

        Assert.Equal(WeatherResultStatus.Success, partialPair.Boy.Status);
        Assert.Equal("北京", partialPair.Boy.Snapshot!.LocationLabel);
        Assert.Equal(WeatherResultStatus.Disabled, partialPair.Girl.Status);
        Assert.Equal(1, partialProvider.DefaultCalls);
        Assert.Equal("北京", Assert.Single(partialProvider.Cities));

        var emptyProvider = new ProviderStub();
        var empty = Service(emptyProvider, new WeatherOptions { Enabled = true });
        var emptyPair = await empty.DefaultPairAsync(CancellationToken.None);
        Assert.Equal(WeatherResultStatus.Disabled, emptyPair.Boy.Status);
        Assert.Equal(WeatherResultStatus.Disabled, emptyPair.Girl.Status);
        Assert.Equal(0, emptyProvider.DefaultCalls);
    }

    [Fact]
    public async Task 一城失败退避不会清掉或阻塞另一城的缓存() {
        var shenzhenAttempts = 0;
        var provider = new ProviderStub {
            DefaultHandler = (city, _) => {
                if (city == "北京") return Task.FromResult<WeatherFacts?>(Facts());
                shenzhenAttempts++;
                return Task.FromResult(shenzhenAttempts == 1 ? null : Facts());
            }
        };
        var time = TestDoubles.Time();
        var service = Service(provider, new WeatherOptions {
            Enabled = true,
            BoyCity = "北京",
            GirlCity = "深圳"
        }, time, out _);

        var first = await service.DefaultPairAsync(CancellationToken.None);
        Assert.Equal(WeatherResultStatus.Success, first.Boy.Status);
        Assert.False(first.Boy.Snapshot!.Stale);
        Assert.Equal(WeatherResultStatus.Unavailable, first.Girl.Status);

        // 深圳处于失败退避中不再请求，北京直接命中新鲜缓存。
        var second = await service.DefaultPairAsync(CancellationToken.None);
        Assert.Equal(WeatherResultStatus.Success, second.Boy.Status);
        Assert.False(second.Boy.Snapshot!.Stale);
        Assert.Equal(WeatherResultStatus.Unavailable, second.Girl.Status);
        Assert.Equal(1, provider.CityCalls["北京"]);
        Assert.Equal(1, provider.CityCalls["深圳"]);

        // 退避结束后深圳单独恢复，北京仍在十五分钟保鲜期内不受影响。
        time.Advance(TimeSpan.FromSeconds(31));
        var recovered = await service.DefaultPairAsync(CancellationToken.None);
        Assert.Equal(WeatherResultStatus.Success, recovered.Boy.Status);
        Assert.False(recovered.Boy.Snapshot!.Stale);
        Assert.Equal(WeatherResultStatus.Success, recovered.Girl.Status);
        Assert.False(recovered.Girl.Snapshot!.Stale);
        Assert.Equal(1, provider.CityCalls["北京"]);
        Assert.Equal(2, provider.CityCalls["深圳"]);
    }

    private WeatherService Service(
        ProviderStub provider,
        WeatherOptions options,
        FakeTimeProvider? time = null) =>
        Service(provider, options, time ?? TestDoubles.Time(), out _);

    private WeatherService Service(
        ProviderStub provider,
        WeatherOptions options,
        FakeTimeProvider time,
        out ActiveConfiguration configuration) {
        configuration = new ActiveConfiguration(
            new ConfigurationStore(_root),
            new OurStoryConfiguration { Weather = options });
        return new WeatherService(new MemoryCache(new MemoryCacheOptions()), configuration, provider, time);
    }

    private static WeatherOptions Enabled() => new() { Enabled = true, DefaultCity = "上海" };

    private static WeatherFacts Facts() => new(
        8.5,
        6.25,
        72,
        12.4,
        61,
        WeatherCondition.Rain,
        "小雨",
        1,
        true,
        DateTimeOffset.FromUnixTimeSeconds(1767223200));

    private static Func<string, CancellationToken, Task<WeatherFacts?>> Sequence(params WeatherFacts?[] answers) {
        var queue = new Queue<WeatherFacts?>(answers);
        return (_, _) => Task.FromResult(queue.Dequeue());
    }

    private sealed class ProviderStub : IWeatherProvider {
        private int _defaultCalls;
        private int _nearbyCalls;

        public int DefaultCalls => _defaultCalls;
        public int NearbyCalls => _nearbyCalls;
        public ConcurrentQueue<string> Cities { get; } = new();
        public ConcurrentDictionary<string, int> CityCalls { get; } = new(StringComparer.Ordinal);
        public ConcurrentQueue<WeatherGrid> Grids { get; } = new();
        public Func<string, CancellationToken, Task<WeatherFacts?>> DefaultHandler { get; set; } =
            (_, _) => Task.FromResult<WeatherFacts?>(null);
        public Func<WeatherGrid, CancellationToken, Task<WeatherFacts?>> NearbyHandler { get; set; } =
            (_, _) => Task.FromResult<WeatherFacts?>(null);

        public Task<WeatherFacts?> DefaultAsync(string city, CancellationToken cancellationToken = default) {
            Interlocked.Increment(ref _defaultCalls);
            Cities.Enqueue(city);
            CityCalls.AddOrUpdate(city, 1, (_, count) => count + 1);
            return DefaultHandler(city, cancellationToken);
        }

        public Task<WeatherFacts?> NearbyAsync(WeatherGrid grid, CancellationToken cancellationToken = default) {
            Interlocked.Increment(ref _nearbyCalls);
            Grids.Enqueue(grid);
            return NearbyHandler(grid, cancellationToken);
        }
    }

    public void Dispose() {
        GC.SuppressFinalize(this);
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
