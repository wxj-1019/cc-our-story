// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Globalization;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using OurStory.Core;
using OurStory.Core.Abstractions;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Moments;
using OurStory.Services.Settings;
using OurStory.Services.Storage;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 后台的点点滴滴：列表、读取、新建、保存、删除。
/// </summary>
/// <remarks>
/// 只有登录的成员能用；写操作还要过防伪校验（在 <see cref="ApiV1Endpoints"/> 里统一做）。
/// 这里只做请求和响应的转换，存取都走 <see cref="IMomentService"/>，不在接口里另写一套业务规则。
/// </remarks>
public static class ApiV1Admin {
    /// <summary>后台列表每页几条，和旧后台保持一致。</summary>
    public const int PageSize = PageNumbers.AdminPageSize;

    /// <summary>发生日期接受的几种写法：都是站点时区下的「墙上时钟」，不带时区。</summary>
    private static readonly string[] DateFormats = [
        "yyyy-MM-dd", "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd HH:mm", "yyyy-MM-dd HH:mm:ss"
    ];

    public sealed record MomentSaveRequest(
        string? Title,
        string? Slug,
        string? Content,
        string? Summary,
        string? CoverUrl,
        string? Mood,
        string? Location,
        string? MomentDate,
        string? Password,
        bool? ClearPassword,
        string? Status,
        bool? AllowComment);

    public sealed record MarkdownPreviewRequest(string? Content);

    /// <summary>图片大小和格式的上限由 <see cref="IAttachmentService"/> 按站点配置把关，这里只负责转交。</summary>
    public static async Task<IResult> UploadAsync(
        HttpContext context,
        IFormFile? file,
        IAttachmentService attachments,
        IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (file is null || file.Length == 0) {
            return ApiV1Contracts.Fail("还没有选图片。", StatusCodes.Status400BadRequest);
        }

        await using var stream = file.OpenReadStream();
        var result = await attachments.UploadAsync(stream, file.FileName, file.Length, context.RequestAborted);
        return result.Success
            ? Uploaded(result.Url)
            : ApiV1Contracts.Fail(result.Error, StatusCodes.Status400BadRequest);
    }

    public static async Task<IResult> PreviewAsync(
        HttpContext context,
        MarkdownPreviewRequest request,
        IMarkdownRenderer markdown,
        ArticleMedia articleMedia,
        IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        // 和前台正文同一套规则：图片换成预览档、按原比例排好。
        return Preview(await articleMedia.ShrinkImagesAsync(markdown.ToHtml(request.Content), context.RequestAborted));
    }

    /// <summary>
    /// 没登录、或者不是两个人之一：直接回 401。
    /// 不交给 Cookie 鉴权去处理，那样会变成跳转登录页，取数的一方拿到的是一段 HTML。
    /// </summary>
    public static IResult? Deny(HttpContext context) {
        context.Response.Headers.CacheControl = "no-store";
        return context.User.IsOwner()
            ? null
            : ApiV1Contracts.Fail("请先登录后台。", StatusCodes.Status401Unauthorized);
    }

    public static IResult Page(PagedList<Moment> items, MediaUrls media, SiteSettings site, SiteClock clock) =>
        Results.Json(new ApiV1Contracts.AdminMomentsPage(
            items.Items.Select(moment => moment.ToAdminCard(media, site, clock)).ToList(),
            items.Page,
            items.PageSize,
            items.TotalCount,
            items.TotalPages,
            items.HasPrevious,
            items.HasNext
        ), statusCode: StatusCodes.Status200OK);

    public static IResult Edit(Moment moment, SiteClock clock) =>
        Results.Json(moment.ToAdminEdit(clock), statusCode: StatusCodes.Status200OK);

    public static IResult Uploaded(string url) =>
        Results.Json(new ApiV1Contracts.MediaUploaded(url), statusCode: StatusCodes.Status200OK);

    public static IResult Preview(string html) =>
        Results.Json(new ApiV1Contracts.MarkdownPreview(html), statusCode: StatusCodes.Status200OK);

