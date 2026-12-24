// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Services.Archives;
using OurStory.Web.Areas.Admin.Pages;
using System.IO.Compression;
using Xunit;

namespace OurStory.Tests;

/// <summary>后台导出与备份下载入口</summary>
public class BackupPageTests {
    [Fact]
    public async Task 后台导出按钮返回内容导出Zip() {
        var page = new BackupModel(new ArchiveStub()) {
            PageContext = new PageContext { HttpContext = new DefaultHttpContext() }
        };

        var result = await page.OnPostExportAsync(default);

        var file = Assert.IsType<PhysicalFileResult>(result);
        Assert.Equal("application/zip", file.ContentType);
        Assert.StartsWith("cc-our-story-export-", file.FileDownloadName);
        Assert.EndsWith(".zip", file.FileDownloadName);
    }

    [Fact]
    public async Task 后台备份按钮返回完整备份Zip() {
        var page = new BackupModel(new ArchiveStub()) {
            PageContext = new PageContext { HttpContext = new DefaultHttpContext() }
        };

        var result = await page.OnPostBackupAsync(default);

        var file = Assert.IsType<PhysicalFileResult>(result);
        Assert.Equal("application/zip", file.ContentType);
        Assert.StartsWith("cc-our-story-backup-", file.FileDownloadName);
        Assert.EndsWith(".zip", file.FileDownloadName);
    }

    private sealed class ArchiveStub : IDataArchiveService {
        public Task<ContentExportResult> ExportAsync(string destinationDirectory, CancellationToken cancellationToken = default) {
            _ = Directory.CreateDirectory(destinationDirectory);
            CreateZip(Path.Combine(destinationDirectory, "export.zip"));
            return Task.FromResult(new ContentExportResult(1, 1, 1, 1, []));
        }

        public Task<BackupResult> BackupAsync(string zipPath, CancellationToken cancellationToken = default) {
            _ = Directory.CreateDirectory(Path.GetDirectoryName(zipPath)!);
            CreateZip(zipPath);
            return Task.FromResult(new BackupResult(zipPath, new FileInfo(zipPath).Length));
        }

        private static void CreateZip(string path) {
            using var archive = ZipFile.Open(path, ZipArchiveMode.Create);
            var entry = archive.CreateEntry("README.txt");
            using var writer = new StreamWriter(entry.Open());
            writer.Write("test");
        }
    }
}
