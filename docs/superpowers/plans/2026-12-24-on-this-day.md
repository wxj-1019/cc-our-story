# 那年今日 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 首页「最近的点点滴滴」下面多出一块「那年今日」，按站点时区列出往年同一天发生过的已发布点点滴滴（最多 6 条，年份新的在前），访客看不到上锁记录，一条都没有时整块不显示。

**Architecture:** 取数放在业务层：`IMomentService` / `MomentService` 新增 `GetOnThisDayAsync(viewer, today)`，结果是一个新模型 `OnThisDayCard`（`OurStory.Core/Models`）。查询分两层：数据库里按「已发布 + 往年这一天前后的 UTC 时间段」筛候选，只取需要的列并加 `AsNoTracking`；内存里再按站点时区判断同月同日、套用闰日规则、用 `MomentViewer` 剔除上锁记录、排序取前 6。展示层只做加法：`IndexModel` 加 `OnThisDay` 属性并在 `OnGetAsync` 里填充，`Index.cshtml` 加一个区块，样式加在 `home.css`。不加 JS，不改表结构，不加 NuGet 依赖。

**Tech Stack:** ASP.NET Core 10 Razor Pages、EF Core 10 + SQLite（`Queryable.Concat` 在关系型提供程序里翻译成 `UNION ALL`；测试分别用 InMemory 库和 SQLite 内存库 `SqliteHarness`）、`SiteClock`（站点时区换算）、`MomentViewer`（可见性）、xUnit。

---

## 动工前先知道的事

基线是正式版 v1.7.1（提交 `174c007`），全部测试 451 个通过。下面几条是读源码得出的结论，任务里的代码都建立在这些结论上。文中的行号按这个提交的工作区，对不上时按前后文找。

### 1. 规则

- 候选是已发布（`Status == MomentStatus.Published`）的点点滴滴，`MomentDate` 换算到站点时区后与「今天」同月同日，并且年份早于今年。草稿对谁都不出现，登录成员也一样。
- 闰日：平年的 2 月 28 日回看 2 月 29 日的记录；闰年的 2 月 28 日不回看，因为 29 日就在明天。口径和 `src/OurStory.Core/Time/AnniversaryTimeline.cs` 里纪念日「2 月 29 日在非闰年按 2 月最后一天处理」一致。
- 可见性走 `MomentViewer.IsLockedFor`：对当前访问者还锁着的记录不列。所以访客看不到上锁记录（这次会话里输对密码解锁过的除外，`UnlockedIds`），登录成员能看全部。这和现有列表不同：列表页和首页「最近的点点滴滴」会把上锁记录以锁着的卡片露出来，这里按功能说明整条不露。
- 排序：按发生时间倒序（年份新的在前），同一时间按 Id 倒序，和 `GetPageAsync` 一致。最多 6 条。
- 「N 年前」= 今年的年份减去记录在站点时区下的年份。

几个例子（站点时区东八区，记录时间写成 UTC）：

| 今天 | 记录的 UTC 时间 | 站点时区下的日期 | 结果 |
| --- | --- | --- | --- |
| 2026-12-24 | 2024-12-23 16:30 | 2024-12-24 00:30 | 列出，2 年前 |
| 2026-12-24 | 2023-12-24 16:30 | 2023-12-25 00:30 | 不列，差了一天 |
| 2026-12-24 | 2026-12-23 16:30 | 2026-12-24 00:30 | 不列，是今年 |
| 2026-02-28（平年） | 2024-02-29 02:00 | 2024-02-29 10:00 | 列出，2 年前（闰日规则） |
| 2028-02-28（闰年） | 2024-02-29 02:00 | 2024-02-29 10:00 | 不列 |
| 2028-02-29 | 2024-02-29 02:00 | 2024-02-29 10:00 | 列出，4 年前 |
| 2028-02-29 | 2027-02-28 02:00 | 2027-02-28 10:00 | 不列 |

### 2. 测试里怎么固定「今天」

- `SiteClock.Today` 直接读 `DateTimeOffset.UtcNow`（`src/OurStory.Core/Time/SiteClock.cs:43` 的 `LocalNow`，第 48 行的 `Today` 由它算出），不经过 `TimeProvider`。`TestDoubles.Time()` 返回的 `FakeTimeProvider` 是给 `LlmAtmosphereScheduler`、`MissYouNotifier` 用的，管不到 `SiteClock`。
- 所以「今天」作为参数传进服务：`GetOnThisDayAsync(viewer, today, ...)`。页面传 `clock.Today`，测试传固定日期。仓库里已经有这种写法：`IAnniversaryRewardService.AwardForDayAsync(DateOnly day)`、`AnniversaryTimeline.Calculate(item, clock.Today)`。
- 时区换算本身仍然走 `SiteClock`。测试自己建时钟并写明时区（`UTC` 或 `Asia/Shanghai`），不用 `TestDoubles.Clock()`：它的注释说「未配置时区的 UTC 站点时钟」，但 `SiteOptions.TimeZone` 的默认值是 `Asia/Shanghai`（`src/OurStory.Core/Options/SiteOptions.cs:28`），它实际是东八区。依赖时区的断言不要建在它上面。

### 3. 为什么放在 `MomentService`，不另起服务

`MomentService.cs` 现在 354 行，在仓库里属于中等长度（`CycleService.cs` 611 行、`ShopService.cs` 520 行、`AffinityService.cs` 510 行都是一个类做到底），还谈不上「已经很长」。新方法要用的 `db`、`clock` 它都已经注入，首页 `IndexModel` 也已经拿着 `IMomentService`，放进去不用改依赖注入注册，页面模型只是多注入一个 `SiteClock` 来取 `clock.Today`。加上约 90 行以后是 440 行上下，仍然比上面三个短。

### 4. 数据库和内存怎么分工

数据库做两件事，内存做剩下的判断，理由如下。

