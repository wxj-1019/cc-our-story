// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;

namespace OurStory.Services.Tarot;

/// <summary>
/// 模型写的解读：成功时带正文，失败时只有空串（页面照常显示固定牌义）
/// </summary>
public sealed record TarotAiText(string Text, bool Success);

/// <summary>
/// 当前可用的模型通道：用的是哪套配置、哪个模型、有没有密钥
/// </summary>
public sealed record TarotEndpointInfo(string Source, string Model, bool HasApiKey, bool IsUsable);

/// <summary>
/// 用站点配置的模型给一次占卜写一段解读。页面请求从不直接调它，只由后台任务和管理员的试写调用。
/// </summary>
public interface ITarotInterpreter {
    /// <summary>
    /// 现在有没有可用的模型通道
    /// </summary>
    bool IsUsable { get; }

    /// <summary>
    /// 描述当前通道：<c>tarot</c>（塔罗自己的配置）、<c>cycles</c>（沿用花信小结）或 <c>none</c>
    /// </summary>
    TarotEndpointInfo Describe();

    /// <summary>
    /// 为一次占卜写解读，不落库
    /// </summary>
    Task<TarotAiText> WriteAsync(TarotReadingView reading, CancellationToken cancellationToken = default);
}
