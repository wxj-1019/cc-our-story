// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Reviews;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 年度回顾里不碰数据库的两样东西：年份的规矩和正文的计数
/// </summary>
public class ReviewRulesTests {
    /// <summary>没带年份时看最新的那一年，哪怕中间隔了几年。</summary>
    [Fact]
    public void 默认年份取有记录的最近一年() {
        Assert.Equal(2026, ReviewYears.Default([2026, 2024], 2026));
        Assert.Equal(2025, ReviewYears.Default([2025, 2023], 2026));
    }

    [Fact]
    public void 没有记录时默认看今年() {
        Assert.Equal(2026, ReviewYears.Default([], 2026));
    }

    /// <summary>日期填到未来的记录不算，默认年份不会跑到明年去。</summary>
    [Fact]
    public void 还没到来的年份不当默认年份() {
        Assert.Equal(2026, ReviewYears.Default([2030, 2026], 2026));
        Assert.Equal(2026, ReviewYears.Default([2030], 2026));
    }

    [Fact]
    public void 四位数字且已到来的年份可以直接看() {
        Assert.True(ReviewYears.IsSupported(1000, 2026));
        Assert.True(ReviewYears.IsSupported(2026, 2026));
    }

    [Fact]
    public void 不是四位数字或还没到来的年份不接受() {
        Assert.False(ReviewYears.IsSupported(999, 2026));
        Assert.False(ReviewYears.IsSupported(2027, 2026));
    }

    /// <summary>数的是正文里嵌入的 img，大小写都算。</summary>
    [Fact]
    public void 照片数按正文里嵌入的图片算() {
        const string html = """<p>a</p><img src="/uploads/a.png" alt="海"><p><IMG src="/uploads/b.png"></p>""";

        Assert.Equal(2, ReviewHelper.CountImages(html));
        Assert.Equal(0, ReviewHelper.CountImages("<p>只有文字</p>"));
        Assert.Equal(0, ReviewHelper.CountImages(null));
    }

    /// <summary>标签、图片、空白都不算字，一个字符算一个。</summary>
    [Fact]
    public void 字数去掉标签和图片后按字符数算() {
        const string html = "<p>今天 去看海</p><img src=\"/uploads/sea.png\" alt=\"海\"><p>Hello world</p>";

        Assert.Equal(5 + 10, ReviewHelper.CountWords(html));
    }

    /// <summary>实体要还原后再数：&amp; 是一个字符；还原出来的不间断空格算空白。</summary>
    [Fact]
    public void 字数会还原实体并且不算空白() {
        Assert.Equal(4, ReviewHelper.CountWords("<p>你&amp;我&nbsp;呀</p>"));
        Assert.Equal(0, ReviewHelper.CountWords("<p> </p><img src=\"/uploads/a.png\">"));
    }
}
