# 整站私密模式 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 后台多一个「整站仅情侣可见」开关；打开后，没登录的人除了登录页和它要用的静态资源，页面、取数请求、`/api` 接口、`/uploads` 原图、`/media` 派生图一律拿不到。

**Architecture:** 设置项加在 `OurStory.Core` 的 `SiteSettings` 和 `SettingKeys` 里，由 `SettingsService` 存读（设置表是键值对，不用迁移）。拦截放在新文件 `src/OurStory.Web/Infrastructure/SitePrivacy.cs`，是一个挂在两个 `UseStaticFiles` 之前的中间件：先看放行名单，再读设置，再认 Cookie，最后决定放行、跳登录页或回 401；`Program.cs` 只加一行。后台站点设置页加一个开关，复用现成的 `.panel-switch` 样式，不加 CSS 和 JS。`sw.js` 不缓存任何东西，不用改。

**Tech Stack:** ASP.NET Core 约定式中间件（`IApplicationBuilder.Use`，写法同 `DailyVisitReward`）、Cookie 鉴权（`HttpContext.AuthenticateAsync()`）、`ISettingsService` + `IMemoryCache`、Razor Pages（`asp-for` 复选框）、xUnit（用 `ApplicationBuilder` 搭一条只有被测中间件的管道）。

---

## 动工前先知道的事

基线是正式版 v1.7.1（提交 `174c007`），全部测试 451 个通过。下面几条是读源码得出的结论，任务里的代码都建立在这些结论上。文中的行号按这个提交的工作区，对不上时按前后文找。

### 1. 为什么做成一个前置中间件

`Program.cs` 里的顺序是：`UseStatusCodePagesWithReExecute`（116 行）→ 第一个 `UseStaticFiles`，发 `wwwroot`（122 行）→ 第二个 `UseStaticFiles`，把数据目录挂在 `/uploads` 上（126 到 130 行）→ `UseRouting` → `UseAuthentication` → `UseAuthorization` → `UseDailyVisitReward` → 各个端点。

三种做法比较过：

| 做法 | 问题 |
| --- | --- |
| 给 `Program.cs:126` 的 `StaticFileOptions` 加 `OnPrepareResponse` 回调 | 只管 `/uploads` 一个入口，`/media`、页面、`/api` 还得各写一遍；回调只在找到文件后才触发，访客照样能从「404 还是 200」猜出文件在不在；那个位置同样在 `UseAuthentication` 之前，照样得自己认 Cookie |
| 给端点加 `RequireAuthorization()`、给页面加 `AuthorizeFolder` | `/uploads` 是静态文件中间件发的，不是端点，盖不到；要盖就得把它挪到 `UseAuthentication` 之后，改了现有顺序；登录页还得单独 `AllowAnonymous`，要动的既有文件太多 |
| 一个挂在两个 `UseStaticFiles` 之前的中间件（采用） | 一处拦住全部入口；开关关着时只多读一次站点设置（命中内存缓存），然后原样 `next`，行为不变；`Program.cs` 只加一行 |

代价只有一个：这个位置在 `UseAuthentication` 之前，`context.User` 还是空的，所以中间件自己调一次 `context.AuthenticateAsync()`，只是读一下 Cookie 票据。

维护命令不受影响：`Program.cs:105` 在配管道之前就已经 `return await app.ExecuteAsync(maintenance)`，`--list-accounts`、`--reset-password` 走不到这里。

### 2. 「fetch 或接口」怎么认

服务端现有代码里没有任何区分页面请求和脚本请求的逻辑（`Accept`、`X-Requested-With` 都没有被读过）。区分只存在于前端脚本和接口的挂法上，照这三条现有约定来认，命中任何一条就按接口处理、回 401：

- 地址在 `/api` 下。站点的接口全在这里：`/api/heartbeat`（`HeartbeatEndpoints.cs:24`）、`/api/push`（`PushEndpoints.cs:23`）、`/api/atmosphere/test`（`AtmosphereEndpoints.cs:24`）、`/api/cycle-insight`（`CycleInsightEndpoints.cs:21`）。
- 请求带 `Accept: application/json`。`anniversaries.js:141`、`anniversaries.js:347`、`admin.js:298`、`cycle-settings.js:44` 取 JSON 时都这么发。
- 请求带 `X-Requested-With: XMLHttpRequest`。`cycles.js:422` 这么发。

401 的回执沿用 `HeartbeatEndpoints.cs:32`、`:39`、`:62` 的样子：`{ ok: false, message: "…" }`。`home.js:315` 在心动上报失败时就是读 `data.ok` 和 `data.message` 给人看的，所以已经打开着首页的访客点爱心时，会弹出这句提示。

