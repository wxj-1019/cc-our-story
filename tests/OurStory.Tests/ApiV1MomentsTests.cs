// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;
using OurStory.Services.Moments;
using OurStory.Web.Api.V1;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>记录列表与详情的 JSON 契约</summary>
public class ApiV1MomentsTests {
    [Fact]
    public async Task 列表保留分页元数据且不包含实体以外的敏感字段() {
        var card = new MomentCard {
            Id = 1,
            Title = "海边",
            Slug = "sea",
            CoverUrl = "/uploads/2026/sea.jpg",
            LoveDay = 50,
            IsLocked = true,
            IsProtected = true
        };
        var page = new PagedList<MomentCard>([card], 2, 10, 11);

        var json = await JsonAsync(ApiV1Moments.Page(page, 128, personal: false, Cover));

        Assert.Equal(2, json.GetProperty("page").GetInt32());
        Assert.Equal(10, json.GetProperty("pageSize").GetInt32());
        Assert.Equal(11, json.GetProperty("totalCount").GetInt32());
        Assert.Equal(2, json.GetProperty("totalPages").GetInt32());
        Assert.True(json.GetProperty("hasPrevious").GetBoolean());
        Assert.False(json.GetProperty("hasNext").GetBoolean());
        Assert.Equal(128, json.GetProperty("loveDays").GetInt32());
        var item = json.GetProperty("items")[0];
        Assert.True(item.GetProperty("isLocked").GetBoolean());
        Assert.Equal(50, item.GetProperty("loveDay").GetInt32());
        Assert.Equal("/uploads/2026/sea.jpg", item.GetProperty("coverUrl").GetString());
        Assert.Equal("/media/cover/2026/sea.jpg", item.GetProperty("cover").GetString());
        Assert.DoesNotContain("password", json.GetRawText(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task 个人模式下列表不带相恋天数() {
        var card = new MomentCard { Id = 1, Title = "一个人看海", Slug = "alone", LoveDay = 50 };
        var page = new PagedList<MomentCard>([card], 1, 10, 1);

        var json = await JsonAsync(ApiV1Moments.Page(page, 128, personal: true, Cover));

        Assert.Equal(0, json.GetProperty("loveDays").GetInt32());
        Assert.Equal(0, json.GetProperty("items")[0].GetProperty("loveDay").GetInt32());
    }

    [Fact]
    public async Task 详情只带一份正文就是服务端改写过图片的那一份() {
        var detail = new MomentDetail {
            Id = 3,
            Title = "夏日",
            Slug = "summer",
            ContentHtml = "<p>正文</p>",
            IsProtected = true,
            AllowComment = true,
            CommentCount = 2,
            LoveDay = 30
        };
        const string html = "<button data-lightbox=\"moment-summer\"><img src=\"/media/preview/a.jpg\"></button>";

        var json = await JsonAsync(ApiV1Moments.Detail(detail, html, new SiteSettings { CommentsRequireMail = true, AllowGuestComments = false }));

        Assert.Equal(html, json.GetProperty("contentHtml").GetString());
        // 原始 Markdown HTML 不再重复发一份，前端只认改写后的这一份
        Assert.False(json.GetProperty("detail").TryGetProperty("contentHtml", out _));
        Assert.Equal(30, json.GetProperty("detail").GetProperty("loveDay").GetInt32());
        Assert.True(json.GetProperty("comments").GetProperty("allowComment").GetBoolean());
        Assert.True(json.GetProperty("comments").GetProperty("requireMail").GetBoolean());
        Assert.False(json.GetProperty("comments").GetProperty("allowGuestComments").GetBoolean());
        Assert.Equal(2, json.GetProperty("comments").GetProperty("totalCount").GetInt32());
        Assert.DoesNotContain("passwordHash", json.GetRawText(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task 个人模式下详情不带相恋天数() {
        var detail = new MomentDetail { Id = 3, Title = "夏日", Slug = "summer", LoveDay = 30 };

        var json = await JsonAsync(ApiV1Moments.Detail(detail, string.Empty, new SiteSettings { PersonalMode = true }));

        Assert.Equal(0, json.GetProperty("detail").GetProperty("loveDay").GetInt32());
    }

    private static string Cover(string? url) => string.IsNullOrEmpty(url)
        ? string.Empty
        : url.Replace("/uploads/", "/media/cover/", StringComparison.Ordinal);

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
