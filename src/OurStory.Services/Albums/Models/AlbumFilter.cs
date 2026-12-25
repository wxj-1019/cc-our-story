// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Albums;

/// <summary>
/// 照片墙的筛选条件；没给的那一项不参与筛选
/// </summary>
/// <param name="Year">照片所属的那一天在哪一年</param>
/// <param name="Mood">所属记录的心情，按原样比较</param>
/// <param name="Location">所属记录的地点，按原样比较</param>
public sealed record AlbumFilter(int? Year = null, string? Mood = null, string? Location = null) {
    /// <summary>什么都不筛</summary>
    public static AlbumFilter None { get; } = new();

    /// <summary>
    /// 把地址里带来的值整理成筛选条件：首尾的空白去掉，空串当作没给
    /// </summary>
    /// <param name="year">地址里的年份；不是整数就是 null</param>
    /// <param name="mood">地址里的心情</param>
    /// <param name="location">地址里的地点</param>
    /// <returns>整理好的筛选条件</returns>
    public static AlbumFilter Parse(int? year, string? mood, string? location) =>
        new(year, Clean(mood), Clean(location));

    private static string? Clean(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
