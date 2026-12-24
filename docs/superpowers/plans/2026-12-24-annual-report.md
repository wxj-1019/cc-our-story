# 年度回顾 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 多一个前台页面 `/review`（默认看最近一年）和 `/review/{year}`（看指定的一年），把这一年两个人记录的点点滴滴、照片、字数、留言、心动、月份分布、心情和最常被翻开的一条数出来，用纯 CSS 的数字卡片和柱状图展示。

**Architecture:** 统计放在新目录 `src/OurStory.Services/Reviews/`：接口 `IAnnualReviewService`、实现 `AnnualReviewService`、结果模型 `AnnualReview`，外加两个不碰数据库的小文件（年份规矩 `ReviewYears`、正文计数 `ReviewHelper`），在 `AddOurStory` 里注册。页面是 `src/OurStory.Web/Pages/Review/Index.cshtml`，一个页面两个地址（`/review/{year:int?}`），样式是独立的 `assets/review.css`，不带脚本。可见性一律走 `MomentViewer`，年份边界一律走 `SiteClock`。详情页每被真正打开一次记一笔浏览，供「最常被翻开」使用。

**Tech Stack:** ASP.NET Core Razor Pages、EF Core 10 + SQLite（能在 SQL 里聚合的用 `CountAsync`，其余取回内存里分桶）、`System.Text.RegularExpressions` 的 `GeneratedRegex`（仓库已有用法）、xUnit。前端只有 HTML 和 CSS，不新增 NuGet 依赖，不改表结构，不加迁移。

---

## 动工前先知道的事

基线是正式版 v1.7.1（提交 `174c007`），全部测试 451 个通过。下面是读源码得出的结论，任务里的代码都建立在这些结论上。行号按这个提交的工作区，对不上时按前后文找。

### 1. 每项数字的口径

「这一年的记录」指记录日期（`Moment.MomentDate`）落在这一年的点点滴滴，年份边界见第 3 条。

| 页面上的数字 | 口径 |
| --- | --- |
| 点点滴滴 | 这一年记录的条数。登录成员含草稿；访客只算已发布；对当前访问者还锁着的不算 |
| 照片 | 这些记录的 `ContentHtml` 里 `<img` 出现的次数之和。正文之外单独设置的封面（`CoverUrl`）不算，同一张图贴两次算两张 |
| 正文字数 | 这些记录的 `ContentHtml` 去掉 HTML 标签、还原实体、去掉所有空白之后的字符数之和。汉字、字母、数字、标点各算 1 个字；图片地址跟着标签一起去掉，不计入 |
| 留言 | 挂在这些记录下面、`IsApproved` 为 true 的留言条数，回复也算。按留言所属记录的年份归属，不看留言自己的发表时间 |
| 心动 | `Heartbeat` 表里 `CreatedAt` 落在这一年的条数，男主、女主、访客一起算 |
| 在一起 | `LoveTimeline.DayNumber(当年 12 月 31 日, 站点设置里的在一起时间)`。在一起当天算第 1 天，和点点滴滴页的「相恋第 N 天」同一个算法；当年年底早于在一起的日子时是 0 |
| 月份分布 | 这些记录按 `MomentDate` 换到站点时区之后的月份分 12 个桶 |
| 心情 | 这些记录按 `Mood` 分组，没填（null 或全是空白）的算「日常」，和列表页显示的一致（`MomentService.cs:344` 的 `Fallback`）。按条数降序，条数相同按名称 `Ordinal` 升序，取前 3 种；不足 3 种就有几种列几种 |
| 最常被翻开 | 这些记录里 `ViewCount` 最高的一条。并列时取 `MomentDate` 最新的，再并列取 `Id` 最大的；全是 0 时这一项为空 |

`Heartbeat` 有日期字段，所以「心动」不用换指标：`Heartbeat.cs:39` 的 `CreatedAt`（UTC 时刻）和 `Heartbeat.cs:44` 的 `ClickDay`（写入时按站点时区算好的日期串）。这里用 `CreatedAt` 配 `SiteClock` 换算，和其他指标走同一套年份边界；`ClickDay` 是写入那一刻的时区算的，站点后来改过时区的话两边会对不上。

### 2. 没有现成的「取某条记录的图片」方法

三个候选都看过，都只干自己的活，所以照片数直接数 `ContentHtml` 里的 `<img`：

- `ArticleMedia`（`src/OurStory.Web/Infrastructure/ArticleMedia.cs:36`、`:85`）只在输出时把图片改写成缩略图和查看器，正则都是私有的，而且它在 Web 层，Services 不能引用它。
- `IMomentImageSource.CollectAsync`（`MomentImageSource.cs:33`）是给模型准备图片的：会把封面算进去、按 `max` 截断、读不出来的图直接丢掉，最后返回的是 base64 内容。
- `IMediaLibraryService`（`src/OurStory.Services/Storage/Interfaces/IMediaLibraryService.cs`）只做引用检查和删除。

### 3. 年份怎么定

- 边界：`clock.ToUtc(当年 1 月 1 日 00:00)` 到 `clock.ToUtc(下一年 1 月 1 日 00:00)`，左闭右开。`SiteClock.ToUtc` 按站点时区换算（`SiteClock.cs:59`），有夏令时的时区也由它处理。带值转换器的时间戳列和参数比较，仓库里已有先例：`LlmAtmosphereService.cs:99` 的 `moment.CreatedAt >= since`。
- `/review`：默认年份是有记录的年份里最新的一个，但不晚于今年；一条记录都没有就看今年。「今天」取 `clock.Today`，也就是站点时区。
- `/review/{year}`：四位数字（不小于 1000）而且不晚于今年才显示；否则 302 回 `/review`。不是数字的地址（`/review/abc`）被路由约束挡掉，落到现成的 404 页。指定了一个没有记录的年份时照常显示，数字是 0，并有一句提示。
- 页头下面列出有记录的年份（从新到旧）供切换，每个链到 `/review/{year}`。

### 4. 可见性怎么复用 `MomentViewer`

仓库里的用法是两段式的（`MomentService.cs:302` 的 `Visible` 和 `:82` 的 `IsLockedFor`）：SQL 里只按「登没登录」过滤草稿，上锁与否是对取回来的 `Moment` 对象调 `viewer.IsLockedFor(moment)` 判断的。本计划照搬：

- SQL：`viewer.IsOwner` 为 true 取全部，否则只取 `Status == Published`。
- 内存：`viewer.IsLockedFor(moment)` 为 true 的记录被筛掉，不进任何数字，包括留言数和「最常被翻开」。

`IsLockedFor` 是对实体对象的方法调用，EF 翻译不成 SQL，所以不能在查询里写；另写一套「没上锁」的表达式又违反「不要另写一套可见性判断」。代价是这一年的记录要整条取回来一次（见第 5 条）。

年份列表只做到第一段：访客的列表里可能出现一个只有上锁记录的年份，点进去是空的。这是有意的取舍，避免为一个年份列表把全部记录的密码字段读出来。

### 5. 哪些聚合留在 SQL，哪些放内存

留在 SQL 的：留言数（`CountAsync`，按这一年可见记录的 Id 列表筛）、心动数（`CountAsync`，按时间区间）、有记录的年份（`SELECT DISTINCT MomentDate`）。

必须放内存的，都和这一年的记录有关：

- 照片数、字数：数的是一段文字里 `<img` 出现的次数和去标签后的字符数，EF 在 SQLite 上没有对应的翻译。
- 月份分布：按站点时区分桶，`TimeZoneInfo` 的换算翻译不成 SQL。
- 心情：没填的要算「日常」，`string.IsNullOrWhiteSpace` 翻译不了。
- 最常被翻开：要先按 `IsLockedFor` 排除上锁记录。

所以这一年的记录取回一次，在上面一次算完。两个人的站点一年几百条是上限，整条实体取回可以接受。

### 6. `ViewCount` 从来没有被加过

`Moment.cs:83` 有 `ViewCount`，列在 `InitialCreate` 迁移里也有（`20260807004638_InitialCreate.cs:76`），但全站没有任何地方给它加一：`src` 和 `tests` 里搜 `ViewCount` 只有实体定义和迁移。不加浏览计数的话，「最常被翻开」永远是空的。

所以本计划在 Task 3 让详情页每被真正打开一次就加一（数据库里原地 `ViewCount + 1`），规则是：

- 上锁又没解开时访客只看到密码框，不算。
- 不去重、不排除登录成员自己和搜索引擎，每次打开都算。
- 历史记录的次数都是 0，上线后才开始累计；全是 0 时不列「最常被翻开」，页面显示一句「还没有被打开过」。

**如果不想让详情页每次多一次写库，删掉 Task 3 即可**，其余任务不受影响，只是「最常被翻开」会一直是空的。

### 7. 测试里怎么处理「今天」和时区

- `SiteClock` 不接 `TimeProvider`：`SiteClock.cs:43` 的 `LocalNow` 直接读 `DateTimeOffset.UtcNow`，`TestDoubles.Clock()` 和 `FakeTimeProvider` 都固定不了它。仓库自己的做法是测试里现读 `TestDoubles.Clock().Today` 再相对它造数据（`CycleInsightTests.cs:116`、`CycleNotificationTests.cs:46`），本计划照做。
- 服务本身不依赖「今天」：`GetAsync(year, viewer)` 只用 `clock.ToUtc` / `clock.ToLocal`，所以服务测试全部是确定的。「今年」只在页面模型里读一次，用来认地址里的年份和算默认年份；这两条规矩抽成纯函数 `ReviewYears.IsSupported` / `ReviewYears.Default`，用固定的「今年」单测（Task 1）。
- `TestDoubles.Clock()` 的注释说是 UTC（`TestDoubles.cs:34`），其实不然：它用 `new OurStoryConfiguration()`，而 `SiteOptions.TimeZone` 的默认值是 `"Asia/Shanghai"`（`SiteOptions.cs:28`），解析不出来才退回 UTC。所以涉及「站点时间和 UTC 不是同一天」的四个测试自己建时钟，把时区写死（`Clock("Asia/Shanghai")`）；其余测试的造数据和断言都走同一个时钟换算，时区是什么都不影响结果。
- 造数据一律写「站点时间的某个时刻」，再用 `clock.ToUtc` 存进去；断言也按站点时间写。这样测试不依赖运行机器的时区。

### 8. 分支和工作区

- 每个功能一个分支，本计划用 `local/annual-review`。
- 工作区里有依赖升级留下的未提交改动（`Directory.Build.props`、`src/OurStory.Services/OurStory.Services.csproj`），属于另一项工作，编译要靠它们，不要还原；每个提交只 `git add` 本计划列出的文件。
- 新建的 `.cs` 文件和仓库其它文件一样：UTF-8、LF、文件头三行照抄。
- 跑测试时如果提示生成产物被占用，等一会儿再跑，不要去结束别的进程。
- 本计划不改表结构，不加迁移。
- 提交信息用仓库的 gitmoji 加中文说明（README 的「git commit emoji」一节）。表情在 Windows PowerShell 5.1 里可能被转成乱码，提交命令请在 Git Bash 或 PowerShell 7 以上执行。

