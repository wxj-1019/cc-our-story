// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Tarot;

namespace OurStory.Web.Infrastructure;

/// <summary>
/// 后台补写塔罗占卜的 AI 解读。页面请求从不直接调模型，以免模型响应时间拖慢页面；
/// 抽完牌先给固定牌义，解读在这里写好后由页面轮询取回。
/// </summary>
internal sealed class TarotInterpretationWorker(
    IServiceScopeFactory scopes,
    ILogger<TarotInterpretationWorker> logger) : BackgroundService {
    private static readonly TimeSpan Warmup = TimeSpan.FromSeconds(20);
    private static readonly TimeSpan Interval = TimeSpan.FromSeconds(15);
    private const int Batch = 3;

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken) {
        try {
            await Task.Delay(Warmup, stoppingToken);
        } catch (OperationCanceledException) {
            return;
        }

        while (!stoppingToken.IsCancellationRequested) {
            try {
                await TickAsync(stoppingToken);
            } catch (Exception exception) when (exception is not OperationCanceledException) {
                logger.LogError(exception, "补写塔罗解读时发生异常");
            }

            try {
                await Task.Delay(Interval, stoppingToken);
            } catch (OperationCanceledException) {
                return;
            }
        }
    }

    private async Task TickAsync(CancellationToken cancellationToken) {
        await using var scope = scopes.CreateAsyncScope();
        var interpreter = scope.ServiceProvider.GetRequiredService<ITarotInterpreter>();
        if (!interpreter.IsUsable) {
            return;
        }

        var tarot = scope.ServiceProvider.GetRequiredService<ITarotService>();
        var written = await tarot.RefreshInterpretationsAsync(Batch, cancellationToken);
        if (written > 0) {
            logger.LogInformation("塔罗解读补写了 {Count} 条。", written);
        }
    }
}