- **库里能翻译的部分尽量下推。** `MomentDate` 按 Unix 毫秒整数存（`src/OurStory.Data/Conventions/TimestampConverters.cs`），`MomentDate >= x && MomentDate < y` 翻译成整数比较，和 `Status == Published` 一起正好用上 `(Status, MomentDate)` 这条复合索引（`src/OurStory.Data/Configurations/MomentConfiguration.cs:34`）。服务先查出最早一条已发布记录的年份，再给往年每一年算出一个 UTC 时间段：站点时区下这一天正午的前后两天。候选行只从这几个时间段里取，不会把整张表读出来。
- **同月同日放到内存里判，因为 EF Core 翻译不了。** EF Core 10 的 SQLite 提供程序只有 `DateTime` 的成员翻译（`SqliteDateTimeMemberTranslator`），没有 `DateTimeOffset` 的，`moment.MomentDate.Month` 这类写法翻译不成 SQL。就算翻译得了，取到的也是 UTC 的月日，不是站点时区的月日；夏令时让偏移量一年里会变，也没法在 SQL 里加一个固定的小时数。所以最后一步用 `clock.ToLocal` 在内存里算。
- **时间段两头各放宽两天**，是为了兜住夏令时切换、午夜换时这类边界：库里的时间段只负责不漏，多带出来的行（前一天、后一天）在内存里会被同月同日的判断剔掉。平年 2 月 28 日的时间段也因此已经盖住了闰年的 2 月 29 日，闰日规则只需要改内存里的判断。
- **只取需要的列，加 `AsNoTracking`。** 查询用 `Select` 投影到 `Moment`，只带 `Id`、`Title`、`Slug`、`CoverUrl`、`Password`、`MomentDate` 六列，正文和渲染后的 HTML（`Content`、`ContentHtml`）不出来；纯读取，不进变更跟踪。投影成实体类型而不是另建一个行类型，是为了直接用现成的 `viewer.IsLockedFor(moment)` 和 `moment.IsProtected`，不另写一套可见性判断。EF Core 10 把「`new Moment { ... }` 只赋值一部分属性」当成普通投影处理，只有赋值到的列会出现在 `SELECT` 里。
- **每个时间段各查一段，用 `Concat` 拼成一条语句。** `Queryable.Concat` 在关系型提供程序里翻译成 `UNION ALL`，InMemory 提供程序也支持。生成的 SQL 大致是：

```sql
SELECT "m"."Id", "m"."Title", "m"."Slug", "m"."CoverUrl", "m"."Password", "m"."MomentDate"
FROM "moments" AS "m"
WHERE "m"."Status" = 1 AND "m"."MomentDate" >= @p0 AND "m"."MomentDate" < @p1
UNION ALL
SELECT "m"."Id", "m"."Title", "m"."Slug", "m"."CoverUrl", "m"."Password", "m"."MomentDate"
FROM "moments" AS "m"
WHERE "m"."Status" = 1 AND "m"."MomentDate" >= @p2 AND "m"."MomentDate" < @p3
```

一次首页请求总共两条查询：最早年份一条，候选行一条。往年的年份数取自数据本身，不设「只回看 N 年」的隐藏规则；唯一的上限是常量 `OnThisDayLookbackYears = 100`，防止一条手滑填成公元 1 年的记录拼出上千段 `UNION ALL`（SQLite 一条语句最多 500 段）。
- 排序和取前 6 条也在内存里做：走到这一步的候选只有几行到几十行。

InMemory 库不校验 SQL 翻译，所以 Task 3 另外在 SQLite 内存库（`SqliteHarness`）上跑一遍，确认 `Concat`、投影和 `AsNoTracking` 在真正的提供程序上也成立。

### 5. 分支和工作区

- 按总方案的约定，每个功能一个分支：`local/on-this-day`。
- 工作区里有依赖升级留下的未提交改动（`Directory.Build.props`、`src/OurStory.Services/OurStory.Services.csproj`、`tests/OurStory.Tests/ThumbnailServiceTests.cs`），它们属于另一项工作。编译要靠它们，所以不要还原；每个提交只 `git add` 本计划列出的文件。
- 新建的 `.cs` 文件和仓库其它文件一样，UTF-8、LF、文件头三行照抄。
- 跑测试时如果提示生成产物被占用，等一会儿再跑，不要去结束别的进程。
- 提交信息用仓库的习惯：gitmoji 加中文说明。

### 6. 测试数量

新增一个测试类 `OnThisDayTests`，一共 14 个（Task 1 加 8 个，Task 2 加 4 个，Task 3 加 2 个）。全部做完后是 465 个。

---

### Task 1: 取数方法和基本规则

**Files:**
- Create: `src/OurStory.Core/Models/OnThisDayCard.cs`
- Modify: `src/OurStory.Services/Moments/Interfaces/IMomentService.cs:36`（在 `GetLatestAsync` 之后加一个方法声明）
- Modify: `src/OurStory.Services/Moments/Services/MomentService.cs:26`（常量）、`:63`（新方法）、`:353`（私有方法）
- Test: `tests/OurStory.Tests/OnThisDayTests.cs`（新建）

- [ ] **Step 1: 写失败的测试**

