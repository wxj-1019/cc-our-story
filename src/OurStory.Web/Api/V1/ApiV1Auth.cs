// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using OurStory.Services.Accounts;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Net;
using System.Security.Claims;

namespace OurStory.Web.Api.V1;

/// <summary>Next.js 使用的 JSON 登录与退出，身份仍由原有 Cookie 保存。</summary>
public static class ApiV1Auth {
    public sealed record LoginRequest(string UserName, string Password, bool RememberMe = true, string? ReturnUrl = null);

    public static async Task<IResult> LoginAsync(
        HttpContext context,
        IUserService users,
        LoginRequest request,
        IAntiforgery antiforgery,
        LoginAttemptLimiter limiter) {
        context.Response.Headers.CacheControl = "no-store";
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        // 窗口内失败太多次就先拒绝：不去核对密码，猜中一次也不给过。
        var address = ClientAddress(context.Connection.RemoteIpAddress);
        if (!limiter.TryEnter(request.UserName, address, out var retryAfter)) {
            context.Response.Headers.RetryAfter = retryAfter.ToString(CultureInfo.InvariantCulture);
            return ApiV1Contracts.Fail(LoginAttemptLimiter.Describe(retryAfter), StatusCodes.Status429TooManyRequests);
        }

        var user = await users.AuthenticateAsync(request.UserName, request.Password, context.RequestAborted);
        if (user is null) {
            limiter.RecordFailure(request.UserName, address);
            return ApiV1Contracts.Fail("登录名或密码不对。", StatusCodes.Status401Unauthorized);
        }

        limiter.ResetAccount(request.UserName);

        var claims = new List<Claim> {
            new(ClaimTypes.NameIdentifier, user.Id.ToString(CultureInfo.InvariantCulture)),
            new(ClaimTypes.Name, user.UserName),
            new(ClaimTypes.Role, user.Role.ToString())
        };
        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);

        await context.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(identity),
            new AuthenticationProperties {
                IsPersistent = request.RememberMe,
                ExpiresUtc = DateTimeOffset.UtcNow.AddDays(30)
            });

        return Results.Json(new ApiV1Contracts.LoginResult(SafeReturnUrl(request.ReturnUrl)), statusCode: StatusCodes.Status200OK);
    }

    public static async Task<IResult> LogoutAsync(HttpContext context, IAntiforgery antiforgery) {
        context.Response.Headers.CacheControl = "no-store";
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>限流用的来源地址：IPv4 映射的 IPv6 还原成 IPv4，两边才落在同一个分区。</summary>
    public static string ClientAddress(IPAddress? remote) =>
        remote is null
            ? "unknown"
            : (remote.IsIPv4MappedToIPv6 ? remote.MapToIPv4() : remote).ToString();

    /// <summary>只接受以单个斜杠开头的站内地址，防止登录后跳往外部站点。</summary>
    public static string SafeReturnUrl(string? returnUrl) {
        if (string.IsNullOrWhiteSpace(returnUrl)
            || !returnUrl.StartsWith('/')
            || returnUrl.StartsWith("//", StringComparison.Ordinal)
            || returnUrl.StartsWith("/\\", StringComparison.Ordinal)
            || returnUrl.Contains('\\')
            || returnUrl.Any(char.IsControl)) {
            return "/admin";
        }

        return returnUrl;
    }
}