### 9. 测试数量

新增四个测试类：`ReviewRulesTests` 8 个（Task 1），`AnnualReviewServiceTests` 19 个（Task 2），`MomentDetailPageTests` 2 个（Task 3），`AnnualReviewPageTests` 7 个（Task 5）。合计 36 个，全部做完后是 487 个。

---

### Task 1: 年份规矩和正文计数

两个不碰数据库的小文件：`ReviewYears` 管「地址里的年份认不认」和「不带年份看哪一年」，`ReviewHelper` 管照片数和字数。先做它们，后面的服务和页面都靠这两样。

**Files:**
- Create: `src/OurStory.Services/Reviews/Models/ReviewYears.cs`
- Create: `src/OurStory.Services/Reviews/Helpers/ReviewHelper.cs`
- Test: `tests/OurStory.Tests/ReviewRulesTests.cs`

- [ ] **Step 1: 写失败的测试**

新建 `tests/OurStory.Tests/ReviewRulesTests.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Reviews;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 年度回顾里不碰数据库的两样东西：年份的规矩和正文的计数
/// </summary>
public class ReviewRulesTests {
    /// <summary>没带年份时看最新的那一年，哪怕中间隔了几年。</summary>
    [Fact]
    public void 默认年份取有记录的最近一年() {
        Assert.Equal(2026, ReviewYears.Default([2026, 2024], 2026));
        Assert.Equal(2025, ReviewYears.Default([2025, 2023], 2026));
    }

    [Fact]
    public void 没有记录时默认看今年() {
        Assert.Equal(2026, ReviewYears.Default([], 2026));
    }

    /// <summary>日期填到未来的记录不算，默认年份不会跑到明年去。</summary>
    [Fact]
    public void 还没到来的年份不当默认年份() {
        Assert.Equal(2026, ReviewYears.Default([2030, 2026], 2026));
        Assert.Equal(2026, ReviewYears.Default([2030], 2026));
    }

    [Fact]
    public void 四位数字且已到来的年份可以直接看() {
        Assert.True(ReviewYears.IsSupported(1000, 2026));
        Assert.True(ReviewYears.IsSupported(2026, 2026));
    }

    [Fact]
    public void 不是四位数字或还没到来的年份不接受() {
        Assert.False(ReviewYears.IsSupported(999, 2026));
        Assert.False(ReviewYears.IsSupported(2027, 2026));
    }

    /// <summary>数的是正文里嵌入的 img，大小写都算。</summary>
    [Fact]
    public void 照片数按正文里嵌入的图片算() {
        const string html = """<p>a</p><img src="/uploads/a.png" alt="海"><p><IMG src="/uploads/b.png"></p>""";

        Assert.Equal(2, ReviewHelper.CountImages(html));
        Assert.Equal(0, ReviewHelper.CountImages("<p>只有文字</p>"));
        Assert.Equal(0, ReviewHelper.CountImages(null));
    }

    /// <summary>标签、图片、空白都不算字，一个字符算一个。</summary>
    [Fact]
    public void 字数去掉标签和图片后按字符数算() {
        const string html = "<p>今天 去看海</p><img src=\"/uploads/sea.png\" alt=\"海\"><p>Hello world</p>";

        Assert.Equal(5 + 10, ReviewHelper.CountWords(html));
    }

    /// <summary>实体要还原后再数：&amp; 是一个字符；还原出来的不间断空格算空白。</summary>
    [Fact]
    public void 字数会还原实体并且不算空白() {
        Assert.Equal(4, ReviewHelper.CountWords("<p>你&amp;我&nbsp;呀</p>"));
        Assert.Equal(0, ReviewHelper.CountWords("<p> </p><img src=\"/uploads/a.png\">"));
    }
}
```

`ReviewHelper` 是 internal 类型，测试工程能访问是因为 `src/OurStory.Services/AssemblyInfo.cs` 里有 `InternalsVisibleTo("OurStory.Tests")`。

- [ ] **Step 2: 运行，确认失败**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~ReviewRulesTests"
```

预期：`dotnet test` 先编译，编译就过不了，输出里有 `error CS0246`，提示找不到 `ReviewYears` 和 `ReviewHelper`（英文系统是 `The type or namespace name 'ReviewYears' could not be found`），随后是生成失败。没有任何测试运行。

- [ ] **Step 3: 新建 `ReviewYears`**

新建 `src/OurStory.Services/Reviews/Models/ReviewYears.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Reviews;

/// <summary>
/// 年度回顾里和「年份」有关的几条规矩，页面地址和默认年份都按它来
/// </summary>
public static class ReviewYears {
    /// <summary>
    /// 地址里能接受的最早年份，再早的就不是四位数字了
    /// </summary>
    public const int Minimum = 1000;

    /// <summary>
    /// 判断地址里的年份能不能直接看：是四位数字，而且已经到来
    /// </summary>
    /// <param name="year">地址里的年份</param>
    /// <param name="thisYear">站点时区下的今年</param>
    /// <returns>可以直接看返回 true</returns>
    public static bool IsSupported(int year, int thisYear) =>
        year >= Minimum && year <= thisYear;

    /// <summary>
    /// 地址里没带年份时看哪一年：有记录的年份里最新的一个，一个都没有就看今年
    /// </summary>
    /// <param name="recordedYears">有记录的年份，顺序不限</param>
    /// <param name="thisYear">站点时区下的今年</param>
    /// <returns>默认要显示的年份</returns>
    public static int Default(IEnumerable<int> recordedYears, int thisYear) =>
        recordedYears.Where(year => year <= thisYear).DefaultIfEmpty(thisYear).Max();
}
```

- [ ] **Step 4: 新建 `ReviewHelper`**

新建 `src/OurStory.Services/Reviews/Helpers/ReviewHelper.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Net;
using System.Text.RegularExpressions;

namespace OurStory.Services.Reviews;

/// <summary>
/// 从渲染好的正文 HTML 里数图片和字数
///
/// 这两样 SQL 里聚合不了（数的是一段文字里某个片段出现的次数、去掉标签后的字符数），
/// 所以写成纯函数，拿到内存里的记录上逐条算
/// </summary>
internal static partial class ReviewHelper {
    /// <summary>
    /// 正文里嵌了几张图：数 <c>&lt;img</c> 出现的次数，封面不算
    /// </summary>
    /// <param name="html">渲染好的正文</param>
    /// <returns>图片张数</returns>
    public static int CountImages(string? html) =>
        string.IsNullOrEmpty(html) ? 0 : ImageTag().Matches(html).Count;

    /// <summary>
    /// 正文字数：去掉标签、还原 HTML 实体之后，不算空白，一个字符算一个字
    /// </summary>
    /// <remarks>
    /// 汉字、字母、数字、标点都各算一个字；图片地址跟着标签一起被去掉了，不计入
    /// </remarks>
    /// <param name="html">渲染好的正文</param>
    /// <returns>字数</returns>
    public static int CountWords(string? html) {
        if (string.IsNullOrWhiteSpace(html)) {
            return 0;
        }

        var text = WebUtility.HtmlDecode(Tags().Replace(html, string.Empty));
        var count = 0;
        foreach (var character in text) {
            if (!char.IsWhiteSpace(character)) {
                count++;
            }
        }

        return count;
    }

    [GeneratedRegex("""<img\b""", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex ImageTag();

    [GeneratedRegex("""<[^>]+>""")]
    private static partial Regex Tags();
}
```

两个正则的写法和 `src/OurStory.Core/Text/HtmlText.cs:61`、`:67` 一致。`<img\b` 里的 `\b` 是词边界，`<imgx` 这种不会被算进去。

- [ ] **Step 5: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~ReviewRulesTests"
```

预期：通过 8 个，失败 0 个。

- [ ] **Step 6: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git switch -c local/annual-review
git add src/OurStory.Services/Reviews/Models/ReviewYears.cs src/OurStory.Services/Reviews/Helpers/ReviewHelper.cs tests/OurStory.Tests/ReviewRulesTests.cs
git commit -m "✨ 新增年度回顾的年份规矩和正文计数助手"
```

预期：提交成功。`git status --short` 里还剩三样，都不是这次要提交的：`M Directory.Build.props`、`M src/OurStory.Services/OurStory.Services.csproj`（依赖升级留下的）和 `?? docs/`（计划文件）。分支已经存在时把 `git switch -c` 那一行换成 `git switch local/annual-review`。

---

### Task 2: 年度回顾服务

结果模型、接口、实现，以及在 `AddOurStory` 里注册。测试覆盖每一项数字、跨年和时区、闰年、访客排除上锁记录、没有记录的年份。

**Files:**
- Create: `src/OurStory.Services/Reviews/Models/AnnualReview.cs`
- Create: `src/OurStory.Services/Reviews/Interfaces/IAnnualReviewService.cs`
- Create: `src/OurStory.Services/Reviews/Services/AnnualReviewService.cs`
- Modify: `src/OurStory.Services/ServiceCollectionExtensions.cs:22`（using）、`:92`（注册）
- Test: `tests/OurStory.Tests/AnnualReviewServiceTests.cs`

- [ ] **Step 1: 写失败的测试**

新建 `tests/OurStory.Tests/AnnualReviewServiceTests.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Services.Settings;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 年度回顾每一项数字的口径
/// </summary>
public class AnnualReviewServiceTests {
    private static readonly MomentViewer Visitor = MomentViewer.Anonymous;
    private static readonly MomentViewer Owner = new(true, new HashSet<int>());

    /// <summary>访客只算已发布的，登录成员连草稿一起算。</summary>
    [Fact]
    public async Task 点点滴滴数量只算这一年当前访问者能看到的记录() {
        await using var db = TestDoubles.Database(nameof(点点滴滴数量只算这一年当前访问者能看到的记录));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 3, 1));
        Add(db, clock, new DateTime(2026, 11, 20));
        Add(db, clock, new DateTime(2025, 12, 31));
        Add(db, clock, new DateTime(2026, 6, 1), status: MomentStatus.Draft);
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        var visitorView = await service.GetAsync(2026, Visitor);
        var ownerView = await service.GetAsync(2026, Owner);

        Assert.Equal(2026, visitorView.Year);
        Assert.Equal(2, visitorView.MomentCount);
        Assert.Equal(3, ownerView.MomentCount);
    }