新建 `tests/OurStory.Tests/OnThisDayTests.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Moments;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 首页「那年今日」的取数规则：往年同一天、站点时区、闰日、上锁和条数上限
/// </summary>
public class OnThisDayTests {
    private static readonly DateOnly Today = new(2026, 12, 24);

    /// <summary>往年同一天的记录按年份从新到旧列出，带上站点时区下的日期和「N 年前」。</summary>
    [Fact]
    public async Task 往年同一天的记录会被列出() {
        await using var db = TestDoubles.Database(nameof(往年同一天的记录会被列出));
        db.Moments.AddRange(
            Item(1, "前年的今天", new DateTimeOffset(2024, 12, 24, 10, 0, 0, TimeSpan.Zero), coverUrl: "/uploads/old.jpg"),
            Item(2, "去年的今天", new DateTimeOffset(2025, 12, 24, 8, 0, 0, TimeSpan.Zero)),
            Item(3, "前年的前一天", new DateTimeOffset(2024, 12, 23, 10, 0, 0, TimeSpan.Zero)),
            Item(4, "前年的后一天", new DateTimeOffset(2024, 12, 25, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["去年的今天", "前年的今天"], items.Select(item => item.Title));
        Assert.Equal([1, 2], items.Select(item => item.YearsAgo));
        Assert.Equal(new DateTime(2025, 12, 24, 8, 0, 0), items[0].MomentDate);
        Assert.Equal("/moments/slug-2", items[0].Url);
        Assert.Equal("/uploads/old.jpg", items[1].CoverUrl);
        Assert.Equal(string.Empty, items[0].CoverUrl);
    }

    /// <summary>今年和以后的同一天不算「那年」。</summary>
    [Fact]
    public async Task 今年的记录不算() {
        await using var db = TestDoubles.Database(nameof(今年的记录不算));
        db.Moments.AddRange(
            Item(1, "今年的今天", new DateTimeOffset(2026, 12, 24, 0, 30, 0, TimeSpan.Zero)),
            Item(2, "明年的今天", new DateTimeOffset(2027, 12, 24, 10, 0, 0, TimeSpan.Zero)),
            Item(3, "去年的今天", new DateTimeOffset(2025, 12, 24, 23, 30, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["去年的今天"], items.Select(item => item.Title));
    }

    /// <summary>草稿对谁都不出现，连登录成员也一样。</summary>
    [Fact]
    public async Task 草稿不会出现() {
        await using var db = TestDoubles.Database(nameof(草稿不会出现));
        db.Moments.AddRange(
            Item(1, "去年的草稿", new DateTimeOffset(2025, 12, 24, 10, 0, 0, TimeSpan.Zero), MomentStatus.Draft),
            Item(2, "去年的今天", new DateTimeOffset(2025, 12, 24, 15, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();
        var owner = new MomentViewer(true, new HashSet<int>());

        var items = await Service(db).GetOnThisDayAsync(owner, Today);

        Assert.Equal(["去年的今天"], items.Select(item => item.Title));
    }

    /// <summary>按站点时区换算后再比月日：UTC 还是昨天、本地已经是今天的要算；UTC 是今天、本地已经跨到明天的不要算。</summary>
    [Fact]
    public async Task 按站点时区判断是不是同一天() {
        await using var db = TestDoubles.Database(nameof(按站点时区判断是不是同一天));
        db.Moments.AddRange(
            // UTC 还是 24 日 15:30，东八区已经是 24 日 23:30
            Item(1, "今天的最后一刻", new DateTimeOffset(2022, 12, 24, 15, 30, 0, TimeSpan.Zero)),
            // UTC 是 24 日 16:30，东八区已经跨到 25 日 00:30
            Item(2, "换算后差了一天", new DateTimeOffset(2023, 12, 24, 16, 30, 0, TimeSpan.Zero)),
            // UTC 还是 23 日 16:30，东八区已经是 24 日 00:30
            Item(3, "换算后正好是今天", new DateTimeOffset(2024, 12, 23, 16, 30, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db, "Asia/Shanghai").GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["换算后正好是今天", "今天的最后一刻"], items.Select(item => item.Title));
        Assert.Equal(new DateTime(2024, 12, 24, 0, 30, 0), items[0].MomentDate);
    }

    /// <summary>超过 6 条时留年份最新的 6 条，同一年里晚的排在前面。</summary>
    [Fact]
    public async Task 超过六条时只取年份最新的六条() {
        await using var db = TestDoubles.Database(nameof(超过六条时只取年份最新的六条));
        // 2017 到 2025 每年一条，去年再多一条，一共十条
        db.Moments.AddRange([.. Enumerable.Range(0, 9).Select(index => Item(
            index + 1,
            $"{2025 - index} 年的记录",
            new DateTimeOffset(2025 - index, 12, 24, 10, 0, 0, TimeSpan.Zero))),
            Item(10, "去年的第二条", new DateTimeOffset(2025, 12, 24, 18, 0, 0, TimeSpan.Zero))]);
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(6, items.Count);
        Assert.Equal(
            ["去年的第二条", "2025 年的记录", "2024 年的记录", "2023 年的记录", "2022 年的记录", "2021 年的记录"],
            items.Select(item => item.Title));
    }

    /// <summary>库里的草稿不算「最早的一条」，只有草稿时什么都不返回。</summary>
    [Fact]
    public async Task 没有已发布的记录时返回空列表() {
        await using var db = TestDoubles.Database(nameof(没有已发布的记录时返回空列表));
        _ = db.Moments.Add(Item(1, "去年的草稿", new DateTimeOffset(2025, 12, 24, 10, 0, 0, TimeSpan.Zero), MomentStatus.Draft));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Empty(items);
    }

    /// <summary>上锁的记录对访客整条不露，标题和封面都不给。</summary>
    [Fact]
    public async Task 访客看不到上锁的记录() {
        await using var db = TestDoubles.Database(nameof(访客看不到上锁的记录));
        db.Moments.AddRange(
            Item(1, "上锁的记录", new DateTimeOffset(2025, 12, 24, 10, 0, 0, TimeSpan.Zero), password: "1234", coverUrl: "/uploads/secret.jpg"),
            Item(2, "公开的记录", new DateTimeOffset(2024, 12, 24, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["公开的记录"], items.Select(item => item.Title));
    }

    /// <summary>登录成员能看全部；访客这次会话里刚解开的那条也能看，解开的是别的记录则不算。</summary>
    [Fact]
    public async Task 登录成员和刚解锁过的访客能看到上锁的记录() {
        await using var db = TestDoubles.Database(nameof(登录成员和刚解锁过的访客能看到上锁的记录));
        db.Moments.AddRange(
            Item(1, "上锁的记录", new DateTimeOffset(2025, 12, 24, 10, 0, 0, TimeSpan.Zero), password: "1234", coverUrl: "/uploads/secret.jpg"),
            Item(2, "公开的记录", new DateTimeOffset(2024, 12, 24, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();
        var service = Service(db);

        var owner = await service.GetOnThisDayAsync(new MomentViewer(true, new HashSet<int>()), Today);
        var unlocked = await service.GetOnThisDayAsync(new MomentViewer(false, new HashSet<int> { 1 }), Today);
        var otherUnlocked = await service.GetOnThisDayAsync(new MomentViewer(false, new HashSet<int> { 99 }), Today);

        Assert.Equal(["上锁的记录", "公开的记录"], owner.Select(item => item.Title));
        Assert.Equal(["上锁的记录", "公开的记录"], unlocked.Select(item => item.Title));
        Assert.Equal("/uploads/secret.jpg", unlocked[0].CoverUrl);
        Assert.Equal(["公开的记录"], otherUnlocked.Select(item => item.Title));
    }

    private static Moment Item(
        int id,
        string title,
        DateTimeOffset momentDate,
        MomentStatus status = MomentStatus.Published,
        string? password = null,
        string? coverUrl = null) => new() {
        Id = id,
        Title = title,
        Slug = "slug-" + id,
        Status = status,
        Password = password,
        CoverUrl = coverUrl,
        MomentDate = momentDate,
        CreatedAt = momentDate
    };

    private static MomentService Service(OurStoryDbContext db, string timeZone = "UTC") =>
        new(db, new SettingsStub(), new MarkdownRenderer(), TestDoubles.NoPoints(), TestDoubles.Notifications(), TestDoubles.Atmosphere(), Clock(timeZone));

    private static SiteClock Clock(string timeZone) =>
        new(new ActiveConfiguration(new ConfigurationStore("."), new OurStoryConfiguration {
            Site = new SiteOptions { TimeZone = timeZone }
        }));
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
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~OnThisDayTests"
```

