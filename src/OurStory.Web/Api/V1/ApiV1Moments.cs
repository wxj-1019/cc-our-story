// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core.Models;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Services.Settings;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>记录列表与详情的安全响应形状。</summary>
public static class ApiV1Moments {
    public static IResult Page(PagedList<MomentCard> items, int loveDays, bool personal, Func<string?, string> cover) =>
        Results.Json(new ApiV1Contracts.MomentsPage(
            items.Items.Select(moment => moment.ToData(cover, personal)).ToList(),
            items.Page,
            items.PageSize,
            items.TotalCount,
            items.TotalPages,
            items.HasPrevious,
            items.HasNext,
            personal ? 0 : loveDays
        ), statusCode: StatusCodes.Status200OK);

    public static IResult Detail(MomentDetail detail, string contentHtml, SiteSettings site) =>
        Results.Json(new ApiV1Contracts.MomentDetailResponse(
            new ApiV1Contracts.MomentDetailData(
                detail.Id,
                detail.Title,
                detail.Slug,
                detail.Mood,
                detail.Location,
                detail.MomentDate,
                detail.IsLocked,
                detail.IsProtected,
                detail.AllowComment,
                detail.AuthorName,
                site.PersonalMode ? 0 : detail.LoveDay,
                detail.CommentCount,
                detail.Previous.ToData(),
                detail.Next.ToData()
            ),
            contentHtml,
            new ApiV1Contracts.CommentsConfig(
                detail.AllowComment,
                site.CommentsRequireMail,
                site.AllowGuestComments,
                detail.IsLocked ? 0 : detail.CommentCount
            )
        ), statusCode: StatusCodes.Status200OK);

    public sealed record UnlockRequest(string? ProtectPassword);

    public static async Task<IResult> UnlockAsync(
        HttpContext context,
        string slug,
        UnlockRequest request,
        IMomentService moments,
        MomentUnlockStore unlocks,
        VisitorIdentityAccessor visitors,
        UnlockAttemptLimiter limiter,
        IAntiforgery antiforgery) {
        context.Response.Headers.CacheControl = "no-store";
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var who = await visitors.GetAsync(context.RequestAborted);
        var key = $"{who.VisitorHash}:{slug}";
        if (!limiter.TryAcquire(key, DateTimeOffset.UtcNow)) {
            return ApiV1Contracts.Fail("尝试次数太多，请稍后再试。", StatusCodes.Status429TooManyRequests);
        }

        var momentId = await moments.UnlockAsync(slug, request.ProtectPassword ?? string.Empty, context.RequestAborted);
        if (momentId is null) {
            return ApiV1Contracts.Fail("密码不正确，请检查后重新输入。", StatusCodes.Status403Forbidden);
        }

        limiter.Reset(key);
        unlocks.Remember(momentId.Value);
        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    public static async Task<IResult> RecordViewAsync(
        HttpContext context,
        string slug,
        ISettingsService settings,
        IMomentService moments,
        MomentUnlockStore unlocks,
        IAnnualReviewService reviews,
        IAntiforgery antiforgery) {
        context.Response.Headers.CacheControl = "no-store";
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        _ = await settings.GetAsync(context.RequestAborted);
        var viewer = new MomentViewer(context.User.IsOwner(), unlocks.UnlockedIds());
        var detail = await moments.GetDetailAsync(slug, viewer, context.RequestAborted);
        if (detail is null) {
            return ApiV1Contracts.Fail("这段记录不存在。", StatusCodes.Status404NotFound);
        }

        if (detail.IsLocked) {
            return ApiV1Contracts.Fail("解锁后才能记录这次浏览。", StatusCodes.Status403Forbidden);
        }

        await reviews.RecordViewAsync(detail.Id, context.RequestAborted);
        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }
}
