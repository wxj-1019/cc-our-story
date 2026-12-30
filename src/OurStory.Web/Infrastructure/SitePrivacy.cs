// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Services.Settings;

namespace OurStory.Web.Infrastructure;

/// <summary>
/// 整站仅情侣可见
///
/// 后台打开这个开关之后，没登录的人除了登录页和它要用到的静态资源，什么也拿不到
/// </summary>
/// <remarks>
/// 要挂在两个 UseStaticFiles 之前，/uploads 上的原图才会一起被拦；
/// 也挂在 UseAuthentication 之前，所以身份要自己向 Cookie 问一次。
/// 开关没打开时只多读一次站点设置（命中的是内存缓存），请求原样往下走
/// </remarks>
public static class SitePrivacy {
    /// <summary>
    /// 不管开关开没开都放行的地址
    /// </summary>
    private static readonly string[] OpenPaths = [
        "/login", "/logout", "/healthz", "/favicon.ico", "/manifest.webmanifest", "/sw.js", "/robots.txt", "/sitemap.xml",
        "/api/v1/me", "/api/v1/auth/login", "/api/v1/auth/logout"
    ];

    /// <summary>
    /// 不管开关开没开都放行的目录
    /// </summary>
    private static readonly PathString[] OpenFolders = ["/assets", "/error"];

    private const string LoginPath = "/login";
    private const string ReturnUrlParameter = "ReturnUrl";
    private const string Refusal = "站点只对两个人开放，登录后才能访问。";

    /// <summary>个人记录模式下隐藏的情侣专属页面、后台入口和 API</summary>
    private static readonly PathString[] PersonalHiddenPaths = [
        "/affinity", "/cycles", "/shop",
        "/admin/affinity", "/admin/cycles", "/admin/shop", "/admin/atmosphere",
        "/api/heartbeat", "/api/atmosphere", "/api/cycle-insight", "/api/push/send",
        "/api/v1/heartbeat", "/api/v1/affinity", "/api/v1/cycles", "/api/v1/shop",
        "/api/v1/atmosphere", "/api/v1/cycle-insight",
        "/api/v1/admin/affinity", "/api/v1/admin/cycles", "/api/v1/admin/shop",
        "/api/v1/admin/atmosphere"
    ];

    /// <summary>
    /// 启用整站仅情侣可见；需放在 UseStaticFiles 之前，/uploads 上的原图才会一起被拦下
    /// </summary>
    /// <param name="app">应用构建器</param>
    /// <returns>当前应用构建器</returns>
    public static IApplicationBuilder UseSitePrivacy(this IApplicationBuilder app) {
        ArgumentNullException.ThrowIfNull(app);

        return app.Use(async (context, next) => {
            if (await IsAllowedAsync(context)) {
                await next(context);
            }
        });
    }

    private static async Task<bool> IsAllowedAsync(HttpContext context) {
        // 放行名单排在最前面：登录页、错误页和它们要用的样式脚本不依赖站点设置
        if (IsOpen(context.Request.Path)) {
            return true;
        }

        var settings = context.RequestServices.GetRequiredService<ISettingsService>();
        var site = await settings.GetAsync(context.RequestAborted);

        // 个人记录模式只隐藏情侣互动，记录和回看功能不受影响；已有数据不删除
        if (site.PersonalMode && IsPersonalHidden(context.Request.Path)) {
            context.Response.Redirect("/");
            return false;
        }

        if (!site.MembersOnly) {
            return true;
        }

        // 这里在 UseAuthentication 之前，context.User 还是空的，得自己问一次 Cookie
        var result = await context.AuthenticateAsync();
        if (result.Succeeded && result.Principal.IsOwner()) {
            return true;
        }

        if (IsApiRequest(context.Request)) {
            // 和 HeartbeatEndpoints 的回执一个样子，前端脚本认 ok 与 message
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await context.Response.WriteAsJsonAsync(new { ok = false, message = Refusal }, context.RequestAborted);
            return false;
        }

        // 和 Cookie 鉴权的跳法一致：带上原来要去的地址，登录后回到那一页
        var back = context.Request.Path.ToUriComponent() + context.Request.QueryString.ToUriComponent();
        context.Response.Redirect(LoginPath + QueryString.Create(ReturnUrlParameter, back));
        return false;
    }

    private static bool IsOpen(PathString path) =>
        Array.Exists(OpenPaths, item => string.Equals(path.Value, item, StringComparison.OrdinalIgnoreCase))
        || Array.Exists(OpenFolders, item => path.StartsWithSegments(item, StringComparison.OrdinalIgnoreCase));

    /// <summary>个人模式下要隐藏的情侣专属地址</summary>
    private static bool IsPersonalHidden(PathString path) =>
        Array.Exists(PersonalHiddenPaths, item => path.StartsWithSegments(item, StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// 这次请求是不是脚本或接口发出的
    ///
    /// 站点的接口都挂在 /api 下面；页面里的 JSON handler 没有统一前缀，
    /// 认的是前端脚本取 JSON 时自己带的两个请求头
    /// </summary>
    /// <param name="request">当前请求</param>
    /// <returns>按接口请求处理返回 true</returns>
    private static bool IsApiRequest(HttpRequest request) =>
        request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase)
        || request.Headers.Accept.ToString().Contains("application/json", StringComparison.OrdinalIgnoreCase)
        || string.Equals(request.Headers["X-Requested-With"].ToString(), "XMLHttpRequest", StringComparison.OrdinalIgnoreCase);
}
