// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Search;

/// <summary>
/// 命中片段：纯文本正文里，关键词和它前后各一段
/// </summary>
/// <remarks>
/// 拆成三段交给页面输出：页面原样显示前后两段，只给关键词加高亮。
/// 三段都走 Razor 默认的编码，正文里带 HTML 也不会被当成标签执行
/// </remarks>
/// <param name="Before">关键词前面的那一段，不是正文开头时以省略号起头</param>
/// <param name="Match">命中的那个关键词，按正文里的写法</param>
/// <param name="After">关键词后面的那一段，没到正文结尾时以省略号收尾</param>
public sealed record SearchSnippet(string Before, string Match, string After) {
    /// <summary>
    /// 关键词前后各带多少个字符
    /// </summary>
    public const int Radius = 40;

    /// <summary>
    /// 正文里找不到关键词时用的空片段
    /// </summary>
    public static SearchSnippet None { get; } = new(string.Empty, string.Empty, string.Empty);

    /// <summary>
    /// 从纯文本正文里截出片段
    /// </summary>
    /// <param name="text">去掉标签以后的纯文本正文</param>
    /// <param name="keywords">这次搜索的全部关键词</param>
    /// <returns>出现得最早的那个关键词附近的片段；一个都找不到时返回 <see cref="None"/></returns>
    public static SearchSnippet Around(string? text, IReadOnlyList<string> keywords) {
        if (string.IsNullOrEmpty(text)) {
            return None;
        }

        var index = -1;
        var length = 0;

        foreach (var keyword in keywords) {
            var found = text.IndexOf(keyword, StringComparison.OrdinalIgnoreCase);
            if (found >= 0 && (index < 0 || found < index)) {
                index = found;
                length = keyword.Length;
            }
        }

        if (index < 0) {
            return None;
        }

        // 窗口的边别落在一个表情（代理对）中间
        var start = Math.Max(0, index - Radius);
        if (start > 0 && char.IsLowSurrogate(text[start])) {
            start--;
        }

        var end = Math.Min(text.Length, index + length + Radius);
        if (end < text.Length && char.IsHighSurrogate(text[end - 1])) {
            end++;
        }

        return new SearchSnippet(
            (start > 0 ? "…" : string.Empty) + text[start..index],
            text[index..(index + length)],
            text[(index + length)..end] + (end < text.Length ? "…" : string.Empty));
    }
}