预期：`dotnet test` 先编译，编译就过不了，输出里有 `error CS1061`，提示 `MomentService` 未包含 `GetOnThisDayAsync` 的定义（英文系统是 `does not contain a definition for 'GetOnThisDayAsync'`），随后是生成失败。没有任何测试运行。

- [ ] **Step 3: 最小实现**

第一处，新建 `src/OurStory.Core/Models/OnThisDayCard.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Core.Models;

/// <summary>
/// 首页「那年今日」里的一条：往年同一天发生过的点点滴滴
/// </summary>
public class OnThisDayCard {
    /// <summary>
    /// 点滴标题
    /// </summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>
    /// 点滴的 URL 标识
    /// </summary>
    public string Slug { get; init; } = string.Empty;

    /// <summary>
    /// 封面图片地址
    /// </summary>
    /// <remarks>
    /// 没有封面时为空字符串。
    /// </remarks>
    public string CoverUrl { get; init; } = string.Empty;

    /// <summary>
    /// 点滴发生时间
    /// </summary>
    /// <remarks>
    /// 已转换为站点配置的时区。
    /// </remarks>
    public DateTime MomentDate { get; init; }

    /// <summary>
    /// 距今多少年，也就是页面上显示的「N 年前」
    /// </summary>
    public int YearsAgo { get; init; }

    /// <summary>
    /// 点滴详情页地址
    /// </summary>
    public string Url => "/moments/" + Slug;
}
```

第二处，`src/OurStory.Services/Moments/Interfaces/IMomentService.cs`，找到 `GetLatestAsync` 的声明：

```csharp
    Task<IReadOnlyList<MomentCard>> GetLatestAsync(
        int count,
        MomentViewer viewer,
        CancellationToken cancellationToken = default);
```

在它后面加入：

```csharp
    /// <summary>
    /// 异步获取往年同一天发生过的点点滴滴，供首页「那年今日」使用
    /// </summary>
    /// <remarks>
    /// 只取已发布的记录，按站点时区判断「同一天」，年份新的排在前面，最多 6 条；
    /// 对当前访问者还锁着的记录不会出现在结果里
    /// </remarks>
    /// <param name="viewer">当前访问者身份及权限信息</param>
    /// <param name="today">作为基准的今天，按站点时区理解</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>异步操作任务结果，往年同一天的点点滴滴卡片列表</returns>
    Task<IReadOnlyList<OnThisDayCard>> GetOnThisDayAsync(
        MomentViewer viewer,
        DateOnly today,
        CancellationToken cancellationToken = default);
```

第三处，`src/OurStory.Services/Moments/Services/MomentService.cs`，分三个位置。

（a）类声明这一行的下面：

```csharp
    SiteClock clock) : IMomentService {
```

在 `{` 的下一行加入三个常量，常量和下面的 `GetPageAsync` 之间空一行：

```csharp
    private const int OnThisDayLimit = 6;
    private const int OnThisDayLookbackYears = 100;
    private const int OnThisDayWindowDays = 2;
```

（b）`GetLatestAsync` 的右花括号（第 63 行）之后、`CountPublishedAsync` 之前，加入新方法：

```csharp
    public async Task<IReadOnlyList<OnThisDayCard>> GetOnThisDayAsync(MomentViewer viewer, DateOnly today, CancellationToken cancellationToken = default) {
        var earliest = await db.Moments
            .Where(moment => moment.Status == MomentStatus.Published)
            .OrderBy(moment => moment.MomentDate)
            .Select(moment => moment.MomentDate)
            .FirstOrDefaultAsync(cancellationToken);

        // 一条已发布的记录都没有，就没有「往年」可回看
        if (earliest == default) {
            return [];
        }

        // 往年每一年，取站点时区下这一天正午的前后两天，换算成 UTC 时间段交给数据库去筛；
        // 两头放宽是为了兜住夏令时切换，多出来的行在内存里还会再判一次
        var windows = new List<(DateTimeOffset Start, DateTimeOffset End)>();
        var firstYear = Math.Max(clock.ToLocal(earliest).Year, today.Year - OnThisDayLookbackYears);
        for (var year = firstYear; year < today.Year; year++) {
            // 2 月 29 日只存在于闰年，平年那一段没有可回看的日子
            if (today.Day > DateTime.DaysInMonth(year, today.Month)) {
                continue;
            }

            var noon = clock.ToUtc(new DateTime(year, today.Month, today.Day, 12, 0, 0));
            windows.Add((noon.AddDays(-OnThisDayWindowDays), noon.AddDays(OnThisDayWindowDays)));
        }

        if (windows.Count == 0) {
            return [];
        }

        // 每个时间段各查一段，用 Concat 拼成一条 UNION ALL 发给数据库
        var parts = windows
            .Select(window => db.Moments.Where(moment => moment.Status == MomentStatus.Published
                && moment.MomentDate >= window.Start
                && moment.MomentDate < window.End))
            .ToList();
        var candidates = parts[0];
        foreach (var part in parts.Skip(1)) {
            candidates = candidates.Concat(part);
        }

        // 只取要用的几列，正文和渲染后的 HTML 都不带出来
        var moments = await candidates
            .Select(moment => new Moment {
                Id = moment.Id,
                Title = moment.Title,
                Slug = moment.Slug,
                CoverUrl = moment.CoverUrl,
                Password = moment.Password,
                MomentDate = moment.MomentDate
            })
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        // 同月同日和上锁这两条规矩放到内存里判：库里存的是 UTC，翻不出「站点时区的月日」
        return [.. moments
            .Where(moment => HappenedOnThisDay(moment.MomentDate, today) && !viewer.IsLockedFor(moment))
            .OrderByDescending(moment => moment.MomentDate)
            .ThenByDescending(moment => moment.Id)
            .Take(OnThisDayLimit)
            .Select(moment => ToOnThisDayCard(moment, today))];
    }
```

