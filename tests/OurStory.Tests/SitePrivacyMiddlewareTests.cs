// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Services.Settings;
using OurStory.Web.Infrastructure;
using System.Security.Claims;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 整站仅情侣可见：谁被挡在外面、谁一直放行
/// </summary>
public class SitePrivacyMiddlewareTests {
    private const string Original = "/uploads/ourstory/public/2026/08/photo.png";
    private const string Derived = "/media/cover/ourstory/public/2026/08/photo.png";

    /// <summary>开关关着时保持作者原本的行为，访客想到哪就到哪。</summary>
    [Theory]
    [InlineData("/")]
    [InlineData(Original)]
    [InlineData(Derived)]
    [InlineData("/api/heartbeat")]
    public async Task 开关关着时访客照常访问(string path) {
        var (pipeline, reached, services) = Build(new SettingsStub(), null);

        await pipeline(Request(services, path));

        Assert.True(reached());
    }

    /// <summary>访客打开任何页面都被送去登录页，并带上原来要去的地址，登录后能回到那一页。</summary>
    [Theory]
    [InlineData("/", "", "/login?ReturnUrl=%2F")]
    [InlineData("/moments", "?page=2", "/login?ReturnUrl=%2Fmoments%3Fpage%3D2")]
    public async Task 开关打开时访客访问页面被送去登录(string path, string query, string expected) {
        var (pipeline, reached, services) = Build(Locked(), null);
        var context = Request(services, path, query);

        await pipeline(context);

        Assert.False(reached());
        Assert.Equal(StatusCodes.Status302Found, context.Response.StatusCode);
        Assert.Equal(expected, context.Response.Headers.Location.ToString());
    }

    /// <summary>原图是静态文件中间件直接发出去的，开关打开后也要先登录。</summary>
    [Fact]
    public async Task 开关打开时访客拿不到原图() {
        var (pipeline, reached, services) = Build(Locked(), null);
        var context = Request(services, Original);

        await pipeline(context);

        Assert.False(reached());
        Assert.Equal(StatusCodes.Status302Found, context.Response.StatusCode);
        Assert.Equal("/login?ReturnUrl=%2Fuploads%2Fourstory%2Fpublic%2F2026%2F08%2Fphoto.png", context.Response.Headers.Location.ToString());
    }

    /// <summary>缩略图和正文配图走的是取图接口，同样不给。</summary>
    [Fact]
    public async Task 开关打开时访客拿不到派生图() {
        var (pipeline, reached, services) = Build(Locked(), null);
        var context = Request(services, Derived);

        await pipeline(context);

        Assert.False(reached());
        Assert.Equal("/login?ReturnUrl=%2Fmedia%2Fcover%2Fourstory%2Fpublic%2F2026%2F08%2Fphoto.png", context.Response.Headers.Location.ToString());
    }

    /// <summary>站点的接口都在 /api 下面，收不到页面跳转，脚本拿到的是一段读得懂的回执。</summary>
    [Fact]
    public async Task 开关打开时接口请求回401() {
        var (pipeline, reached, services) = Build(Locked(), null);
        var context = Request(services, "/api/heartbeat");
        context.Request.Method = HttpMethods.Post;

        await pipeline(context);

        Assert.False(reached());
        Assert.Equal(StatusCodes.Status401Unauthorized, context.Response.StatusCode);
        Assert.StartsWith("application/json", context.Response.ContentType, StringComparison.OrdinalIgnoreCase);
        using var json = JsonDocument.Parse(await Body(context));
        Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
        Assert.Equal("站点只对两个人开放，登录后才能访问。", json.RootElement.GetProperty("message").GetString());
    }

    /// <summary>
    /// 页面里的 JSON handler 没有统一前缀，认的是前端脚本取 JSON 时自己带的请求头
    /// （anniversaries.js 带 Accept，cycles.js 带 X-Requested-With）
    /// </summary>
    [Theory]
    [InlineData("Accept", "application/json", "/anniversaries", "?handler=Calendar&year=2026&month=8")]
    [InlineData("X-Requested-With", "XMLHttpRequest", "/cycles", "?handler=Calendar&year=2026&month=8")]
    public async Task 开关打开时脚本的JSON请求也回401(string header, string value, string path, string query) {
        var (pipeline, reached, services) = Build(Locked(), null);
        var context = Request(services, path, query);
        context.Request.Headers[header] = value;

        await pipeline(context);

        Assert.False(reached());
        Assert.Equal(StatusCodes.Status401Unauthorized, context.Response.StatusCode);
        Assert.False(context.Response.Headers.ContainsKey("Location"));
    }

    /// <summary>两位成员登录后一切照旧：页面、原图、派生图都拿得到。</summary>
    [Theory]
    [InlineData("/")]
    [InlineData(Original)]
    [InlineData(Derived)]
    public async Task 开关打开时登录成员照常访问(string path) {
        var (pipeline, reached, services) = Build(Locked(), Member());

        await pipeline(Request(services, path));

        Assert.True(reached());
    }