    /// <summary>照片数的是正文里嵌入的 img，别的年份的不算。</summary>
    [Fact]
    public async Task 照片数量按这一年记录的正文里嵌入的图片算() {
        await using var db = TestDoubles.Database(nameof(照片数量按这一年记录的正文里嵌入的图片算));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 5, 1, 8, 0, 0), html: """<p>海边</p><img src="/uploads/a.png" alt="海"><p><img src="/uploads/b.png" alt="沙滩"></p>""");
        Add(db, clock, new DateTime(2026, 5, 2, 8, 0, 0), html: "<p>没有图</p>");
        Add(db, clock, new DateTime(2025, 5, 1, 8, 0, 0), html: """<p><img src="/uploads/old.png" alt="去年"></p>""");
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(2, review.ImageCount);
    }

    /// <summary>字数是去掉标签和图片之后的字符数，这一年所有记录加起来。</summary>
    [Fact]
    public async Task 正文字数把这一年记录去掉标签后的字符加起来() {
        await using var db = TestDoubles.Database(nameof(正文字数把这一年记录去掉标签后的字符加起来));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 5, 1), html: "<p>今天 去看海</p>");
        Add(db, clock, new DateTime(2026, 5, 2), html: """<p>Hello world</p><img src="/uploads/a.png" alt="海">""");
        Add(db, clock, new DateTime(2025, 5, 1), html: "<p>去年的字不算</p>");
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(5 + 10, review.WordCount);
    }

    /// <summary>留言跟着所属记录走：只数这一年可见记录下面、通过了审核的那几条。</summary>
    [Fact]
    public async Task 留言数只算这一年可见记录下面已通过审核的留言() {
        await using var db = TestDoubles.Database(nameof(留言数只算这一年可见记录下面已通过审核的留言));
        var clock = TestDoubles.Clock();
        var opened = Add(db, clock, new DateTime(2026, 5, 1));
        var locked = Add(db, clock, new DateTime(2026, 5, 2), password: "1234");
        var lastYear = Add(db, clock, new DateTime(2025, 5, 1));
        _ = await db.SaveChangesAsync();

        // 先存记录拿到 Id，再挂留言
        db.Comments.AddRange(
            Message(opened.Id),
            Message(opened.Id),
            Message(opened.Id, approved: false),
            Message(locked.Id),
            Message(lastYear.Id));
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        Assert.Equal(2, (await service.GetAsync(2026, Visitor)).CommentCount);
        Assert.Equal(3, (await service.GetAsync(2026, Owner)).CommentCount);
    }

    /// <summary>心动按点击时间落在站点时区的哪一年来算。</summary>
    [Fact]
    public async Task 心动次数按站点时区的年份区间算() {
        await using var db = TestDoubles.Database(nameof(心动次数按站点时区的年份区间算));
        var clock = Clock("Asia/Shanghai");
        // 站点时间 2026-01-01 00:30，换成 UTC 还是 2025 年的下午；按站点时间算属于 2026
        db.Heartbeats.AddRange(
            Beat(clock, new DateTime(2026, 1, 1, 0, 30, 0)),
            Beat(clock, new DateTime(2025, 12, 31, 23, 30, 0)),
            Beat(clock, new DateTime(2026, 12, 31, 23, 30, 0)));
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        Assert.Equal(2, (await service.GetAsync(2026, Visitor)).HeartbeatCount);
        Assert.Equal(1, (await service.GetAsync(2025, Visitor)).HeartbeatCount);
    }

    /// <summary>在一起当天算第 1 天，所以 2024-05-20 到 2024-12-31 是 226 天。</summary>
    [Fact]
    public async Task 在一起的天数算到当年十二月三十一日() {
        await using var db = TestDoubles.Database(nameof(在一起的天数算到当年十二月三十一日));
        var service = Service(db, TestDoubles.Clock(), new SettingsStub(new SiteSettings {
            LoveStartedAt = new DateTime(2024, 5, 20, 20, 0, 0)
        }));

        Assert.Equal(226, (await service.GetAsync(2024, Visitor)).LoveDays);
        Assert.Equal(591, (await service.GetAsync(2025, Visitor)).LoveDays);
        Assert.Equal(0, (await service.GetAsync(2023, Visitor)).LoveDays);
    }

    /// <summary>月份按站点时间归：站点时间 3 月 1 日 00:30 在 UTC 还是 2 月 28 日下午。</summary>
    [Fact]
    public async Task 十二个月的分布按站点时区归到各自的月份() {
        await using var db = TestDoubles.Database(nameof(十二个月的分布按站点时区归到各自的月份));
        var clock = Clock("Asia/Shanghai");
        Add(db, clock, new DateTime(2026, 3, 1, 0, 30, 0));
        Add(db, clock, new DateTime(2026, 7, 15, 12, 0, 0));
        Add(db, clock, new DateTime(2026, 7, 20, 12, 0, 0));
        Add(db, clock, new DateTime(2025, 12, 31, 23, 30, 0));
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(12, review.Months.Count);
        Assert.Equal(Enumerable.Range(1, 12), review.Months.Select(item => item.Month));
        Assert.Equal(1, review.Months[2].Count);
        Assert.Equal(2, review.Months[6].Count);
        Assert.Equal(0, review.Months[1].Count);
    }

    /// <summary>心情按条数排，没填的和列表页一样算「日常」。</summary>
    [Fact]
    public async Task 出现最多的三种心情按次数排序没填的算日常() {
        await using var db = TestDoubles.Database(nameof(出现最多的三种心情按次数排序没填的算日常));
        var clock = TestDoubles.Clock();
        foreach (var mood in new[] { "开心", "开心", "开心", "开心", "想念", "想念", "想念", null, null, "平静" }) {
            Add(db, clock, new DateTime(2026, 5, 1), mood: mood);
        }

        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(
            new[] { new MoodCount("开心", 4), new MoodCount("想念", 3), new MoodCount("日常", 2) },
            review.TopMoods);
    }

    [Fact]
    public async Task 心情不足三种时有几种列几种() {
        await using var db = TestDoubles.Database(nameof(心情不足三种时有几种列几种));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 5, 1), mood: "开心");
        Add(db, clock, new DateTime(2026, 5, 2), mood: "开心");
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2026, Visitor);

        Assert.Equal(new[] { new MoodCount("开心", 2) }, review.TopMoods);
    }

    /// <summary>最常被看的一条取浏览次数最高的。</summary>
    [Fact]
    public async Task 最常被看的一条取浏览次数最高的() {
        await using var db = TestDoubles.Database(nameof(最常被看的一条取浏览次数最高的));
        var clock = TestDoubles.Clock();
        _ = Add(db, clock, new DateTime(2026, 5, 1), viewCount: 5);
        var popular = Add(db, clock, new DateTime(2026, 2, 1), viewCount: 9);
        _ = Add(db, clock, new DateTime(2026, 8, 1));
        _ = await db.SaveChangesAsync();

        var most = (await Service(db, clock).GetAsync(2026, Visitor)).MostViewed;

        Assert.NotNull(most);
        Assert.Equal(popular.Title, most.Title);
        Assert.Equal(9, most.ViewCount);
        Assert.Equal("/moments/" + popular.Slug, most.Url);
    }

    /// <summary>浏览次数一样多时，取记录日期更新的那条。</summary>
    [Fact]
    public async Task 浏览次数并列时取日期最新的那条() {
        await using var db = TestDoubles.Database(nameof(浏览次数并列时取日期最新的那条));
        var clock = TestDoubles.Clock();
        _ = Add(db, clock, new DateTime(2026, 2, 1), viewCount: 7);
        var newer = Add(db, clock, new DateTime(2026, 9, 1), viewCount: 7);
        _ = await db.SaveChangesAsync();

        var most = (await Service(db, clock).GetAsync(2026, Visitor)).MostViewed;

        Assert.NotNull(most);
        Assert.Equal(newer.Title, most.Title);
    }

    /// <summary>历史记录的浏览次数都是 0，这时不列任何一条。</summary>
    [Fact]
    public async Task 还没有记录被打开过时不列最常被看的一条() {
        await using var db = TestDoubles.Database(nameof(还没有记录被打开过时不列最常被看的一条));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 2, 1));
        _ = await db.SaveChangesAsync();

        Assert.Null((await Service(db, clock).GetAsync(2026, Visitor)).MostViewed);
    }

    /// <summary>站点时间 2026-01-01 00:30 属于 2026，前一天 23:30 属于 2025。</summary>
    [Fact]
    public async Task 跨年的记录按站点时区归到各自的年份() {
        await using var db = TestDoubles.Database(nameof(跨年的记录按站点时区归到各自的年份));
        var clock = Clock("Asia/Shanghai");
        // 换成 UTC 是 2025-12-31 16:30
        Add(db, clock, new DateTime(2026, 1, 1, 0, 30, 0), html: "<p>新年快乐</p>");
        // 换成 UTC 是 2025-12-31 15:30
        Add(db, clock, new DateTime(2025, 12, 31, 23, 30, 0), html: "<p>岁末</p>");
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        var review2026 = await service.GetAsync(2026, Visitor);
        var review2025 = await service.GetAsync(2025, Visitor);

        Assert.Equal(1, review2026.MomentCount);
        Assert.Equal(4, review2026.WordCount);
        Assert.Equal(1, review2025.MomentCount);
        Assert.Equal(2, review2025.WordCount);
    }

    /// <summary>闰年的 2 月 29 日归在 2 月；站点时间 3 月 1 日 00:30 在 UTC 还是 2 月 29 日，按站点时间算归 3 月。</summary>
    [Fact]
    public async Task 闰年二月二十九日的记录归在二月() {
        await using var db = TestDoubles.Database(nameof(闰年二月二十九日的记录归在二月));
        var clock = Clock("Asia/Shanghai");
        Add(db, clock, new DateTime(2024, 2, 29, 12, 0, 0));
        Add(db, clock, new DateTime(2024, 3, 1, 0, 30, 0));
        Add(db, clock, new DateTime(2025, 1, 1, 0, 30, 0));
        _ = await db.SaveChangesAsync();

        var review = await Service(db, clock).GetAsync(2024, Visitor);

        Assert.Equal(2, review.MomentCount);
        Assert.Equal(1, review.Months[1].Count);
        Assert.Equal(1, review.Months[2].Count);
    }

    /// <summary>访客的每一项数字都不含上锁的记录；输过密码的会话和登录成员照常算进去。</summary>
    [Fact]
    public async Task 访客的年度回顾不计上锁的记录() {
        await using var db = TestDoubles.Database(nameof(访客的年度回顾不计上锁的记录));
        var clock = TestDoubles.Clock();
        var opened = Add(db, clock, new DateTime(2026, 4, 1), html: "<p>出门</p>", mood: "开心", viewCount: 3);
        var locked = Add(db, clock, new DateTime(2026, 4, 2),
            html: """<p>悄悄话</p><img src="/uploads/secret.png" alt="悄悄话">""",
            mood: "想念",
            password: "1234",
            viewCount: 99);
        _ = await db.SaveChangesAsync();

        db.Comments.AddRange(Message(opened.Id), Message(locked.Id));
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        var visitorView = await service.GetAsync(2026, Visitor);
        var unlockedView = await service.GetAsync(2026, new MomentViewer(false, new HashSet<int> { locked.Id }));
        var ownerView = await service.GetAsync(2026, Owner);

        Assert.Equal(1, visitorView.MomentCount);
        Assert.Equal(0, visitorView.ImageCount);
        Assert.Equal(2, visitorView.WordCount);
        Assert.Equal(1, visitorView.CommentCount);
        Assert.Equal(new[] { new MoodCount("开心", 1) }, visitorView.TopMoods);
        var most = visitorView.MostViewed;
        Assert.NotNull(most);
        Assert.Equal(opened.Title, most.Title);
        Assert.Equal(3, most.ViewCount);

        Assert.Equal(2, unlockedView.MomentCount);
        Assert.Equal(1, unlockedView.ImageCount);
        Assert.Equal(2, ownerView.MomentCount);
    }

    /// <summary>查一个什么都没有的年份，各项是 0，不抛异常。</summary>
    [Fact]
    public async Task 没有记录的年份各项都是零且不报错() {
        await using var db = TestDoubles.Database(nameof(没有记录的年份各项都是零且不报错));

        var review = await Service(db, TestDoubles.Clock()).GetAsync(1999, Visitor);

        Assert.Equal(1999, review.Year);
        Assert.Equal(0, review.MomentCount);
        Assert.Equal(0, review.ImageCount);
        Assert.Equal(0, review.WordCount);
        Assert.Equal(0, review.CommentCount);
        Assert.Equal(0, review.HeartbeatCount);
        Assert.All(review.Months, item => Assert.Equal(0, item.Count));
        Assert.Empty(review.TopMoods);
        Assert.Null(review.MostViewed);
    }

    /// <summary>年份列表给页面切换用，从新到旧；访客看不到只有草稿的年份。</summary>
    [Fact]
    public async Task 有记录的年份从新到旧排列() {
        await using var db = TestDoubles.Database(nameof(有记录的年份从新到旧排列));
        var clock = TestDoubles.Clock();
        Add(db, clock, new DateTime(2026, 3, 1));
        Add(db, clock, new DateTime(2026, 7, 1));
        Add(db, clock, new DateTime(2024, 1, 1));
        Add(db, clock, new DateTime(2023, 1, 1), status: MomentStatus.Draft);
        _ = await db.SaveChangesAsync();
        var service = Service(db, clock);

        Assert.Equal(new[] { 2026, 2024 }, await service.GetYearsAsync(Visitor));
        Assert.Equal(new[] { 2026, 2024, 2023 }, await service.GetYearsAsync(Owner));
    }

    [Fact]
    public async Task 一条记录都没有时没有年份() {
        await using var db = TestDoubles.Database(nameof(一条记录都没有时没有年份));

        Assert.Empty(await Service(db, TestDoubles.Clock()).GetYearsAsync(Visitor));
    }

    /// <summary>浏览次数在数据库里原地加一。ExecuteUpdate 内存库跑不了，所以用 SQLite。</summary>
    [Fact]
    public async Task 记一次浏览后浏览次数加一() {
        await using var harness = SqliteHarness.Create();
        var (boyId, _) = await harness.SeedCoupleAsync();
        var moment = new Moment { Title = "被翻开", Slug = "opened", AuthorId = boyId, ViewCount = 3 };
        _ = harness.Db.Moments.Add(moment);
        _ = await harness.Db.SaveChangesAsync();
        var service = Service(harness.Db, TestDoubles.Clock());

        await service.RecordViewAsync(moment.Id);
        await service.RecordViewAsync(moment.Id);

        var stored = await harness.Db.Moments.AsNoTracking().SingleAsync(item => item.Id == moment.Id);
        Assert.Equal(5, stored.ViewCount);
    }

    #region 造数据

    private static Moment Add(
        OurStoryDbContext db,
        SiteClock clock,
        DateTime localDate,
        string html = "<p>正文</p>",
        string? mood = null,
        string? password = null,
        int viewCount = 0,
        MomentStatus status = MomentStatus.Published) {
        var moment = new Moment {
            Title = "记录 " + localDate.ToString("yyyy-MM-dd HH:mm"),
            Slug = Guid.NewGuid().ToString("N"),
            ContentHtml = html,
            Mood = mood,
            Password = password,
            ViewCount = viewCount,
            Status = status,
            MomentDate = clock.ToUtc(localDate)
        };

        _ = db.Moments.Add(moment);
        return moment;
    }

    private static Comment Message(int momentId, bool approved = true) => new() {
        MomentId = momentId,
        AuthorName = "路人",
        Content = "写得真好",
        IsApproved = approved
    };

    private static Heartbeat Beat(SiteClock clock, DateTime localTime) {
        var instant = clock.ToUtc(localTime);
        return new Heartbeat {
            CreatedAt = instant,
            ClickDay = clock.DayKey(instant),
            VisitorHash = "test"
        };
    }

    /// <summary>把站点时区写死，断言不受运行机器影响。写法同 TestDoubles.Configuration。</summary>
    private static SiteClock Clock(string timeZone) =>
        new(new ActiveConfiguration(new ConfigurationStore("."), new OurStoryConfiguration {
            Site = new SiteOptions { TimeZone = timeZone }
        }));

    private static AnnualReviewService Service(OurStoryDbContext db, SiteClock clock, ISettingsService? settings = null) =>
        new(db, settings ?? new SettingsStub(), clock);

    #endregion
}
```

几处写法的理由：

- `Clock("Asia/Shanghai")`：`SiteClock.Resolve` 在 Windows 和 Linux 上都能认这个 IANA 名（`SiteClock.cs:79`），全年固定 +8、没有夏令时。站点时间 `2026-01-01 00:30` 换成 UTC 是 `2025-12-31 16:30`，用 UTC 的年份边界会归到 2025，用站点时间才是 2026，这正是「跨年 + 时区换算」要守的那条线。
- 留言和上锁那两个测试要先 `SaveChangesAsync` 一次：`Add` 返回的 `Moment` 存进去之后才有 `Id`。
- `SqliteHarness` 和 `SeedCoupleAsync` 是 `TestDoubles.cs:67`、`:110` 现成的；SQLite 会校验外键，所以记录要挂在一个真实存在的用户下面。

- [ ] **Step 2: 运行，确认失败**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~AnnualReviewServiceTests"
```