（c）文件末尾私有方法那一块，`NullIfEmpty` 之后、`#endregion` 之前，加入三个方法：

```csharp
    private bool HappenedOnThisDay(DateTimeOffset instant, DateOnly today) {
        var date = DateOnly.FromDateTime(clock.ToLocal(instant));
        return date.Year < today.Year && IsSameMonthDay(date, today);
    }

    private static bool IsSameMonthDay(DateOnly date, DateOnly today) =>
        date.Month == today.Month && date.Day == today.Day;

    private OnThisDayCard ToOnThisDayCard(Moment moment, DateOnly today) {
        var localDate = clock.ToLocal(moment.MomentDate);

        return new OnThisDayCard {
            Title = moment.Title,
            Slug = moment.Slug,
            CoverUrl = moment.CoverUrl ?? string.Empty,
            MomentDate = localDate,
            YearsAgo = today.Year - localDate.Year
        };
    }
```

- [ ] **Step 4: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~OnThisDayTests"
```

预期：通过 8 个，失败 0 个。最后一行是 `Passed! - Failed: 0, Passed: 8, Skipped: 0, Total: 8`，中文系统是 `已通过! - 失败: 0，通过: 8，已跳过: 0，总计: 8`。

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

预期：通过 459 个（451 加 8），失败 0 个。

- [ ] **Step 6: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git checkout -b local/on-this-day
git add src/OurStory.Core/Models/OnThisDayCard.cs
git add src/OurStory.Services/Moments/Interfaces/IMomentService.cs
git add src/OurStory.Services/Moments/Services/MomentService.cs
git add tests/OurStory.Tests/OnThisDayTests.cs
git commit -m "✨ 新增那年今日取数方法"
git log --oneline -1
```

说明：

- 如果已经按总方案 7.2 建好了 `local/optimizations`，先 `git checkout local/optimizations` 再建分支。
- 如果提示分支已存在，改成 `git checkout local/on-this-day`。
- `git status --short` 里那三个依赖升级的文件应该还是 ` M`，没有被提交。

预期 `git log --oneline -1` 输出一行，以 `✨ 新增那年今日取数方法` 结尾。

---

### Task 2: 闰日规则

**Files:**
- Modify: `src/OurStory.Services/Moments/Services/MomentService.cs`（私有方法 `IsSameMonthDay`）
- Test: `tests/OurStory.Tests/OnThisDayTests.cs`

数据库那一步不用改：平年 2 月 28 日的时间段是这一天的正午前后两天，闰年的 2 月 29 日已经在里面。变的只是内存里的同月同日判断。

- [ ] **Step 1: 写失败的测试**

打开 `tests/OurStory.Tests/OnThisDayTests.cs`，在最后一个 `[Fact]`（`登录成员和刚解锁过的访客能看到上锁的记录`）之后、`private static Moment Item(` 之前加入四个测试：

```csharp
    /// <summary>平年没有 2 月 29 日，2 月 28 日回看闰日的记录；闰年 2 月 27 日和 3 月 1 日的记录仍然不算。</summary>
    [Fact]
    public async Task 平年的二月二十八日会匹配二月二十九日的记录() {
        var today = new DateOnly(2026, 2, 28);
        await using var db = TestDoubles.Database(nameof(平年的二月二十八日会匹配二月二十九日的记录));
        db.Moments.AddRange(
            Item(1, "闰日那天的记录", new DateTimeOffset(2024, 2, 29, 10, 0, 0, TimeSpan.Zero)),
            Item(2, "去年二月二十八日", new DateTimeOffset(2025, 2, 28, 10, 0, 0, TimeSpan.Zero)),
            Item(3, "闰年二月二十七日", new DateTimeOffset(2024, 2, 27, 10, 0, 0, TimeSpan.Zero)),
            Item(4, "闰年三月一日", new DateTimeOffset(2024, 3, 1, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, today);

        Assert.Equal(["去年二月二十八日", "闰日那天的记录"], items.Select(item => item.Title));
        Assert.Equal([1, 2], items.Select(item => item.YearsAgo));
        Assert.Equal(new DateTime(2024, 2, 29, 10, 0, 0), items[1].MomentDate);
    }

    /// <summary>闰年的 2 月 29 日就在明天，2 月 28 日这天还轮不到闰日的记录。</summary>
    [Fact]
    public async Task 闰年的二月二十八日不匹配二月二十九日的记录() {
        var today = new DateOnly(2028, 2, 28);
        await using var db = TestDoubles.Database(nameof(闰年的二月二十八日不匹配二月二十九日的记录));
        db.Moments.AddRange(
            Item(1, "闰日那天的记录", new DateTimeOffset(2024, 2, 29, 10, 0, 0, TimeSpan.Zero)),
            Item(2, "去年二月二十八日", new DateTimeOffset(2027, 2, 28, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, today);

        Assert.Equal(["去年二月二十八日"], items.Select(item => item.Title));
    }

    /// <summary>2 月 29 日当天只列闰日的记录，2 月 28 日的记录不算。</summary>
    [Fact]
    public async Task 二月二十九日只匹配闰日的记录() {
        var today = new DateOnly(2028, 2, 29);
        await using var db = TestDoubles.Database(nameof(二月二十九日只匹配闰日的记录));
        db.Moments.AddRange(
            Item(1, "上一个闰日", new DateTimeOffset(2024, 2, 29, 10, 0, 0, TimeSpan.Zero)),
            Item(2, "去年二月二十八日", new DateTimeOffset(2027, 2, 28, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, today);

        Assert.Equal(["上一个闰日"], items.Select(item => item.Title));
        Assert.Equal(4, items[0].YearsAgo);
    }

    /// <summary>今天是 2 月 29 日而往年都没有闰年时，没有哪一段可查，直接返回空列表而不是报错。</summary>
    [Fact]
    public async Task 二月二十九日而往年没有闰年时返回空列表() {
        var today = new DateOnly(2028, 2, 29);
        await using var db = TestDoubles.Database(nameof(二月二十九日而往年没有闰年时返回空列表));
        _ = db.Moments.Add(Item(1, "去年二月二十八日", new DateTimeOffset(2027, 2, 28, 10, 0, 0, TimeSpan.Zero)));
        _ = await db.SaveChangesAsync();

        var items = await Service(db).GetOnThisDayAsync(MomentViewer.Anonymous, today);

        Assert.Empty(items);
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
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~OnThisDayTests"
```

