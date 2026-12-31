// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Services.Tarot.Helpers;
using OurStory.Services.Tarot.Models;
using OurStory.Web.Infrastructure;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 牌库、牌阵和固定牌义：78 张齐全、字段完整，解读只取决于牌面
/// </summary>
public sealed class TarotCatalogueTests {
    [Fact]
    public void 牌库是七十八张二十二张大阿卡纳加四组十四张小牌() {
        var cards = TarotCatalogue.All;

        Assert.Equal(78, cards.Count);
        Assert.Equal(78, cards.Select(card => card.Key).Distinct(StringComparer.Ordinal).Count());
        Assert.Equal(22, cards.Count(card => card.Arcana == "major"));
        foreach (var suit in TarotCatalogue.SuitNames.Keys) {
            Assert.Equal(14, cards.Count(card => card.Arcana == suit));
        }

        // 下标就是牌库里的位置，记录里只存它
        Assert.Equal(Enumerable.Range(0, 78), cards.Select(card => card.Index));
        Assert.Equal("愚者", TarotCatalogue.At(0).Name);
        Assert.Equal("星星", TarotCatalogue.At(17).Name);
        Assert.Equal("星币国王", TarotCatalogue.At(77).Name);
        // 只解析一次
        Assert.Same(TarotCatalogue.All, TarotCatalogue.All);
    }

    [Fact]
    public void 每张牌的牌名关键词和感情向牌义都填了() {
        foreach (var card in TarotCatalogue.All) {
            Assert.False(string.IsNullOrWhiteSpace(card.Name), card.Key);
            Assert.False(string.IsNullOrWhiteSpace(card.English), card.Key);
            Assert.False(string.IsNullOrWhiteSpace(card.Rank), card.Key);
            Assert.False(string.IsNullOrWhiteSpace(card.Numeral), card.Key);
            Assert.NotEmpty(card.Upright);
            Assert.NotEmpty(card.Reversed);
            Assert.All(card.Upright, keyword => Assert.False(string.IsNullOrWhiteSpace(keyword), card.Key));
            Assert.All(card.Reversed, keyword => Assert.False(string.IsNullOrWhiteSpace(keyword), card.Key));
            Assert.False(string.IsNullOrWhiteSpace(card.Love), card.Key);
            Assert.False(string.IsNullOrWhiteSpace(card.LoveReversed), card.Key);
        }
    }

    [Fact]
    public void 花色和中阿卡纳有中文名() {
        Assert.Equal("大阿卡纳", TarotCatalogue.ArcanaName("major"));
        Assert.Equal("圣杯", TarotCatalogue.ArcanaName("cups"));
        Assert.Equal("宝剑", TarotCatalogue.ArcanaName("swords"));
        Assert.Equal("别的", TarotCatalogue.ArcanaName("别的"));
    }

    [Fact]
    public void 牌阵的位置数和顺序是固定的个人模式没有心与君() {
        Assert.Equal(["single", "timeline", "us"], TarotSpreads.All.Select(spread => spread.Key.Key()));
        Assert.Equal(["此刻"], TarotSpreads.Find(TarotSpread.Single)!.Positions);
        Assert.Equal(["过去", "现在", "未来"], TarotSpreads.Find(TarotSpread.Timeline)!.Positions);
        Assert.Equal(["我", "你", "我们"], TarotSpreads.Find(TarotSpread.Us)!.Positions);
        Assert.True(TarotSpreads.Find(TarotSpread.Us)!.CoupleOnly);
        Assert.False(TarotSpreads.Find(TarotSpread.Single)!.CoupleOnly);
        Assert.Null(TarotSpreads.Find((TarotSpread)99));

        Assert.Equal(["single", "timeline"], TarotSpreads.For(personalMode: true).Select(spread => spread.Key.Key()));
        Assert.Equal(3, TarotSpreads.For(personalMode: false).Count);
    }

    [Fact]
    public void 一牌阵的牌意带上位置牌名正逆位关键词和感情向() {
        var fool = TarotCatalogue.At(0);
        var upright = TarotComposer.Compose(TarotSpreads.Find(TarotSpread.Single)!, [new TarotDrawnCard(0, false)]);

        var card = Assert.Single(upright.Cards);
        Assert.Equal(0, card.Position);
        Assert.Equal("此刻", card.PositionName);
        Assert.Equal(fool, card.Info);
        Assert.Equal($"此刻是「愚者」（正位）：{string.Join("、", fool.Upright)}。{fool.Love}", card.Line);
        Assert.Contains("正位的", upright.Summary, StringComparison.Ordinal);
        Assert.DoesNotContain("逆位", upright.Summary, StringComparison.Ordinal);
        Assert.EndsWith("牌面只是一面镜子，帮你看清此刻的心绪；怎么选，仍在你们手里。", upright.Summary, StringComparison.Ordinal);

        var reversed = TarotComposer.Compose(TarotSpreads.Find(TarotSpread.Single)!, [new TarotDrawnCard(0, true)]);

        Assert.Equal($"此刻是「愚者」（逆位）：{string.Join("、", fool.Reversed)}。{fool.LoveReversed}", reversed.Cards[0].Line);
        Assert.Contains("逆位的", reversed.Summary, StringComparison.Ordinal);
    }

