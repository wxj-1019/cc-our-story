// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.

using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Services.LlmAtmosphere;
using OurStory.Services.Tarot;
using OurStory.Services.Tarot.Helpers;
using OurStory.Services.Tarot.Models;
using OurStory.Services.Tarot.Services;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 塔罗的 AI 解读：用哪套模型通道、提示词里带什么、模型输出怎么整理
/// </summary>
public sealed class TarotInterpreterTests {
    private const string ModelText = "愚者在过去的位置正位，说明这件事有一个轻快的开头；星星落在现在，是靠得住的希望；太阳逆位在未来，提醒你们别把热情一下子用完。先别急着定结论，把想做的事拆成几小步，一步一步来。牌面只是一面镜子，怎么选仍在你们手里。";

    [Fact]
    public async Task 模型写好时去掉排版符号并带上牌阵问题和每张牌的牌义() {
        var interpreter = Interpreter(
            out var client,
            new OurStoryConfiguration {
                Tarot = new TarotOptions {
                    BaseUrl = "https://tarot.example.com/v1",
                    Model = "tarot-model",
                    ApiKey = "sk-tarot",
                    Tone = "温和一点",
                    TimeoutSeconds = 9,
                    MaxOutputTokens = 4096
                }
            },
            ResponsesResult.Success("## 解读\n\n- **愚者**在「过去」，`正位`。\n> " + ModelText));

        var result = await interpreter.WriteAsync(Reading(TarotSpread.Timeline, "接下来会怎么走？", [new(0, false), new(17, false), new(19, true)]));

        Assert.True(result.Success);
        Assert.Equal("解读愚者在「过去」，正位。" + ModelText, result.Text);

        var request = Assert.Single(client.Requests);
        Assert.Equal("tarot", request.Endpoint.Label);
        Assert.Equal("tarot-model", request.Endpoint.Model);
        Assert.Equal("sk-tarot", request.Endpoint.ApiKey);
        Assert.Equal(9, request.Endpoint.TimeoutSeconds);
        // 输出上限压在解读用得着的范围内
        Assert.Equal(2048, request.Endpoint.MaxOutputTokens);
        Assert.Empty(request.Images);
        Assert.Contains("附加语气：温和一点", request.Instructions, StringComparison.Ordinal);
        Assert.Contains("牌阵：时间之流", request.Text, StringComparison.Ordinal);
        Assert.Contains("<<<", request.Text, StringComparison.Ordinal);
        Assert.Contains("接下来会怎么走？", request.Text, StringComparison.Ordinal);
        Assert.Contains("上面尖括号里是抽牌的人写的话", request.Text, StringComparison.Ordinal);
        Assert.Contains("- 过去：愚者（正位）；关键词：新的开始", request.Text, StringComparison.Ordinal);
        Assert.Contains("- 未来：太阳（逆位）；关键词：", request.Text, StringComparison.Ordinal);
        Assert.Contains("感情向牌义：", request.Text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task 没写问题时告诉模型只是想看看提示() {
        var interpreter = Interpreter(out var client, Configured(), ResponsesResult.Success(ModelText));

        await interpreter.WriteAsync(Reading(TarotSpread.Single, "   ", [new(2, false)]));

        var text = Assert.Single(client.Requests).Text;
        Assert.Contains("（没有写问题，抽牌的人只是想看看提示）", text, StringComparison.Ordinal);
        Assert.DoesNotContain("<<<", text, StringComparison.Ordinal);
        Assert.Contains("牌阵：一牌", text, StringComparison.Ordinal);
        Assert.Contains("- 此刻：女祭司（正位）", text, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(ResponsesFailure.Unreachable)]
    [InlineData(ResponsesFailure.Unauthorized)]
    [InlineData(ResponsesFailure.Rejected)]
    [InlineData(ResponsesFailure.Empty)]
    public async Task 模型没写出来时不算成功(ResponsesFailure failure) {
        var interpreter = Interpreter(out _, Configured(), ResponsesResult.Failed(failure));

        var result = await interpreter.WriteAsync(Reading(TarotSpread.Single, string.Empty, [new(0, false)]));

        Assert.False(result.Success);
        Assert.Equal(string.Empty, result.Text);
    }

    [Fact]
    public async Task 模型写得太短时当作没写成() {
        var interpreter = Interpreter(out _, Configured(), ResponsesResult.Success("好的。"));

        var result = await interpreter.WriteAsync(Reading(TarotSpread.Single, string.Empty, [new(0, false)]));

        Assert.False(result.Success);
    }

    [Fact]
    public async Task 没有可用通道时不调模型() {
        var interpreter = Interpreter(out var client, new OurStoryConfiguration(), ResponsesResult.Success(ModelText));

        var result = await interpreter.WriteAsync(Reading(TarotSpread.Single, string.Empty, [new(0, false)]));

        Assert.False(result.Success);
        Assert.Empty(client.Requests);
    }

    [Fact]
    public async Task 没有单独配置时沿用花信小结的通道() {
        var interpreter = Interpreter(
            out var client,
            new OurStoryConfiguration {
                CycleInsight = new CycleInsightOptions {
                    Enabled = true,
                    BaseUrl = "https://cycles.example.com/v1",
                    Model = "cycle-model",
                    ApiKey = "sk-cycles",
                    TimeoutSeconds = 12,
                    MaxOutputTokens = 100
                }
            },
            ResponsesResult.Success(ModelText));

        var result = await interpreter.WriteAsync(Reading(TarotSpread.Single, string.Empty, [new(0, false)]));

        Assert.True(result.Success);
        var endpoint = Assert.Single(client.Requests).Endpoint;
        Assert.Equal("tarot", endpoint.Label);
        Assert.Equal("https://cycles.example.com/v1", endpoint.BaseUrl);
        Assert.Equal("cycle-model", endpoint.Model);
        Assert.Equal("sk-cycles", endpoint.ApiKey);
        Assert.Equal(12, endpoint.TimeoutSeconds);
        // 花信的输出上限对解读来说太小，抬到最低档
        Assert.Equal(256, endpoint.MaxOutputTokens);
    }

    [Fact]
    public void 通道描述跟着配置走() {
        var none = Interpreter(out _, new OurStoryConfiguration());
        Assert.False(none.IsUsable);
        Assert.Equal(new TarotEndpointInfo("none", string.Empty, false, false), none.Describe());

        var cycles = Interpreter(out _, new OurStoryConfiguration {
            CycleInsight = new CycleInsightOptions { Enabled = true, BaseUrl = "https://example.com/v1", Model = "cycle-model", ApiKey = "sk-cycles" }
        });
        Assert.True(cycles.IsUsable);
        Assert.Equal(new TarotEndpointInfo("cycles", "cycle-model", true, true), cycles.Describe());

        // 花信小结自己关着就不能沿用
        var cyclesOff = Interpreter(out _, new OurStoryConfiguration {
            CycleInsight = new CycleInsightOptions { BaseUrl = "https://example.com/v1", Model = "cycle-model", ApiKey = "sk-cycles" }
        });
        Assert.False(cyclesOff.IsUsable);
        Assert.Equal(("cycles", false), (cyclesOff.Describe().Source, cyclesOff.Describe().IsUsable));

        // 两套都配了：用塔罗自己的
        var both = Interpreter(out _, new OurStoryConfiguration {
            Tarot = new TarotOptions { BaseUrl = "https://tarot.example.com/v1", Model = "tarot-model", ApiKey = "sk-tarot" },
            CycleInsight = new CycleInsightOptions { Enabled = true, BaseUrl = "https://example.com/v1", Model = "cycle-model", ApiKey = "sk-cycles" }
        });
        Assert.Equal(new TarotEndpointInfo("tarot", "tarot-model", true, true), both.Describe());

        // 塔罗总开关关着，配了也不用
        var off = Interpreter(out _, new OurStoryConfiguration {
            Tarot = new TarotOptions { Enabled = false, BaseUrl = "https://tarot.example.com/v1", Model = "tarot-model", ApiKey = "sk-tarot" }
        });
        Assert.False(off.IsUsable);
        Assert.Equal(("tarot", false), (off.Describe().Source, off.Describe().IsUsable));

        // 塔罗只填了一半：当作没配，沿用花信小结
        var half = Interpreter(out _, new OurStoryConfiguration {
            Tarot = new TarotOptions { BaseUrl = "https://tarot.example.com/v1", Model = "tarot-model" },
            CycleInsight = new CycleInsightOptions { Enabled = true, BaseUrl = "https://example.com/v1", Model = "cycle-model", ApiKey = "sk-cycles" }
        });
        Assert.Equal(new TarotEndpointInfo("cycles", "cycle-model", true, true), half.Describe());
    }

    [Fact]
    public void 提示词只在有语气偏好时附加并且不超过两百字() {
        Assert.DoesNotContain("附加语气", TarotPrompt.Instructions(null!), StringComparison.Ordinal);
        Assert.DoesNotContain("附加语气", TarotPrompt.Instructions("   "), StringComparison.Ordinal);
        Assert.EndsWith("附加语气：温和、克制", TarotPrompt.Instructions("  温和、克制  "), StringComparison.Ordinal);
        Assert.Contains("不预言", TarotPrompt.Instructions(string.Empty), StringComparison.Ordinal);
        Assert.Equal(200, TarotPrompt.Instructions(new string('温', 300)).Split('：').Last().Length);
    }

    [Fact]
    public void 输出去掉标题列表引用和强调符号合并成一段并截断() {
        Assert.Equal(string.Empty, TarotPrompt.Clean(null));
        Assert.Equal(string.Empty, TarotPrompt.Clean("  \n  "));

        var cleaned = TarotPrompt.Clean("# 标题\r\n\r\n- **粗体** 和 `代码`\r\n> “引用”\r\n•结尾");
        Assert.Equal("标题粗体 和 代码“引用”结尾", cleaned);
        Assert.Equal("整段被引号包起来", TarotPrompt.Clean("“整段被引号包起来”"));

        var longText = TarotPrompt.Clean(new string('长', TarotPrompt.MaxLength + 50));
        Assert.Equal(TarotPrompt.MaxLength, longText.Length);
    }

    [Fact]
    public void 指纹跟着提示词版本牌阵和牌面变() {
        var stamp = TarotPrompt.Stamp(Reading(TarotSpread.Timeline, "[{\"index\":0,\"reversed\":false}]"));

        Assert.Equal(64, stamp.Length);
        Assert.Equal(stamp, TarotPrompt.Stamp(Reading(TarotSpread.Timeline, "[{\"index\":0,\"reversed\":false}]")));
        Assert.NotEqual(stamp, TarotPrompt.Stamp(Reading(TarotSpread.Timeline, "[{\"index\":1,\"reversed\":false}]")));
        Assert.NotEqual(stamp, TarotPrompt.Stamp(Reading(TarotSpread.Timeline, "[{\"index\":0,\"reversed\":true}]")));
        Assert.NotEqual(stamp, TarotPrompt.Stamp(Reading(TarotSpread.Single, "[{\"index\":0,\"reversed\":false}]")));
        // 问题不进指纹：它不是牌面事实
        var asked = Reading(TarotSpread.Timeline, "[{\"index\":0,\"reversed\":false}]");
        asked.Question = "换了问题";
        Assert.Equal(stamp, TarotPrompt.Stamp(asked));
    }

    [Fact]
    public void 牌阵名和正逆位的写法() {
        Assert.Equal("一牌", TarotPrompt.SpreadName(TarotSpread.Single));
        Assert.Equal("时间之流", TarotPrompt.SpreadName(TarotSpread.Timeline));
        Assert.Equal("心与君", TarotPrompt.SpreadName(TarotSpread.Us));
        Assert.Equal("42", TarotPrompt.SpreadName((TarotSpread)42));
    }

    /// <summary>只配了塔罗自己的通道。</summary>
    private static OurStoryConfiguration Configured() => new() {
        Tarot = new TarotOptions {
            BaseUrl = "https://tarot.example.com/v1",
            Model = "tarot-model",
            ApiKey = "sk-tarot"
        }
    };

    private static TarotReading Reading(TarotSpread spread, string cardsJson) => new() {
        Spread = spread,
        CardsJson = cardsJson,
        Question = string.Empty
    };

    private static TarotInterpreter Interpreter(out ResponsesClientStub client, OurStoryConfiguration configuration, params ResponsesResult[] answers) {
        client = new ResponsesClientStub(answers);
        return new TarotInterpreter(new ActiveConfiguration(new ConfigurationStore("."), configuration), client);
    }

    private static TarotReadingView Reading(TarotSpread spread, string question, TarotDrawnCard[] cards) {
        var info = TarotSpreads.Find(spread) ?? TarotSpreads.All[0];
        return new TarotReadingView(
            1, 1, "男主", spread, question, "2026-01-01", new DateTimeOffset(2026, 1, 1, 8, 0, 0, TimeSpan.Zero),
            cards, TarotComposer.Compose(info, cards), TarotAiStatus.None, null, null, false);
    }
}
