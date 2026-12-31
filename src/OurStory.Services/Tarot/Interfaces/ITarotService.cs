// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Services.Tarot.Services;

namespace OurStory.Services.Tarot;

/// <summary>
/// 塔罗占卜：洗牌、抽牌、读记录，以及安排 AI 解读
/// </summary>
public interface ITarotService {
    /// <summary>
    /// 塔罗页需要的全部数据：牌阵、牌库、历史、统计
    /// </summary>
    Task<TarotPageModel> GetPageAsync(int userId, int page, CancellationToken cancellationToken = default);

    /// <summary>
    /// 替某个人洗一副牌
    /// </summary>
    Task<TarotShuffleModel> CreateShuffleAsync(int userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 按点选的位置翻开牌并保存这次占卜
    /// </summary>
    Task<TarotReadingView> DrawAsync(
        int userId,
        string? shuffleId,
        string? question,
        TarotSpread spread,
        IReadOnlyList<int> picks,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 读一次占卜；不存在或无权查看时返回空
    /// </summary>
    Task<TarotReadingView?> GetReadingAsync(long id, int userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 给一次占卜重新安排 AI 解读
    /// </summary>
    Task<TarotReadingView> RequestInterpretationAsync(int userId, long id, CancellationToken cancellationToken = default);

    /// <summary>
    /// 首页入口的一句话状态
    /// </summary>
    Task<string> GetHomeStatusAsync(int? userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 后台补写排队中的 AI 解读，返回处理了几条
    /// </summary>
    Task<int> RefreshInterpretationsAsync(int batch, CancellationToken cancellationToken = default);
}

/// <summary>
/// 占卜流程里能预期到的拒绝，带着应该返回的 HTTP 状态码
/// </summary>
public sealed class TarotException(int statusCode, string message) : Exception(message) {
    /// <summary>
    /// 获取应返回的 HTTP 状态码
    /// </summary>
    public int StatusCode { get; } = statusCode;
}