    /// <summary>登录页、退出登录、健康检查、错误页和站点自己的样式脚本，开关打开也照常放行。</summary>
    [Theory]
    [InlineData("/login")]
    [InlineData("/logout")]
    [InlineData("/healthz")]
    [InlineData("/favicon.ico")]
    [InlineData("/manifest.webmanifest")]
    [InlineData("/sw.js")]
    [InlineData("/robots.txt")]
    [InlineData("/sitemap.xml")]
    [InlineData("/assets/variables.css")]
    [InlineData("/assets/admin.css")]
    [InlineData("/assets/icons/icon-192.png")]
    [InlineData("/error/500")]
    [InlineData("/api/v1/me")]
    [InlineData("/api/v1/auth/login")]
    [InlineData("/api/v1/auth/logout")]
    public async Task 开关打开时这些地址仍然放行(string path) {
        var (pipeline, reached, services) = Build(Locked(), null);

        await pipeline(Request(services, path));

        Assert.True(reached());
    }

    /// <summary>登录表单是 POST 到 /login 的，也得放行，不然谁都进不来。</summary>
    [Fact]
    public async Task 开关打开时登录表单也能提交() {
        var (pipeline, reached, services) = Build(Locked(), null);
        var context = Request(services, "/login");
        context.Request.Method = HttpMethods.Post;

        await pipeline(context);

        Assert.True(reached());
    }

    /// <summary>只放行安全引导和登录入口，其它 v1 接口仍要登录。</summary>
    [Fact]
    public async Task 开关打开时其它v1接口仍回401() {
        var (pipeline, reached, services) = Build(Locked(), null);
        var context = Request(services, "/api/v1/moments");

        await pipeline(context);

        Assert.False(reached());
        Assert.Equal(StatusCodes.Status401Unauthorized, context.Response.StatusCode);
    }

    /// <summary>站点设置读不出来时，放行名单照样放行，否则错误页和登录页都出不来。</summary>
    [Theory]
    [InlineData("/login")]
    [InlineData("/error/500")]
    [InlineData("/assets/variables.css")]
    public async Task 设置读不出来时放行名单照样放行(string path) {
        var (pipeline, reached, services) = Build(new BrokenSettingsStub(), null);

        await pipeline(Request(services, path));

        Assert.True(reached());
    }

    /// <summary>站点设置读不出来时宁可全站打不开，也不放陌生人进去。</summary>
    [Fact]
    public async Task 设置读不出来时不放行() {
        var (pipeline, _, services) = Build(new BrokenSettingsStub(), Member());

        await Assert.ThrowsAsync<InvalidOperationException>(() => pipeline(Request(services, "/")));
    }

    /// <summary>开关打开时的站点设置</summary>
    private static SettingsStub Locked() => new(new SiteSettings { MembersOnly = true });

    /// <summary>
    /// 只挂了私密检查的一条管道，走到头时 reached 返回 true
    /// </summary>
    private static (RequestDelegate Pipeline, Func<bool> Reached, IServiceProvider Services) Build(
        ISettingsService settings,
        ClaimsPrincipal? identity) {
        var reached = false;
        var services = new ServiceCollection();
        _ = services.AddSingleton(settings);
        _ = services.AddSingleton<IAuthenticationService>(new AuthenticationStub(identity));

        var provider = services.BuildServiceProvider();
        var app = new ApplicationBuilder(provider);
        _ = app.UseSitePrivacy();
        app.Run(context => {
            reached = true;
            return Task.CompletedTask;
        });
        return (app.Build(), () => reached, provider);
    }

    /// <summary>一个带着访客身份的请求</summary>
    private static DefaultHttpContext Request(IServiceProvider services, string path, string query = "") {
        var context = new DefaultHttpContext { RequestServices = services, User = new ClaimsPrincipal(new ClaimsIdentity()) };
        context.Request.Method = HttpMethods.Get;
        context.Request.Path = path;
        context.Request.QueryString = new QueryString(query);
        context.Response.Body = new MemoryStream();
        return context;
    }

    /// <summary>把管道写进响应体的内容读出来</summary>
    private static async Task<string> Body(DefaultHttpContext context) {
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body, leaveOpen: true);
        return await reader.ReadToEndAsync();
    }

    /// <summary>已登录的男主，票据的写法和 DailyVisitRewardTests 里一样</summary>
    private static ClaimsPrincipal Member() =>
        new(new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, "1"),
                new Claim(ClaimTypes.Role, UserRole.Boy.ToString())
            ],
            "test"));

    /// <summary>不走 Cookie，直接报出测试安排好的身份</summary>
    private sealed class AuthenticationStub(ClaimsPrincipal? identity) : IAuthenticationService {
        public Task<AuthenticateResult> AuthenticateAsync(HttpContext context, string? scheme) =>
            Task.FromResult(identity is null
                ? AuthenticateResult.NoResult()
                : AuthenticateResult.Success(new AuthenticationTicket(identity, "test")));

        public Task ChallengeAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => Task.CompletedTask;

        public Task ForbidAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => Task.CompletedTask;

        public Task SignInAsync(HttpContext context, string? scheme, ClaimsPrincipal principal, AuthenticationProperties? properties) => Task.CompletedTask;

        public Task SignOutAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => Task.CompletedTask;
    }

    /// <summary>站点设置读不出来的替身</summary>
    private sealed class BrokenSettingsStub : ISettingsService {
        public Task<SiteSettings> GetAsync(CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("设置表读不出来");

        public Task SaveAsync(SiteSettings settings, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task<string?> GetRawAsync(string key, CancellationToken cancellationToken = default) => Task.FromResult<string?>(null);

        public Task SetRawAsync(string key, string value, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
