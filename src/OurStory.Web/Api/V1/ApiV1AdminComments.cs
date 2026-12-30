// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core.Entities;
using OurStory.Services.Comments;
using OurStory.Core.Time;
using OurStory.Web.Infrastructure;
using System.Globalization;

namespace OurStory.Web.Api.V1;

/// <summary>后台留言：分页列表、放出/压下、删除。访客的邮箱和指纹不带出去。</summary>
public static class ApiV1AdminComments {
    private const int PageSize = PageNumbers.AdminPageSize;

    public sealed record ToggleRequest(bool Approved);

    /// <summary>留言列表：正文、作者、在哪一篇、有没有放出。</summary>
    public static async Task<IResult> PageAsync(HttpContext context, string? page, ICommentService comments, SiteClock clock) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var items = await comments.ListForAdminAsync(ApiV1Params.Page(page), PageSize, context.RequestAborted);
        var data = items.Items.Select(comment => new ApiV1Contracts.AdminCommentData(
                comment.Id,
                comment.Moment?.Title ?? string.Empty,
                comment.Moment is null ? string.Empty : $"/moments/{comment.Moment.Slug}",
                comment.ParentId,
                comment.AuthorName,
                comment.Content,
                comment.IsApproved,
                comment.Source.Key(),
                clock.ToLocal(comment.CreatedAt).ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture))).ToArray();
        return Results.Json(new ApiV1Contracts.AdminCommentsPage(
            data,
            items.Page,
            items.PageSize,
            items.TotalCount,
            items.TotalPages,
            items.HasPrevious,
            items.HasNext), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>放出或压下一条留言。</summary>
    public static async Task<IResult> ToggleAsync(HttpContext context, int id, ToggleRequest request, ICommentService comments, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        return await comments.SetApprovedAsync(id, request.Approved, context.RequestAborted)
            ? Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail("这条留言不存在。", StatusCodes.Status404NotFound);
    }

    /// <summary>删除一条留言，回复也跟着删。</summary>
    public static async Task<IResult> DeleteAsync(HttpContext context, int id, ICommentService comments, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        return await comments.DeleteAsync(id, context.RequestAborted)
            ? Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail("这条留言不存在。", StatusCodes.Status404NotFound);
    }
}

public static partial class ApiV1Contracts {
    /// <param name="MomentTitle">这条留言在哪一篇记录下</param>
    /// <param name="MomentUrl">那一篇的地址，没有就是空串</param>
    /// <param name="ParentId">回复的是哪一条留言，不是回复就是 null</param>
    /// <param name="IsApproved">是不是放出的</param>
    /// <param name="Source">来自访客、成员还是氛围组</param>
    public sealed record AdminCommentData(
        int Id,
        string MomentTitle,
        string MomentUrl,
        int? ParentId,
        string AuthorName,
        string Content,
        bool IsApproved,
        string Source,
        string CreatedAt);

    public sealed record AdminCommentsPage(
        AdminCommentData[] Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext) : ApiResponse;
}
