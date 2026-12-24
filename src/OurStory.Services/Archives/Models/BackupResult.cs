// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Archives;

/// <summary>一次完整备份的结果</summary>
public sealed record BackupResult(string ZipPath, long Bytes);
