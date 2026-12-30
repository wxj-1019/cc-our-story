// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using OurStory.Services.Archives;
using OurStory.Web.Infrastructure;
using System.IO.Compression;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 导出备份：内容导出（可读 Markdown 和媒体）和完整备份（数据库、上传和密钥）。
/// 两个 ZIP 都在请求期间现写现发，私密内容不进共享缓存。
/// </summary>
public static class ApiV1Backup {
    /// <summary>内容导出：一个装着 Markdown、JSON 和媒体的 ZIP。</summary>
    public static async Task<IResult> ExportAsync(HttpContext context, IDataArchiveService archives, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var directory = Path.Combine(Path.GetTempPath(), $"ourstory-export-{Guid.NewGuid():N}");
        var zipPath = $"{directory}.zip";
        try {
            _ = Directory.CreateDirectory(directory);
            _ = await archives.ExportAsync(directory, context.RequestAborted);
            ZipFile.CreateFromDirectory(directory, zipPath);
            context.Response.Headers.CacheControl = "no-store";
            return Results.File(zipPath, "application/zip",
                $"cc-our-story-export-{DateTime.Now:yyyyMMdd-HHmmss}.zip");
        } finally {
            context.Response.OnCompleted(() => {
                TryDelete(zipPath);
                TryDeleteDirectory(directory);
                return Task.CompletedTask;
            });
        }
    }

    /// <summary>完整备份：数据库、上传、配置和 Data Protection 密钥。只能下载，别往别处传。</summary>
    public static async Task<IResult> BackupAsync(HttpContext context, IDataArchiveService archives, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var directory = Path.Combine(Path.GetTempPath(), $"ourstory-backup-{Guid.NewGuid():N}");
        var zipPath = $"{directory}.zip";
        try {
            _ = Directory.CreateDirectory(directory);
            _ = Directory.CreateDirectory(Path.Combine(directory, "backup"));
            context.Response.Headers.CacheControl = "no-store";
            _ = await archives.BackupAsync(zipPath, context.RequestAborted);
            return Results.File(zipPath, "application/zip",
                $"cc-our-story-backup-{DateTime.Now:yyyyMMdd-HHmmss}.zip");
        } finally {
            // 打包中途失败也要清掉半成品：里面可能已经写入数据库、配置或密钥。
            context.Response.OnCompleted(() => {
                TryDelete(zipPath);
                TryDeleteDirectory(directory);
                return Task.CompletedTask;
            });
        }
    }

    private static void TryDelete(string path) {
        try {
            if (File.Exists(path)) File.Delete(path);
        } catch (IOException) {
            // 临时文件删不掉就留给系统清理
        }
    }

    private static void TryDeleteDirectory(string path) {
        try {
            if (Directory.Exists(path)) Directory.Delete(path, true);
        } catch (IOException) {
            // 同上
        }
    }
}
