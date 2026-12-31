// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Security.Cryptography;
using Microsoft.Extensions.Caching.Memory;

namespace OurStory.Services.Tarot.Services;

/// <summary>
/// 一次洗牌的结果：留给前端的是不透明的编号，牌序只存在服务器上。
/// </summary>
public sealed record TarotShuffleModel(string ShuffleId, int CardCount);

/// <summary>
/// 洗好的牌暂存在内存里十分钟：你点的是第几张，翻开的就是那张，不是点完再随机。
/// </summary>
public sealed class TarotShuffleStore {
    /// <summary>
    /// 摊开来给你选的牌数
    /// </summary>
    public const int CardCount = 22;

    internal const string Prefix = "tarot:shuffle:";
    private static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);
    private readonly IMemoryCache cache;

    /// <summary>
    /// 初始化洗牌暂存
    /// </summary>
    public TarotShuffleStore(IMemoryCache cache) {
        this.cache = cache;
    }

    /// <summary>
    /// 替某个人洗一副牌，返回编号和摊开的牌数
    /// </summary>
    public TarotShuffleModel Create(int userId) {
        var deck = Enumerable.Range(0, Models.TarotCatalogue.All.Count).ToArray();
        for (var index = deck.Length - 1; index > 0; index--) {
            var swap = RandomNumberGenerator.GetInt32(index + 1);
            (deck[index], deck[swap]) = (deck[swap], deck[index]);
        }

        var order = deck.Take(CardCount).ToArray();
        var id = Convert.ToHexString(RandomNumberGenerator.GetBytes(12)).ToLowerInvariant();
        cache.Set(Prefix + id, new Entry(userId, order), Lifetime);
        return new TarotShuffleModel(id, CardCount);
    }

    /// <summary>
    /// 取走一副牌：只能由洗牌的人取，而且只能取一次
    /// </summary>
    public bool TryTake(string? shuffleId, int userId, out IReadOnlyList<int> order) {
        order = [];
        if (string.IsNullOrWhiteSpace(shuffleId) || shuffleId.Length > 64) {
            return false;
        }

        var key = Prefix + shuffleId;
        if (!cache.TryGetValue(key, out Entry? entry) || entry is null || entry.UserId != userId) {
            return false;
        }

        cache.Remove(key);
        order = entry.Order;
        return true;
    }

    internal sealed record Entry(int UserId, int[] Order);
}
