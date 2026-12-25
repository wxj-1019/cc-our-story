// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;

namespace OurStory.Services.Albums;

/// <summary>
/// 筛选项的一个取值，以及在其余条件不变的情况下选它还剩几张照片
/// </summary>
/// <param name="Value">地址里带的值</param>
/// <param name="Count">照片张数</param>
public sealed record AlbumCount(string Value, int Count);

/// <summary>
/// 三个筛选各自能选什么
/// </summary>
/// <remarks>
/// 每个下拉只列「换个别的条件也还有照片」的值，免得选到一半剩下一个空页面。
/// 当前选中的那个值哪怕一张也不剩也留着，好让下拉框显示得出它。
/// </remarks>
public sealed record AlbumOptions(
    IReadOnlyList<AlbumCount> Years,
    IReadOnlyList<AlbumCount> Moods,
    IReadOnlyList<AlbumCount> Locations);

/// <summary>照片墙一页的内容</summary>
/// <param name="Items">这一页的照片</param>
/// <param name="Options">筛选下拉的可选值</param>
public sealed record AlbumResult(PagedList<AlbumPhoto> Items, AlbumOptions Options);
