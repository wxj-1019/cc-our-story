// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core.Models;
using OurStory.Services.Comments;
using OurStory.Services.Moments;
using OurStory.Web.Api.V1;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>留言 JSON 契约与锁定状态</summary>
public class ApiV1CommentsTests {
    [Fact]
    public async Task 上锁记录不返回留言正文() {
        var detail = new MomentDetail { Id = 1, Slug = "secret", IsLocked = true, CommentCount = 4 };

        var result = ApiV1Comments.Tree(detail, [new CommentNode { Id = 9, ContentHtml = "不能泄露" }]);

        var json = await JsonAsync(result);
        Assert.Empty(json.GetProperty("items").EnumerateArray());
        Assert.Equal(0, json.GetProperty("totalCount").GetInt32());
        Assert.DoesNotContain("不能泄露", json.GetRawText(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task 已解锁记录返回留言树() {
        var detail = new MomentDetail { Id = 1, Slug = "open", CommentCount = 1 };
        var nodes = new[] { new CommentNode { Id = 2, ContentHtml = "你好" } };

        var json = await JsonAsync(ApiV1Comments.Tree(detail, nodes));

        Assert.Single(json.GetProperty("items").EnumerateArray());
        Assert.Equal(1, json.GetProperty("totalCount").GetInt32());
    }

    private static async Task<JsonElement> JsonAsync(IResult result) {
        var context = new DefaultHttpContext();
        context.RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider();
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        return JsonDocument.Parse(await reader.ReadToEndAsync()).RootElement;
    }
}