    public static async Task<IResult> CreateAsync(
        HttpContext context,
        MomentSaveRequest request,
        IMomentService moments,
        SiteClock clock,
        IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (Validate(request) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        var moment = await moments.CreateAsync(
            ToEditModel(request, null, clock), context.User.UserId() ?? 0, context.RequestAborted);
        return Results.Json(Saved(moment), statusCode: StatusCodes.Status201Created);
    }

    public static async Task<IResult> UpdateAsync(
        HttpContext context,
        int id,
        MomentSaveRequest request,
        IMomentService moments,
        SiteClock clock,
        IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var existing = await moments.GetByIdAsync(id, context.RequestAborted);
        if (existing is null) {
            return ApiV1Contracts.Fail("这条记录不存在。", StatusCodes.Status404NotFound);
        }

        if (Validate(request) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        if (!await moments.UpdateAsync(id, ToEditModel(request, existing, clock), context.RequestAborted)) {
            return ApiV1Contracts.Fail("这条记录不存在。", StatusCodes.Status404NotFound);
        }

        // 地址短名是保存时才定下来的（留空会按标题生成，撞了会加序号），所以要读保存后的那条。
        var saved = await moments.GetByIdAsync(id, context.RequestAborted)
            ?? throw new InvalidOperationException($"记录 {id} 刚保存完就读不到。");
        return Results.Json(Saved(saved), statusCode: StatusCodes.Status200OK);
    }

    public static async Task<IResult> DeleteAsync(
        HttpContext context,
        int id,
        IMomentService moments,
        IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        return await moments.DeleteAsync(id, context.RequestAborted)
            ? Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail("这条记录不存在。", StatusCodes.Status404NotFound);
    }

    private static ApiV1Contracts.AdminMomentSaved Saved(Moment moment) =>
        new(moment.Id, moment.Slug, $"/moments/{moment.Slug}");

    /// <summary>按字段名归类的错误；都对时返回 null。字段名和前端表单的一致。</summary>
    public static IReadOnlyDictionary<string, string>? Validate(MomentSaveRequest request) {
        var errors = new Dictionary<string, string>();

        var title = request.Title?.Trim() ?? string.Empty;
        if (title.Length == 0) {
            errors["title"] = "标题不能为空。";
        } else if (title.Length > 180) {
            errors["title"] = "标题不能超过 180 个字符。";
        }

        CheckLength(errors, request.Slug, 80, "slug", "地址短名");
        CheckLength(errors, request.Summary, 400, "summary", "摘要");
        CheckLength(errors, request.CoverUrl, 500, "coverUrl", "封面图地址");
        CheckLength(errors, request.Mood, 32, "mood", "心情");
        CheckLength(errors, request.Location, 120, "location", "地点");
        CheckLength(errors, request.Password, 128, "password", "访问密码");

        if (!string.IsNullOrWhiteSpace(request.CoverUrl) && !IsAllowedUrl(request.CoverUrl.Trim())) {
            errors["coverUrl"] = "封面图地址要以 / 开头，或者是完整的 http(s) 地址。";
        }

        // 状态留空表示「不改」，所以只在不为空时才检查写得对不对。
        if (!string.IsNullOrWhiteSpace(request.Status) && ParseStatus(request.Status) is null) {
            errors["status"] = "状态只能是「已发布」或「草稿」。";
        }

        if (request.MomentDate is not null && !TryParseDate(request.MomentDate, out _)) {
            errors["momentDate"] = "发生日期的格式不对。";
        }

        return errors.Count == 0 ? null : errors;
    }

    private static void CheckLength(Dictionary<string, string> errors, string? value, int max, string field, string label) {
        if (value?.Trim().Length > max) {
            errors[field] = $"{label}不能超过 {max} 个字符。";
        }
    }

    /// <summary>封面地址会原样写进 img 的 src：只认站内相对地址和 http(s)。</summary>
    private static bool IsAllowedUrl(string value) =>
        value.StartsWith('/') && !value.StartsWith("//")
        || Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https";

    public static bool TryParseDate(string? value, out DateTime local) =>
        DateTime.TryParseExact(
            value?.Trim(), DateFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out local);

    /// <summary>
    /// 没填、或只填了空白时返回 null：表示「不改动」，由 <see cref="ToEditModel"/> 沿用原来的状态。
    /// 这里不能把留空当成「已发布」，否则草稿一保存就被发布出去了。
    /// </summary>
    public static MomentStatus? ParseStatus(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim().ToLowerInvariant() switch {
            "published" => MomentStatus.Published,
            "draft" => MomentStatus.Draft,
            _ => null
        };

    public static string StatusName(MomentStatus status) =>
        status == MomentStatus.Draft ? "draft" : "published";

    /// <summary>
    /// 把表单送来的内容变成服务层认的模型。
    /// 没填的字段沿用原来的（新建时用默认值）：日期、密码、状态、能不能留言都是这样。
    /// </summary>
    public static MomentEditModel ToEditModel(MomentSaveRequest request, Moment? existing, SiteClock clock) {
        var local = TryParseDate(request.MomentDate, out var parsed)
            ? parsed
            : existing is null ? clock.LocalNow : clock.ToLocal(existing.MomentDate);

        return new MomentEditModel {
            Title = request.Title?.Trim() ?? string.Empty,
            Slug = request.Slug,
            Content = request.Content ?? string.Empty,
            Summary = request.Summary,
            CoverUrl = request.CoverUrl,
            Mood = request.Mood,
            Location = request.Location,
            MomentDate = local,
            // 没填新密码就沿用原来的；明确要求去掉才清掉。
            Password = request.ClearPassword == true
                ? null
                : string.IsNullOrWhiteSpace(request.Password) ? existing?.Password : request.Password,
            Status = ParseStatus(request.Status) ?? existing?.Status ?? MomentStatus.Published,
            AllowComment = request.AllowComment ?? existing?.AllowComment ?? true
        };
    }

    private static ApiV1Contracts.AdminMomentCard ToAdminCard(
        this Moment moment, MediaUrls media, SiteSettings site, SiteClock clock) =>
        new(
            moment.Id,
            moment.Title,
            moment.Slug,
            $"/moments/{moment.Slug}",
            StatusName(moment.Status),
            clock.ToLocal(moment.MomentDate),
            moment.CoverUrl,
            media.Cover(moment.CoverUrl),
            moment.Author is null ? "我们" : site.RoleName(moment.Author.Role),
            moment.IsProtected,
            moment.AllowComment);

    private static ApiV1Contracts.AdminMomentEdit ToAdminEdit(this Moment moment, SiteClock clock) =>
        new(
            moment.Id,
            moment.Title,
            moment.Slug,
            moment.Content,
            moment.Summary,
            moment.CoverUrl,
            moment.Mood,
            moment.Location,
            clock.ToLocal(moment.MomentDate),
            !string.IsNullOrEmpty(moment.Password),
            StatusName(moment.Status),
            moment.AllowComment,
            $"/moments/{moment.Slug}");
}