预期：编译就过不了，输出里有 `error CS0246`，提示找不到 `AnnualReviewService`，随后是生成失败。没有任何测试运行。

- [ ] **Step 3: 新建结果模型**

新建 `src/OurStory.Services/Reviews/Models/AnnualReview.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Reviews;

/// <summary>
/// 某个月记了几条点点滴滴
/// </summary>
/// <param name="Month">月份，1 到 12</param>
/// <param name="Count">这个月的记录条数</param>
public readonly record struct MonthCount(int Month, int Count);

/// <summary>
/// 某种心情在这一年出现了几次
/// </summary>
/// <param name="Mood">心情，没填心情的记录算「日常」</param>
/// <param name="Count">出现的次数</param>
public readonly record struct MoodCount(string Mood, int Count);

/// <summary>
/// 年度回顾里露脸的一条记录
/// </summary>
public class ReviewMoment {
    /// <summary>
    /// 获取或设置记录的标题
    /// </summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>
    /// 获取或设置记录的短名，拼详情页地址用
    /// </summary>
    public string Slug { get; init; } = string.Empty;

    /// <summary>
    /// 获取或设置记录发生的日期，已经换成站点时区
    /// </summary>
    public DateTime MomentDate { get; init; }

    /// <summary>
    /// 获取或设置累计被打开的次数。是这条记录建站以来的总数，不是只算这一年
    /// </summary>
    public int ViewCount { get; init; }

    /// <summary>
    /// 获取详情页地址
    /// </summary>
    public string Url => "/moments/" + Slug;
}

/// <summary>
/// 某一年的年度回顾
/// </summary>
public class AnnualReview {
    /// <summary>
    /// 获取或设置这一年的年份
    /// </summary>
    public int Year { get; init; }

    /// <summary>
    /// 获取或设置这一年的点点滴滴条数
    /// </summary>
    public int MomentCount { get; init; }

    /// <summary>
    /// 获取或设置这一年记录的正文里嵌入的照片张数
    /// </summary>
    public int ImageCount { get; init; }

    /// <summary>
    /// 获取或设置这一年记录的正文字数，去掉标签和空白后的字符数
    /// </summary>
    public int WordCount { get; init; }

    /// <summary>
    /// 获取或设置挂在这一年记录下面的留言条数
    /// </summary>
    public int CommentCount { get; init; }

    /// <summary>
    /// 获取或设置这一年点了几次心动
    /// </summary>
    public int HeartbeatCount { get; init; }

    /// <summary>
    /// 获取或设置到当年 12 月 31 日为止相恋第几天；当年年底早于在一起的日子时为 0
    /// </summary>
    public int LoveDays { get; init; }

    /// <summary>
    /// 获取或设置十二个月的记录分布，下标 0 是 1 月
    /// </summary>
    public IReadOnlyList<MonthCount> Months { get; init; } = [];

    /// <summary>
    /// 获取或设置出现最多的三种心情，按条数从多到少
    /// </summary>
    public IReadOnlyList<MoodCount> TopMoods { get; init; } = [];

    /// <summary>
    /// 获取或设置这一年最常被翻开的一条记录；还没有记录被打开过时为 null
    /// </summary>
    public ReviewMoment? MostViewed { get; init; }
}
```

- [ ] **Step 4: 新建接口**

新建 `src/OurStory.Services/Reviews/Interfaces/IAnnualReviewService.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Moments;

namespace OurStory.Services.Reviews;

/// <summary>
/// 提供年度回顾要用的统计
/// </summary>
public interface IAnnualReviewService {
    /// <summary>
    /// 异步获取有记录的年份，从新到旧
    /// </summary>
    /// <remarks>
    /// 这里只按「已发布」过滤，登录成员连草稿一起算，和点点滴滴列表一个口径；
    /// 上锁的记录也算「有记录」，访客点进去看到的是空的
    /// </remarks>
    /// <param name="viewer">当前访问者</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>年份列表；一条记录都没有时为空</returns>
    Task<IReadOnlyList<int>> GetYearsAsync(MomentViewer viewer, CancellationToken cancellationToken = default);

    /// <summary>
    /// 异步统计某一年的点点滴滴、照片、字数、留言、心动、月份分布、心情和最常被翻开的一条
    /// </summary>
    /// <remarks>上锁的记录不计入任何数字，登录成员看到全部。</remarks>
    /// <param name="year">四位数字的年份</param>
    /// <param name="viewer">当前访问者</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>这一年的年度回顾</returns>
    Task<AnnualReview> GetAsync(int year, MomentViewer viewer, CancellationToken cancellationToken = default);

    /// <summary>
    /// 记一次浏览：某条记录的详情页被真正打开了一次，浏览次数加一
    /// </summary>
    /// <param name="momentId">记录编号</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>表示更新完成的异步任务</returns>
    Task RecordViewAsync(int momentId, CancellationToken cancellationToken = default);
}
```

- [ ] **Step 5: 新建实现**

