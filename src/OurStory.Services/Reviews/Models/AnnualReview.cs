// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Services.Reviews;

/// <summary>
/// 某个月记了几条点点滴滴
/// </summary>
/// <param name="Month">月份，1 到 12</param>
/// <param name="Count">这个月的记录条数</param>
public readonly record struct MonthCount(int Month, int Count);

/// <summary>
/// 某种心情在这一年出现了几次
/// </summary>
/// <param name="Mood">心情，没填心情的记录算「日常」</param>
/// <param name="Count">出现的次数</param>
public readonly record struct MoodCount(string Mood, int Count);

/// <summary>
/// 年度回顾里露脸的一条记录
/// </summary>
public class ReviewMoment {
    /// <summary>
    /// 获取或设置记录的标题
    /// </summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>
    /// 获取或设置记录的短名，拼详情页地址用
    /// </summary>
    public string Slug { get; init; } = string.Empty;

    /// <summary>
    /// 获取或设置记录发生的日期，已经换成站点时区
    /// </summary>
    public DateTime MomentDate { get; init; }

    /// <summary>
    /// 获取或设置累计被打开的次数。是这条记录建站以来的总数，不是只算这一年
    /// </summary>
    public int ViewCount { get; init; }

    /// <summary>
    /// 获取详情页地址
    /// </summary>
    public string Url => "/moments/" + Slug;
}

/// <summary>
/// 某一年的年度回顾
/// </summary>
public class AnnualReview {
    /// <summary>
    /// 获取或设置这一年的年份
    /// </summary>
    public int Year { get; init; }

    /// <summary>
    /// 获取或设置这一年的点点滴滴条数
    /// </summary>
    public int MomentCount { get; init; }

    /// <summary>
    /// 获取或设置这一年记录的正文里嵌入的照片张数
    /// </summary>
    public int ImageCount { get; init; }

    /// <summary>
    /// 获取或设置这一年记录的正文字数，去掉标签和空白后的字符数
    /// </summary>
    public int WordCount { get; init; }

    /// <summary>
    /// 获取或设置挂在这一年记录下面的留言条数
    /// </summary>
    public int CommentCount { get; init; }

    /// <summary>
    /// 获取或设置这一年点了几次心动
    /// </summary>
    public int HeartbeatCount { get; init; }

    /// <summary>
    /// 获取或设置这一年抽了几次塔罗牌；只对登录成员统计，访客看到 0
    /// </summary>
    public int TarotCount { get; init; }

    /// <summary>
    /// 获取或设置到当年 12 月 31 日为止相恋第几天；当年年底早于在一起的日子时为 0
    /// </summary>
    public int LoveDays { get; init; }

    /// <summary>
    /// 获取或设置十二个月的记录分布，下标 0 是 1 月
    /// </summary>
    public IReadOnlyList<MonthCount> Months { get; init; } = [];

    /// <summary>
    /// 获取或设置出现最多的三种心情，按条数从多到少
    /// </summary>
    public IReadOnlyList<MoodCount> TopMoods { get; init; } = [];

    /// <summary>
    /// 获取或设置这一年最常被翻开的一条记录；还没有记录被打开过时为 null
    /// </summary>
    public ReviewMoment? MostViewed { get; init; }
}