    [Fact]
    public void 时间之流按点牌顺序落到过去现在未来小结把三张串起来() {
        var cards = new TarotDrawnCard[] { new(0, false), new(17, false), new(19, true) };
        var interpretation = TarotComposer.Compose(TarotSpreads.Find(TarotSpread.Timeline)!, cards);

        Assert.Equal(["过去", "现在", "未来"], interpretation.Cards.Select(card => card.PositionName));
        Assert.Equal(["愚者", "星星", "太阳"], interpretation.Cards.Select(card => card.Info.Name));
        Assert.Equal([false, false, true], interpretation.Cards.Select(card => card.Card.Reversed));
        Assert.Contains("从「愚者」走到「星星」", interpretation.Summary, StringComparison.Ordinal);
        Assert.Contains("落在「太阳」", interpretation.Summary, StringComparison.Ordinal);
        // 只有一张逆位，不提逆位
        Assert.DoesNotContain("逆位", interpretation.Summary, StringComparison.Ordinal);
    }

    [Fact]
    public void 小结会点出逆位多全是大阿卡纳和全是小牌() {
        var timeline = TarotSpreads.Find(TarotSpread.Timeline)!;
        // 愚者、星星（大阿卡纳）逆位，太阳逆位：三张逆位、全大阿卡纳
        var heavy = TarotComposer.Compose(timeline, [new TarotDrawnCard(0, true), new TarotDrawnCard(17, true), new TarotDrawnCard(19, true)]);
        Assert.Contains("3 张逆位", heavy.Summary, StringComparison.Ordinal);
        Assert.Contains("3 张都是大阿卡纳", heavy.Summary, StringComparison.Ordinal);
        Assert.DoesNotContain("抽到的都是小牌", heavy.Summary, StringComparison.Ordinal);

        // 权杖二、圣杯二、宝剑二：全小牌、全正位
        var light = TarotComposer.Compose(timeline, [new TarotDrawnCard(23, false), new TarotDrawnCard(37, false), new TarotDrawnCard(51, false)]);
        Assert.DoesNotContain("逆位", light.Summary, StringComparison.Ordinal);
        Assert.Contains("抽到的都是小牌", light.Summary, StringComparison.Ordinal);
        Assert.DoesNotContain("大阿卡纳", light.Summary, StringComparison.Ordinal);

        // 一张牌不谈张数特征
        var single = TarotComposer.Compose(TarotSpreads.Find(TarotSpread.Single)!, [new TarotDrawnCard(23, false)]);
        Assert.DoesNotContain("小牌", single.Summary, StringComparison.Ordinal);
    }

    [Fact]
    public void 心与君阵的牌意分别落在我你和我们() {
        var interpretation = TarotComposer.Compose(
            TarotSpreads.Find(TarotSpread.Us)!,
            [new TarotDrawnCard(6, false), new TarotDrawnCard(10, true), new TarotDrawnCard(21, true)]);

        Assert.Equal(["我", "你", "我们"], interpretation.Cards.Select(card => card.PositionName));
        Assert.Equal("我", interpretation.Cards[0].PositionName);
        Assert.Contains("「我」这边是「恋人」", interpretation.Summary, StringComparison.Ordinal);
        Assert.Contains("「你」那边是「命运之轮」", interpretation.Summary, StringComparison.Ordinal);
        Assert.Contains("「我们」的「世界」", interpretation.Summary, StringComparison.Ordinal);
        Assert.Contains("2 张逆位", interpretation.Summary, StringComparison.Ordinal);
    }

    [Fact]
    public void 牌比位置多时只取前几张牌少了就只解几张() {
        var timeline = TarotSpreads.Find(TarotSpread.Timeline)!;

        var extra = TarotComposer.Compose(timeline, [new TarotDrawnCard(0, false), new TarotDrawnCard(1, false), new TarotDrawnCard(2, false), new TarotDrawnCard(3, false)]);
        Assert.Equal(3, extra.Cards.Count);

        var empty = TarotComposer.Compose(timeline, []);
        Assert.Empty(empty.Cards);
        Assert.Equal(string.Empty, empty.Summary);
    }

    [Fact]
    public void 正逆位的写法() {
        Assert.Equal("（正位）", TarotComposer.Orientation(new TarotDrawnCard(0, false)));
        Assert.Equal("（逆位）", TarotComposer.Orientation(new TarotDrawnCard(0, true)));
    }
}