预期：失败 1 个，通过 11 个，总共 12 个。失败的是 `平年的二月二十八日会匹配二月二十九日的记录`，`Assert.Equal` 预期两项、实际只有 `去年二月二十八日` 一项。另外三个新用例此时就能过：它们守的是「不该匹配的不匹配」和「没有闰年不报错」。

- [ ] **Step 3: 最小实现**

`src/OurStory.Services/Moments/Services/MomentService.cs`，把 Task 1 写的这个方法：

```csharp
    private static bool IsSameMonthDay(DateOnly date, DateOnly today) =>
        date.Month == today.Month && date.Day == today.Day;
```

整体换成下面两个方法（放在原位置）：

```csharp
    private static bool IsSameMonthDay(DateOnly date, DateOnly today) =>
        (date.Month == today.Month && date.Day == today.Day)
        || (IsLeapDayMovedToToday(today) && date is { Month: 2, Day: 29 });

    /// <summary>
    /// 平年没有 2 月 29 日，这天按 2 月 28 日回看闰日的记录；
    /// 闰年的 2 月 28 日不算，因为 29 日就在明天
    /// </summary>
    private static bool IsLeapDayMovedToToday(DateOnly today) =>
        today is { Month: 2, Day: 28 } && !DateTime.IsLeapYear(today.Year);
```

- [ ] **Step 4: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~OnThisDayTests"
```

预期：通过 12 个，失败 0 个。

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

预期：通过 463 个（459 加 4），失败 0 个。

- [ ] **Step 6: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Services/Moments/Services/MomentService.cs
git add tests/OurStory.Tests/OnThisDayTests.cs
git commit -m "✨ 那年今日在平年按二月二十八日回看闰日记录"
git log --oneline -1
```

预期 `git log --oneline -1` 输出一行，以 `✨ 那年今日在平年按二月二十八日回看闰日记录` 结尾。

---

### Task 3: 在 SQLite 上验证查询

**Files:**
- Test: `tests/OurStory.Tests/OnThisDayTests.cs`

Task 1、2 的用例跑在 InMemory 库上，它不校验 SQL 能不能翻译。这里用仓库现成的 `SqliteHarness`（SQLite 内存库，表结构按实体映射生成）再跑两遍，确认 `Concat`、只取几列的投影和 `AsNoTracking` 在真正的提供程序上也成立。这一步不改产品代码，新用例应当直接通过；如果哪一个失败了，说明查询在 SQLite 上翻译不了或者被跟踪了，先回到 `GetOnThisDayAsync` 修好再往下做。

- [ ] **Step 1: 加测试**

打开 `tests/OurStory.Tests/OnThisDayTests.cs`，先给 `Item` 加一个作者参数。把这个方法整体换成：

```csharp
    private static Moment Item(
        int id,
        string title,
        DateTimeOffset momentDate,
        MomentStatus status = MomentStatus.Published,
        string? password = null,
        string? coverUrl = null,
        int authorId = 0) => new() {
        Id = id,
        AuthorId = authorId,
        Title = title,
        Slug = "slug-" + id,
        Status = status,
        Password = password,
        CoverUrl = coverUrl,
        MomentDate = momentDate,
        CreatedAt = momentDate
    };
```

SQLite 会检查外键，点滴必须挂在一个真实存在的作者上，所以这两个用例先 `SeedCoupleAsync()`。在最后一个 `[Fact]`（`二月二十九日而往年没有闰年时返回空列表`）之后、`private static Moment Item(` 之前加入两个测试：

```csharp
    /// <summary>在真正的 SQLite 提供程序上再跑一遍：时间段拼成的 UNION ALL、只取几列的投影都翻译得了，结果和规则一致。</summary>
    [Fact]
    public async Task 在SQLite上按同样的规则取数() {
        await using var harness = SqliteHarness.Create();
        var (_, girlId) = await harness.SeedCoupleAsync();
        harness.Db.Moments.AddRange(
            Item(1, "前年的今天", new DateTimeOffset(2024, 12, 23, 16, 30, 0, TimeSpan.Zero), authorId: girlId),
            Item(2, "去年的今天", new DateTimeOffset(2025, 12, 24, 8, 0, 0, TimeSpan.Zero), authorId: girlId),
            Item(3, "去年的草稿", new DateTimeOffset(2025, 12, 24, 9, 0, 0, TimeSpan.Zero), MomentStatus.Draft, authorId: girlId),
            Item(4, "上锁的记录", new DateTimeOffset(2025, 12, 24, 11, 0, 0, TimeSpan.Zero), password: "1234", authorId: girlId));
        _ = await harness.Db.SaveChangesAsync();

        var items = await Service(harness.Db, "Asia/Shanghai").GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Equal(["去年的今天", "前年的今天"], items.Select(item => item.Title));
        Assert.Equal(new DateTime(2025, 12, 24, 16, 0, 0), items[0].MomentDate);
    }

    /// <summary>查询是只读的，取出来的记录不进变更跟踪。</summary>
    [Fact]
    public async Task 查询不会把记录放进变更跟踪() {
        await using var harness = SqliteHarness.Create();
        var (_, girlId) = await harness.SeedCoupleAsync();
        _ = harness.Db.Moments.Add(Item(1, "去年的今天", new DateTimeOffset(2025, 12, 24, 8, 0, 0, TimeSpan.Zero), authorId: girlId));
        _ = await harness.Db.SaveChangesAsync();
        harness.Db.ChangeTracker.Clear();
        var service = Service(harness.Db);

        var items = await service.GetOnThisDayAsync(MomentViewer.Anonymous, Today);

        Assert.Single(items);
        Assert.Empty(harness.Db.ChangeTracker.Entries<Moment>());
    }
```

- [ ] **Step 2: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~OnThisDayTests"
```

预期：通过 14 个，失败 0 个。

- [ ] **Step 3: 跑全部测试**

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

预期：通过 465 个（463 加 2），失败 0 个。

- [ ] **Step 4: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add tests/OurStory.Tests/OnThisDayTests.cs
git commit -m "✅ 添加那年今日在 SQLite 上的测试"
git log --oneline -1
```

