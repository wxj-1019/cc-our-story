// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Services.Moments;
using Xunit;

namespace OurStory.Tests;

/// <summary>文章 Markdown 的输出安全：原始 HTML 按文字处理，危险链接协议会被中和。</summary>
public sealed class MarkdownRendererTests {
    private readonly IMarkdownRenderer _renderer = TestDoubles.Markdown();

    [Fact]
    public void 原始HTML不会成为可执行标签安全Markdown照常渲染() {
        var html = _renderer.ToHtml("<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n**正常文字**");

        Assert.DoesNotContain("<script", html, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("<img", html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("<strong>正常文字</strong>", html, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData(" JaVaScRiPt:alert(1) ")]
    [InlineData("data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==")]
    [InlineData("vbscript:msgbox(1)")]
    [InlineData("//evil.example/x")]
    public void 危险或协议相对的链接不会原样进入输出(string url) {
        var html = _renderer.ToHtml($"[点这里]({url})");

        Assert.DoesNotContain(url.Trim(), html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("href=\"#\"", html, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("https://example.com/a?q=1")]
    [InlineData("http://example.com")]
    [InlineData("mailto:hello@example.com")]
    [InlineData("/moments/sea")]
    [InlineData("#section")]
    public void 安全链接保持可用(string url) {
        var html = _renderer.ToHtml($"[链接]({url})");

        Assert.Contains($"href=\"{url}\"", html, StringComparison.Ordinal);
    }
}
