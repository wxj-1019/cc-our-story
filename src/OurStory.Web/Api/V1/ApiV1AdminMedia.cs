// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core.Abstractions;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Storage;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>后台的图片库：列表和删除（有引用的地方先拦住）。上传走 ApiV1Admin.UploadAsync。</summary>
public static class ApiV1AdminMedia {
    private const int PageSize = PageNumbers.AdminPageSize;

    public sealed record DeleteRequest(string? ObjectKey);

    /// <summary>按上传时间从近到远列图片，页码停在最后一页。</summary>
    public static async Task<IResult> PageAsync(
        HttpContext context,
        string? page,
        IFileStorage storage,
        IAttachmentService attachments,
        MediaUrls media,
        SiteClock clock) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var files = (await storage.ListAsync(context.RequestAborted))
            .OrderByDescending(file => file.LastModified)
            .ToList();
        var totalPages = Math.Max(1, (files.Count + PageSize - 1) / PageSize);
        var number = Math.Min(ApiV1Params.Page(page), totalPages);
        var items = files
            .Skip((number - 1) * PageSize)
            .Take(PageSize)
            .Select(file => {
                var url = storage.PublicUrl(file.ObjectKey);
                return new ApiV1Contracts.MediaItemData(
                    file.ObjectKey,
                    url,
                    media.Cover(url),
                    media.Preview(url),
                    Path.GetFileName(file.ObjectKey),
                    file.Size,
                    clock.ToLocal(file.LastModified));
            })
            .ToArray();
        return Results.Json(new ApiV1Contracts.MediaPage(
            items,
            number,
            PageSize,
            files.Count,
            totalPages,
            number > 1,
            number < totalPages,
            attachments.DriverName), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>删除一张图；还有地方在用时，把那些地方列出来。</summary>
    public static async Task<IResult> DeleteAsync(HttpContext context, DeleteRequest request, IMediaLibraryService library, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (string.IsNullOrWhiteSpace(request.ObjectKey)) {
            return ApiV1Contracts.Fail("还没有选图片。", StatusCodes.Status400BadRequest);
        }

        var result = await library.DeleteAsync(request.ObjectKey.Trim(), context.RequestAborted);
        if (result.Success) {
            return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
        }

        return Results.Json(new ApiV1Contracts.MediaDeleteFailure(
            result.Error,
            [.. result.References.Select(reference => new ApiV1Contracts.MediaReferenceData(
                reference.Area, reference.Description, reference.EditUrl))]),
            statusCode: StatusCodes.Status409Conflict);
    }
}

public static partial class ApiV1Contracts {
    // ---------- 后台图片库 ----------

    /// <param name="ThumbUrl">列表里用的缩略图地址</param>
    /// <param name="PreviewUrl">查看器里先顶上的那一份，比例和原图一致</param>
    public sealed record MediaItemData(
        string ObjectKey,
        string Url,
        string ThumbUrl,
        string PreviewUrl,
        string Name,
        long Size,
        DateTime UploadedAt);

    public sealed record MediaPage(
        MediaItemData[] Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext,
        string DriverName) : ApiResponse;

    public sealed record MediaDeleteFailure(string Message, MediaReferenceData[] References) {
        public bool Ok => false;
    }

    public sealed record MediaReferenceData(string Area, string Description, string EditUrl);
}
