// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Globalization;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 地址里的整数参数怎么读。一律按字符串接、在这里转：写成 int 的话，地址里带了非数字会在绑定时就回 400，
/// 给回来的是一段异常文字，而不是约定好的结构化错误。
/// </summary>
public static class ApiV1Params {
    /// <summary>
    /// 页码的上限。再大的页码也是翻过了最后一页；不设上限的话，服务里「(页码 - 1) × 每页条数」会溢出成负数。
    /// </summary>
    public const int MaxPage = 100_000;

    /// <summary>只认一串数字。带正负号、小数点、空白的都不算，交给调用方按「没给」处理。</summary>
    public static int? Number(string? value) =>
        int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var parsed) ? parsed : null;

    /// <summary>页码：读不出来、0、负数都当第 1 页；大得离谱的夹到 <see cref="MaxPage"/>。</summary>
    public static int Page(string? value) => Math.Clamp(Number(value) ?? 1, 1, MaxPage);
}
