// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using OurStory.Services.Accounts;
using System.Globalization;
using System.Security.Claims;

namespace OurStory.Web.Api.V1;

/// <summary>Next.js 使用的 JSON 登录与退出，身份仍由原有 Cookie 保存。</summary>
public static class ApiV1Auth {
    public sealed record LoginRequest(string UserName, string Password, bool RememberMe = true, string? ReturnUrl = null);

    public static async Task<IResult> LoginAsync(
        HttpContext context,
        IUserService users,
        LoginRequest request,
        IAntiforgery antiforgery) {
        context.Response.Headers.CacheControl = "no-store";
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var user = await users.AuthenticateAsync(request.UserName, request.Password, context.RequestAborted);
        if (user is null) {
            return ApiV1Contracts.Fail("登录名或口令不对。", StatusCodes.Status401Unauthorized);
        }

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
