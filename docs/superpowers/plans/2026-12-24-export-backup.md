# 数据导出与备份 实施计划（已实施并验证）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 后台可下载两种 ZIP：供阅读和迁移的内容导出，以及可原样恢复的完整备份；服务器上可用 `--export`、`--backup` 定时执行。

**Architecture:** 业务层新增 `OurStory.Services.Archives`，内容导出直接读取 EF Core 实体并写 Markdown/JSON，图片从 `StoragePaths.UploadsRoot` 复制到 `media/`；完整备份通过 `Microsoft.Data.Sqlite.SqliteConnection.BackupDatabase` 在运行中生成一致数据库，再用 `System.IO.Compression.ZipArchive` 打包。后台页面以 `PhysicalFileResult` 流式返回，响应结束删除临时文件。维护命令复用现有 `MaintenanceCommand`、`MaintenanceRunner`。

**Tech Stack:** EF Core 10 + SQLite、Microsoft.Data.Sqlite 在线备份、System.IO.Compression、Razor Pages、xUnit + 临时目录。

---

## 动工前先知道的事

- 基线是 v1.7.1 加依赖安全升级和整站私密模式。开始本功能时全量测试为 487 个通过。
- 不需要新增数据库表，也不需要 EF 迁移或 NuGet 包。
- 原始 Markdown 里的本地图片地址是 `/uploads/<objectKey>`；对象键规则见 `src/OurStory.Services/Storage/Helpers/ObjectKeyFactory.cs`。
- 数据库文件位置是 `<数据目录>/<configuration.Site.DatabaseFileName>`，不能直接复制正在写入的 db 文件。
- `ourstory.json` 可能包含口令、访问密钥和推送私钥，只允许进入「完整备份」，不能进入面向迁移的 `site.json`。
- `OurStoryConfiguration` 没有单独注册到 DI，服务必须注入 `ActiveConfiguration`。
- 页面模型自带 `File` 方法，静态文件 API 必须写 `System.IO.File.*`。

## 文件结构

### 新建

- `src/OurStory.Services/Archives/Interfaces/IDataArchiveService.cs`
- `src/OurStory.Services/Archives/Models/ContentExportResult.cs`
- `src/OurStory.Services/Archives/Models/BackupResult.cs`
- `src/OurStory.Services/Archives/Services/DataArchiveService.cs`
- `src/OurStory.Web/Areas/Admin/Pages/Backup.cshtml`
- `src/OurStory.Web/Areas/Admin/Pages/Backup.cshtml.cs`
- `tests/OurStory.Tests/DataArchiveServiceTests.cs`
- `tests/OurStory.Tests/BackupPageTests.cs`

### 修改

- `src/OurStory.Services/ServiceCollectionExtensions.cs`：注册 `IDataArchiveService`
- `src/OurStory.Web/Infrastructure/MaintenanceCommand.cs`：新增动作、路径参数、参数摘除
- `src/OurStory.Web/Infrastructure/MaintenanceRunner.cs`：执行导出与备份、更新帮助
- `src/OurStory.Web/Areas/Admin/Pages/Shared/_AdminLayout.cshtml`：新增「导出备份」菜单
- `README.md`：格式、命令、恢复步骤和安全提醒
- `tests/OurStory.Tests/MaintenanceCommandTests.cs`：新增参数解析用例

## Task 1：通用内容导出服务

**Files:**
- Create: `src/OurStory.Services/Archives/Interfaces/IDataArchiveService.cs`
- Create: `src/OurStory.Services/Archives/Models/ContentExportResult.cs`
- Create: `src/OurStory.Services/Archives/Services/DataArchiveService.cs`
- Test: `tests/OurStory.Tests/DataArchiveServiceTests.cs`

- [x] **Step 1：先写失败测试**

覆盖以下行为：

- Markdown 路径为 `moments/<年份>/<月>-<slug>.md`。
- front matter 包含 `title`、`slug`、`date`、`mood`、`location`、`status`、`protected`、`cover` 和可选 `author_id`。
- `/uploads/...` 改写为 `media/...`，源文件复制到导出目录；外部 `https://` 地址保持原样。
- 源文件不存在时导出继续，并把对象键记入 `MissingMedia`。
- 留言 JSON 不含 `authorMail` 和 `visitorHash`。
- `site.json` 不含 Password、Secret、Vapid、AccessKey。

- [x] **Step 2：确认失败原因**

首次运行报 `OurStory.Services.Archives` 命名空间和 `DataArchiveService` 不存在，属于预期失败。

- [x] **Step 3：实现接口与结果模型**

实际签名：

