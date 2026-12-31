// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Text.Json.Serialization;

namespace OurStory.Core.Options;

/// <summary>
/// 表示配置文件中的 <c>Tarot</c> 节点，用于配置塔罗占卜的 AI 解读
/// </summary>
/// <remarks>
/// 没有单独配置时，解读会沿用花信小结（<c>CycleInsight</c>）的模型通道，不必重复填一遍密钥。
/// </remarks>
public class TarotOptions {
    /// <summary>
    /// 获取或设置一个值，指示是否允许为占卜写 AI 解读
    /// </summary>
    public bool Enabled { get; set; } = true;

    /// <summary>
    /// 获取或设置兼容 OpenAI Responses 协议的服务地址
    /// </summary>
    /// <remarks>
    /// 例如 <c>https://api.openai.com/v1</c>。留空表示沿用花信小结的配置。
    /// </remarks>
    public string BaseUrl { get; set; } = string.Empty;

    /// <summary>
    /// 获取或设置模型名称
    /// </summary>
    public string Model { get; set; } = string.Empty;

    /// <summary>
    /// 获取或设置模型服务的 API Key
    /// </summary>
    public string ApiKey { get; set; } = string.Empty;

    /// <summary>
    /// 获取或设置附加在站点统一写作要求之后的语气偏好
    /// </summary>
    public string Tone { get; set; } = "温和、克制，像朋友聊天，不故弄玄虚";

    /// <summary>
    /// 获取或设置单次调用的超时秒数
    /// </summary>
    public int TimeoutSeconds { get; set; } = 45;

    /// <summary>
    /// 获取或设置单次调用允许生成的最大输出 Token 数
    /// </summary>
    public int MaxOutputTokens { get; set; } = 1024;

    /// <summary>
    /// 获取一个值，指示几项必填是否齐全
    /// </summary>
    [JsonIgnore]
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(BaseUrl)
        && !string.IsNullOrWhiteSpace(Model)
        && !string.IsNullOrWhiteSpace(ApiKey);
}
