// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Web.Infrastructure;

/// <summary>按访客与记录限制密码尝试次数；状态只存在当前进程内。</summary>
public sealed class UnlockAttemptLimiter {
    private const int MaximumAttempts = 5;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(15);
    private readonly object _gate = new();
    private readonly Dictionary<string, Attempt> _attempts = [];

    public bool TryAcquire(string key, DateTimeOffset now) {
        lock (_gate) {
            var current = _attempts.TryGetValue(key, out var stored) && now < stored.ResetAt
                ? stored
                : default;

            if (current.Count >= MaximumAttempts) {
                return false;
            }

            _attempts[key] = new Attempt(current.Count + 1, current.Count == 0 ? now.Add(Window) : current.ResetAt);
            return true;
        }
    }

    public void Reset(string key) {
        lock (_gate) {
            _ = _attempts.Remove(key);
        }
    }

    private readonly record struct Attempt(int Count, DateTimeOffset ResetAt);
}
