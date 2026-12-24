// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Services.Archives;
using System.IO.Compression;

namespace OurStory.Web.Areas.Admin.Pages;

/// <summary>后台的通用内容导出和完整备份下载入口</summary>
public class BackupModel(IDataArchiveService archives) : PageModel {
    /// <summary>导出 Markdown、JSON 和本地图片，打包成 ZIP 下载</summary>
    public async Task<IActionResult> OnPostExportAsync(CancellationToken cancellationToken) {
        var contentRoot = Path.Combine(Path.GetTempPath(), $"ourstory-content-{Guid.NewGuid():n}");
        var zipPath = Path.Combine(Path.GetTempPath(), $"ourstory-export-{Guid.NewGuid():n}.zip");
        try {
            _ = await archives.ExportAsync(contentRoot, cancellationToken);
            ZipFile.CreateFromDirectory(contentRoot, zipPath);
        } catch {
            DeleteDirectory(contentRoot);
            DeleteFile(zipPath);
            throw;
        }

        DeleteAfterResponse(contentRoot, zipPath);
        return Download(zipPath, "export");
    }

    /// <summary>生成含一致性数据库、上传、密钥和配置的完整备份 ZIP</summary>
    public async Task<IActionResult> OnPostBackupAsync(CancellationToken cancellationToken) {
        var zipPath = Path.Combine(Path.GetTempPath(), $"ourstory-backup-{Guid.NewGuid():n}.zip");
        try {
            _ = await archives.BackupAsync(zipPath, cancellationToken);
        } catch {
            DeleteFile(zipPath);
            throw;
        }

        DeleteAfterResponse(null, zipPath);
        return Download(zipPath, "backup");
    }

    private PhysicalFileResult Download(string zipPath, string kind) {
        var stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss");
        return new PhysicalFileResult(zipPath, "application/zip") {
            FileDownloadName = $"cc-our-story-{kind}-{stamp}.zip"
        };
    }

    private void DeleteAfterResponse(string? contentRoot, string zipPath) {
        Response.OnCompleted(() => {
            DeleteFile(zipPath);
            if (contentRoot is not null) {
                DeleteDirectory(contentRoot);
            }
            return Task.CompletedTask;
        });
    }

    private static void DeleteFile(string path) {
        try {
            if (System.IO.File.Exists(path)) {
                System.IO.File.Delete(path);
            }
        } catch (IOException) {
            // 响应已经发出，临时文件清不掉不影响下载结果
        } catch (UnauthorizedAccessException) {
        }
    }

    private static void DeleteDirectory(string path) {
        try {
            if (Directory.Exists(path)) {
                Directory.Delete(path, recursive: true);
            }
        } catch (IOException) {
        } catch (UnauthorizedAccessException) {
        }
    }
}
