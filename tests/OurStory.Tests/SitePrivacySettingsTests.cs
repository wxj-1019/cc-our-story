// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.AspNetCore.Mvc.ViewFeatures;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Services.Settings;
using OurStory.Web.Areas.Admin.Pages;
using System.Security.Claims;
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

        Assert.False((await service.GetAsync()).MembersOnly);

        var site = await service.GetAsync();
        site.MembersOnly = true;
        await service.SaveAsync(site);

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

    /// <summary>后台页面把当前的开关状态回显出来。</summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task 后台页面回显开关状态(bool membersOnly) {
        await using var db = TestDoubles.Database(nameof(后台页面回显开关状态));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var settings = new SettingsService(db, cache);
        var site = await settings.GetAsync();
        site.MembersOnly = membersOnly;
        await settings.SaveAsync(site);
        var page = Page(settings, Member());

        await page.OnGetAsync(default);

        Assert.Equal(membersOnly, page.Input.MembersOnly);
    }

    /// <summary>后台勾上再保存，设置里就是打开的。</summary>
    [Fact]
    public async Task 后台勾选之后保存进了设置() {
        await using var db = TestDoubles.Database(nameof(后台勾选之后保存进了设置));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var settings = new SettingsService(db, cache);
        var root = TempRoot();
        try {
            var page = Page(settings, Member(), root);
            page.Input = new SettingsModel.InputModel {
                SiteTitle = "我们的小宇宙",
                BoyName = "他",
                GirlName = "她",
                MembersOnly = true
            };

            var result = await page.OnPostAsync(default);

            Assert.IsType<RedirectToPageResult>(result);
            Assert.True((await settings.GetAsync()).MembersOnly);
        } finally {
            if (Directory.Exists(root)) {
                Directory.Delete(root, recursive: true);
            }
        }
    }

    /// <summary>别的内容填错了、这一下没存成的时候，开关不能「看着已经生效」。</summary>
    [Fact]
    public async Task 没存成功时开关不会生效() {
        await using var db = TestDoubles.Database(nameof(没存成功时开关不会生效));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var settings = new SettingsService(db, cache);
        var root = TempRoot();
        try {
            var page = Page(settings, Member(), root);
            page.Input = new SettingsModel.InputModel {
                SiteTitle = "我们的小宇宙",
                BoyName = "他",
                GirlName = "她",
                MembersOnly = true,
                ShopPriceMax = 0
            };

            var result = await page.OnPostAsync(default);

            Assert.IsType<PageResult>(result);
            Assert.Equal("心愿的价格要在 1 到 99999 之间。", page.Error);
            Assert.False((await settings.GetAsync()).MembersOnly);
        } finally {
            if (Directory.Exists(root)) {
                Directory.Delete(root, recursive: true);
            }
        }
    }

    /// <summary>个人模式默认关闭，开启后下一次读取就生效。</summary>
    [Fact]
    public async Task 个人模式默认关闭且保存后立即生效() {
        await using var db = TestDoubles.Database(nameof(个人模式默认关闭且保存后立即生效));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new SettingsService(db, cache);

        Assert.False(new SiteSettings().PersonalMode);
        Assert.False((await service.GetAsync()).PersonalMode);

        var site = await service.GetAsync();
        site.PersonalMode = true;
        await service.SaveAsync(site);

        Assert.True((await new SettingsService(db, cache).GetAsync()).PersonalMode);
        Assert.Equal("1", await service.GetRawAsync(SettingKeys.PersonalMode));
    }

    /// <summary>后台打开个人模式后，保存进设置。</summary>
    [Fact]
    public async Task 后台打开个人模式后保存进设置() {
        await using var db = TestDoubles.Database(nameof(后台打开个人模式后保存进设置));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var settings = new SettingsService(db, cache);
        var root = TempRoot();
        try {
            var page = Page(settings, Member(), root);
            page.Input = new SettingsModel.InputModel {
                SiteTitle = "我的时光",
                BoyName = "我",
                GirlName = "我",
                PersonalMode = true
            };

            var result = await page.OnPostAsync(default);

            Assert.IsType<RedirectToPageResult>(result);
            Assert.True((await settings.GetAsync()).PersonalMode);
        } finally {
            if (Directory.Exists(root)) {
                Directory.Delete(root, recursive: true);
            }
        }
    }

    /// <summary>每次测试单独用的临时目录，站点配置文件写在这里</summary>
    private static string TempRoot() {
        var root = Path.Combine(Path.GetTempPath(), "ourstory-privacy-" + Guid.NewGuid().ToString("n"));
        _ = Directory.CreateDirectory(root);
        return root;
    }

    /// <summary>
    /// 站点设置页的页面模型，带上登录身份和临时数据；root 传了就把配置文件写到那个目录里
    /// </summary>
    private static SettingsModel Page(ISettingsService settings, ClaimsPrincipal user, string? root = null) {
        var configuration = root is null
            ? TestDoubles.Configuration()
            : new ActiveConfiguration(new ConfigurationStore(root), new OurStoryConfiguration());

        var httpContext = new DefaultHttpContext {
            RequestServices = new ServiceCollection()
                .AddSingleton<ITempDataProvider, MemoryTempDataProvider>()
                .AddSingleton<ITempDataDictionaryFactory, TempDataDictionaryFactory>()
                .BuildServiceProvider(),
            User = user
        };
        return new SettingsModel(settings, configuration) {
            PageContext = new PageContext { HttpContext = httpContext }
        };
    }

    /// <summary>已登录的男主：心意规则只有男主能改，保存流程要走完整</summary>
    private static ClaimsPrincipal Member() =>
        new(new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, "1"),
                new Claim(ClaimTypes.Role, UserRole.Boy.ToString())
            ],
            "test"));

    /// <summary>临时数据只放在内存里，写法照 MomentEditPageTests</summary>
    private sealed class MemoryTempDataProvider : ITempDataProvider {
        public IDictionary<string, object> LoadTempData(HttpContext context) => new Dictionary<string, object>();

        public void SaveTempData(HttpContext context, IDictionary<string, object> values) { }
    }
}
