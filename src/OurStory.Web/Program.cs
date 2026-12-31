// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.WebEncoders;
using OurStory.Core.Configuration;
using OurStory.Data;
using OurStory.Services;
using OurStory.Services.Storage;
using OurStory.Web.Api;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Text.Encodings.Web;
using System.Text.Unicode;

// 维护命令与 Web 应用共用配置和依赖注入，执行完成后直接退出，不启动端口监听。
var maintenance = MaintenanceCommand.Parse(args);

var builder = WebApplication.CreateBuilder(MaintenanceCommand.StripFrom(args));

// 站点配置统一读取数据目录下的 ourstory.json。
var store = ConfigurationStore.Create(builder.Environment.ContentRootPath);
var loaded = store.Load();

// 日志级别使用代码中的默认配置
builder.Logging.AddFilter(
    "Microsoft.AspNetCore",
    builder.Environment.IsDevelopment() ? LogLevel.Information : LogLevel.Warning);
builder.Logging.AddFilter("Microsoft.EntityFrameworkCore.Database.Command", LogLevel.Warning);

// --lan：开发时允许同一局域网内的设备访问站点。
var lanUrl = LanBinding.IsRequested(args)
    ? LanBinding.Resolve(args, builder.Configuration["urls"] ?? Environment.GetEnvironmentVariable("ASPNETCORE_URLS"))
    : null;

if (lanUrl is not null) {
    _ = builder.WebHost.UseUrls(lanUrl);
}

builder.Services.AddOurStory(store, loaded.Configuration, store.DataDirectory);

// 持久化数据保护密钥，确保容器重启后登录状态与解锁记录保持有效。
builder.Services.AddDataProtection()
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(store.DataDirectory, "keys")))
    .SetApplicationName("CC.OurStory");

builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options => {
        options.Cookie.Name = "ourstory.auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        options.LoginPath = "/login";
        options.LogoutPath = "/logout";
        options.AccessDeniedPath = "/login";
        options.ExpireTimeSpan = TimeSpan.FromDays(30);
        options.SlidingExpiration = true;
    });

builder.Services.AddAuthorization();
builder.Services.AddAntiforgery(options => options.HeaderName = "X-CSRF-Token");

// 接口文档：只在开发环境导出 /openapi/v1.json，供生成前端类型用。
builder.Services.AddOpenApi();

builder.Services.AddRazorPages(options => {
    // 后台区域统一要求登录；登录页位于前台区域，不受该规则影响。
    _ = options.Conventions.AuthorizeAreaFolder("Admin", "/");
});

builder.Services.Configure<RouteOptions>(options => options.LowercaseUrls = true);

// 允许 Razor 直接输出 Unicode 字符，避免中文被转换为字符实体。
builder.Services.Configure<WebEncoderOptions>(options =>
    options.TextEncoderSettings = new TextEncoderSettings(UnicodeRanges.All));

builder.Services.AddSingleton<AssetVersionProvider>();
builder.Services.AddSingleton<DailyVisitLedger>();
builder.Services.AddSingleton<UnlockAttemptLimiter>();
builder.Services.AddSingleton<NearbyWeatherLimiter>();
builder.Services.AddSingleton<LoginAttemptLimiter>();
builder.Services.AddSingleton<MediaUrls>();
builder.Services.AddSingleton<ArticleMedia>();
builder.Services.AddScoped<HeartbeatTokenService>();
builder.Services.AddScoped<VisitorIdentityAccessor>();
builder.Services.AddScoped<MomentUnlockStore>();
builder.Services.AddHttpContextAccessor();
builder.Services.AddHostedService<NotificationWorker>();
builder.Services.AddHostedService<NotificationScheduler>();
builder.Services.AddHostedService<CycleReminderScheduler>();
builder.Services.AddHostedService<AnniversaryRewardScheduler>();
builder.Services.AddHostedService<LlmAtmosphereWorker>();
builder.Services.AddHostedService<LlmAtmosphereSweeper>();
builder.Services.AddHostedService<CycleInsightWorker>();
builder.Services.AddHostedService<TarotInterpretationWorker>();