预期 `git log --oneline -1` 输出一行，以 `✅ 添加那年今日在 SQLite 上的测试` 结尾。

---

### Task 4: 首页区块

**Files:**
- Modify: `src/OurStory.Web/Pages/Index.cshtml.cs:7`（using）、`:33`（构造函数）、`:42`（属性）、`:101`（`OnGetAsync`）
- Modify: `src/OurStory.Web/Pages/Index.cshtml:168`（在「最近的点点滴滴」之后加区块）
- Modify: `src/OurStory.Web/wwwroot/assets/home.css:638`（样式）、`:709`（窄屏规则）

区块放在「最近的点点滴滴」下面、「最近发布的心愿」上面，沿用那一块的 `recent-moments` 外框和 `section-title` 标题，卡片改成横着排的小卡：左边封面或占位图标，右边标题和「日期 + N 年前」。封面按现有卡片的方式取（`Media.Cover`），没有封面时直接显示图标、不启用封面加载骨架。`home.css` 是按文件修改时间带版本号的（`AssetVersionProvider`），改完不用动引用。不需要 JS。

- [ ] **Step 1: 页面模型**

`src/OurStory.Web/Pages/Index.cshtml.cs` 改四处。

第一处，using，在 `using OurStory.Core.Models;` 下面加一行：

```csharp
using OurStory.Core.Time;
```

第二处，构造函数，把最后一个参数 `MomentUnlockStore unlockStore) : PageModel {` 改成：

```csharp
    MomentUnlockStore unlockStore,
    SiteClock clock) : PageModel {
```

第三处，在 `LatestMoments` 属性后面加一个属性：

```csharp
    /// <summary>
    /// 获取或设置往年同一天发生过的点点滴滴；一条都没有时首页不显示「那年今日」
    /// </summary>
    public IReadOnlyList<OnThisDayCard> OnThisDay { get; private set; } = [];
```

第四处，`OnGetAsync` 里 `LatestMoments = await moments.GetLatestAsync(3, viewer, cancellationToken);` 的下一行加：

```csharp
        OnThisDay = await moments.GetOnThisDayAsync(viewer, clock.Today, cancellationToken);
```

- [ ] **Step 2: 页面区块**

`src/OurStory.Web/Pages/Index.cshtml`，找到「最近的点点滴滴」这一块的结尾：

```cshtml
                </div>
            </section>
        }

        @if (Model.LatestShopItems.Count > 0)
```

在第一个 `}` 和 `@if (Model.LatestShopItems.Count > 0)` 之间（中间留一个空行）加入：

```cshtml
        @if (Model.OnThisDay.Count > 0)
        {
            <section class="recent-moments" aria-labelledby="on-this-day-title">
                <div class="section-title">
                    <div>
                        <p>ON THIS DAY</p>
                        <h2 id="on-this-day-title">那年今日</h2>
                    </div>
                    <span>往年的今天，也有值得回头看看的瞬间。</span>
                </div>
                <div class="memory-grid">
                    @foreach (var item in Model.OnThisDay)
                    {
                        <a class="memory-card" href="@item.Url">
                            @* 和上面的最近记录一样：没有封面就直接显示图标，不启用封面加载骨架。 *@
                            <span class="memory-cover"@(item.CoverUrl.Length > 0 ? Html.Raw(" data-cover") : null)>
                                @if (item.CoverUrl.Length > 0)
                                {
                                    <img src="@Media.Cover(item.CoverUrl)" alt="@item.Title" loading="lazy" decoding="async">
                                }
                                else
                                {
                                    @Icon("image", "cover-placeholder")
                                }
                            </span>
                            <span class="memory-body">
                                <strong>@item.Title</strong>
                                <span class="recent-meta">@Icon("calendar-days")@item.MomentDate.ToString("yyyy.MM.dd")<em>@item.YearsAgo 年前</em></span>
                            </span>
                        </a>
                    }
                </div>
            </section>
        }
```

- [ ] **Step 3: 样式**

`src/OurStory.Web/wwwroot/assets/home.css` 改两处。

第一处，第 638 行是用来定位的原有规则，保持不动：

```css
.recent-excerpt { font-size: 11px; line-height: 1.75; color: var(--muted) }
```

在它后面空一行、`.daily-note {` 之前加入：

```css
/* 首页那年今日：往年同一天的记录，横着排的小卡，最多 6 张 */
.memory-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px }

.memory-card {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 22px;
    background: var(--surface);
    transition: transform .25s, box-shadow .25s;
}

.memory-card:hover { transform: translateY(-4px); box-shadow: var(--shadow-md) }

.memory-cover {
    display: flex;
    flex: 0 0 92px;
    align-items: center;
    justify-content: center;
    width: 92px;
    height: 92px;
    border-radius: 16px;
    background: var(--surface-muted);
    color: var(--faint);
    overflow: hidden;
}

.memory-cover img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 50%;
    transform-origin: center;
}

.memory-card:hover .memory-cover img { transform: scale(1.04) }
.memory-cover .cover-placeholder { font-size: 26px }

.memory-body { display: flex; flex: 1 1 auto; min-width: 0; flex-direction: column; gap: 8px }

.memory-body strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--serif);
    font-size: 18px;
    font-weight: 400;
    line-height: 1.5;
}
```

第二处，文件末尾 `@media (max-width: 800px)` 里有一行 `.recent-moments { margin-top: 60px }`（第 709 行），在它下面加三行：

```css
    .memory-grid { grid-template-columns: 1fr }
    .memory-cover { flex-basis: 72px; width: 72px; height: 72px }
    .memory-body strong { font-size: 16px }
```

