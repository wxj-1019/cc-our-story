// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

namespace OurStory.Core.Entities;

/// <summary>
/// 一次塔罗占卜：谁、哪天、问了什么、抽到哪几张牌（含正逆位），以及后台写好的 AI 解读
/// </summary>
public sealed class TarotReading {
    /// <summary>
    /// 获取或设置唯一标识符
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 获取或设置抽牌的人
    /// </summary>
    public int UserId { get; set; }

    /// <summary>
    /// 获取或设置抽牌的人
    /// </summary>
    public User? User { get; set; }

    /// <summary>
    /// 获取或设置抽牌时的角色快照
    /// </summary>
    public UserRole Role { get; set; }

    /// <summary>
    /// 获取或设置抽牌那天（站点时区，形如 2026-01-01），每日次数按它统计
    /// </summary>
    public string Day { get; set; } = string.Empty;

    /// <summary>
    /// 获取或设置用的牌阵
    /// </summary>
    public TarotSpread Spread { get; set; }

    /// <summary>
    /// 获取或设置抽牌时想着的问题；没填就是空串
    /// </summary>
    public string Question { get; set; } = string.Empty;

    /// <summary>
    /// 获取或设置抽到的牌，JSON 数组，按牌阵位置排序：[{"index":0,"reversed":false}]，index 是牌库下标，reversed 表示逆位
    /// </summary>
    public string CardsJson { get; set; } = "[]";

    /// <summary>
    /// 获取或设置 AI 解读的进度
    /// </summary>
    public TarotAiStatus AiStatus { get; set; }

    /// <summary>
    /// 获取或设置 AI 写的解读正文
    /// </summary>
    public string? AiText { get; set; }

    /// <summary>
    /// 获取或设置生成解读时用的提示词版本与牌面的指纹，只做留档：日后想知道哪些解读是旧写法写的，看它就行
    /// </summary>
    public string? AiStamp { get; set; }

    /// <summary>
    /// 获取或设置 AI 解读最近一次写入的时间
    /// </summary>
    public DateTimeOffset? AiUpdatedAt { get; set; }

    /// <summary>
    /// 获取或设置抽牌的时间
    /// </summary>
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