新建 `src/OurStory.Services/Reviews/Services/AnnualReviewService.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Moments;
using OurStory.Services.Settings;

namespace OurStory.Services.Reviews;

/// <summary>
/// 年度回顾的统计
///
/// 年份边界按站点时区算。能下推到 SQL 的（留言数、心动数、有记录的年份）就在 SQL 里聚合；
/// 照片数、字数、月份、心情、最常被翻开的那条要读正文，或者要按站点时区分桶，
/// EF 在 SQLite 上翻译不了，就把这一年的记录取回内存里算。
/// 上锁的判断沿用 <see cref="MomentViewer.IsLockedFor(Moment)"/>，上锁的记录不计入任何数字。
/// </summary>
internal class AnnualReviewService(
    OurStoryDbContext db,
    ISettingsService settings,
    SiteClock clock) : IAnnualReviewService {
    private const string DefaultMood = "日常";
    private const int MoodLimit = 3;

    public async Task<IReadOnlyList<int>> GetYearsAsync(MomentViewer viewer, CancellationToken cancellationToken = default) {
        var dates = await Visible(viewer)
            .Select(moment => moment.MomentDate)
            .Distinct()
            .ToListAsync(cancellationToken);

        return [.. dates.Select(clock.ToLocal).Select(local => local.Year).Distinct().OrderDescending()];
    }

    public async Task<AnnualReview> GetAsync(int year, MomentViewer viewer, CancellationToken cancellationToken = default) {
        // 站点时间的 1 月 1 日零点到下一年 1 月 1 日零点，左闭右开
        var start = clock.ToUtc(new DateTime(year, 1, 1));
        var end = clock.ToUtc(new DateTime(year + 1, 1, 1));

        var moments = await Visible(viewer)
            .Where(moment => moment.MomentDate >= start && moment.MomentDate < end)
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var visible = moments.Where(moment => !viewer.IsLockedFor(moment)).ToList();

        var ids = visible.Select(moment => moment.Id).ToList();
        var commentCount = ids.Count == 0
            ? 0
            : await db.Comments.CountAsync(
                comment => ids.Contains(comment.MomentId) && comment.IsApproved,
                cancellationToken);
        var heartbeatCount = await db.Heartbeats
            .CountAsync(beat => beat.CreatedAt >= start && beat.CreatedAt < end, cancellationToken);
        var site = await settings.GetAsync(cancellationToken);

        return new AnnualReview {
            Year = year,
            MomentCount = visible.Count,
            ImageCount = visible.Sum(moment => ReviewHelper.CountImages(moment.ContentHtml)),
            WordCount = visible.Sum(moment => ReviewHelper.CountWords(moment.ContentHtml)),
            CommentCount = commentCount,
            HeartbeatCount = heartbeatCount,
            LoveDays = LoveTimeline.DayNumber(new DateTime(year, 12, 31), site.LoveStartedAt),
            Months = Months(visible),
            TopMoods = TopMoods(visible),
            MostViewed = MostViewed(visible)
        };
    }

    public async Task RecordViewAsync(int momentId, CancellationToken cancellationToken = default) {
        // 在数据库里原地加一，两个人同时打开也不会少记
        _ = await db.Moments
            .Where(moment => moment.Id == momentId)
            .ExecuteUpdateAsync(
                update => update.SetProperty(moment => moment.ViewCount, moment => moment.ViewCount + 1),
                cancellationToken);
    }

    #region 私有方法

    // 和点点滴滴列表一个口径：登录成员连草稿一起看，访客只看已发布的。
    // 上锁的记录这里不过滤，取回来之后交给 MomentViewer.IsLockedFor 判断
    private IQueryable<Moment> Visible(MomentViewer viewer) =>
        viewer.IsOwner
            ? db.Moments
            : db.Moments.Where(moment => moment.Status == MomentStatus.Published);

    private List<MonthCount> Months(List<Moment> moments) {
        var counts = new int[13];
        foreach (var moment in moments) {
            counts[clock.ToLocal(moment.MomentDate).Month]++;
        }

        return [.. Enumerable.Range(1, 12).Select(month => new MonthCount(month, counts[month]))];
    }

    private static List<MoodCount> TopMoods(List<Moment> moments) =>
        [.. moments
            .GroupBy(MoodOf, StringComparer.Ordinal)
            .Select(group => new MoodCount(group.Key, group.Count()))
            .OrderByDescending(item => item.Count)
            .ThenBy(item => item.Mood, StringComparer.Ordinal)
            .Take(MoodLimit)];

    // 没填心情的记录，列表页显示的是「日常」
    private static string MoodOf(Moment moment) =>
        string.IsNullOrWhiteSpace(moment.Mood) ? DefaultMood : moment.Mood;

    private ReviewMoment? MostViewed(List<Moment> moments) =>
        moments
            .Where(moment => moment.ViewCount > 0)
            .OrderByDescending(moment => moment.ViewCount)
            .ThenByDescending(moment => moment.MomentDate)
            .ThenByDescending(moment => moment.Id)
            .Select(moment => new ReviewMoment {
                Title = moment.Title,
                Slug = moment.Slug,
                MomentDate = clock.ToLocal(moment.MomentDate),
                ViewCount = moment.ViewCount
            })
            .FirstOrDefault();

    #endregion
}
```

- [ ] **Step 6: 注册到依赖注入**

打开 `src/OurStory.Services/ServiceCollectionExtensions.cs`，改两处：

第 22 行 `using OurStory.Services.Notifications;` 的下面加一行（usings 按字母序）：

```csharp
using OurStory.Services.Reviews;
```

第 92 行 `_ = services.AddScoped<IHeartbeatService, HeartbeatService>();` 的下面加一行：

```csharp
        _ = services.AddScoped<IAnnualReviewService, AnnualReviewService>();
```

- [ ] **Step 7: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~AnnualReviewServiceTests"
```

预期：通过 19 个，失败 0 个。

- [ ] **Step 8: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Services/Reviews/Models/AnnualReview.cs src/OurStory.Services/Reviews/Interfaces/IAnnualReviewService.cs src/OurStory.Services/Reviews/Services/AnnualReviewService.cs src/OurStory.Services/ServiceCollectionExtensions.cs tests/OurStory.Tests/AnnualReviewServiceTests.cs
git commit -m "✨ 新增年度回顾服务，按站点时区统计一年的记录、留言和心动"
```

预期：提交成功。`ServiceCollectionExtensions.cs` 里那处未提交的依赖升级改动不在这次提交里，提交后它仍然带 `M`。

---

### Task 3: 详情页记浏览

`RecordViewAsync` 有了，还要有人调用它。在点点滴滴详情页接上：正文真正显示出来的时候记一次。

**Files:**
- Modify: `src/OurStory.Web/Pages/Moments/Detail.cshtml.cs:12`（using）、`:19`（构造函数）、`:60`（记浏览）
- Test: `tests/OurStory.Tests/MomentDetailPageTests.cs`

- [ ] **Step 1: 写失败的测试**

新建 `tests/OurStory.Tests/MomentDetailPageTests.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.AspNetCore.Mvc.ViewFeatures;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using OurStory.Core.Entities;
using OurStory.Data;
using OurStory.Services.Comments;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Services.Storage;
using OurStory.Web.Infrastructure;
using System.Text.Encodings.Web;
using Xunit;
using DetailPage = OurStory.Web.Pages.Moments.DetailModel;

namespace OurStory.Tests;

/// <summary>
/// 点点滴滴详情页什么时候算「被看过一次」
/// </summary>
public class MomentDetailPageTests {
    /// <summary>每打开一次详情页，这条记录的浏览次数加一。</summary>
    [Fact]
    public async Task 打开一次详情页浏览次数就加一() {
        await using var harness = SqliteHarness.Create();
        var moment = await SeedAsync(harness);
        var page = Page(harness.Db);

        _ = await page.OnGetAsync(moment.Slug, 0, default);
        _ = await page.OnGetAsync(moment.Slug, 0, default);

        Assert.Equal(2, await ViewsAsync(harness.Db, moment.Id));
    }

    /// <summary>上锁又没解开时访客只看到密码框，不算看过。</summary>
    [Fact]
    public async Task 上锁又没解开时不算浏览() {
        await using var harness = SqliteHarness.Create();
        var moment = await SeedAsync(harness, password: "1234");
        var page = Page(harness.Db);

        _ = await page.OnGetAsync(moment.Slug, 0, default);

        Assert.True(page.Detail.IsLocked);
        Assert.Equal(0, await ViewsAsync(harness.Db, moment.Id));
    }

    #region 搭页面

    private static DetailPage Page(OurStoryDbContext db) {
        // 详情页会读 TempData，照 MomentEditPageTests 的样子给它一套存在内存里的提供程序
        var httpContext = new DefaultHttpContext {
            RequestServices = new ServiceCollection()
                .AddSingleton<ITempDataProvider, MemoryTempDataProvider>()
                .AddSingleton<ITempDataDictionaryFactory, TempDataDictionaryFactory>()
                .BuildServiceProvider()
        };

        // 正文里没有图片，ArticleMedia 不会去碰磁盘，路径指到临时目录就够了
        var root = Path.GetTempPath();
        var paths = new StoragePaths(root, root, "/uploads");
        var settings = new SettingsStub();
        var clock = TestDoubles.Clock();
        var configuration = TestDoubles.Configuration();

        return new DetailPage(
            settings,
            new MomentService(db, settings, new MarkdownRenderer(), TestDoubles.NoPoints(), TestDoubles.Notifications(), TestDoubles.Atmosphere(), clock),
            new CommentService(db, settings, configuration, TestDoubles.Atmosphere(), TestDoubles.Notifications(), clock),
            new ArticleMedia(
                new MediaUrls(paths, configuration),
                new ThumbnailService(paths, new MemoryCache(new MemoryCacheOptions()), NullLogger<ThumbnailService>.Instance),
                HtmlEncoder.Default),
            new MomentUnlockStore(new HttpContextAccessor(), new EphemeralDataProtectionProvider()),
            new VisitorIdentityAccessor(new HttpContextAccessor(), settings),
            new AnnualReviewService(db, settings, clock)) {
            PageContext = new PageContext { HttpContext = httpContext }
        };
    }

    private static async Task<Moment> SeedAsync(SqliteHarness harness, string? password = null) {
        var (boyId, _) = await harness.SeedCoupleAsync();
        var moment = new Moment {
            Title = "被翻开",
            Slug = "opened",
            AuthorId = boyId,
            ContentHtml = "<p>正文</p>",
            Password = password
        };

        _ = harness.Db.Moments.Add(moment);
        _ = await harness.Db.SaveChangesAsync();
        return moment;
    }

    // ExecuteUpdate 不经过变更跟踪，要重新读一次才是库里的新值
    private static Task<int> ViewsAsync(OurStoryDbContext db, int momentId) =>
        db.Moments.AsNoTracking().Where(item => item.Id == momentId).Select(item => item.ViewCount).SingleAsync();

    private sealed class MemoryTempDataProvider : ITempDataProvider {
        public IDictionary<string, object> LoadTempData(HttpContext context) => new Dictionary<string, object>();

        public void SaveTempData(HttpContext context, IDictionary<string, object> values) { }
    }

    #endregion
}
```

页面模型的搭法照 `MomentEditPageTests.cs:58`；`ArticleMedia`、`ThumbnailService`、`MediaUrls` 的构造照 `ArticleMediaTests.cs:42`。用 SQLite 而不是内存库，是因为 `RecordViewAsync` 用了 `ExecuteUpdateAsync`。