其余请求一律 302 到 `/login?ReturnUrl=原来的地址`，和 Cookie 鉴权一致（`Program.cs:58` 的 `LoginPath`，`Login.cshtml.cs:94` 的 `SafeReturnUrl`），登录后回到原来要去的页面。

### 3. 永远放行的名单

`/login`、`/logout`、`/healthz`、`/error` 开头（错误页 `/error/{code}`）、`/assets` 开头（全部样式、脚本、图标）、`/favicon.ico`、`/manifest.webmanifest`、`/sw.js`。

登录页 `_AuthLayout.cshtml` 只用到 `assets/variables.css`、`assets/admin.css` 和 `/favicon.ico`，都在名单里。`wwwroot` 下一共也只有 `assets/`、`favicon.ico`、`manifest.webmanifest`、`sw.js` 这几样，所以第一个 `UseStaticFiles` 发的东西全在名单里。名单的判断排在读设置之前：就算设置表读不出来，登录页和错误页也还能打开。

### 4. 开关多久生效

- `ISettingsService` 是 scoped（`ServiceCollectionExtensions.cs:80`），中间件用 `context.RequestServices.GetRequiredService<ISettingsService>()` 取到的就是本次请求的作用域。
- `SettingsService` 实际在 `src/OurStory.Services/Settings/Services/SettingsService.cs`（不是 `Settings/SettingsService.cs`）。`GetAsync` 把整份 `SiteSettings` 放进 `IMemoryCache`，键是 `ourstory.settings`，30 分钟过期；`SaveAsync` 和 `SetRawAsync` 保存后会 `cache.Remove`。
- 所以：后台保存，下一次请求就生效，不用重启。直接改数据库的话，最多 30 分钟后生效，或者重启站点。
- 缓存里是同一个对象实例。`SettingsModel.OnPostAsync` 是「取出、改、保存」，校验失败提前返回时，已经改过的字段会留在缓存里直到过期。这个开关是安全相关的，所以它的赋值放在全部校验之后、`SaveAsync` 之前，并有测试守着（Task 4）。
- 设置表是键值对（`SettingEntry.cs` 的注释写明新增设置项不需要迁移），不加迁移，不加 NuGet，不加新静态资源。

### 5. Service Worker 的结论

`sw.js:12` 是 `self.addEventListener('fetch', () => {});`，空实现；整个 `wwwroot` 没有任何地方用 `caches`。它只负责收推送（`push`）、点通知（`notificationclick`）和续订（`pushsubscriptionchange`），不缓存页面和图片。结论：不用改。Task 5 是核实步骤，不改代码。

### 6. 分支和工作区

- 总方案 7.2 要求改动放在新分支上，每个功能一个分支，例如 `local/site-privacy`。
- 工作区里有依赖升级留下的未提交改动（`Directory.Build.props`、`src/OurStory.Services/OurStory.Services.csproj`、`tests/OurStory.Tests/ThumbnailServiceTests.cs`），它们属于另一项工作。编译要靠它们，所以不要还原；每个提交只 `git add` 本计划列出的文件。
- 新建的 `.cs` 文件和仓库其它文件一样，UTF-8、LF、文件头三行照抄。
- 跑测试时如果提示生成产物被占用，等一会儿再跑，不要去结束别的进程。

### 7. 测试数量

新增两个测试类：`SitePrivacySettingsTests` 7 个（Task 1 加 3 个，Task 4 加 4 个），`SitePrivacyMiddlewareTests` 29 个（Task 2 加 26 个，Task 3 加 3 个）。合计 36 个，全部做完后是 487 个。

---

### Task 1: 站点设置加「整站仅情侣可见」

**Files:**
- Modify: `src/OurStory.Core/Models/SiteSettings.cs:90`（属性）、`:241`（键名）
- Modify: `src/OurStory.Services/Settings/Services/SettingsService.cs:49`（保存）、`:128`（读取）
- Test: `tests/OurStory.Tests/SitePrivacySettingsTests.cs`（新建）

- [ ] **Step 1: 写失败的测试**

新建 `tests/OurStory.Tests/SitePrivacySettingsTests.cs`，完整内容：

```csharp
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
```

`SettingsService` 是 internal 类型，测试工程能访问是因为 `src/OurStory.Services/AssemblyInfo.cs` 里有 `InternalsVisibleTo("OurStory.Tests")`。`MemoryCache` 的用法照 `ThumbnailServiceTests.cs:36`。

