// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Settings;
using OurStory.Services.Storage;
using System.Data;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OurStory.Services.Archives;

/// <summary>
/// 内容导出与完整备份。内容导出使用通用 Markdown 和 JSON；
/// 完整备份使用 SQLite 的在线备份接口，站点运行中也能拿到一致的数据库副本
/// </summary>
internal sealed partial class DataArchiveService(
    OurStoryDbContext db,
    StoragePaths paths,
    ConfigurationStore store,
    ActiveConfiguration configuration,
    ISettingsService settings,
    SiteClock clock) : IDataArchiveService {
    private const string UploadsPrefix = "/uploads/";

    public async Task<ContentExportResult> ExportAsync(string destinationDirectory, CancellationToken cancellationToken = default) {
        ArgumentException.ThrowIfNullOrWhiteSpace(destinationDirectory);
        var root = Path.GetFullPath(destinationDirectory);
        _ = Directory.CreateDirectory(root);

        var copied = new HashSet<string>(StringComparer.Ordinal);
        var missing = new HashSet<string>(StringComparer.Ordinal);

        var moments = await db.Moments.AsNoTracking()
            .OrderBy(moment => moment.MomentDate)
            .ThenBy(moment => moment.Id)
            .ToListAsync(cancellationToken);

        foreach (var moment in moments) {
            var localDate = clock.ToLocal(moment.MomentDate);
            var directory = Path.Combine(root, "moments", localDate.Year.ToString("0000"));
            _ = Directory.CreateDirectory(directory);
            var slug = string.IsNullOrWhiteSpace(moment.Slug) ? $"moment-{moment.Id}" : moment.Slug;
            var path = Path.Combine(directory, $"{localDate.Month:00}-{SafeFileName(slug)}.md");

            var content = RewriteMedia(moment.Content, root, copied, missing);
            var cover = RewriteMediaUrl(moment.CoverUrl, root, copied, missing);
            var lines = new List<string> {
                "---",
                $"title: {Yaml(moment.Title)}",
                $"slug: {Yaml(slug)}",
                $"date: {Yaml(localDate.ToString("yyyy-MM-dd HH:mm:ss"))}",
                $"mood: {Yaml(moment.Mood ?? string.Empty)}",
                $"location: {Yaml(moment.Location ?? string.Empty)}",
                $"status: {moment.Status.ToString().ToLowerInvariant()}",
                $"protected: {(moment.IsProtected ? "true" : "false")}"
            };
            if (!string.IsNullOrWhiteSpace(cover)) {
                lines.Add($"cover: {Yaml(cover)}");
            }
            if (moment.AuthorId is { } authorId) {
                lines.Add($"author_id: {authorId}");
            }
            lines.Add("---");
            lines.Add(string.Empty);
            lines.Add(content);
            lines.Add(string.Empty);

            await File.WriteAllLinesAsync(path, lines, new UTF8Encoding(false), cancellationToken);
        }

        var anniversaries = await db.Anniversaries.AsNoTracking()
            .OrderBy(item => item.AnniversaryDate)
            .ThenBy(item => item.Id)
            .ToListAsync(cancellationToken);
        var anniversaryText = new StringBuilder("# 纪念日\n\n");
        foreach (var item in anniversaries) {
            _ = anniversaryText.Append("## ").AppendLine(item.Title.ReplaceLineEndings(" "))
                .Append("- 日期：").Append(item.AnniversaryDate.ToString("yyyy-MM-dd"))
                .Append("\n- 历法：").Append(item.CalendarType)
                .Append("\n- 每年重复：").Append(item.RepeatYearly ? "是" : "否")
                .Append("- 仅情侣可见：").Append(item.IsPrivate ? "是" : "否")
                .Append("\n\n");
            _ = anniversaryText.AppendLine(RewriteMedia(item.Note, root, copied, missing));
            _ = anniversaryText.AppendLine();
        }
        await File.WriteAllTextAsync(Path.Combine(root, "anniversaries.md"), anniversaryText.ToString(), new UTF8Encoding(false), cancellationToken);

        var comments = await db.Comments.AsNoTracking()
            .OrderBy(comment => comment.CreatedAt)
            .ThenBy(comment => comment.Id)
            .ToListAsync(cancellationToken);
        var commentData = comments.Select(comment => new {
            id = comment.Id,
            momentId = comment.MomentId,
            parentId = comment.ParentId,
            authorId = comment.AuthorId,
            authorName = comment.AuthorName,
            content = comment.Content,
            source = comment.Source.ToString(),
            isApproved = comment.IsApproved,
            createdAt = comment.CreatedAt
        });
        await File.WriteAllTextAsync(
            Path.Combine(root, "comments.json"),
            JsonSerializer.Serialize(commentData, new JsonSerializerOptions { WriteIndented = true }),
            new UTF8Encoding(false),
            cancellationToken);

        // 塔罗占卜记录：谁、哪天、问了什么、抽到什么牌和写好的解读。内部指纹不导出。
        var readings = await db.TarotReadings.AsNoTracking()
            .OrderBy(reading => reading.CreatedAt)
            .ThenBy(reading => reading.Id)
            .ToListAsync(cancellationToken);
        var tarotData = readings.Select(reading => new {
            id = reading.Id,
            userId = reading.UserId,
            role = reading.Role.ToString(),
            day = reading.Day,
            spread = reading.Spread.ToString(),
            question = reading.Question,
            cards = CardsOf(reading.CardsJson),
            aiStatus = reading.AiStatus.ToString(),
            aiText = reading.AiText,
            createdAt = reading.CreatedAt
        });
        await File.WriteAllTextAsync(
            Path.Combine(root, "tarot.json"),
            JsonSerializer.Serialize(tarotData, new JsonSerializerOptions { WriteIndented = true }),
            new UTF8Encoding(false),
            cancellationToken);

        var site = await settings.GetAsync(cancellationToken);
        var safeSite = new {
            siteTitle = site.SiteTitle,
            siteDescription = site.SiteDescription,
            boyName = site.BoyName,
            girlName = site.GirlName,
            loveStartedAt = site.LoveStartedAt,
            homeSentence = site.HomeSentence,
            dailyNote = site.DailyNote,
            colorMode = site.ColorMode,
            momentsPageSize = site.MomentsPageSize
        };
        await File.WriteAllTextAsync(
            Path.Combine(root, "site.json"),
            JsonSerializer.Serialize(safeSite, new JsonSerializerOptions { WriteIndented = true }),
            new UTF8Encoding(false),
            cancellationToken);

        var readme = $"""
            # 心与君 内容导出

            这个目录不依赖 cc-our-story 也能阅读。
            - moments/<年份>/：每条点点滴滴一个 Markdown 文件，文件头记录标题、日期、心情、地点、状态和封面。
            - anniversaries.md：全部纪念日及故事正文。
            - comments.json：留言正文、作者称呼、回复关系和创建时间，不含邮箱和访客指纹。
            - tarot.json：塔罗占卜的问题、牌阵、牌面与正逆位，以及写好的 AI 解读。
            - site.json：站点名称、两个人、在一起的时间和外观设置，不含任何密钥或密码。
            - media/：正文和封面引用的本地图片，Markdown 中的链接已经改为指向这里的相对路径。

            本次导出：点点滴滴 {moments.Count} 条，纪念日 {anniversaries.Count} 条，留言 {comments.Count} 条，塔罗占卜 {readings.Count} 次，图片 {copied.Count} 个文件。
            找不到源文件、因此没能复制的图片：{missing.Count} 个。它们的链接仍保留为 media/ 下的预期位置，方便以后补回。
            外部网址（https://...）保持原样，不属于本次本地媒体复制范围。

            """;
        await File.WriteAllTextAsync(Path.Combine(root, "README.md"), readme, new UTF8Encoding(false), cancellationToken);

        return new ContentExportResult(moments.Count, anniversaries.Count, comments.Count, copied.Count, [.. missing.OrderBy(item => item)]);
    }

    public async Task<BackupResult> BackupAsync(string zipPath, CancellationToken cancellationToken = default) {
        ArgumentException.ThrowIfNullOrWhiteSpace(zipPath);
        var fullPath = Path.GetFullPath(zipPath);
        _ = Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
        if (File.Exists(fullPath)) {
            File.Delete(fullPath);
        }

        var temporaryDatabase = Path.Combine(Path.GetTempPath(), $"ourstory-backup-{Guid.NewGuid():n}.db");
        try {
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

            using var archive = ZipFile.Open(fullPath, ZipArchiveMode.Create);
            archive.CreateEntryFromFile(temporaryDatabase, configuration.Site.DatabaseFileName);
            if (File.Exists(store.FilePath)) {
                archive.CreateEntryFromFile(store.FilePath, ConfigurationStore.FileName);
            }

            AddDirectory(archive, paths.UploadsRoot, "uploads", fullPath, temporaryDatabase);
            AddDirectory(archive, Path.Combine(store.DataDirectory, "keys"), "keys", fullPath, temporaryDatabase);

            var help = archive.CreateEntry("README.txt");
            await using var writer = new StreamWriter(help.Open(), new UTF8Encoding(false));
            await writer.WriteAsync("""
                心与君 完整备份

                ourstory.db 是站点运行中通过 SQLite 在线备份接口生成的一致性副本。
                uploads/ 是上传的原始图片；keys/ 是数据保护密钥；ourstory.json 是运行配置。
                缩略图缓存不在备份中，恢复后会按需要重新生成。

                手动恢复：
                1. 先停止站点，并把当前数据目录改名留作第二份保险。
                2. 新建空的数据目录，把本 ZIP 中的 ourstory.db、ourstory.json、keys/ 和 uploads/ 解压到里面。
                3. 启动站点，确认记录、图片和两个账号的登录状态都正常。
                4. 验证无误之前不要删除改名后的旧数据目录。

                本备份含密码哈希和密钥，请像保护数据库一样保管，不要发送到公开位置。
                """);
        } finally {
            if (File.Exists(temporaryDatabase)) {
                File.Delete(temporaryDatabase);
            }
        }

        return new BackupResult(fullPath, new FileInfo(fullPath).Length);
    }

    private string RewriteMedia(
        string? text,
        string root,
        HashSet<string> copied,
        HashSet<string> missing) {
        if (string.IsNullOrWhiteSpace(text)) {
            return string.Empty;
        }

        return LocalMediaUrl().Replace(text, match => {
            var key = Uri.UnescapeDataString(match.Value[UploadsPrefix.Length..]);
            if (!ObjectKeyFactory.IsSafe(key)) {
                return match.Value;
            }

            var source = Path.Combine(paths.UploadsRoot, key.Replace('/', Path.DirectorySeparatorChar));
            if (!File.Exists(source)) {
                _ = missing.Add(key);
                return "media/" + key;
            }

            var destination = Path.Combine(root, "media", key.Replace('/', Path.DirectorySeparatorChar));
            _ = Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
            if (copied.Add(key)) {
                File.Copy(source, destination, overwrite: true);
            }
            return "media/" + key;
        });
    }

    private string RewriteMediaUrl(
        string? url,
        string root,
        HashSet<string> copied,
        HashSet<string> missing) {
        if (string.IsNullOrWhiteSpace(url)) {
            return string.Empty;
        }

        return RewriteMedia(url, root, copied, missing);
    }

    /// <summary>牌面存的是 JSON 字符串，导出时还原成数组；坏了就按原样留空。</summary>
    private static System.Text.Json.JsonElement? CardsOf(string json) {
        try {
            return System.Text.Json.JsonDocument.Parse(json).RootElement.Clone();
        } catch (System.Text.Json.JsonException) {
            return null;
        }
    }

    private static void AddDirectory(ZipArchive archive, string directory, string prefix, string zipPath, string temporaryDatabase) {
        if (!Directory.Exists(directory)) {
            return;
        }

        foreach (var file in Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories)) {
            var fullName = Path.GetFullPath(file);
            if (fullName.Equals(zipPath, StringComparison.OrdinalIgnoreCase)
                || fullName.Equals(temporaryDatabase, StringComparison.OrdinalIgnoreCase)) {
                continue;
            }

            var relative = Path.GetRelativePath(directory, fullName).Replace('\\', '/');
            archive.CreateEntryFromFile(fullName, $"{prefix}/{relative}");
        }
    }

    private static string SafeFileName(string slug) {
        var cleaned = InvalidFileCharacters().Replace(slug, "-").Trim('-', '.', ' ');
        return cleaned.Length > 0 ? cleaned : "moment";
    }

    private static string Yaml(string? value) =>
        "\"" + (value ?? string.Empty)
            .Replace("\\", "\\\\")
            .Replace("\"", "\\\"")
            .Replace("\r", " ")
            .Replace("\n", " ") + "\"";

    [GeneratedRegex("/uploads/[A-Za-z0-9._%/-]+", RegexOptions.CultureInvariant)]
    private static partial Regex LocalMediaUrl();

    [GeneratedRegex("[<>:\"/\\\\|?*\\r\\n]+", RegexOptions.CultureInvariant)]
    private static partial Regex InvalidFileCharacters();
}
