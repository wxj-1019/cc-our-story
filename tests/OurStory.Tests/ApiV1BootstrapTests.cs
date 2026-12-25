// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Web.Api.V1;
using System.Security.Claims;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>Next.js 启动所需的安全引导契约</summary>
public class ApiV1BootstrapTests {
    [Fact]
    public void 访客引导不包含用户和私密字段() {
        var response = ApiV1Bootstrap.Create(null, new SiteSettings {
            SiteTitle = "我的时光",
            MembersOnly = true,
            PersonalMode = true
        }, new DateOnly(2026, 12, 24), "csrf-token");

        using var json = JsonDocument.Parse(JsonSerializer.Serialize(response, Web));
        var root = json.RootElement;

        Assert.True(root.GetProperty("ok").GetBoolean());
        Assert.False(root.GetProperty("authenticated").GetBoolean());
        Assert.Equal(JsonValueKind.Null, root.GetProperty("user").ValueKind);
        Assert.Equal("我的时光", root.GetProperty("site").GetProperty("title").GetString());
        Assert.True(root.GetProperty("site").GetProperty("membersOnly").GetBoolean());
        Assert.True(root.GetProperty("site").GetProperty("personalMode").GetBoolean());
        Assert.Equal("2026-12-24", root.GetProperty("today").GetString());
        Assert.Equal("csrf-token", root.GetProperty("csrfToken").GetString());
        Assert.DoesNotContain("password", root.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("secret", root.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("visitorHash", root.GetRawText(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void 登录成员引导包含最小身份信息() {
        var user = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, "7"),
            new Claim(ClaimTypes.Name, "boy"),
            new Claim(ClaimTypes.Role, UserRole.Boy.ToString())
        ], "test"));

        var response = ApiV1Bootstrap.Create(user, new SiteSettings { BoyName = "阿明" }, new DateOnly(2026, 12, 24), "csrf-token");

        using var json = JsonDocument.Parse(JsonSerializer.Serialize(response, Web));
        var root = json.RootElement;
        Assert.True(root.GetProperty("authenticated").GetBoolean());
        Assert.Equal(7, root.GetProperty("user").GetProperty("id").GetInt32());
        Assert.Equal("boy", root.GetProperty("user").GetProperty("userName").GetString());
        Assert.Equal("boy", root.GetProperty("user").GetProperty("role").GetString());
        // 页面上用站点设置里的称呼，不是登录名；后台改了名字不用重新登录就生效。
        Assert.Equal("阿明", root.GetProperty("user").GetProperty("displayName").GetString());
    }

    [Fact]
    public void 个人模式下登录成员的引导不带双人称呼() {
        var user = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, "7"),
            new Claim(ClaimTypes.Role, UserRole.Girl.ToString())
        ], "test"));

        var response = ApiV1Bootstrap.Create(user, new SiteSettings { PersonalMode = true, GirlName = "小予" }, new DateOnly(2026, 12, 24), "csrf-token");

        Assert.Equal(string.Empty, response.User?.DisplayName);
        Assert.DoesNotContain("小予", JsonSerializer.Serialize(response, Web), StringComparison.Ordinal);
    }

    /// <summary>接口实际使用的序列化设置，和小驼峰的 JSON 契约保持一致。</summary>
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
}
