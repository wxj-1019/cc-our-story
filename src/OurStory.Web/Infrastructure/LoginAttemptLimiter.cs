// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See the LICENSE file in the project root for full license information.

using Microsoft.Extensions.Caching.Memory;

namespace OurStory.Web.Infrastructure;

/// <summary>
/// 登录失败按账号、按来源地址分别计数；窗口内失败太多次就暂时拒绝，连正确的密码也不再去试，
/// 这样猜密码的人每 15 分钟最多只有几次机会。状态只存在当前进程内，分区由 MemoryCache 自动过期清理。
/// </summary>
public sealed class LoginAttemptLimiter {
    private const int MaximumAccountFailures = 5;
    private const int MaximumAddressFailures = 20;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(15);
    private readonly IMemoryCache _cache;
    private readonly TimeProvider _time;
    private readonly Lock _gate = new();

    public LoginAttemptLimiter(IMemoryCache cache) : this(cache, TimeProvider.System) { }

    public LoginAttemptLimiter(IMemoryCache cache, TimeProvider time) {
        _cache = cache;
        _time = time;
    }

    /// <summary>还能不能试。<paramref name="retryAfterSeconds"/> 是被拒绝时还要等的秒数。</summary>
    public bool TryEnter(string? userName, string? address, out int retryAfterSeconds) {
        lock (_gate) {
            var now = _time.GetUtcNow();
            var account = Current(AccountKey(userName), now);
            var source = Current(AddressKey(address), now);
            var accountBlocked = account.Count >= MaximumAccountFailures;
            var addressBlocked = source.Count >= MaximumAddressFailures;
            retryAfterSeconds = accountBlocked || addressBlocked
                ? Math.Max(accountBlocked ? SecondsUntil(account.ResetAt, now) : 0,
                    addressBlocked ? SecondsUntil(source.ResetAt, now) : 0)
                : 0;
            return !accountBlocked && !addressBlocked;
        }
    }

    public void RecordFailure(string? userName, string? address) {
        lock (_gate) {
            var now = _time.GetUtcNow();
            Bump(AccountKey(userName), now);
            Bump(AddressKey(address), now);
        }
    }

    /// <summary>登录成功后清掉这个账号的计数；来源地址的计数留着，换着账号猜的人不受影响。</summary>
    public void ResetAccount(string? userName) {
        lock (_gate) {
            _cache.Remove(AccountKey(userName));
        }
    }

    /// <summary>给访客看的一句话：还要等多久。</summary>
    public static string Describe(int retryAfterSeconds) {
        var minutes = Math.Max(1, (int)Math.Ceiling(retryAfterSeconds / 60d));
        return $"尝试次数太多，请 {minutes} 分钟后再试。";
    }

    private FailureWindow Current(string key, DateTimeOffset now) {
        var stored = _cache.Get<FailureWindow>(key);
        return stored is null || now >= stored.ResetAt ? new FailureWindow(0, now.Add(Window)) : stored;
    }

    private void Bump(string key, DateTimeOffset now) {
        var current = Current(key, now);
        current = current with { Count = current.Count + 1 };
        _cache.Set(key, current, new MemoryCacheEntryOptions {
            AbsoluteExpirationRelativeToNow = current.ResetAt - now
        });
    }

    private static int SecondsUntil(DateTimeOffset resetAt, DateTimeOffset now) =>
        Math.Max(1, (int)Math.Ceiling((resetAt - now).TotalSeconds));

    // 账号名不分大小写、忽略首尾空格、长度截断：大小写变体绕不过计数，超长输入也撑不大缓存。
    private static string AccountKey(string? userName) {
        var name = (userName ?? string.Empty).Trim().ToLowerInvariant();
        return "login:limit:account:" + name[..Math.Min(name.Length, 64)];
    }

    private static string AddressKey(string? address) => "login:limit:address:" + address;

    private sealed record FailureWindow(int Count, DateTimeOffset ResetAt);
}
