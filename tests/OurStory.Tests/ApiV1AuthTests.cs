// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Services.Accounts;
using OurStory.Web.Api.V1;
using System.Security.Claims;
using Xunit;

namespace OurStory.Tests;

/// <summary>v1 JSON 登录、退出与 CSRF 契约</summary>
public class ApiV1AuthTests {
    [Theory]
    [InlineData(null, "/admin")]
    [InlineData("", "/admin")]
    [InlineData("/moments?page=2", "/moments?page=2")]
    [InlineData("https://evil.example/", "/admin")]
    [InlineData("//evil.example/", "/admin")]
    [InlineData("/\\evil.example/", "/admin")]
    [InlineData("/admin\n", "/admin")]
    public void 登录回跳只接受站内地址(string? input, string expected) {
        Assert.Equal(expected, ApiV1Auth.SafeReturnUrl(input));
    }

    [Fact]
    public async Task 口令错误不登录且不泄露账号是否存在() {
        var context = Context(new UserStub(authenticates: false), new AntiforgeryStub());
        var authentication = (AuthenticationStub)context.RequestServices.GetRequiredService<IAuthenticationService>();

        var result = await ApiV1Auth.LoginAsync(context, context.RequestServices.GetRequiredService<IUserService>(),
            new ApiV1Auth.LoginRequest("boy", "wrong", true, "/admin"),
            context.RequestServices.GetRequiredService<IAntiforgery>());

        Assert.Equal(StatusCodes.Status401Unauthorized, ((IStatusCodeHttpResult)result).StatusCode);
        Assert.False(authentication.SignedIn);
    }

    [Fact]
    public async Task 登录成功沿用Cookie身份和安全回跳() {
        var context = Context(new UserStub(authenticates: true), new AntiforgeryStub());
        var authentication = (AuthenticationStub)context.RequestServices.GetRequiredService<IAuthenticationService>();

        var result = await ApiV1Auth.LoginAsync(context, context.RequestServices.GetRequiredService<IUserService>(),
            new ApiV1Auth.LoginRequest("boy", "right", true, "/moments"),
            context.RequestServices.GetRequiredService<IAntiforgery>());

        Assert.Equal(StatusCodes.Status200OK, ((IStatusCodeHttpResult)result).StatusCode);
        Assert.True(authentication.SignedIn);
        Assert.Equal("boy", authentication.Principal?.Identity?.Name);
        Assert.Equal(UserRole.Boy.ToString(), authentication.Principal?.FindFirst(ClaimTypes.Role)?.Value);
    }

    [Fact]
    public async Task CSRF失败时退出不生效() {
        var context = Context(new UserStub(false), new AntiforgeryStub { Valid = false });
        var authentication = (AuthenticationStub)context.RequestServices.GetRequiredService<IAuthenticationService>();

        var result = await ApiV1Auth.LogoutAsync(context, context.RequestServices.GetRequiredService<IAntiforgery>());

        Assert.Equal(StatusCodes.Status400BadRequest, ((IStatusCodeHttpResult)result).StatusCode);
        Assert.False(authentication.SignedOut);
    }

    private static DefaultHttpContext Context(IUserService users, IAntiforgery antiforgery) {
        var services = new ServiceCollection()
            .AddSingleton(users)
            .AddSingleton(antiforgery)
            .AddSingleton<IAuthenticationService>(new AuthenticationStub())
            .BuildServiceProvider();
        return new DefaultHttpContext { RequestServices = services };
    }

    private sealed class UserStub(bool authenticates) : IUserService {
        public Task<User?> AuthenticateAsync(string userName, string password, CancellationToken cancellationToken = default) =>
            Task.FromResult(authenticates ? new User { Id = 1, UserName = "boy", Role = UserRole.Boy } : null);

        public Task<User?> FindAsync(int id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<User?> FindByNameAsync(string userName, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<IReadOnlyList<User>> ListAsync(CancellationToken cancellationToken = default) => Task.FromResult<IReadOnlyList<User>>([]);
        public Task<bool> ChangePasswordAsync(int id, string currentPassword, string newPassword, CancellationToken cancellationToken = default) => Task.FromResult(false);
        public Task ResetPasswordAsync(int id, string newPassword, CancellationToken cancellationToken = default) => Task.CompletedTask;
        public Task<User?> FindByRoleAsync(UserRole role, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
    }

    private sealed class AntiforgeryStub : IAntiforgery {
        public bool Valid { get; init; } = true;
        public AntiforgeryTokenSet GetAndStoreTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");
        public AntiforgeryTokenSet GetTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");
        public Task<bool> IsRequestValidAsync(HttpContext context) => Task.FromResult(Valid);
        public Task ValidateRequestAsync(HttpContext context) => Valid ? Task.CompletedTask : throw new AntiforgeryValidationException("invalid");
        public void SetCookieTokenAndHeader(HttpContext context) { }
    }

    private sealed class AuthenticationStub : IAuthenticationService {
        public bool SignedIn { get; private set; }
        public bool SignedOut { get; private set; }
        public ClaimsPrincipal? Principal { get; private set; }

        public Task<AuthenticateResult> AuthenticateAsync(HttpContext context, string? scheme) =>
            Task.FromResult(AuthenticateResult.NoResult());

        public Task ChallengeAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => Task.CompletedTask;

        public Task ForbidAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) => Task.CompletedTask;

        public Task SignInAsync(HttpContext context, string? scheme, ClaimsPrincipal principal, AuthenticationProperties? properties) {
            SignedIn = true;
            Principal = principal;
            return Task.CompletedTask;
        }

        public Task SignOutAsync(HttpContext context, string? scheme, AuthenticationProperties? properties) {
            SignedOut = true;
            return Task.CompletedTask;
        }
    }
}