```csharp
public interface IDataArchiveService {
    Task<ContentExportResult> ExportAsync(string destinationDirectory, CancellationToken cancellationToken = default);
    Task<BackupResult> BackupAsync(string zipPath, CancellationToken cancellationToken = default);
}

public sealed record ContentExportResult(
    int MomentCount,
    int AnniversaryCount,
    int CommentCount,
    int MediaCount,
    IReadOnlyList<string> MissingMedia);

public sealed record BackupResult(string ZipPath, long Bytes);
```

- [x] **Step 4：实现内容导出**

`DataArchiveService` 注入：

```csharp
internal sealed partial class DataArchiveService(
    OurStoryDbContext db,
    StoragePaths paths,
    ConfigurationStore store,
    ActiveConfiguration configuration,
    ISettingsService settings,
    SiteClock clock) : IDataArchiveService
```

实现要点：

- 日期目录和 front matter 中的日期通过 `clock.ToLocal(moment.MomentDate)` 换算到站点时区。
- YAML 字符串统一双引号并转义反斜杠、双引号和换行。
- 使用 `GeneratedRegex("/uploads/[A-Za-z0-9._%/-]+")` 找本地图片。
- `ObjectKeyFactory.IsSafe` 再次校验路径，避免目录穿越。
- 相同对象键只复制、计数一次。
- `comments.json` 只保留留言内容、作者称呼、回复关系、来源和时间。
- `site.json` 使用显式白名单字段，不直接序列化运行配置。
- 导出根目录的 `README.md` 写明目录结构、数量和缺失图片。

- [x] **Step 5：运行并修复迭代问题**

最终 `DataArchiveServiceTests` 通过 3 个。过程中修复了正则替换 API、测试数据库释放、SQLite 连接池和测试账号外键问题；生产代码与测试代码都以最终提交为准。

- [x] **Step 6：注册服务并回归**

在 `ServiceCollectionExtensions.AddOurStory` 中加入：

```csharp
_ = services.AddScoped<IDataArchiveService, DataArchiveService>();
```

并加入 `using OurStory.Services.Archives;`。全量测试由 487 增至 490，全部通过。

- [x] **Step 7：提交**

```powershell
git add src/OurStory.Services/Archives
git add src/OurStory.Services/ServiceCollectionExtensions.cs
git add tests/OurStory.Tests/DataArchiveServiceTests.cs
git commit -m "✨ 新增内容导出与完整备份服务"
```

## Task 2：完整备份 ZIP

**Files:**
- Modify: `src/OurStory.Services/Archives/Services/DataArchiveService.cs`
- Test: `tests/OurStory.Tests/DataArchiveServiceTests.cs`

- [x] **Step 1：验证 ZIP 内容和数据库一致性**

测试检查：

- 条目包含 `ourstory.db`、`ourstory.json`、`keys/<文件>`、`uploads/<对象键>`、`README.txt`。
- 不包含 `thumbs/`，也不包含备份文件自身。
- 把 `ourstory.db` 从 ZIP 取出后能查询到备份前写入的记录。

- [x] **Step 2：实现 SQLite 在线备份**

核心代码：

```csharp
var source = (SqliteConnection)db.Database.GetDbConnection();
if (source.State != ConnectionState.Open) {
    source.Open();
}
using (var destination = new SqliteConnection($"Data Source={temporaryDatabase}")) {
    destination.Open();
    source.BackupDatabase(destination);
    destination.Close();
    SqliteConnection.ClearPool(destination);
}
```

临时副本必须在 ZIP 完成后删除；`ClearPool` 用于避免 Windows 上文件仍被连接池占用。

- [x] **Step 3：打包数据文件**

用 `ZipArchive.CreateEntryFromFile` 添加：

- 一致性数据库，条目名为 `configuration.Site.DatabaseFileName`。
- `store.FilePath`，条目名为 `ConfigurationStore.FileName`。
- `paths.UploadsRoot` 下全部文件，保持 `uploads/` 前缀。
- `store.DataDirectory/keys` 下全部文件，保持 `keys/` 前缀。

恢复说明写入 `README.txt`，包含停止站点、保留旧目录、解压、启动验证和敏感信息提醒。

- [x] **Step 4：运行并提交**

备份测试通过，全量测试仍为 490 个通过（与 Task 1 共用测试类）。DI 启动验收时发现 `OurStoryConfiguration` 不能单独注入，已改为 `ActiveConfiguration`，并以单独提交 `🐛 修复导出备份服务的运行配置注入` 修正。

## Task 3：后台下载页

**Files:**
- Create: `src/OurStory.Web/Areas/Admin/Pages/Backup.cshtml`
- Create: `src/OurStory.Web/Areas/Admin/Pages/Backup.cshtml.cs`
- Modify: `src/OurStory.Web/Areas/Admin/Pages/Shared/_AdminLayout.cshtml`
- Test: `tests/OurStory.Tests/BackupPageTests.cs`