- [ ] **Step 2: 运行，确认失败**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~SitePrivacySettingsTests"
```

预期：`dotnet test` 先编译，编译就过不了，输出里有 `error CS0117`，提示 `SiteSettings` 和 `SettingKeys` 未包含 `MembersOnly` 的定义（英文系统是 `does not contain a definition for 'MembersOnly'`），随后是生成失败。没有任何测试运行。

- [ ] **Step 3: 最小实现**

第一处，`src/OurStory.Core/Models/SiteSettings.cs`。找到：

```csharp
    /// <summary>
    /// 获取或设置是否接受访客（未登录）留言
    /// </summary>
    public bool AllowGuestComments { get; set; } = true;
```

在它后面空一行，加入：

```csharp

    /// <summary>获取或设置整站是否仅情侣可见；打开后没登录的人只能看到登录页</summary>
    public bool MembersOnly { get; set; }
```

第二处，同一个文件的 `SettingKeys` 里，找到：

```csharp
    /// <summary>
    /// 表示 AllowGuestComments
    /// </summary>
    public const string AllowGuestComments = "comments.allowGuest";
```

在它后面加入：

```csharp
    /// <summary>
    /// 表示 MembersOnly
    /// </summary>
    public const string MembersOnly = "site.membersOnly";
```

第三处，`src/OurStory.Services/Settings/Services/SettingsService.cs` 的 `SaveAsync`，找到：

```csharp
            [SettingKeys.AllowGuestComments] = settings.AllowGuestComments ? "1" : "0",
```

在它后面加入：

```csharp
            [SettingKeys.MembersOnly] = settings.MembersOnly ? "1" : "0",
```

第四处，同一个文件的 `Materialize`，找到：

```csharp
        settings.AllowGuestComments = Flag(raw, SettingKeys.AllowGuestComments, settings.AllowGuestComments);
```

在它后面加入：

```csharp
        settings.MembersOnly = Flag(raw, SettingKeys.MembersOnly, settings.MembersOnly);
```

`Flag` 是现成的：存的是 `1` 才算开，别的值或者没有这一项，都用默认值 `false`。

- [ ] **Step 4: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~SitePrivacySettingsTests"
```

预期：通过 3 个，失败 0 个。最后一行是 `Passed! - Failed: 0, Passed: 3, Skipped: 0, Total: 3`，中文系统是 `已通过! - 失败: 0，通过: 3，已跳过: 0，总计: 3`。

- [ ] **Step 5: 跑全部测试**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test OurStory.sln
```

预期：通过 454 个（451 加 3），失败 0 个。

- [ ] **Step 6: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git checkout -b local/site-privacy
git add src/OurStory.Core/Models/SiteSettings.cs
git add src/OurStory.Services/Settings/Services/SettingsService.cs
git add tests/OurStory.Tests/SitePrivacySettingsTests.cs
git commit -m "🔒️ 新增站点设置「整站仅情侣可见」"
git log --oneline -1
```

说明：

- 如果已经按总方案 7.2 建好了 `local/optimizations`，先 `git checkout local/optimizations` 再建分支。
- 如果提示分支已存在，改成 `git checkout local/site-privacy`。
- `git status --short` 里那三个依赖升级的文件应该还是 ` M`，没有被提交。

预期 `git log --oneline -1` 输出一行，以 `🔒️ 新增站点设置「整站仅情侣可见」` 结尾。

---

### Task 2: 私密检查中间件，未登录时跳到登录页

**Files:**
- Create: `src/OurStory.Web/Infrastructure/SitePrivacy.cs`
- Modify: `src/OurStory.Web/Program.cs:116`
- Test: `tests/OurStory.Tests/SitePrivacyMiddlewareTests.cs`（新建）

这个任务先把主干做出来：放行名单、读设置、认 Cookie、访客一律 302 到登录页。接口请求回 401 放在 Task 3。

- [ ] **Step 1: 写失败的测试**

新建 `tests/OurStory.Tests/SitePrivacyMiddlewareTests.cs`，完整内容。管道的搭法照 `DailyVisitRewardTests.cs:92` 的 `Build`，登录身份的写法照它的 `Owner`。和它不同的是管道末尾显式挂了一个「走到了」的记号，这样断言不依赖框架在管道尽头做什么。

```csharp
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
    [InlineData("/assets/variables.css")]
    [InlineData("/assets/admin.css")]
    [InlineData("/assets/icons/icon-192.png")]
    [InlineData("/error/500")]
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
```

