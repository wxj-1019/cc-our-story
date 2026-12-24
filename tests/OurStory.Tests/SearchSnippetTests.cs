// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Search;
using Xunit;

namespace OurStory.Tests;

/// <summary>命中片段的截取规则</summary>
public class SearchSnippetTests {
    /// <summary>命中位置离两头都远时，前后各带 40 个字符，两头补省略号。</summary>
    [Fact]
    public void 前后各带四十个字符() {
        var text = new string('甲', 60) + "关键词" + new string('乙', 60);

        var snippet = SearchSnippet.Around(text, ["关键词"]);

        Assert.Equal("…" + new string('甲', 40), snippet.Before);
        Assert.Equal("关键词", snippet.Match);
        Assert.Equal(new string('乙', 40) + "…", snippet.After);
    }

    /// <summary>命中位置贴着开头时前面不补省略号，贴着结尾时后面不补。</summary>
    [Fact]
    public void 贴着开头和结尾时不补省略号() {
        var snippet = SearchSnippet.Around("关键词" + new string('乙', 30), ["关键词"]);

        Assert.Equal(string.Empty, snippet.Before);
        Assert.Equal(new string('乙', 30), snippet.After);
    }

    /// <summary>几个关键词里取出现得最早的那个，比较时忽略大小写，命中部分保留正文里的写法。</summary>
    [Fact]
    public void 取出现得最早的关键词并忽略大小写() {
        var snippet = SearchSnippet.Around("Beach 然后 sea", ["SEA", "beach"]);

        Assert.Equal(string.Empty, snippet.Before);
        Assert.Equal("Beach", snippet.Match);
        Assert.Equal(" 然后 sea", snippet.After);
    }

    /// <summary>窗口的边正好落在一个表情（代理对）中间时往外让一位，不切出半个字符。</summary>
    [Fact]
    public void 不把表情从中间切开() {
        var grin = "\U0001F600";
        var head = grin + new string('甲', 39) + "关键词";
        var tail = "关键词" + new string('乙', 39) + grin + "后面还有很多字";

        var fromHead = SearchSnippet.Around(head, ["关键词"]);
        var fromTail = SearchSnippet.Around(tail, ["关键词"]);

        Assert.Equal(grin + new string('甲', 39), fromHead.Before);
        Assert.Equal(new string('乙', 39) + grin + "…", fromTail.After);
    }

    /// <summary>正文里一个关键词都找不到时给空片段。</summary>
    [Theory]
    [InlineData("完全无关的一句话")]
    [InlineData("")]
    [InlineData(null)]
    public void 找不到关键词时给空片段(string? text) {
        Assert.Equal(SearchSnippet.None, SearchSnippet.Around(text, ["关键词"]));
    }
}
