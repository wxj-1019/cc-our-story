// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Net;
using System.Text.RegularExpressions;

namespace OurStory.Services.Reviews;

/// <summary>
/// 从渲染好的正文 HTML 里数图片和字数
///
/// 这两样 SQL 里聚合不了（数的是一段文字里某个片段出现的次数、去掉标签后的字符数），
/// 所以写成纯函数，拿到内存里的记录上逐条算
/// </summary>
internal static partial class ReviewHelper {
    /// <summary>
    /// 正文里嵌了几张图：数 <c>&lt;img</c> 出现的次数，封面不算
    /// </summary>
    /// <param name="html">渲染好的正文</param>
    /// <returns>图片张数</returns>
    public static int CountImages(string? html) =>
        string.IsNullOrEmpty(html) ? 0 : ImageTag().Matches(html).Count;

    /// <summary>
    /// 正文字数：去掉标签、还原 HTML 实体之后，不算空白，一个字符算一个字
    /// </summary>
    /// <remarks>
    /// 汉字、字母、数字、标点都各算一个字；图片地址跟着标签一起被去掉了，不计入
    /// </remarks>
    /// <param name="html">渲染好的正文</param>
    /// <returns>字数</returns>
    public static int CountWords(string? html) {
        if (string.IsNullOrWhiteSpace(html)) {
            return 0;
        }

        var text = WebUtility.HtmlDecode(Tags().Replace(html, string.Empty));
        var count = 0;
        foreach (var character in text) {
            if (!char.IsWhiteSpace(character)) {
                count++;
            }
        }

        return count;
    }

    [GeneratedRegex("""<img\b""", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex ImageTag();

    [GeneratedRegex("""<[^>]+>""")]
    private static partial Regex Tags();
}