- [ ] **Step 2: 运行，确认失败**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~SitePrivacyMiddlewareTests"
```

预期：编译就过不了，输出里有 `error CS1061`，提示 `IApplicationBuilder` 未包含 `UseSitePrivacy` 的定义（英文系统是 `does not contain a definition for 'UseSitePrivacy'`）。没有任何测试运行。

- [ ] **Step 3: 最小实现**

新建 `src/OurStory.Web/Infrastructure/SitePrivacy.cs`，完整内容：

```csharp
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
    private static readonly string[] OpenPaths = ["/login", "/logout", "/healthz", "/favicon.ico", "/manifest.webmanifest", "/sw.js"];

    /// <summary>
    /// 不管开关开没开都放行的目录
    /// </summary>
    private static readonly PathString[] OpenFolders = ["/assets", "/error"];

    private const string LoginPath = "/login";
    private const string ReturnUrlParameter = "ReturnUrl";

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
        if (!site.MembersOnly) {
            return true;
        }

        // 这里在 UseAuthentication 之前，context.User 还是空的，得自己问一次 Cookie
        var result = await context.AuthenticateAsync();
        if (result.Succeeded && result.Principal.IsOwner()) {
            return true;
        }

        // 和 Cookie 鉴权的跳法一致：带上原来要去的地址，登录后回到那一页
        var back = context.Request.Path.ToUriComponent() + context.Request.QueryString.ToUriComponent();
        context.Response.Redirect(LoginPath + QueryString.Create(ReturnUrlParameter, back));
        return false;
    }

    private static bool IsOpen(PathString path) =>
        Array.Exists(OpenPaths, item => string.Equals(path.Value, item, StringComparison.OrdinalIgnoreCase))
        || Array.Exists(OpenFolders, item => path.StartsWithSegments(item, StringComparison.OrdinalIgnoreCase));
}
```

然后改 `src/OurStory.Web/Program.cs`。找到 116 行的 `app.UseStatusCodePagesWithReExecute("/error/{0}");`，在它和 `// 显式注册 .webmanifest MIME 类型` 那行注释之间加两行。改完这一段是：

```csharp
app.UseStatusCodePagesWithReExecute("/error/{0}");

// 整站仅情侣可见：要排在两个静态文件中间件前面，/uploads 上的原图才会一起被拦下
_ = app.UseSitePrivacy();

// 显式注册 .webmanifest MIME 类型，避免静态文件中间件返回 404。
var contentTypes = new FileExtensionContentTypeProvider();
```

`Program.cs:17` 已经有 `using OurStory.Web.Infrastructure;`，不用再加 using。

- [ ] **Step 4: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~SitePrivacyMiddlewareTests"
```

预期：通过 26 个，失败 0 个。

- [ ] **Step 5: 跑全部测试**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test OurStory.sln
```

预期：通过 480 个（454 加 26），失败 0 个。

