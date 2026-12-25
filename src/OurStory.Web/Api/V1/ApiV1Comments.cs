// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core.Models;
using OurStory.Services.Comments;
using OurStory.Services.Moments;
using OurStory.Services.Settings;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>记录留言的读取与提交。</summary>
public static class ApiV1Comments {
    public sealed record CommentRequest(int ReplyTo, string? Author, string? Mail, string? Url, string? Text);

    public static IResult Tree(MomentDetail detail, IReadOnlyList<CommentNode> nodes) =>
        Results.Json(new ApiV1Contracts.CommentsTree(
            detail.IsLocked ? [] : nodes,
            detail.IsLocked ? 0 : detail.CommentCount
        ), statusCode: StatusCodes.Status200OK);

    public static async Task<IResult> AddAsync(
        HttpContext context,
        string slug,
        CommentRequest request,
        ISettingsService settingsService,
        IMomentService moments,
        ICommentService comments,
        MomentUnlockStore unlocks,
        VisitorIdentityAccessor visitors,
        IAntiforgery antiforgery) {
        context.Response.Headers.CacheControl = "no-store";
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var site = await settingsService.GetAsync(context.RequestAborted);
        var isLoggedIn = context.User.IsOwner();
        var viewer = new MomentViewer(isLoggedIn, unlocks.UnlockedIds());
        var detail = await moments.GetDetailAsync(slug, viewer, context.RequestAborted);
        if (detail is null) {
            return ApiV1Contracts.Fail("这段记录不存在。", StatusCodes.Status404NotFound);
        }

        if (detail.IsLocked || !detail.AllowComment || (!isLoggedIn && !site.AllowGuestComments)) {
            return ApiV1Contracts.Fail("这条记录现在不能留言。", StatusCodes.Status403Forbidden);
        }

        if (Validate(site, isLoggedIn, request.Author, request.Mail, request.Text) is { } error) {
            return ApiV1Contracts.Fail(error, StatusCodes.Status422UnprocessableEntity);
        }

        var who = await visitors.GetAsync(context.RequestAborted);
        var created = await comments.AddAsync(new CommentSubmission {
            MomentId = detail.Id,
            ParentId = request.ReplyTo > 0 ? request.ReplyTo : null,
            AuthorId = isLoggedIn ? context.User.UserId() : null,
            AuthorName = isLoggedIn ? site.RoleName(context.User.Role()) : request.Author!.Trim(),
            AuthorMail = isLoggedIn ? null : request.Mail,
            AuthorUrl = isLoggedIn ? null : request.Url,
            Content = request.Text!,
            VisitorHash = isLoggedIn ? null : who.VisitorHash
        }, context.RequestAborted);

        return Results.Json(new ApiV1Contracts.CommentCreated(created.Id, $"/moments/{slug}#comment-{created.Id}"),
            statusCode: StatusCodes.Status201Created);
    }

    private static string? Validate(SiteSettings site, bool isLoggedIn, string? author, string? mail, string? text) {
        if (string.IsNullOrWhiteSpace(text)) return "留言内容不能为空。";
        if (text.Length > 2000) return "留言太长了，2000 字以内吧。";
        if (isLoggedIn) return null;
        if (string.IsNullOrWhiteSpace(author)) return "还没有填写称呼。";
        if (site.CommentsRequireMail && string.IsNullOrWhiteSpace(mail)) return "请填写邮箱。";
        return null;
    }
}
