// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Markdig;
using Markdig.Renderers;
using Markdig.Renderers.Html;
using System.Net;

namespace OurStory.Services.Moments;

internal class MarkdownRenderer : IMarkdownRenderer {
    private static readonly MarkdownPipeline Pipeline = CreatePipeline();

    public string ToHtml(string? markdown) => string.IsNullOrWhiteSpace(markdown) ? string.Empty : Markdown.ToHtml(markdown, Pipeline);

    private static MarkdownPipeline CreatePipeline() {
        var builder = new MarkdownPipelineBuilder()
            .UseAdvancedExtensions()
            .UseSoftlineBreakAsHardlineBreak()
            // 原始 HTML 只按文字展示，不能让 script、事件属性或 iframe 进入文章。
            .DisableHtml();
        builder.Extensions.Add(new SafeLinksExtension());
        return builder.Build();
    }

    private sealed class SafeLinksExtension : IMarkdownExtension {
        public void Setup(MarkdownPipelineBuilder pipeline) { }

        public void Setup(MarkdownPipeline pipeline, Markdig.Renderers.IMarkdownRenderer renderer) {
            if (renderer is HtmlRenderer html) {
                html.LinkRewriter = SafeUrl;
            }
        }
    }

    private static string SafeUrl(string? value) {
        if (string.IsNullOrWhiteSpace(value)) return string.Empty;

        var text = WebUtility.HtmlDecode(value).Trim();
        if (text.StartsWith('#') || text.StartsWith('?')) return text;
        if (text.StartsWith('/') && !text.StartsWith("//", StringComparison.Ordinal)) return text;
        if (text.StartsWith("//", StringComparison.Ordinal)) return "#";

        // 去掉控制字符和空白再认协议，避免 "java\nscript:" 这类混淆。
        var compact = string.Concat(text.Where(character => !char.IsControl(character) && !char.IsWhiteSpace(character)));
        var colon = compact.IndexOf(':');
        if (colon <= 0) return text;
        if (!Uri.TryCreate(compact, UriKind.Absolute, out var uri)) return "#";
        return uri.Scheme is "http" or "https" or "mailto" ? text : "#";
    }
}
