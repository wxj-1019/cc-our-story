// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Archives;

/// <summary>通用内容导出和整站完整备份</summary>
public interface IDataArchiveService {
    /// <summary>把记录导出为 Markdown、JSON 和本地图片，供人阅读或迁移到其它软件</summary>
    Task<ContentExportResult> ExportAsync(string destinationDirectory, CancellationToken cancellationToken = default);

    /// <summary>把一致性数据库、上传文件、密钥和配置打成一个可恢复的 ZIP</summary>
    Task<BackupResult> BackupAsync(string zipPath, CancellationToken cancellationToken = default);
}