- [ ] **Step 4: 构建**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet build OurStory.sln
```

预期：生成成功，0 个警告，0 个错误。Razor 页面在构建时编译，`Index.cshtml` 写错了会在这里报 `RZ` 开头的错误。

- [ ] **Step 5: 起站点看一眼**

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

这是人工检查，按下面做：

1. 站点起来后打开 <http://localhost:5080>。第一次启动会在控制台打出 `boy` 账号的初始口令；数据库已经有的话用原来的口令。
2. 到 <http://localhost:5080/login> 登录，再打开 <http://localhost:5080/admin/moments/edit> 新建一条点点滴滴：标题随意，「状态」选 `Published`，「发生日期」填去年今天的任意时间，点「保存」。
3. 回到首页：「最近的点点滴滴」下面出现「那年今日」，卡片右侧是「yyyy.MM.dd」和「1 年前」，点进去是这条的详情页。没有封面的卡片左边是图片图标。
4. 再新建一条，「发生日期」相同，「访问密码」随便填一个，保存。首页（登录状态）两条都在；到后台 <http://localhost:5080/admin> 点「退出」（或直接打开 <http://localhost:5080/logout>）后刷新首页，只剩没加密码的那条。
5. 把浏览器窗口缩到 800px 以下：卡片变成一列，封面缩小。
6. 回到控制台按 Ctrl+C 停掉站点。

预期：首页不报错，区块按上面第 3 到 5 条表现。本机开不了站点的话，至少要保证 Step 4 的构建通过，并在交付时说明没有做人工检查。

- [ ] **Step 6: 跑全部测试**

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

预期：通过 465 个，失败 0 个。这一步没有新增测试，数字和 Task 3 相同。

- [ ] **Step 7: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/Pages/Index.cshtml
git add src/OurStory.Web/Pages/Index.cshtml.cs
git add src/OurStory.Web/wwwroot/assets/home.css
git commit -m "💄 首页新增那年今日区块"
git log --oneline -1
```

预期 `git log --oneline -1` 输出一行，以 `💄 首页新增那年今日区块` 结尾。

---

### Task 5: 收尾核对

**Files:**
- Create: `docs/superpowers/plans/2026-12-24-on-this-day.md`（本文件，入库）

这一步对照 CI（`.github/workflows/ci.yml`）跑一遍，不改产品代码。

- [ ] **Step 1: Release 构建**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet build OurStory.sln -c Release
```

预期：生成成功，0 个警告，0 个错误。

- [ ] **Step 2: 全部测试（Release）**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test OurStory.sln -c Release --no-build
```

预期：通过 465 个，失败 0 个。

- [ ] **Step 3: 确认没有待处理的模型更改**

本功能不改实体，不应该有迁移。

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet tool restore
dotnet dotnet-ef migrations has-pending-model-changes --project src/OurStory.Data/OurStory.Data.csproj
```

预期：输出 `No pending model changes have been detected.`（中文系统是「未检测到挂起的模型更改」一类），退出码 0。

- [ ] **Step 4: 核对提交内容**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git status --short
git log --oneline -4
```

预期：`git status --short` 里只有那三个依赖升级的文件是 ` M`，外加 `?? docs/`；四个提交依次是 `💄 首页新增那年今日区块`、`✅ 添加那年今日在 SQLite 上的测试`、`✨ 那年今日在平年按二月二十八日回看闰日记录`、`✨ 新增那年今日取数方法`。

- [ ] **Step 5: 计划文件入库**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add docs/superpowers/plans/2026-12-24-on-this-day.md
git commit -m "📝 添加那年今日实施计划"
git log --oneline -1
```

预期 `git log --oneline -1` 输出一行，以 `📝 添加那年今日实施计划` 结尾。

---

## 实际执行与验收补充（2026-12-24）

- 基本取数、闰日和 SQLite 三组测试均已通过；全量测试为 **511 个，失败 0 个**。
- 真实 SQLite 验收时修正了计划中一处时区断言：UTC 2025-12-24 08:00 在东八区应显示为 2025-12-24 16:00，原计划的 08:00 不正确。产品查询逻辑无需修改。
- 首页已通过真实表单创建公开与上锁两条去年今日记录验证：登录成员看到两条，匿名访客只看到公开的一条；截图确认区块、占位图标、日期和「1 年前」排版正常。验收记录随后删除，空数据时区块自动隐藏。
- `dotnet dotnet-ef migrations has-pending-model-changes` 输出 `No changes have been made to the model since the last migration.`，本功能不需要迁移。
- Release 构建仍被 ImageSharp 的 `No Six Labors license found` 挡住，与总方案 P0-3 相同，**不是本功能代码错误**；Debug 构建和全量测试通过。部署前仍须取得 Six Labors 许可密钥，才能执行计划中的 Release 验收。

---

## 和功能说明的对照

| 要求 | 落在哪里 |
| --- | --- |
| 1. 首页「那年今日」，已发布、站点时区同月同日、年份早于今年，没有匹配不显示 | `GetOnThisDayAsync`（Task 1）；`Index.cshtml` 的 `@if (Model.OnThisDay.Count > 0)`（Task 4）；用例 `往年同一天的记录会被列出`、`今年的记录不算` |
| 2. 平年 2 月 28 日匹配 2 月 29 日，写明规则并有用例 | 规则见「动工前先知道的事」第 1 节；`IsLeapDayMovedToToday`（Task 2）；用例 `平年的二月二十八日会匹配二月二十九日的记录`、`闰年的二月二十八日不匹配二月二十九日的记录`、`二月二十九日只匹配闰日的记录`、`二月二十九日而往年没有闰年时返回空列表` |
| 3. 可见性复用 `MomentViewer`，访客看不到上锁记录 | `!viewer.IsLockedFor(moment)`（Task 1）；用例 `访客看不到上锁的记录`、`登录成员和刚解锁过的访客能看到上锁的记录` |
| 4. 封面或缩略图、标题、日期、「N 年前」、详情页链接，最多 6 条，年份新的在前 | `OnThisDayCard`；`Index.cshtml` 用 `Media.Cover` 取图；用例 `往年同一天的记录会被列出`、`超过六条时只取年份最新的六条` |
| 5. 能翻译的下推数据库，同月同日放内存，只查需要的列、加 `AsNoTracking`，说明理由 | 理由见第 4 节；查询在 `GetOnThisDayAsync`；用例 `在SQLite上按同样的规则取数`、`查询不会把记录放进变更跟踪` |
| 6. 放进 `IMomentService` / `MomentService`，说明理由 | 理由见第 3 节 |
| 7. 页面模型加属性、`OnGetAsync` 填充、`Index.cshtml` 加区块、样式进 `home.css`、不需要 JS | Task 4 |
| 8. 测试覆盖：同月同日、今年不算、时区边界、闰日、上锁、草稿、超过 6 条；读 `TestDoubles.Clock()` 和 `SiteClock` 确定「今天」怎么固定 | 结论见第 2 节；14 个用例分在 Task 1、2、3，时区边界是 `按站点时区判断是不是同一天`，草稿是 `草稿不会出现` |
