// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.Caching.Memory;
using OurStory.Core.Models;
using OurStory.Services.Settings;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 「整站仅情侣可见」这个开关的存与读
/// </summary>
public class SitePrivacySettingsTests {
    /// <summary>全新部署的设置表里没有这一项，读出来必须是关着的，保持作者原本的行为。</summary>
    [Fact]
    public async Task 默认是关着的() {
        await using var db = TestDoubles.Database(nameof(默认是关着的));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new SettingsService(db, cache);

        Assert.False(new SiteSettings().MembersOnly);
        Assert.False((await service.GetAsync()).MembersOnly);
        Assert.Null(await service.GetRawAsync(SettingKeys.MembersOnly));
    }

    /// <summary>保存之后，下一次请求（新的作用域）读到的就是新值，不用重启也不用等缓存过期。</summary>
    [Fact]
    public async Task 打开之后下一次读取就是新值() {
        await using var db = TestDoubles.Database(nameof(打开之后下一次读取就是新值));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new SettingsService(db, cache);

        // 先读一次，让默认值进缓存
        Assert.False((await service.GetAsync()).MembersOnly);

        var site = await service.GetAsync();
        site.MembersOnly = true;
        await service.SaveAsync(site);

        // 保存会清掉缓存：读到的是库里那份新值，不是刚才被改过的那个对象
        var reloaded = await new SettingsService(db, cache).GetAsync();
        Assert.NotSame(site, reloaded);
        Assert.True(reloaded.MembersOnly);
        Assert.Equal("1", await service.GetRawAsync(SettingKeys.MembersOnly));
    }

    /// <summary>再关掉同样立刻生效。</summary>
    [Fact]
    public async Task 关掉之后下一次读取就是新值() {
        await using var db = TestDoubles.Database(nameof(关掉之后下一次读取就是新值));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new SettingsService(db, cache);

        var site = await service.GetAsync();
        site.MembersOnly = true;
        await service.SaveAsync(site);

        site = await service.GetAsync();
        site.MembersOnly = false;
        await service.SaveAsync(site);

        Assert.False((await new SettingsService(db, cache).GetAsync()).MembersOnly);
        Assert.Equal("0", await service.GetRawAsync(SettingKeys.MembersOnly));
    }
}
