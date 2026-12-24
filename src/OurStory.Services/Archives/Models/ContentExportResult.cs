// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Archives;

/// <summary>一次内容导出的统计结果</summary>
public sealed record ContentExportResult(
    int MomentCount,
    int AnniversaryCount,
    int CommentCount,
    int MediaCount,
    IReadOnlyList<string> MissingMedia);
