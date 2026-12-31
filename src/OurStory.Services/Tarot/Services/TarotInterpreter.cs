// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Services.LlmAtmosphere;
using OurStory.Services.Tarot.Helpers;

namespace OurStory.Services.Tarot.Services;

/// <summary>
/// 用站点配置的模型写塔罗解读。优先用塔罗自己的配置；没配就沿用花信小结的通道；都没有就不可用。
/// </summary>
internal sealed class TarotInterpreter(ActiveConfiguration configuration, IResponsesClient client) : ITarotInterpreter {
    /// <summary>解读只有一两百字，再多的输出额度也用不上；这里只是防手改配置时填出天价。</summary>
    private const int MaxOutputTokens = 2048;

    /// <inheritdoc />
    public bool IsUsable => Resolve() is not null;

    /// <inheritdoc />
    public TarotEndpointInfo Describe() {
        var tarot = configuration.Tarot;
        if (tarot.IsConfigured) {
            return new TarotEndpointInfo("tarot", tarot.Model.Trim(), true, tarot.Enabled);
        }

        var cycles = configuration.CycleInsight;
        if (cycles.IsConfigured) {
            return new TarotEndpointInfo("cycles", cycles.Model.Trim(), true, tarot.Enabled && cycles.Enabled);
        }

        return new TarotEndpointInfo("none", string.Empty, false, false);
    }

    /// <inheritdoc />
    public async Task<TarotAiText> WriteAsync(TarotReadingView reading, CancellationToken cancellationToken = default) {
        var endpoint = Resolve();
        if (endpoint is null) {
            return new TarotAiText(string.Empty, false);
        }

        var request = new ResponsesRequest(endpoint, TarotPrompt.Instructions(configuration.Tarot.Tone), TarotPrompt.Input(reading));
        var result = await client.CompleteAsync(request, cancellationToken);
        if (!result.IsSuccess) {
            return new TarotAiText(string.Empty, false);
        }

        var text = TarotPrompt.Clean(result.Text);
        return new TarotAiText(text, text.Length >= TarotPrompt.MinLength);
    }

    private ResponsesEndpoint? Resolve() {
        var tarot = configuration.Tarot;
        if (!tarot.Enabled) {
            return null;
        }

        if (tarot.IsConfigured) {
            return new ResponsesEndpoint("tarot", tarot.BaseUrl, tarot.Model, tarot.ApiKey, Math.Clamp(tarot.MaxOutputTokens, 256, MaxOutputTokens), tarot.TimeoutSeconds);
        }

        var cycles = configuration.CycleInsight;
        return cycles.IsUsable
            ? new ResponsesEndpoint("tarot", cycles.BaseUrl, cycles.Model, cycles.ApiKey, Math.Clamp(cycles.MaxOutputTokens, 256, MaxOutputTokens), cycles.TimeoutSeconds)
            : null;
    }
}