builder.Services.Configure<ForwardedHeadersOptions>(options => {
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    // 外网 TLS 代理 + 站点网关是两跳；默认的 1 会丢掉真实访客地址。
    options.ForwardLimit = 2;
    // 只信任配置明确的代理；公网 TLS 代理需把出口网段加入 Site:TrustedProxyNetworks。
    ForwardedHeadersConfiguration.Configure(options, loaded.Configuration.Site.TrustedProxyNetworks);
});

var app = builder.Build();

app.LogConfigurationSource(loaded);

if (maintenance is not null) {
    return await app.ExecuteAsync(maintenance);
}

app.UseForwardedHeaders();

// 基础安全头由后端统一补，nginx 和直连 Next 的回归也会检查，不能只靠某一层网关。
app.Use(async (context, next) => {
    context.Response.OnStarting(() => {
        var response = context.Response;
        response.Headers.XContentTypeOptions = "nosniff";
        response.Headers.XFrameOptions = "DENY";
        response.Headers["Referrer-Policy"] = "same-origin";
        response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(self), payment=(), usb=()";
        // Next 的水合与主题引导仍有内联脚本；禁掉原始 HTML 后，这一档 CSP 仍是同源优先的兜底。
        response.Headers.ContentSecurityPolicy = "default-src 'self'; img-src 'self' data: blob: https:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
        return Task.CompletedTask;
    });
    await next(context);
});

if (!app.Environment.IsDevelopment()) {
    _ = app.UseExceptionHandler("/error/500");
    _ = app.UseHsts();
}

app.UseStatusCodePagesWithReExecute("/error/{0}");

// 整站仅情侣可见：要排在两个静态文件中间件前面，/uploads 上的原图才会一起被拦下
_ = app.UseSitePrivacy();

// 显式注册 .webmanifest MIME 类型，避免静态文件中间件返回 404。
var contentTypes = new FileExtensionContentTypeProvider();
contentTypes.Mappings[".webmanifest"] = "application/manifest+json";

app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = contentTypes });

// 附件存放在数据目录中，使应用发布覆盖不会影响用户数据。
var uploadsRoot = app.Services.GetRequiredService<StoragePaths>().UploadsRoot;
app.UseStaticFiles(new StaticFileOptions {
    FileProvider = new PhysicalFileProvider(uploadsRoot),
    RequestPath = "/uploads",
    ServeUnknownFileTypes = false,
    // 上传目录可能含上锁或私密内容的原图；在逐对象公开标记出现前一律不进共享缓存。
    OnPrepareResponse = context => context.Context.Response.Headers.CacheControl =
        "private, no-cache, no-store, max-age=0, must-revalidate"
});

app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();
app.UseDailyVisitReward();
app.MapRazorPages();
app.MapApiV1();
if (app.Environment.IsDevelopment()) {
    _ = app.MapOpenApi();
}
app.MapHeartbeatEndpoints();
app.MapMediaEndpoints();
app.MapPushEndpoints();
app.MapAtmosphereEndpoints();
app.MapCycleInsightEndpoints();

// 存活探针供容器与反向代理判断站点状态，仅检查数据库连接，
// 不查询业务数据或渲染页面。
app.MapGet("/healthz", async (OurStoryDbContext db, CancellationToken cancellationToken) =>
    await db.Database.CanConnectAsync(cancellationToken)
        ? Results.Text("ok")
        : Results.StatusCode(StatusCodes.Status503ServiceUnavailable));

await app.InitializeDatabaseAsync();
app.EnsurePushKeys();

if (lanUrl is not null) {
    var port = LanBinding.PortOf(lanUrl);
    foreach (var address in LanBinding.LocalAddresses(port)) {
        app.Logger.LogInformation("移动设备请访问 {Address}", address);
    }
}

await app.RunAsync();
return 0;
