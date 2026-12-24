// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;

namespace OurStory.Services.Search;

/// <summary>
/// 搜索结果里的一条，点点滴滴和纪念日排在一起
/// </summary>
public sealed record SearchHit {
    /// <summary>记录编号</summary>
    public int Id { get; init; }

    /// <summary>来自点点滴滴还是纪念日</summary>
    public SearchSource Source { get; init; }

    /// <summary>标题</summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>点进去的地址</summary>
    public string Url { get; init; } = string.Empty;

    /// <summary>正文里的命中片段；正文里没有命中时 <see cref="SearchSnippet.Match"/> 是空串</summary>
    public SearchSnippet Snippet { get; init; } = SearchSnippet.None;

    /// <summary>没有命中片段时显示的摘要；对当前访问者上锁的记录固定是一句提示</summary>
    public string Excerpt { get; init; } = string.Empty;

    /// <summary>封面图地址；上锁时是空串</summary>
    public string CoverUrl { get; init; } = string.Empty;

    /// <summary>心情；纪念日是空串</summary>
    public string Mood { get; init; } = string.Empty;

    /// <summary>地点；没有就是空串</summary>
    public string Location { get; init; } = string.Empty;

    /// <summary>纪念日的分类；点点滴滴是 null</summary>
    public AnniversaryKind? Kind { get; init; }

    /// <summary>记录的日期，点点滴滴已经换成站点时区</summary>
    public DateOnly Date { get; init; }

    /// <summary>点点滴滴发生在相恋后的第几天；为 0 时不显示</summary>
    public int LoveDay { get; init; }

    /// <summary>点点滴滴有没有设访问密码</summary>
    public bool IsProtected { get; init; }

    /// <summary>对当前访问者是否还锁着</summary>
    public bool IsLocked { get; init; }

    /// <summary>纪念日是否仅情侣可见；访客搜不到这样的纪念日，所以只有登录成员会拿到 true</summary>
    public bool IsPrivate { get; init; }

    /// <summary>作者显示名称</summary>
    public string AuthorName { get; init; } = string.Empty;

    /// <summary>卡片上来源标记的文字</summary>
    public string SourceName => Source == SearchSource.Anniversary ? "纪念日" : "点点滴滴";

    /// <summary>来源标记用的图标名</summary>
    public string SourceIcon => Source == SearchSource.Anniversary ? "calendar-heart" : "camera";

    /// <summary>卡片右下角那句提示</summary>
    public string ActionHint => IsLocked
        ? "输入密码打开"
        : Source == SearchSource.Anniversary ? "查看这个日子" : "查看这段回忆";
}