- [x] **Step 1：先写下载行为测试**

分别调用 `OnPostExportAsync` 和 `OnPostBackupAsync`，断言：

- 返回 `PhysicalFileResult`。
- `ContentType == "application/zip"`。
- 文件名分别以 `cc-our-story-export-`、`cc-our-story-backup-` 开头，以 `.zip` 结尾。

- [x] **Step 2：实现内容导出下载**

导出到系统临时目录后，在临时目录外生成 ZIP，返回：

```csharp
return new PhysicalFileResult(zipPath, "application/zip") {
    FileDownloadName = $"cc-our-story-export-{DateTime.Now:yyyyMMdd-HHmmss}.zip"
};
```

通过 `Response.OnCompleted` 删除 ZIP 和内容目录，避免下载后残留。

- [x] **Step 3：实现完整备份下载**

`archives.BackupAsync(zipPath)` 生成后直接以 `PhysicalFileResult` 返回，响应结束删除临时 ZIP。页面包含两种下载按钮、用途说明、敏感信息警告和服务器命令示例。

- [x] **Step 4：验证并提交**

`BackupPageTests` 通过 2 个，随后用真实登录会话请求 `/admin/backup?handler=Export` 和 `?handler=Backup`，两者均返回可读取 ZIP。

## Task 4：维护命令 `--export`、`--backup`

**Files:**
- Modify: `src/OurStory.Web/Infrastructure/MaintenanceCommand.cs`
- Modify: `src/OurStory.Web/Infrastructure/MaintenanceRunner.cs`
- Test: `tests/OurStory.Tests/MaintenanceCommandTests.cs`

- [x] **Step 1：新增解析测试**

```csharp
Assert.Equal(MaintenanceAction.Export,
    MaintenanceCommand.Parse(["--export", @"D:\backups\export"])!.Action);
Assert.Equal(MaintenanceAction.Backup,
    MaintenanceCommand.Parse(["--backup", @"D:\backups\ourstory.zip"])!.Action);
Assert.Equal(MaintenanceAction.Help,
    MaintenanceCommand.Parse(["--export"])!.Action);
Assert.Equal(MaintenanceAction.Help,
    MaintenanceCommand.Parse(["--backup"])!.Action);
```

另验证路径与 `OutputPath` 一致，且 `StripFrom` 会摘除开关和路径，不把它们交给 Host。

- [x] **Step 2：扩展命令模型**

`MaintenanceAction` 新增 `Export`、`Backup`；`MaintenanceCommand` 第三个可选参数为 `string? OutputPath = null`。有开关无路径时返回 `Help`，有路径时返回对应动作。

- [x] **Step 3：执行命令**

`MaintenanceRunner` 在原有数据库初始化后解析 `IDataArchiveService`，分别调用 `ExportAsync`、`BackupAsync`，打印输出路径、记录数量、备份大小和安全提醒。`--help` 同时列出两条新命令。

- [x] **Step 4：参数测试与实际验收**

`MaintenanceCommandTests` 共 16 个测试通过。随后在本机真实站点数据上执行：

```powershell
dotnet run --project src/OurStory.Web -- --export <临时目录>
dotnet run --project src/OurStory.Web -- --backup <临时ZIP路径>
```

两条命令均正常退出并生成文件；ZIP 中有数据库、配置、密钥和恢复说明。

## Task 5：文档与全量回归

- [x] **Step 1：更新 README**

加入两种 ZIP 的用途、格式、命令、恢复步骤、敏感信息提醒。

- [x] **Step 2：全量测试**

```powershell
dotnet test OurStory.sln
```

最终结果：`Failed: 0, Passed: 497, Total: 497`。本轮在私密模式基础上新增 10 个测试：归档服务 3 个、命令参数 5 个（含两组 Theory 数据）、后台页面 2 个。

- [x] **Step 3：提交**

实际提交顺序：

1. `✨ 新增内容导出与完整备份服务`
2. `✨ 新增后台导出备份下载与命令行入口`
3. `🐛 修复导出备份服务的运行配置注入`
4. README 和总方案状态更新随最终收尾提交。

## 验收清单

- [x] Markdown 文件头与站点记录一致。
- [x] 图片复制到 `media/`，正文链接改为相对路径。
- [x] 没有图片或图片丢失时不中断导出。
- [x] `site.json` 无密钥、口令、邮箱和访客指纹。
- [x] 备份 ZIP 包含一致性数据库、上传、密钥和配置。
- [x] 不包含缩略图，不包含备份文件自身。
- [x] CLI 缺路径时显示帮助，不启动站点。
- [x] 后台两种下载均得到可读取 ZIP。
- [x] 全量 497 个测试通过。
