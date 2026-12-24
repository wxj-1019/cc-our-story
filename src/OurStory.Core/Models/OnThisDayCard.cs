// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Core.Models;

/// <summary>
/// 首页「那年今日」里的一条：往年同一天发生过的点点滴滴
/// </summary>
public class OnThisDayCard {
    /// <summary>
    /// 点滴标题
    /// </summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>
    /// 点滴的 URL 标识
    /// </summary>
    public string Slug { get; init; } = string.Empty;

    /// <summary>
    /// 封面图片地址
    /// </summary>
    /// <remarks>
    /// 没有封面时为空字符串。
    /// </remarks>
    public string CoverUrl { get; init; } = string.Empty;

    /// <summary>
    /// 点滴发生时间
    /// </summary>
    /// <remarks>
    /// 已转换为站点配置的时区。
    /// </remarks>
    public DateTime MomentDate { get; init; }

    /// <summary>
    /// 距今多少年，也就是页面上显示的「N 年前」
    /// </summary>
    public int YearsAgo { get; init; }

    /// <summary>
    /// 点滴详情页地址
    /// </summary>
    public string Url => "/moments/" + Slug;
}
