// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Moments;

namespace OurStory.Services.Reviews;

/// <summary>
/// 提供年度回顾要用的统计
/// </summary>
public interface IAnnualReviewService {
    /// <summary>
    /// 异步获取有记录的年份，从新到旧
    /// </summary>
    /// <remarks>
    /// 这里只按「已发布」过滤，登录成员连草稿一起算，和点点滴滴列表一个口径；
    /// 上锁的记录也算「有记录」，访客点进去看到的是空的
    /// </remarks>
    /// <param name="viewer">当前访问者</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>年份列表；一条记录都没有时为空</returns>
    Task<IReadOnlyList<int>> GetYearsAsync(MomentViewer viewer, CancellationToken cancellationToken = default);

    /// <summary>
    /// 异步统计某一年的点点滴滴、照片、字数、留言、心动、月份分布、心情和最常被翻开的一条
    /// </summary>
    /// <remarks>上锁的记录不计入任何数字，登录成员看到全部。</remarks>
    /// <param name="year">四位数字的年份</param>
    /// <param name="viewer">当前访问者</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>这一年的年度回顾</returns>
    Task<AnnualReview> GetAsync(int year, MomentViewer viewer, CancellationToken cancellationToken = default);

    /// <summary>
    /// 记一次浏览：某条记录的详情页被真正打开了一次，浏览次数加一
    /// </summary>
    /// <param name="momentId">记录编号</param>
    /// <param name="cancellationToken">取消令牌</param>
    /// <returns>表示更新完成的异步任务</returns>
    Task RecordViewAsync(int momentId, CancellationToken cancellationToken = default);
}
