// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Archives;
using OurStory.Services.Settings;
using OurStory.Services.Storage;
using System.IO.Compression;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>内容导出和完整备份的文件级行为</summary>
public class DataArchiveServiceTests {
    [Fact]
    public async Task 内容导出包含Markdown图片和通用数据() {
        var root = TempRoot();
        DataArchiveService? service = null;
        OurStoryDbContext? db = null;
        StoragePaths? paths = null;
        try {
            (service, db, paths) = await Service(root);
            var moment = new Moment {
                Title = "第一次旅行",
                Slug = "first-trip",
                Content = "开头\n\n![照片](/uploads/ourstory/public/2026/08/abc.png)\n\n结尾",
                ContentHtml = string.Empty,
                CoverUrl = "/uploads/ourstory/public/2026/08/abc.png",
                MomentDate = new DateTimeOffset(2024, 5, 20, 12, 0, 0, TimeSpan.Zero),
                Mood = "开心",
                Location = "青岛",
                Password = "secret",
                Status = MomentStatus.Draft,
                AuthorId = 1
            };
            db.Moments.Add(moment);
            db.Anniversaries.Add(new Anniversary {
                Title = "第一次见面",
                AnniversaryDate = new DateOnly(2024, 5, 20),
                Note = "![海](/uploads/ourstory/public/2026/08/def.jpg)",
                NoteHtml = string.Empty
            });
            db.Comments.Add(new Comment {
                Moment = moment,
                AuthorName = "路过的朋友",
                AuthorMail = "private@example.com",
                VisitorHash = "private-hash",
                Content = "真好",
                CreatedAt = new DateTimeOffset(2024, 5, 21, 1, 0, 0, TimeSpan.Zero)
            });
            db.TarotReadings.Add(new TarotReading {
                UserId = 1,
                Role = UserRole.Boy,
                Day = "2026-12-30",
                Spread = TarotSpread.Timeline,
                Question = "新的一年会怎么走？",
                CardsJson = "[{\"index\":0,\"reversed\":false},{\"index\":17,\"reversed\":true}]",
                AiStatus = TarotAiStatus.Ready,
                AiText = "愚者开了个轻快的头，星星逆位提醒先照顾好自己。",
                AiStamp = "internal-stamp",
                CreatedAt = new DateTimeOffset(2026, 12, 30, 12, 0, 0, TimeSpan.Zero)
            });
            _ = await db.SaveChangesAsync();
            Write(paths.UploadsRoot, "ourstory/public/2026/08/abc.png", [1, 2, 3]);
            Write(paths.UploadsRoot, "ourstory/public/2026/08/def.jpg", [4, 5, 6]);
            var destination = Path.Combine(root, "export");

            var result = await service.ExportAsync(destination);

            var markdown = File.ReadAllText(Path.Combine(destination, "moments", "2024", "05-first-trip.md"));
            Assert.Contains("title: \"第一次旅行\"", markdown);
            Assert.Contains("mood: \"开心\"", markdown);
            Assert.Contains("location: \"青岛\"", markdown);
            Assert.Contains("status: draft", markdown);
            Assert.Contains("protected: true", markdown);
            Assert.Contains("cover: \"media/ourstory/public/2026/08/abc.png\"", markdown);
            Assert.Contains("](media/ourstory/public/2026/08/abc.png)", markdown);
            Assert.DoesNotContain("/uploads/", markdown);
            Assert.True(File.Exists(Path.Combine(destination, "media", "ourstory", "public", "2026", "08", "abc.png")));
            Assert.True(File.Exists(Path.Combine(destination, "media", "ourstory", "public", "2026", "08", "def.jpg")));

            var anniversaries = File.ReadAllText(Path.Combine(destination, "anniversaries.md"));
            Assert.Contains("第一次见面", anniversaries);
            Assert.Contains("](media/ourstory/public/2026/08/def.jpg)", anniversaries);

            var comments = JsonDocument.Parse(File.ReadAllText(Path.Combine(destination, "comments.json")));
            Assert.Equal("路过的朋友", comments.RootElement[0].GetProperty("authorName").GetString());
            Assert.Equal("真好", comments.RootElement[0].GetProperty("content").GetString());
            Assert.False(comments.RootElement[0].TryGetProperty("authorMail", out _));
            Assert.False(comments.RootElement[0].TryGetProperty("visitorHash", out _));

            // 塔罗占卜：问题、牌阵、牌面与正逆位、写好的解读；内部指纹不导出
            var tarot = JsonDocument.Parse(File.ReadAllText(Path.Combine(destination, "tarot.json")));
            var reading = Assert.Single(tarot.RootElement.EnumerateArray());
            Assert.Equal("新的一年会怎么走？", reading.GetProperty("question").GetString());
            Assert.Equal("Timeline", reading.GetProperty("spread").GetString());
            Assert.Equal("Boy", reading.GetProperty("role").GetString());
            Assert.Equal(2, reading.GetProperty("cards").GetArrayLength());
            Assert.Equal(17, reading.GetProperty("cards")[1].GetProperty("index").GetInt32());
            Assert.True(reading.GetProperty("cards")[1].GetProperty("reversed").GetBoolean());
            Assert.Equal("Ready", reading.GetProperty("aiStatus").GetString());
            Assert.Contains("星星逆位", reading.GetProperty("aiText").GetString(), StringComparison.Ordinal);
            Assert.False(reading.TryGetProperty("aiStamp", out _));
            Assert.Contains("塔罗占卜 1 次", File.ReadAllText(Path.Combine(destination, "README.md")), StringComparison.Ordinal);

            var site = File.ReadAllText(Path.Combine(destination, "site.json"));
            // JSON 里的中文是转义存的，解析后再和出厂默认的站点名比。
            Assert.Equal(
                new SiteSettings().SiteTitle,
                JsonDocument.Parse(site).RootElement.GetProperty("siteTitle").GetString());
            Assert.DoesNotContain("Password", site, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("Secret", site, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("Vapid", site, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("AccessKey", site, StringComparison.OrdinalIgnoreCase);
            Assert.True(File.Exists(Path.Combine(destination, "README.md")));
            Assert.Equal(1, result.MomentCount);
            Assert.Equal(1, result.AnniversaryCount);
            Assert.Equal(1, result.CommentCount);
            Assert.Equal(2, result.MediaCount);
            Assert.Empty(result.MissingMedia);
        } finally {
            if (db is not null) {
                await db.DisposeAsync();
            }
            SqliteConnection.ClearAllPools();
            Delete(root);
        }
    }

    [Fact]
    public async Task 没有图片或文件丢失也不中断导出() {
        var root = TempRoot();
        DataArchiveService? service = null;
        OurStoryDbContext? db = null;
        try {
            (service, db, _) = await Service(root);
            db.Moments.Add(new Moment {
                Title = "没有图片",
                Slug = "plain",
                Content = "外部 ![图](https://example.com/a.png)，丢失 ![图](/uploads/ourstory/public/2026/08/missing.png)",
                ContentHtml = string.Empty,
                MomentDate = new DateTimeOffset(2024, 5, 20, 12, 0, 0, TimeSpan.Zero),
                Status = MomentStatus.Published,
                AuthorId = 1
            });
            _ = await db.SaveChangesAsync();
            var destination = Path.Combine(root, "export");

            var result = await service.ExportAsync(destination);

            var markdown = File.ReadAllText(Path.Combine(destination, "moments", "2024", "05-plain.md"));
            Assert.Contains("https://example.com/a.png", markdown);
            Assert.Contains("](media/ourstory/public/2026/08/missing.png)", markdown);
            Assert.Single(result.MissingMedia);
            Assert.Equal(0, result.MediaCount);
        } finally {
            if (db is not null) {
                await db.DisposeAsync();
            }
            SqliteConnection.ClearAllPools();
            Delete(root);
        }
    }

    [Fact]
    public async Task 完整备份包含一致数据库上传目录密钥和配置() {
        var root = TempRoot();
        DataArchiveService? service = null;
        OurStoryDbContext? db = null;
        StoragePaths? paths = null;
        try {
            (service, db, paths) = await Service(root);
            db.Moments.Add(new Moment {
                Title = "备份里的记录",
                Slug = "backup-moment",
                Content = "正文",
                ContentHtml = string.Empty,
                MomentDate = new DateTimeOffset(2024, 5, 20, 12, 0, 0, TimeSpan.Zero),
                Status = MomentStatus.Published,
                AuthorId = 1
            });
            _ = await db.SaveChangesAsync();
            Write(paths.UploadsRoot, "ourstory/public/2026/08/abc.png", [1, 2, 3]);
            Write(Path.Combine(root, "keys"), "key.xml", "<key />");
            File.WriteAllText(Path.Combine(root, "ourstory.json"), "{\"Site\":{\"DatabaseFileName\":\"ourstory.db\"}}");
            Write(Path.Combine(root, "thumbs"), "ignored.webp", [9]);
            var zipPath = Path.Combine(root, "backups", "ourstory.zip");

            var result = await service.BackupAsync(zipPath);

            Assert.True(File.Exists(result.ZipPath));
            Assert.True(result.Bytes > 0);
            using var archive = ZipFile.OpenRead(result.ZipPath);
            var names = archive.Entries.Select(entry => entry.FullName).ToList();
            Assert.Contains("ourstory.db", names);
            Assert.Contains("ourstory.json", names);
            Assert.Contains("keys/key.xml", names);
            Assert.Contains("uploads/ourstory/public/2026/08/abc.png", names);
            Assert.Contains("README.txt", names);
            Assert.DoesNotContain(names, name => name.StartsWith("thumbs/", StringComparison.Ordinal));
            Assert.DoesNotContain(names, name => name.StartsWith("backups/", StringComparison.Ordinal));

            var restored = Path.Combine(root, "restored.db");
            archive.GetEntry("ourstory.db")!.ExtractToFile(restored);
            using var connection = new SqliteConnection($"Data Source={restored}");
            connection.Open();
            using var command = connection.CreateCommand();
            command.CommandText = "SELECT COUNT(*) FROM moments";
            Assert.Equal(1L, (long)command.ExecuteScalar()!);
        } finally {
            if (db is not null) {
                await db.DisposeAsync();
            }
            SqliteConnection.ClearAllPools();
            Delete(root);
        }
    }

    private static async Task<(DataArchiveService Service, OurStoryDbContext Db, StoragePaths Paths)> Service(string root) {
        var store = new ConfigurationStore(root);
        var configuration = new OurStoryConfiguration();
        var paths = new StoragePaths(Path.Combine(root, "uploads"), Path.Combine(root, "thumbs"), "/uploads");
        var db = new OurStoryDbContext(new DbContextOptionsBuilder<OurStoryDbContext>()
            .UseSqlite($"Data Source={Path.Combine(root, "ourstory.db")}")
            .Options);
        await db.Database.EnsureCreatedAsync();
        var relationship = new CoupleRelationship { IsActive = true };
        db.CoupleRelationships.Add(relationship);
        db.Users.Add(new User {
            UserName = "boy",
            Role = UserRole.Boy,
            PasswordHash = "test",
            CoupleRelationship = relationship
        });
        _ = await db.SaveChangesAsync();
        var settings = new SettingsService(db, new MemoryCache(new MemoryCacheOptions()));
        var active = new ActiveConfiguration(store, configuration);
        var clock = new SiteClock(active);
        return (new DataArchiveService(db, paths, store, active, settings, clock), db, paths);
    }

    private static string TempRoot() {
        var root = Path.Combine(Path.GetTempPath(), "ourstory-archive-" + Guid.NewGuid().ToString("n"));
        _ = Directory.CreateDirectory(root);
        return root;
    }

    private static void Write(string directory, string relative, byte[] content) {
        var path = Path.Combine(directory, relative.Replace('/', Path.DirectorySeparatorChar));
        _ = Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, content);
    }

    private static void Write(string directory, string relative, string content) =>
        Write(directory, relative, System.Text.Encoding.UTF8.GetBytes(content));

    private static void Delete(string root) {
        if (Directory.Exists(root)) {
            Directory.Delete(root, recursive: true);
        }
    }
}
