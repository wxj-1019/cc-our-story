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
using Xunit;

namespace OurStory.Tests;

/// <summary>个人记录模式下，情侣专属页面和 API 被隐藏，记录功能保留</summary>
public class PersonalModeTests {
    [Theory]
    [InlineData("/affinity")]
    [InlineData("/cycles")]
    [InlineData("/shop")]
    [InlineData("/admin/affinity")]
    [InlineData("/admin/cycles")]
    [InlineData("/admin/shop")]
    [InlineData("/admin/atmosphere")]
    [InlineData("/api/heartbeat")]
    [InlineData("/api/atmosphere/test")]
    [InlineData("/api/push/send")]
    [InlineData("/api/cycle-insight/test")]
    [InlineData("/api/v1/heartbeat")]
    [InlineData("/api/v1/affinity")]
    [InlineData("/api/v1/cycles")]
    [InlineData("/api/v1/shop")]
    [InlineData("/api/v1/atmosphere")]
    [InlineData("/api/v1/cycle-insight")]
    [InlineData("/api/v1/admin/affinity")]
    [InlineData("/api/v1/admin/cycles")]
    [InlineData("/api/v1/admin/shop")]
    [InlineData("/api/v1/admin/atmosphere")]
    public async Task 个人模式隐藏情侣页面和接口(string path) {
        var (pipeline, reached, services) = Build(Member());
        var context = Request(services, path);

        await pipeline(context);

        Assert.False(reached());
        Assert.Equal(StatusCodes.Status302Found, context.Response.StatusCode);
        Assert.Equal("/", context.Response.Headers.Location.ToString());
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/moments")]
    [InlineData("/anniversaries")]
    [InlineData("/review")]
    [InlineData("/search?q=sea")]
    [InlineData("/admin/moments")]
    [InlineData("/admin/anniversaries")]
    [InlineData("/admin/backup")]
    [InlineData("/admin/media")]
    public async Task 个人模式保留记录功能(string path) {
        var (pipeline, reached, services) = Build(Member());

        await pipeline(Request(services, path));

        Assert.True(reached());
    }

    private static SettingsStub Personal() => new(new SiteSettings { PersonalMode = true });

    private static (RequestDelegate Pipeline, Func<bool> Reached, IServiceProvider Services) Build(ClaimsPrincipal? identity) {
        var reached = false;
        var services = new ServiceCollection();
        _ = services.AddSingleton<ISettingsService>(Personal());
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

    private static DefaultHttpContext Request(IServiceProvider services, string path) {
        var context = new DefaultHttpContext { RequestServices = services, User = new ClaimsPrincipal(new ClaimsIdentity()) };
        context.Request.Method = HttpMethods.Get;
        context.Request.Path = path;
        context.Response.Body = new MemoryStream();
        return context;
    }

    private static ClaimsPrincipal Member() =>
        new(new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, "1"), new Claim(ClaimTypes.Role, UserRole.Boy.ToString())],
            "test"));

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
}