- [ ] **Step 2: 运行，确认失败**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~MomentDetailPageTests"
```

预期：编译就过不了，报错指向测试里 `new DetailPage(` 开头的那一行，意思是 `DetailModel` 的构造函数只收 6 个参数、给不了第 7 个。没有任何测试运行。

- [ ] **Step 3: 最小实现**

打开 `src/OurStory.Web/Pages/Moments/Detail.cshtml.cs`，改三处。这个文件的大括号另起一行，照它的样子写。

第 12 行 `using OurStory.Services.Moments;` 的下面加一行：

```csharp
using OurStory.Services.Reviews;
```

第 19 到 25 行的构造函数，最后一个参数后面多加一个，改成：

```csharp
public class DetailModel(
    ISettingsService settingsService,
    IMomentService moments,
    ICommentService comments,
    ArticleMedia articleMedia,
    MomentUnlockStore unlockStore,
    VisitorIdentityAccessor visitors,
    IAnnualReviewService reviews) : PageModel {
```

第 60 行 `Detail = detail;` 和第 61 行（给 `Story` 赋值的那一行）之间插入四行，改完这两行连同中间是：

```csharp
        Detail = detail;
        // 上锁又没解开时只看到密码框，不算真的看过；年度回顾的「最常被翻开」靠这一次次记下来
        if (!detail.IsLocked) {
            await reviews.RecordViewAsync(detail.Id, cancellationToken);
        }

        Story = await articleMedia.RenderAsync(detail.ContentHtml, $"moment-{detail.Slug}", cancellationToken);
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
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~MomentDetailPageTests"
```

预期：通过 2 个，失败 0 个。

- [ ] **Step 5: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/Pages/Moments/Detail.cshtml.cs tests/OurStory.Tests/MomentDetailPageTests.cs
git commit -m "✨ 点点滴滴详情页开始记录浏览次数"
```

预期：提交成功。

---

### Task 4: 样式文件和布局的脚本开关

布局按 `ViewData["Bundle"]` 加载 `assets/{bundle}.css` 和 `assets/{bundle}.js`（`_Layout.cshtml:19`），现有每个 bundle 都配了脚本。年度回顾没有交互，不写 JS，所以让布局允许一个页面声明「我不要 bundle 脚本」。

**Files:**
- Create: `src/OurStory.Web/wwwroot/assets/review.css`
- Modify: `src/OurStory.Web/Pages/Shared/_Layout.cshtml:19`

- [ ] **Step 1: 新建样式**

新建 `src/OurStory.Web/wwwroot/assets/review.css`，完整内容。只用 `variables.css` 里已有的变量；柱子的高度是页面按比例内联写上去的，样式只管长相。

```css
/* 年度回顾：年份切换、数字卡片、十二个月的柱状图、心情和最常被翻开的一条 */

.review-page {
    min-height: 75vh;
    padding: 150px max(24px, calc((100vw - 1120px)/2)) 100px;
}

/* 页头与年份切换 ---------------------------------------------------------- */
.review-heading { text-align: center; margin-bottom: 46px }

.review-heading > p {
    margin: 0 0 8px;
    color: var(--pink-dark);
    font: 700 10px Arial, sans-serif;
    letter-spacing: .2em;
}

.review-heading h1 {
    margin: 12px 0;
    font: 400 clamp(38px, 6vw, 62px)/1.1 var(--serif);
    letter-spacing: -.04em;
}

.review-heading h1 span { margin-left: 9px; color: var(--pink-dark); font-style: italic }

.review-heading > span { display: block; color: var(--muted); font-size: 13px; line-height: 1.8 }

.review-years {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 22px;
}

.review-years a {
    display: inline-flex;
    align-items: center;
    padding: 7px 16px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    color: var(--muted);
    font: 400 13px Georgia, serif;
    transition: color .2s, border-color .2s, background-color .2s;
}

.review-years a:hover { color: var(--pink-dark); border-color: var(--line-strong) }

.review-years a.is-current {
    border-color: var(--pink);
    background: var(--pink-softer);
    color: var(--pink-dark);
}

/* 数字卡片 --------------------------------------------------------------- */
.review-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px }

.review-card {
    position: relative;
    overflow: hidden;
    padding: 25px;
    border-radius: 23px;
}

.review-card:after {
    content: "";
    position: absolute;
    width: 120px;
    height: 120px;
    right: -55px;
    top: -55px;
    border: 1px solid var(--card-ring);
    border-radius: 50%;
}

.review-card.tone-rose { background: var(--card-rose) }
.review-card.tone-blue { background: var(--card-blue) }
.review-card.tone-mint { background: var(--card-mint) }
.review-card.tone-lilac { background: var(--card-lilac) }
.review-card.tone-peach { background: var(--card-peach) }
.review-card.tone-gold { background: var(--card-gold) }

.review-card-label {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--muted);
}

.review-card-label .icon { font-size: 15px; color: var(--pink-dark) }

.review-card strong {
    display: block;
    margin: 16px 0 4px;
    font: 400 40px/1.1 Georgia, serif;
    letter-spacing: -.03em;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
}

.review-card small { font-size: 10px; line-height: 1.6; color: var(--muted) }

/* 分块标题 --------------------------------------------------------------- */
.review-section { margin-top: 66px }

.review-section > header { margin-bottom: 24px; text-align: center }

.review-section > header p {
    margin: 0 0 6px;
    color: var(--pink-dark);
    font: 700 9px Arial;
    letter-spacing: .25em;
}

.review-section > header h2 { margin: 0; font: 400 27px var(--serif) }

.review-section > header span { display: block; margin-top: 8px; font-size: 12px; line-height: 1.8; color: var(--muted) }

/* 十二个月的柱状图：柱子的高度是内联的百分比，其余全靠样式 ------------------- */
.review-bars {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 8px;
    padding: 28px 24px 20px;
    border: 1px solid var(--line);
    border-radius: 22px;
    background: var(--surface);
    box-shadow: var(--shadow-sm);
}

.review-bar { display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 0 }

.review-bar-value { font: 400 11px Georgia, serif; color: var(--ink); font-variant-numeric: tabular-nums }
.review-bar.is-empty .review-bar-value { color: var(--faint) }

.review-bar-track {
    display: flex;
    align-items: flex-end;
    width: 100%;
    height: 170px;
    border-bottom: 1px solid var(--line-strong);
}

.review-bar-track i {
    display: block;
    width: 100%;
    max-width: 34px;
    min-height: 4px;
    margin: 0 auto;
    border-radius: 8px 8px 3px 3px;
    background: linear-gradient(180deg, var(--pink), var(--pink-dark));
}

/* 没有记录的月份不留那 4px 的底，免得看着像有一条记录 */
.review-bar.is-empty .review-bar-track i { min-height: 0 }

.review-bar-label { font: 9px Arial; letter-spacing: .06em; color: var(--faint) }

/* 心情 ------------------------------------------------------------------- */
.review-moods { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px }

.review-mood {
    padding: 20px 22px;
    border: 1px solid var(--line);
    border-radius: 20px;
    background: var(--surface);
    box-shadow: var(--shadow-sm);
}

.review-mood-head { display: flex; align-items: baseline; gap: 10px }

.review-mood-head small { font: 700 8px Arial; letter-spacing: .16em; color: var(--faint) }

.review-mood-head strong { flex: 1; font: 400 22px var(--serif) }

.review-mood-head span { font-size: 12px; color: var(--muted) }

.review-mood-track {
    display: block;
    margin-top: 14px;
    height: 6px;
    border-radius: 999px;
    background: var(--surface-muted);
    overflow: hidden;
}

.review-mood-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--pink), var(--pink-dark));
}

/* 最常被翻开的一条 -------------------------------------------------------- */
.review-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    padding: 26px 28px;
    border: 1px solid var(--line);
    border-radius: 22px;
    background: var(--surface);
    box-shadow: var(--shadow-sm);
    transition: transform .25s, box-shadow .25s;
}

.review-top:hover { transform: translateY(-4px); box-shadow: var(--shadow-md) }

.review-top-copy { display: flex; flex-direction: column; gap: 8px; min-width: 0 }

.review-top-copy small { font: 9px Arial; letter-spacing: .1em; color: var(--faint) }

.review-top-copy strong {
    overflow: hidden;
    font: 400 22px/1.5 var(--serif);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.review-top-count {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 7px;
    padding: 8px 14px;
    border-radius: 999px;
    background: var(--pink-softer);
    color: var(--pink-dark);
    font-size: 12px;
}

.review-top-count .icon { font-size: 14px }

/* 空状态的提示 ------------------------------------------------------------ */
.review-notice {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin: 0;
    padding: 34px 20px;
    border: 1px dashed var(--line-strong);
    border-radius: 22px;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.8;
    text-align: center;
}

.review-notice .icon { flex: none; font-size: 17px; color: var(--pink) }

/* 响应式 ----------------------------------------------------------------- */
@media (max-width: 960px) {
    .review-stats, .review-moods { grid-template-columns: repeat(2, 1fr) }
}

@media (max-width: 800px) {
    .review-page { padding-top: 120px }
    .review-bars { gap: 4px; padding: 20px 12px 16px }
    .review-bar-track { height: 120px }
    .review-bar-label { font-size: 8px; letter-spacing: 0 }
    .review-top { padding: 22px 20px }
    .review-top-copy strong { white-space: normal }
}

@media (max-width: 560px) {
    .review-stats, .review-moods { grid-template-columns: 1fr }
    .review-card strong { font-size: 34px }
}
```

- [ ] **Step 2: 让布局允许不带脚本**

打开 `src/OurStory.Web/Pages/Shared/_Layout.cshtml`，第 19 到 21 行现在是：

```cshtml
    var scripts = new[] {
        "assets/core.js",
        $"assets/{bundle}.js"
    };
```

替换成：

```cshtml
    // 页面没有自己的脚本时把 BundleScript 设成 false，只带通用的 core.js
    var scripts = ViewData["BundleScript"] is false
        ? new[] { "assets/core.js" }
        : new[] { "assets/core.js", $"assets/{bundle}.js" };
```

其它页面都不设 `BundleScript`，行为不变。

- [ ] **Step 3: 编译，确认布局没写错**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet build src/OurStory.Web/OurStory.Web.csproj
```

预期：生成成功，0 个警告，0 个错误。

- [ ] **Step 4: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/wwwroot/assets/review.css src/OurStory.Web/Pages/Shared/_Layout.cshtml
git commit -m "💄 新增年度回顾样式，页面不带脚本时不再加载 bundle 脚本"
```

预期：提交成功。

---

### Task 5: 年度回顾页面

页面模型先写测试：不带年份、带年份、没有记录、年份越界、访客和登录成员各自的口径。

**Files:**
- Create: `src/OurStory.Web/Pages/Review/Index.cshtml.cs`
- Create: `src/OurStory.Web/Pages/Review/Index.cshtml`
- Test: `tests/OurStory.Tests/AnnualReviewPageTests.cs`

- [ ] **Step 1: 写失败的测试**

新建 `tests/OurStory.Tests/AnnualReviewPageTests.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core.Entities;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Reviews;
using OurStory.Web.Infrastructure;
using System.Security.Claims;
using Xunit;
using ReviewPage = OurStory.Web.Pages.Review.IndexModel;

namespace OurStory.Tests;

/// <summary>
/// 年度回顾页面怎么对待地址里的年份
/// </summary>
public class AnnualReviewPageTests {
    /// <summary>不带年份时看最近一个有记录的年份。</summary>
    [Fact]
    public async Task 不带年份时显示最近一个有记录的年份() {
        await using var db = TestDoubles.Database(nameof(不带年份时显示最近一个有记录的年份));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear - 1, 6, 1));
        Add(db, clock, new DateTime(thisYear, 6, 1));
        Add(db, clock, new DateTime(thisYear, 9, 1));
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock);

        var result = await page.OnGetAsync(null, default);

        Assert.IsType<PageResult>(result);
        Assert.Equal(thisYear, page.Year);
        Assert.Equal(new[] { thisYear, thisYear - 1 }, page.Years);
        Assert.Equal(2, page.Review.MomentCount);
    }

    /// <summary>带了年份就只看那一年，哪怕它不是最新的。</summary>
    [Fact]
    public async Task 带年份时显示那一年() {
        await using var db = TestDoubles.Database(nameof(带年份时显示那一年));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear - 1, 6, 1));
        Add(db, clock, new DateTime(thisYear, 6, 1));
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock);

        var result = await page.OnGetAsync(thisYear - 1, default);

        Assert.IsType<PageResult>(result);
        Assert.Equal(thisYear - 1, page.Year);
        Assert.Equal(1, page.Review.MomentCount);
    }

    [Fact]
    public async Task 一条记录都没有时默认看今年() {
        await using var db = TestDoubles.Database(nameof(一条记录都没有时默认看今年));
        var clock = TestDoubles.Clock();
        var page = Page(db, clock);

        var result = await page.OnGetAsync(null, default);

        Assert.IsType<PageResult>(result);
        Assert.Equal(clock.Today.Year, page.Year);
        Assert.Empty(page.Years);
        Assert.Equal(0, page.Review.MomentCount);
    }

    /// <summary>指定一个没有记录的年份，照常出页面，数字是 0。</summary>
    [Fact]
    public async Task 没有记录的年份照常显示不报错() {
        await using var db = TestDoubles.Database(nameof(没有记录的年份照常显示不报错));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear, 6, 1));
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock);

        var result = await page.OnGetAsync(thisYear - 10, default);

        Assert.IsType<PageResult>(result);
        Assert.Equal(thisYear - 10, page.Year);
        Assert.Equal(0, page.Review.MomentCount);
    }

    /// <summary>不是四位数字、或者还没到来的年份，都回到 /review。</summary>
    [Fact]
    public async Task 年份超出合理范围时回到默认() {
        await using var db = TestDoubles.Database(nameof(年份超出合理范围时回到默认));
        var page = Page(db, TestDoubles.Clock());

        var tooSmall = await page.OnGetAsync(999, default);
        var tooLarge = await page.OnGetAsync(10000, default);

        Assert.Equal("/review", Assert.IsType<RedirectResult>(tooSmall).Url);
        Assert.Equal("/review", Assert.IsType<RedirectResult>(tooLarge).Url);
    }

    [Fact]
    public async Task 访客的年度回顾不计上锁的记录() {
        await using var db = TestDoubles.Database(nameof(访客的年度回顾不计上锁的记录));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear, 4, 1));
        Add(db, clock, new DateTime(thisYear, 4, 2), password: "1234");
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock);

        _ = await page.OnGetAsync(thisYear, default);

        Assert.Equal(1, page.Review.MomentCount);
    }

    [Fact]
    public async Task 登录成员的年度回顾包含上锁的记录() {
        await using var db = TestDoubles.Database(nameof(登录成员的年度回顾包含上锁的记录));
        var clock = TestDoubles.Clock();
        var thisYear = clock.Today.Year;
        Add(db, clock, new DateTime(thisYear, 4, 1));
        Add(db, clock, new DateTime(thisYear, 4, 2), password: "1234");
        _ = await db.SaveChangesAsync();
        var page = Page(db, clock, owner: true);

        _ = await page.OnGetAsync(thisYear, default);

        Assert.Equal(2, page.Review.MomentCount);
    }

    #region 搭页面

    // 「今年」现读时钟，造数据和断言都相对它写，和 CycleInsightTests 的做法一样
    private static ReviewPage Page(OurStoryDbContext db, SiteClock clock, bool owner = false) {
        var httpContext = new DefaultHttpContext();
        if (owner) {
            httpContext.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, "Boy")], "Test"));
        }

        var unlockStore = new MomentUnlockStore(new HttpContextAccessor(), new EphemeralDataProtectionProvider());

        return new ReviewPage(new AnnualReviewService(db, new SettingsStub(), clock), unlockStore, clock) {
            PageContext = new PageContext { HttpContext = httpContext }
        };
    }

    private static void Add(OurStoryDbContext db, SiteClock clock, DateTime localDate, string? password = null) {
        _ = db.Moments.Add(new Moment {
            Title = "记录",
            Slug = Guid.NewGuid().ToString("N"),
            ContentHtml = "<p>正文</p>",
            Password = password,
            MomentDate = clock.ToUtc(localDate)
        });
    }

    #endregion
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
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~AnnualReviewPageTests"
```

预期：编译就过不了，输出里有 `error CS0246`，提示找不到 `OurStory.Web.Pages.Review` 命名空间。没有任何测试运行。

- [ ] **Step 3: 新建页面模型**

新建 `src/OurStory.Web/Pages/Review/Index.cshtml.cs`，完整内容：

```csharp
// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core.Time;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Pages.Review;

/// <summary>
/// 年度回顾前台页面：<c>/review</c> 看最近一年，<c>/review/2025</c> 看指定的一年
/// </summary>
public class IndexModel(
    IAnnualReviewService reviews,
    MomentUnlockStore unlockStore,
    SiteClock clock) : PageModel {
    /// <summary>
    /// 获取有记录的年份，从新到旧，用来切换年份
    /// </summary>
    public IReadOnlyList<int> Years { get; private set; } = [];

    /// <summary>
    /// 获取正在看的年份
    /// </summary>
    public int Year { get; private set; }

    /// <summary>
    /// 获取这一年的各项数字
    /// </summary>
    public AnnualReview Review { get; private set; } = new();

    /// <summary>
    /// 处理 GET 请求
    /// </summary>
    public async Task<IActionResult> OnGetAsync(int? year, CancellationToken cancellationToken) {
        var viewer = new MomentViewer(User.IsOwner(), unlockStore.UnlockedIds());
        var thisYear = clock.Today.Year;

        // 四位数字、而且已经到来的年份才认，其余回到默认那一年
        if (year is { } requested && !ReviewYears.IsSupported(requested, thisYear)) {
            return Redirect("/review");
        }

        Years = [.. (await reviews.GetYearsAsync(viewer, cancellationToken)).Where(item => item <= thisYear)];
        Year = year ?? ReviewYears.Default(Years, thisYear);
        Review = await reviews.GetAsync(Year, viewer, cancellationToken);

        return Page();
    }
}
```

- [ ] **Step 4: 新建页面**

新建 `src/OurStory.Web/Pages/Review/Index.cshtml`，完整内容：

```cshtml
@page "/review/{year:int?}"
@model OurStory.Web.Pages.Review.IndexModel
@using OurStory.Services.Reviews
@{
    ViewData["Title"] = $"{Model.Year} 年度回顾";
    ViewData["ActiveNav"] = "review";
    ViewData["Bundle"] = "review";
    // 这一页没有交互，样式之外不加载脚本，免得去要一份不存在的 review.js
    ViewData["BundleScript"] = false;

    var review = Model.Review;
    var peak = Math.Max(1, review.Months.Max(item => item.Count));
    var moodPeak = Math.Max(1, review.TopMoods.Count == 0 ? 1 : review.TopMoods.Max(item => item.Count));
    var loveDays = review.LoveDays > 0 ? $"第 {review.LoveDays:N0} 天" : "—";
    var loveHint = review.LoveDays > 0 ? "到 12 月 31 日为止" : "这一年你们还没在一起";
    var monthSummary = string.Join("，", review.Months
        .Where(item => item.Count > 0)
        .Select(item => $"{item.Month} 月 {item.Count} 条"));
    var cards = new (string Icon, string Label, string Number, string Unit, string Tone)[]
    {
        ("camera", "点点滴滴", $"{review.MomentCount:N0}", "条记录", "rose"),
        ("image", "照片", $"{review.ImageCount:N0}", "张，都嵌在正文里", "blue"),
        ("book-heart", "正文字数", $"{review.WordCount:N0}", "字，不算空白", "mint"),
        ("message-circle-heart", "留言", $"{review.CommentCount:N0}", "条，都挂在这一年的记录下面", "lilac"),
        ("heart", "心动", $"{review.HeartbeatCount:N0}", "次，含访客送上的祝福", "peach"),
        ("clock", "在一起", loveDays, loveHint, "gold")
    };
}
<main class="review-page" id="main">
    <header class="review-heading">
        <p>OUR YEAR</p>
        <h1>@Model.Year<span> 年度回顾</span></h1>
        <span>这一年写下的、收到的、心动的，都替你们数好了。</span>

        @if (Model.Years.Count > 0)
        {
            <nav class="review-years" aria-label="切换年份">
                @foreach (var year in Model.Years)
                {
                    <a href="/review/@year"@(year == Model.Year ? Html.Raw(" class=\"is-current\" aria-current=\"page\"") : null)>@year</a>
                }
            </nav>
        }
    </header>

    <section class="review-stats" aria-label="这一年的数字">
        @foreach (var card in cards)
        {
            <article class="review-card tone-@card.Tone">
                <span class="review-card-label">@Icon(card.Icon)@card.Label</span>
                <strong>@card.Number</strong>
                <small>@card.Unit</small>
            </article>
        }
    </section>

    @if (review.MomentCount == 0)
    {
        <p class="review-notice">@Icon("sparkles")这一年还没有记录，写下第一篇以后，这里就会替你们把它数进去。</p>
    }
    else
    {
        <section class="review-section" aria-labelledby="review-months-title">
            <header>
                <p>MONTH BY MONTH</p>
                <h2 id="review-months-title">哪个月写得最勤</h2>
                <span>一共 @review.MomentCount 条记录，最多的那个月有 @peak 条。</span>
            </header>
            <div class="review-bars" role="img" aria-label="@Model.Year 年每个月的记录数：@monthSummary">
                @foreach (var item in review.Months)
                {
                    <div class="review-bar@(item.Count == 0 ? " is-empty" : null)">
                        <span class="review-bar-value">@(item.Count == 0 ? string.Empty : item.Count.ToString())</span>
                        <span class="review-bar-track"><i style="height:@(item.Count * 100 / peak)%"></i></span>
                        <span class="review-bar-label">@item.Month 月</span>
                    </div>
                }
            </div>
        </section>

        @if (review.TopMoods.Count > 0)
        {
            <section class="review-section" aria-labelledby="review-moods-title">
                <header>
                    <p>MOODS</p>
                    <h2 id="review-moods-title">这一年的心情</h2>
                    <span>出现最多的三种心情，没填心情的记录算作「日常」。</span>
                </header>
                <div class="review-moods">
                    @for (var index = 0; index < review.TopMoods.Count; index++)
                    {
                        var mood = review.TopMoods[index];

                        <article class="review-mood">
                            <span class="review-mood-head">
                                <small>0@(index + 1)</small>
                                <strong>@mood.Mood</strong>
                                <span>@mood.Count 次</span>
                            </span>
                            <span class="review-mood-track"><i style="width:@(mood.Count * 100 / moodPeak)%"></i></span>
                        </article>
                    }
                </div>
            </section>
        }

        <section class="review-section" aria-labelledby="review-top-title">
            <header>
                <p>MOST VISITED</p>
                <h2 id="review-top-title">这一年最常被翻开的一条</h2>
            </header>
            @if (review.MostViewed is { } top)
            {
                <a class="review-top" href="@top.Url">
                    <span class="review-top-copy">
                        <small>@top.MomentDate.ToString("yyyy 年 MM 月 dd 日")</small>
                        <strong>@top.Title</strong>
                    </span>
                    <span class="review-top-count">@Icon("eye")被看了 @top.ViewCount 次</span>
                </a>
            }
            else
            {
                <p class="review-notice">@Icon("eye")这一年的记录还没有被打开过，等有人翻开几篇再回来看看。</p>
            }
        </section>
    }
</main>
```

几处写法的来源：

- `@page "/review/{year:int?}"`：一个页面两个地址，可选路由参数带约束的写法和错误页一样（`Error.cshtml:1` 的 `/error/{code:int?}`）。`/review/abc` 被约束挡掉，落到 404 页。
- 年份链接上那个条件属性照 `_Layout.cshtml:101`。
- 用到的图标 `camera`、`image`、`book-heart`、`message-circle-heart`、`heart`、`clock`、`sparkles`、`eye` 都在 `LucideIcons.cs` 的表里。

- [ ] **Step 5: 运行，确认通过**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet test tests/OurStory.Tests/OurStory.Tests.csproj --filter "FullyQualifiedName~AnnualReviewPageTests"
```

预期：通过 7 个，失败 0 个。

- [ ] **Step 6: 编译，确认 Razor 没写错**

页面测试只跑页面模型，`.cshtml` 要单独编一次。

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet build src/OurStory.Web/OurStory.Web.csproj
```

预期：生成成功，0 个警告，0 个错误。

- [ ] **Step 7: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/Pages/Review/Index.cshtml src/OurStory.Web/Pages/Review/Index.cshtml.cs tests/OurStory.Tests/AnnualReviewPageTests.cs
git commit -m "✨ 新增年度回顾页面"
```

预期：提交成功。

---

### Task 6: 顶部导航入口

加一个导航项。导航现在有 6 项，宽屏时每个链接是 15px 图标加 7px 间距加文字再加左右各 18px 内边距（`core.css:129`），整条加上标志和右侧按钮大约 940px。多一项「年度回顾」要多出 110px 左右，在 800 到 1050px 的窗口里会挤到换行；800px 以下已有规则把文字收起来（`core.css:332`），所以给中间这一段也补一条。

**Files:**
- Modify: `src/OurStory.Web/Pages/Shared/_Layout.cshtml:106`
- Modify: `src/OurStory.Web/wwwroot/assets/core.css:328`

- [ ] **Step 1: 加导航项**

打开 `src/OurStory.Web/Pages/Shared/_Layout.cshtml`，第 106 行是心意商城：

```cshtml
            <a href="/shop"@(activeNav == "shop" ? Html.Raw(" class=\"active\" aria-current=\"page\"") : null)>@Icon("store")<span>心意商城</span></a>
```

在它下面加一行：

```cshtml
            <a href="/review"@(activeNav == "review" ? Html.Raw(" class=\"active\" aria-current=\"page\"") : null)>@Icon("history")<span>年度回顾</span></a>
```

- [ ] **Step 2: 中等宽度只留图标**

打开 `src/OurStory.Web/wwwroot/assets/core.css`，第 328 行是 `@media (max-width: 800px) {`，它上面一行是 `.will-reveal.is-visible { opacity: 1; transform: none }`。在这两行之间插入：

```css
/* 站内导航有七项以后，中等宽度的屏幕先只留图标；更窄的那条规则照旧 */
@media (min-width: 801px) and (max-width: 1100px) {
    .site-nav nav a { padding: 9px 13px }
    .site-nav nav a span { display: none }
}

```

- [ ] **Step 3: 编译**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
dotnet build src/OurStory.Web/OurStory.Web.csproj
```

预期：生成成功，0 个警告，0 个错误。

- [ ] **Step 4: 启动站点看一眼**

另开一个终端启动站点，然后打开 `http://localhost:5080/review`（地址来自 `src/OurStory.Web/Properties/launchSettings.json`）：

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

逐条对照，看完按 Ctrl+C 停掉：

1. 顶部导航最右边多了「年度回顾」，在 `/review` 和 `/review/2025` 上都是高亮的。
2. 浏览器开发者工具里把窗口宽度拉到 1000px：导航只剩图标，没有被挤成两行；拉到 1200px 以上文字回来。
3. `/review` 显示最近一个有记录的年份，页头下面有年份切换；数字卡片 6 张，柱状图 12 根，心情最多 3 张，最下面是「最常被翻开的一条」。
4. 浏览器的网络面板里没有 `review.js` 的 404，`review.css` 带 `?v=` 后缀。
5. 一个没有任何记录的年份（或者直接访问 `/review/2000`）显示 6 张都是 0 的卡片和一句提示，下面的三块不出现。
6. 浏览器控制台没有红色报错。

- [ ] **Step 5: 提交**

```powershell
Set-Location D:\A_project\cc-our-story
$env:DOTNET_ROOT = 'D:\A_project\.dotnet'
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:NUGET_PACKAGES = 'D:\A_project\.nuget\packages'
$env:NUGET_HTTP_CACHE_PATH = 'D:\A_project\.nuget\http-cache'
$env:DOTNET_CLI_HOME = 'D:\A_project\.dotnet-home'
git add src/OurStory.Web/Pages/Shared/_Layout.cshtml src/OurStory.Web/wwwroot/assets/core.css
git commit -m "✨ 顶部导航加入年度回顾入口"
```

预期：提交成功。站点运行时生成的是 `App_Data/` 下的数据，它在 `.gitignore` 里，不会进提交。

---

### Task 7: 全量验证

代码都齐了，按 CI 的三个检查各跑一遍，再做一遍手工验收。本任务不改代码。

**Files:**
- 无

- [ ] **Step 1: 跑全部测试**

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

预期：通过 487 个，失败 0 个（原有 451 个加本计划的 36 个）。

- [ ] **Step 2: Release 构建零警告**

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

- [ ] **Step 3: 确认没有待处理的模型更改**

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

预期：命令以退出码 0 结束，没有报有未应用的模型更改。本计划没动实体，这一步只是照 CI 确认一遍。

- [ ] **Step 4: 手工验收**

启动站点（命令见 Task 6 的 Step 4），登录前各看一遍、登录后各看一遍：

1. `/review`、`/review/2025` 能打开；`/review/99999` 和 `/review/999` 都跳回 `/review`；`/review/abc` 是「这一页暂时走丢了」。
2. 用一个全新的隐身窗口（没有解锁过的 Cookie）给一条记录设密码前先记下数字，设完后未登录打开 `/review`：这一年的点点滴滴数、照片、字数、留言都少了它那一份，「最常被翻开的一条」也不会是它。在这条记录的详情页输入密码解开，回到 `/review`，它被算进去了（会话里记住了解锁）。登录后同样算进去。
3. 打开两篇不同的记录，一篇开 1 次、一篇开 3 次，回到 `/review`：「最常被翻开的一条」是开了 3 次的那篇，写着「被看了 3 次」。给开了 3 次的那篇设上密码，换一个隐身窗口打开 `/review`，它不再出现在访客的页面上。
4. 在一起的天数：拿计算器对一下，等于当年 12 月 31 日减去设置里的在一起日期再加 1。
5. 深色配色下卡片、柱状图、提示框都能看清。
6. 手机宽度（375px）下卡片一张一行，12 根柱子不重叠，年份切换自动换行。

---

## 实际执行与验收补充（2026-12-24）

- 全部 36 个新增用例已通过：年份与计数 8 个、年度统计服务 19 个、详情页浏览计数 2 个、年度页面 7 个。全量测试为 **588 个，失败 0 个**。
- 真实页面验收使用两条公开记录和一条上锁记录：访客显示 2 条记录、3 张图；登录成员显示 3 条记录、4 张图。上锁记录及其心情只进入成员统计。
- 公开详情页打开两次后，年度页「最常被翻开的一条」正确显示该记录和「被看了 2 次」。
- `/review/2000` 返回全 0 卡片和空状态提示；`/review/999` 重定向到 `/review`。
- 桌面截图确认六张数字卡、12 个月柱状图、心情和浏览数排版正常；1000px 宽度下导航只留图标、不换行，页面无横向溢出。
- 验收创建的三条记录均已删除，年度页回到空状态。
- `dotnet dotnet-ef migrations has-pending-model-changes` 输出 `No changes have been made to the model since the last migration.`，本功能不需要迁移。
- Release 构建仍被 ImageSharp 的 `No Six Labors license found` 挡住，与总方案 P0-3 相同；Debug 构建和全量测试通过。

---

## 功能要求对照

| 要求 | 在哪里 |
| --- | --- |
| `/review` 默认最近一年、没记录看今年 | `ReviewYears.Default`，`IndexModel.OnGetAsync`；测试 `不带年份时显示最近一个有记录的年份`、`一条记录都没有时默认看今年` |
| `/review/{year}`，越界回默认 | `ReviewYears.IsSupported`，路由 `{year:int?}`；测试 `年份超出合理范围时回到默认` |
| 九项数字及口径 | `AnnualReviewService.GetAsync`；`AnnualReviewServiceTests` 前 14 个 |
| 年份边界按站点时区 | `clock.ToUtc` 算区间、`clock.ToLocal` 归月份；测试 `跨年的记录按站点时区归到各自的年份`、`十二个月的分布按站点时区归到各自的月份`、`心动次数按站点时区的年份区间算` |
| 闰年 2 月 29 日 | 测试 `闰年二月二十九日的记录归在二月` |
| 访客排除上锁记录，复用 `MomentViewer` | `AnnualReviewService.GetAsync` 里的 `viewer.IsLockedFor`；测试 `AnnualReviewServiceTests` 和 `AnnualReviewPageTests` 里各有一个 `访客的年度回顾不计上锁的记录` |
| 新目录、注册 | `src/OurStory.Services/Reviews/`，`ServiceCollectionExtensions.cs` |
| 纯 CSS 图表、`review.css`、导航入口 | `review.css`，`Index.cshtml`，Task 6 |
| 没有记录的年份不报错 | 测试 `没有记录的年份各项都是零且不报错`、`没有记录的年份照常显示不报错` |
