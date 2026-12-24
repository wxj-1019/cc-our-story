// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;

namespace OurStory.Services.Albums;

/// <summary>照片墙里的一张照片及其所属记录</summary>
public sealed record AlbumPhoto {
    /// <summary>照片来自点点滴滴还是纪念日</summary>
    public SearchSource Source { get; init; }

    /// <summary>所属记录的编号</summary>
    public int SourceId { get; init; }

    /// <summary>所属记录的标题</summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>所属记录的详情地址</summary>
    public string Url { get; init; } = string.Empty;

    /// <summary>原始图片地址</summary>
    public string ImageUrl { get; init; } = string.Empty;

    /// <summary>拍摄或记录日期，点点滴滴已换成站点时区</summary>
    public DateOnly Date { get; init; }

    /// <summary>地点，没有则为空</summary>
    public string Location { get; init; } = string.Empty;

    /// <summary>页面上的来源文字</summary>
    public string SourceName => Source == SearchSource.Anniversary ? "纪念日" : "点点滴滴";
}