- [ ] **Step 6: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/Infrastructure/SitePrivacy.cs
git add src/OurStory.Web/Program.cs
git add tests/OurStory.Tests/SitePrivacyMiddlewareTests.cs
git commit -m "🔒️ 新增整站私密中间件，未登录时跳到登录页"
git log --oneline -1
```

预期最后一行以 `🔒️ 新增整站私密中间件，未登录时跳到登录页` 结尾。

---

### Task 3: 取数请求回 401，不再跳转

**Files:**
- Modify: `src/OurStory.Web/Infrastructure/SitePrivacy.cs`
- Test: `tests/OurStory.Tests/SitePrivacyMiddlewareTests.cs`

脚本发出来的请求收到 302 会跟着跳到登录页的 HTML，`response.json()` 解析就炸了。按前面第 2 条的三条约定认出它们，回 401 和一句提示。

- [ ] **Step 1: 写失败的测试**

在 `tests/OurStory.Tests/SitePrivacyMiddlewareTests.cs` 里加两个测试、一个 `Body` 辅助方法和一行 `using`。改完后整个文件的完整内容：

```csharp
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
    public async Task 开关打开时接口请求回 401() {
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
    public async Task 开关打开时脚本的 JSON 请求也回 401(string header, string value, string path, string query) {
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
    [InlineData("/assets/variables.css")]
    [InlineData("/assets/admin.css")]
    [InlineData("/assets/icons/icon-192.png")]
    [InlineData("/error/500")]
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
```

- [ ] **Step 2: 运行，确认失败**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~SitePrivacyMiddlewareTests"
```

预期：失败 3 个，通过 26 个。失败的 3 个是 `开关打开时接口请求回 401` 和 `开关打开时脚本的 JSON 请求也回 401` 的两组数据，报错是 `Assert.Equal` 预期 401、实际 302。

- [ ] **Step 3: 最小实现**

把 `src/OurStory.Web/Infrastructure/SitePrivacy.cs` 整个文件换成下面的完整内容。和 Task 2 相比多了三处：常量 `Refusal`、`IsApiRequest` 方法，以及写 401 的那一段。

```csharp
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
/// 后台打开这个开关之后，没登录的人除了登录页和它要用到的静态资源，什么也拿不到：
/// 页面、JSON handler、/api 接口、/uploads 原图、/media 派生图，都在这里一并拦下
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
    private static readonly string[] OpenPaths = ["/login", "/logout", "/healthz", "/favicon.ico", "/manifest.webmanifest", "/sw.js"];

    /// <summary>
    /// 不管开关开没开都放行的目录
    /// </summary>
    private static readonly PathString[] OpenFolders = ["/assets", "/error"];

    private const string LoginPath = "/login";
    private const string ReturnUrlParameter = "ReturnUrl";
    private const string Refusal = "站点只对两个人开放，登录后才能访问。";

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
```

两点说明：

- 401 的响应带 `Content-Type: application/json`，`StatusCodePagesMiddleware` 遇到有内容类型的响应不会插手，所以不会被改写成错误页。
- 浏览器直接打开 `<img>`、地址栏输入的请求 `Accept` 里没有 `application/json`，走的是 302。

- [ ] **Step 4: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~SitePrivacyMiddlewareTests"
```

预期：通过 29 个，失败 0 个。

- [ ] **Step 5: 跑全部测试**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test OurStory.sln
```

预期：通过 483 个（480 加 3），失败 0 个。

- [ ] **Step 6: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/Infrastructure/SitePrivacy.cs
git add tests/OurStory.Tests/SitePrivacyMiddlewareTests.cs
git commit -m "🔒️ 私密模式下取数请求回 401"
git log --oneline -1
```

预期最后一行以 `🔒️ 私密模式下取数请求回 401` 结尾。

---

### Task 4: 后台站点设置页加开关

**Files:**
- Modify: `src/OurStory.Web/Areas/Admin/Pages/Settings.cshtml.cs:100`（回显）、`:169`（保存）、`:479`（`InputModel`）
- Modify: `src/OurStory.Web/Areas/Admin/Pages/Settings.cshtml:70`
- Test: `tests/OurStory.Tests/SitePrivacySettingsTests.cs`

开关的两个成员谁都能改，所以不加 `CanEditHeartRules` 那样的限制。样式用 `admin.css` 里现成的 `.panel-switch`（`CycleSettings.cshtml:18` 就是这么用的），不加 CSS、不加 JS。

- [ ] **Step 1: 写失败的测试**

把 `tests/OurStory.Tests/SitePrivacySettingsTests.cs` 换成下面的完整内容。前三个测试是 Task 1 的，原样保留；新增 4 个测试、2 个辅助方法和 1 个替身。页面模型的搭法照 `MomentEditPageTests.cs:58` 的 `Page`，临时目录的写法照 `ActiveConfigurationTests.cs:14`。

```csharp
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
```

两个 POST 测试为什么要临时目录：`OnPostAsync` 保存设置之后会调 `configuration.Update` 把运行参数写回 `ourstory.json`，不指到临时目录就会写到测试工程目录下去。

- [ ] **Step 2: 运行，确认失败**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~SitePrivacySettingsTests"
```

预期：编译就过不了，输出里有 `error CS0117`，提示 `SettingsModel.InputModel` 未包含 `MembersOnly` 的定义。没有任何测试运行。

- [ ] **Step 3: 最小实现**

先改 `src/OurStory.Web/Areas/Admin/Pages/Settings.cshtml.cs`，一共三处。

第一处，`OnGetAsync` 末尾给 `Input` 赋值的地方，找到：

```csharp
            CommentsRequireMail = site.CommentsRequireMail,
            AllowGuestComments = site.AllowGuestComments,
            RewardVisit = site.RewardVisit,
```

改成：

```csharp
            CommentsRequireMail = site.CommentsRequireMail,
            AllowGuestComments = site.AllowGuestComments,
            MembersOnly = site.MembersOnly,
            RewardVisit = site.RewardVisit,
```

第二处，`OnPostAsync` 快结束的地方，找到：

```csharp
        site.LoveLetters = letters.Count > 0 ? letters : SiteSettings.DefaultLoveLetters;

        await settings.SaveAsync(site, cancellationToken);
```

改成：

```csharp
        site.LoveLetters = letters.Count > 0 ? letters : SiteSettings.DefaultLoveLetters;

        // 放在全部校验之后：别的内容填错了、这一下没存成的时候，这个开关不能「看着已经生效」
        site.MembersOnly = Input.MembersOnly;

        await settings.SaveAsync(site, cancellationToken);
```

第三处，`InputModel` 里，找到：

```csharp
        /// <summary>
        /// 获取或设置是否允许游客发表评论
        /// </summary>
        public bool AllowGuestComments { get; set; } = true;
```

在它后面空一行，加入：

```csharp

        /// <summary>
        /// 获取或设置整站是否仅情侣可见
        /// </summary>
        public bool MembersOnly { get; set; }
```

然后改 `src/OurStory.Web/Areas/Admin/Pages/Settings.cshtml`。在「站点」那一块的结尾（70 行的 `</div>`，它的上一行是 `</datalist>`）和「两个人」那一块的开头（72 行的 `<div class="admin-panel">`）之间，插入下面这一块：

```cshtml
    <div class="admin-panel">
        <div class="panel-head">
            <h2>@Icon("lock")整站私密</h2>
            <label class="panel-switch">
                <input asp-for="Input.MembersOnly" type="checkbox">
                <span>整站仅情侣可见</span>
            </label>
        </div>
        <p class="admin-panel-hint" style="margin-bottom:0">
            打开后，没登录的人连首页都打不开，会被送去登录页；照片地址（/uploads、/media）同样要登录才能看。
            仍然对外开放的只有登录页、退出登录、健康检查 /healthz、错误页和站点自己的样式脚本。
            两位成员登录后一切照旧，保存后立即生效。
        </p>
    </div>
```

说明：

- `lock` 图标在 `LucideIcons.cs:36` 里已经内置。
- `.panel-head`、`.panel-switch`、`.admin-panel-hint` 都是 `admin.css` 里现成的类；`style="margin-bottom:0"` 的写法和这个页面 121 行一样。
- 表单上的 `data-dirty-guard` 监听的是整张表单的 `input` 和 `change`（`admin.js:148`），复选框自动算进去，不用改脚本。

- [ ] **Step 4: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~SitePrivacySettingsTests"
```

预期：通过 7 个，失败 0 个。

- [ ] **Step 5: 跑全部测试**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test OurStory.sln
```

预期：通过 487 个（483 加 4），失败 0 个。

- [ ] **Step 6: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/Areas/Admin/Pages/Settings.cshtml
git add src/OurStory.Web/Areas/Admin/Pages/Settings.cshtml.cs
git add tests/OurStory.Tests/SitePrivacySettingsTests.cs
git commit -m "🔒️ 后台站点设置加「整站仅情侣可见」开关"
git log --oneline -1
```

预期最后一行以 `🔒️ 后台站点设置加「整站仅情侣可见」开关` 结尾。

---

### Task 5: 核实 Service Worker 不缓存，在取图入口注明拦截位置，手工验收

**Files:**
- Verify: `src/OurStory.Web/wwwroot/sw.js`（不改）
- Modify: `src/OurStory.Web/Api/MediaEndpoints.cs:20`（只改注释）

- [ ] **Step 1: 核实 `sw.js` 不缓存**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
Select-String -Path src\OurStory.Web\wwwroot\sw.js -Pattern 'caches','fetch'
Select-String -Path src\OurStory.Web\wwwroot\assets\*.js -Pattern 'caches'
```

预期：

- 第一条命令只输出两行：`sw.js:12` 的 `self.addEventListener('fetch', () => {});`，和 `sw.js:72` 的 `await fetch('/api/push/subscribe', {`。没有一行含 `caches`。
- 第二条命令没有任何输出。

两行输出的含义：12 行的 `fetch` 监听是空的，不会拦截请求，更不会往缓存里写；72 行是续订推送时发的请求，和缓存无关。所以私密模式下，访客的设备上不会通过 Service Worker 留下任何页面或图片，不用改 `sw.js`。

如果结果和预期不一样（出现了 `caches`），停下来，先把 `sw.js` 里用到 `caches` 的那一段贴给计划的负责人看，不要继续后面的步骤。

- [ ] **Step 2: 在取图入口的注释里注明**

`src/OurStory.Web/Api/MediaEndpoints.cs` 的 `<summary>` 末尾写着「原图本来就由静态文件中间件公开挂在 /uploads 上，所以这里不额外要求登录」。这句现在只在开关关着时成立，补一句说明开关打开时由谁拦。找到：

```csharp
    /// 第一次访问时现压一张缓存下来，之后直接发文件。原图本来就由静态文件中间件
    /// 公开挂在 /uploads 上，所以这里不额外要求登录。
    /// </summary>
```

改成：

```csharp
    /// 第一次访问时现压一张缓存下来，之后直接发文件。原图本来就由静态文件中间件
    /// 公开挂在 /uploads 上，所以这里不额外要求登录。
    /// 站点打开「整站仅情侣可见」时，这里和 /uploads 一样，都由挂在管道最前面的
    /// <c>SitePrivacy</c> 中间件统一拦下，不用再各管各的。
    /// </summary>
```

只动注释，代码一行不改。

- [ ] **Step 3: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/Api/MediaEndpoints.cs
git commit -m "💡 注明取图接口在私密模式下的拦截位置"
git log --oneline -1
```

预期最后一行以 `💡 注明取图接口在私密模式下的拦截位置` 结尾。

- [ ] **Step 4: 手工验收（不在自动化测试里）**

这一步用本机开发库。需要用它的两个账号登录后台，口令不知道的话跳过这一步，自动化测试已经覆盖了同样的行为。

先用一个窗口把站点跑起来：

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet run --project src/OurStory.Web
```

然后按顺序做，地址是 `launchSettings.json` 里的 `http://localhost:5080`：

1. 不登录，用无痕窗口打开首页。预期：能打开，和现在一样（开关默认是关的）。
2. 正常窗口用任一账号登录，进「后台 → 站点设置」，在「整站私密」里打开「整站仅情侣可见」，点「保存设置」。预期：页面刷新，顶部出现「设置已经保存。」。
3. 无痕窗口打开首页。预期：跳到登录页，地址栏是 `/login?ReturnUrl=%2F`。
4. 无痕窗口打开「后台 → 图片库」里随便一张图的地址（`/uploads/...`）和它的封面地址（`/media/cover/...`）。预期：都跳到登录页，图片不显示。
5. 无痕窗口打开 `/healthz`、`/assets/variables.css`、`/favicon.ico`、`/manifest.webmanifest`、`/sw.js`。预期：都照常返回内容。
6. 正常窗口里逛首页、点点滴滴、纪念日，上传一张图。预期：一切照旧，图片都能显示。
7. 回到站点设置把开关关掉，保存。无痕窗口再打开首页。预期：又能直接打开，不用重启。

不想开浏览器的话，第 3 到第 5 步可以用命令看状态码和跳转地址（要另开一个窗口，站点还在跑）：

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
curl.exe -s -o NUL -w "%{http_code} %{redirect_url}`n" http://localhost:5080/
curl.exe -s -o NUL -w "%{http_code} %{redirect_url}`n" http://localhost:5080/healthz
curl.exe -s -o NUL -w "%{http_code} %{redirect_url}`n" http://localhost:5080/assets/variables.css
curl.exe -s -o NUL -w "%{http_code} %{redirect_url}`n" -H "Accept: application/json" http://localhost:5080/anniversaries?handler=Calendar
```

开关打开时的预期输出，每行是「状态码 跳转地址」：

```text
302 http://localhost:5080/login?ReturnUrl=%2F
200
200
401
```

最后一行是 401：带 `Accept: application/json` 的请求按接口处理，不跳转。验完记得把开关关回原来的状态，再回到跑站点的窗口按 Ctrl+C 停掉。

---

### Task 6: README 补一节说明这个开关

**Files:**
- Modify: `README.md:36`（功能列表）、`:56`（新小节）

- [ ] **Step 1: 功能列表加一行**

`README.md` 的功能列表里找到：

```markdown
- 内容保护：重要的记录可以上锁，私密的纪念日只留给彼此
```

在它后面加入：

```markdown
- 整站私密：打开一个开关，没登录的人只能看到登录页，图片地址也要登录才能看
```

- [ ] **Step 2: 加一个小节**

同一个文件里，「🧩 权限模型」那一节到这一行为止，下一行空行之后是 `## 📂 目录结构`：

```markdown
数据库里永远只有两行用户。访客没有账号，靠一串指纹（IP + UA + 站点密钥的哈希）区分，不存原始 IP

## 📂 目录结构
```

在空行和 `## 📂 目录结构` 之间插入下面整节：

```markdown
## 🔒️ 整站私密模式

站点默认是半公开的：没登录的访客能看到没上锁的内容，`/media/...` 和 `/uploads/...` 下的图片地址也不校验登录。只想两个人自己看，就到「后台 → 站点设置 → 整站私密」打开「整站仅情侣可见」，保存后立即生效，不用重启

打开之后：

- 没登录的人访问任何页面都会跳到登录页，登录后回到原来要去的页面；页面里的取数请求和 `/api/...` 接口收到 401 和一句提示
- `/uploads/...`（原图）和 `/media/...`（缩略图、正文配图）同样要登录才能看
- 照常对外开放的只有登录页、退出登录、健康检查 `/healthz`、错误页和站点自己的样式脚本（`/assets/`、`favicon.ico`、`manifest.webmanifest`、`sw.js`），少了它们登录页打不开
- 两位成员登录后一切照旧，登录、浏览、上传都不受影响

几点要知道：

- 开关存在设置表里（`site.membersOnly`），全新部署默认是关的，行为和原来完全一样；两位成员谁都能改
- Service Worker（`sw.js`）只用来收通知，不缓存页面和图片，访客的设备上不会留下内容
- 它挡的是「没有登录票据就进不来」，不是加密。已经登录过的手机和电脑上，浏览器自己的缓存和「返回」键还能翻到看过的页面，公用设备上用完记得退出登录
- 用阿里云 OSS 且存储桶是公共读的时候，图片的最终地址在 OSS 上，不经过站点，这个开关管不到。想彻底不外泄，把存储桶设成私有读，或者用本地存储
- 站点前面如果挂了会缓存图片的 CDN 或反向代理，要让它不要缓存 `/uploads` 和 `/media`，否则成员看过的图片可能被缓存后发给别人
```

小节标题的写法照 README 里其它小节（表情符号加中文名）。最后两条是读代码得出的边界，不是这次改动能做到的事，写出来免得误以为开了开关就万无一失：OSS 的地址由 `AliyunOssFileStorage.cs:107` 直接拼出来，不经过站点；`/media` 的响应带着一年的公开缓存头（`MediaEndpoints.cs:42`）。

- [ ] **Step 3: 跑全部测试，确认没有误动代码**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test OurStory.sln
```

预期：通过 487 个，失败 0 个。

- [ ] **Step 4: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add README.md
git commit -m "📝 撰写文档：说明整站私密模式"
git log --oneline -6
git status --short
```

预期：

- `git log --oneline -6` 从新到旧是 Task 6、Task 5、Task 4、Task 3、Task 2、Task 1 的六个提交，再往上是 `174c007` 之前的提交。
- `git status --short` 里仍然只有依赖升级那三个文件的 ` M`（如果 `docs/` 还没被提交，会多一行 `?? docs/`），本计划改过的文件都不在列表里。

---

## 需求对照

| 要求 | 在哪里做 | 测试 |
| --- | --- | --- |
| 1. 站点设置加布尔项，默认 false，加进 `SiteSettings` 和 `SettingKeys`，后台加开关 | Task 1、Task 4 | `默认是关着的`、`后台页面回显开关状态`、`后台勾选之后保存进了设置` |
| 2. 开关打开时未登录一律去 `/login`，取数请求回 401；放行名单 | Task 2、Task 3 | `开关打开时访客访问页面被送去登录`、`开关打开时接口请求回 401`、`开关打开时脚本的 JSON 请求也回 401`、`开关打开时这些地址仍然放行`、`开关打开时登录表单也能提交` |
| 3. `/media/...`、`/uploads/...` 也要登录；实现方式在动工前第 1 条说明 | Task 2（中间件挂在两个 `UseStaticFiles` 之前） | `开关打开时访客拿不到原图`、`开关打开时访客拿不到派生图` |
| 4. 核实 Service Worker 不缓存 | 动工前第 5 条、Task 5（结论是不用改） | 无（核实步骤） |
| 5. 用 `ISettingsService` 在请求内读设置，写明缓存和生效时间 | 动工前第 4 条 | `打开之后下一次读取就是新值`、`关掉之后下一次读取就是新值` |
| 6. 测试覆盖六种情形，写法参考现有测试 | Task 1 到 Task 4 | 见下 |
| 7. 最后一个任务在 README 补一小节 | Task 6 | 无 |

第 6 条的六种情形对应的测试：

| 情形 | 测试 |
| --- | --- |
| 开关关闭时访客照常访问 | `开关关着时访客照常访问` |
| 开关打开时访客访问首页被重定向到 `/login` | `开关打开时访客访问页面被送去登录` |
| 开关打开时访问 `/uploads/...` 被拒绝 | `开关打开时访客拿不到原图` |
| 开关打开时登录成员照常访问 | `开关打开时登录成员照常访问` |
| `/assets/`、`/login`、`/healthz` 在开关打开时仍然放行 | `开关打开时这些地址仍然放行`、`开关打开时登录表单也能提交` |
| 设置默认值是 false 且能保存 | `默认是关着的`、`后台勾选之后保存进了设置` |

另外两个测试守住的是这次特意做的两个决定：`没存成功时开关不会生效`（开关的赋值放在校验之后），`设置读不出来时不放行` 和 `设置读不出来时放行名单照样放行`（设置表出问题时宁可全站打不开，但登录页和错误页还在）。
