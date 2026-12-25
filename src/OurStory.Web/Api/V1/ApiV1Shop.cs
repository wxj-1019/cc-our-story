// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.HeartPoints;
using OurStory.Services.Settings;
using OurStory.Services.Shop;
using OurStory.Web.Infrastructure;
using System.Globalization;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 心意商城：上架的心愿、心愿仓库和心意账单，以及后台的发布和预设。
/// </summary>
/// <remarks>
/// 访客看不到「仅双方可见」的心愿；自己发布的心愿不能自己兑换；核销是终态。
/// 业务规则、事务和结果文案都在 <see cref="IShopService"/>，接口只负责请求和响应的转换。
/// </remarks>
public static class ApiV1Shop {
    /// <summary>前台商城每页几件，和旧页面一致。</summary>
    public const int PageSize = 12;

    private const int AdminPageSize = PageNumbers.AdminPageSize;
    private const int LedgerPageSize = 20;

    public sealed record PublishRequest(
        string? Title,
        string? Description,
        string? CoverUrl,
        int Price,
        bool IsPrivate,
        string? RedeemMode,
        int ListingDays,
        int ValidDays,
        int? PresetId);

    public sealed record PresetRequest(string? Title, string? Description, string? CoverUrl, string? RedeemMode, int SortOrder);

    public sealed record TogglePresetRequest(bool Active);

    /// <summary>商城列表：上架中的心愿、当前筛选、余额和上架总数。</summary>
    public static async Task<IResult> PageAsync(
        HttpContext context,
        string? seller,
        string? page,
        string? focus,
        IShopService shop,
        IHeartPointService heartPoints,
        MediaUrls media) {
        context.Response.Headers.CacheControl = "no-store";
        var viewer = new ShopViewer(context.User.Role(), context.User.UserId());
        var sellerRole = ParseSeller(seller);
        var number = ApiV1Params.Page(page);
        int? anchor = null;
        if (ApiV1Params.Number(focus) is { } wish && wish > 0) {
            var found = await shop.FindPageAsync(wish, new ShopQuery(1, PageSize, sellerRole), viewer, context.RequestAborted);
            if (found > 0) {
                number = found;
                anchor = wish;
            }
        }

        var items = await shop.GetPageAsync(new ShopQuery(number, PageSize, sellerRole), viewer, context.RequestAborted);
        var onSale = await shop.CountOnSaleAsync(viewer, context.RequestAborted);
        var balance = context.User.UserId() is { } id ? await heartPoints.GetBalanceAsync(id, context.RequestAborted) : 0;
        return Results.Json(new ApiV1Contracts.ShopPage(
            [.. items.Items.Select(item => Item(item, media))],
            items.Page,
            items.PageSize,
            items.TotalCount,
            items.TotalPages,
            items.HasPrevious,
            items.HasNext,
            balance,
            onSale,
            context.User.Role().Key(),
            anchor), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>兑换一件心愿：心意销毁，不转给发布者。</summary>
    public static Task<IResult> PurchaseAsync(HttpContext context, int id, IShopService shop, IAntiforgery antiforgery) =>
        ActAsync(context, antiforgery, userId => shop.PurchaseAsync(id, userId, context.RequestAborted));

    /// <summary>心愿仓库：兑换到手的、要由自己履约的、心意账单和余额。</summary>
    public static async Task<IResult> WarehouseAsync(
        HttpContext context,
        string? page,
        IShopService shop,
        IHeartPointService heartPoints,
        MediaUrls media) {
        if (Deny(context) is { } denied) return denied;

        var userId = context.User.UserId()!.Value;
        var holdings = await shop.GetWarehouseAsync(userId, context.RequestAborted);
        var promises = await shop.GetPromisesAsync(userId, context.RequestAborted);
        var balance = await heartPoints.GetBalanceAsync(userId, context.RequestAborted);
        var ledger = await heartPoints.GetRecordsAsync(userId, ApiV1Params.Page(page), LedgerPageSize, context.RequestAborted);
        return Results.Json(new ApiV1Contracts.WarehousePage(
            [.. holdings.Select(item => Item(item, media))],
            [.. promises.Select(item => Item(item, media))],
            balance,
            new ApiV1Contracts.LedgerPage(
                [.. ledger.Items.Select(item => new ApiV1Contracts.HeartRecordData(
                    item.Id, item.ChangeAmount, item.Reason.Key(), ShopDisplay.ReasonName(item.Reason), item.Note, item.IsBackfill, item.CreatedAt))],
                ledger.Page,
                ledger.PageSize,
                ledger.TotalCount,
                ledger.TotalPages,
                ledger.HasPrevious,
                ledger.HasNext)), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>持有人发起使用；立即使用的当场核销，双方确认的转成待履约。</summary>
    public static Task<IResult> UseAsync(HttpContext context, int id, IShopService shop, IAntiforgery antiforgery) =>
        ActAsync(context, antiforgery, userId => shop.RequestRedeemAsync(id, userId, context.RequestAborted));

    /// <summary>发布者确认履约，确认完就是终态。</summary>
    public static Task<IResult> ConfirmAsync(HttpContext context, int id, IShopService shop, IAntiforgery antiforgery) =>
        ActAsync(context, antiforgery, userId => shop.ConfirmRedeemAsync(id, userId, context.RequestAborted));

    /// <summary>撤回一次核销申请，退回到可以使用。</summary>
    public static Task<IResult> CancelAsync(HttpContext context, int id, IShopService shop, IAntiforgery antiforgery) =>
        ActAsync(context, antiforgery, userId => shop.CancelRedeemAsync(id, userId, context.RequestAborted));

    /// <summary>后台：全部状态的心愿、预设和两个人的余额。</summary>
    public static async Task<IResult> AdminPageAsync(
        HttpContext context,
        string? seller,
        string? status,
        string? page,
        IShopService shop,
        IHeartPointService heartPoints,
        MediaUrls media) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var sellerRole = ParseSeller(seller);
        var ended = string.Equals(status, "ended", StringComparison.OrdinalIgnoreCase);
        ShopItemStatus? statusValue = !ended && Enum.TryParse<ShopItemStatus>(status, ignoreCase: true, out var parsed) ? parsed : null;
        var viewer = new ShopViewer(context.User.Role(), context.User.UserId());
        var items = await shop.GetPageAsync(
            new ShopQuery(ApiV1Params.Page(page), AdminPageSize, sellerRole, statusValue, ended), viewer, context.RequestAborted);
        var presets = await shop.GetPresetsAsync(activeOnly: false, context.RequestAborted);
        var balances = await heartPoints.GetBalancesAsync(context.RequestAborted);
        return Results.Json(new ApiV1Contracts.AdminShopPage(
            [.. items.Items.Select(item => Item(item, media))],
            items.Page,
            items.PageSize,
            items.TotalCount,
            items.TotalPages,
            items.HasPrevious,
            items.HasNext,
            [.. balances.Select(balance => new ApiV1Contracts.HeartBalanceData(balance.Role.Key(), balance.Name, balance.Balance, balance.Earned, balance.Spent))],
            [.. presets.Select(Preset)]), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>发布一件心愿。</summary>
    public static async Task<IResult> PublishAsync(
        HttpContext context,
        PublishRequest request,
        IShopService shop,
        IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;
        if (ValidatePublish(request, out var mode) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        var result = await shop.PublishAsync(new ShopPublishModel {
            Title = request.Title ?? string.Empty,
            Description = request.Description ?? string.Empty,
            CoverUrl = request.CoverUrl,
            Price = request.Price,
            IsPrivate = request.IsPrivate,
            RedeemMode = mode,
            ListingDays = request.ListingDays,
            ValidDays = request.ValidDays,
            PresetId = request.PresetId
        }, context.User.UserId()!.Value, context.RequestAborted);
        return result.Success
            ? Results.Json(new ApiV1Contracts.ShopActionData(true, result.Message), statusCode: StatusCodes.Status201Created)
            : ApiV1Contracts.Fail(result.Message, StatusCodes.Status400BadRequest);
    }

    /// <summary>新建一个预设（只影响之后的发布表单）。</summary>
    public static async Task<IResult> CreatePresetAsync(HttpContext context, PresetRequest request, IShopService shop, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;
        if (ValidatePreset(request, out var mode) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        var preset = await shop.CreatePresetAsync(new ShopPresetEditModel {
            Title = request.Title ?? string.Empty,
            Description = request.Description ?? string.Empty,
            CoverUrl = request.CoverUrl,
            RedeemMode = mode,
            SortOrder = request.SortOrder
        }, context.RequestAborted);
        return Results.Json(new ApiV1Contracts.PresetSaved(preset.Id), statusCode: StatusCodes.Status201Created);
    }

    /// <summary>启用或停用一个预设。</summary>
    public static async Task<IResult> TogglePresetAsync(HttpContext context, int id, TogglePresetRequest request, IShopService shop, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        return await shop.SetPresetActiveAsync(id, request.Active, context.RequestAborted)
            ? Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail("这个预设不存在。", StatusCodes.Status404NotFound);
    }

    /// <summary>删除一个预设；已经发出去的心愿不受影响。</summary>
    public static async Task<IResult> DeletePresetAsync(HttpContext context, int id, IShopService shop, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        return await shop.DeletePresetAsync(id, context.RequestAborted)
            ? Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail("这个预设不存在。", StatusCodes.Status404NotFound);
    }

    private static async Task<IResult> ActAsync(HttpContext context, IAntiforgery antiforgery, Func<int, Task<ShopActionResult>> action) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var result = await action(context.User.UserId()!.Value);
        return result.Success
            ? Results.Json(new ApiV1Contracts.ShopActionData(true, result.Message), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail(result.Message, StatusCodes.Status400BadRequest);
    }

    /// <summary>商城和仓库的写操作只给登录的人；后台的由 ApiV1Admin.Deny 把。</summary>
    private static IResult? Deny(HttpContext context) {
        context.Response.Headers.CacheControl = "no-store";
        if (context.User.UserId() is not null && context.User.Role() is UserRole.Boy or UserRole.Girl) return null;

        return context.User.IsOwner()
            ? ApiV1Contracts.Fail("仅两个人可操作。", StatusCodes.Status403Forbidden)
            : ApiV1Contracts.Fail("请先登录。", StatusCodes.Status401Unauthorized);
    }

    private static ApiV1Contracts.ShopCardData Item(ShopItemCard item, MediaUrls media) => new(
        item.Id,
        item.Title,
        item.Description,
        item.CoverUrl,
        media.Cover(item.CoverUrl),
        item.Price,
        item.IsPrivate,
        item.Status.Key(),
        ShopDisplay.StatusName(item.Status),
        ShopDisplay.StatusTone(item.Status),
        item.SellerRole.Key(),
        item.SellerName,
        item.BuyerRole?.Key(),
        item.BuyerName,
        item.RedeemMode.Key(),
        ShopDisplay.RedeemName(item.RedeemMode),
        item.ListedAt,
        item.Deadline,
        item.DaysLeft,
        item.UsedAt,
        item.IsOnSale,
        item.IsFinal,
        item.IsExpiringSoon);

    private static ApiV1Contracts.ShopPresetData Preset(ShopPreset preset) => new(
        preset.Id,
        preset.Title,
        preset.Description,
        preset.CoverUrl,
        preset.RedeemMode.Key(),
        preset.IsActive,
        preset.SortOrder);

    private static UserRole? ParseSeller(string? value) => value?.ToLowerInvariant() switch {
        "boy" => UserRole.Boy,
        "girl" => UserRole.Girl,
        _ => null
    };

    private static Dictionary<string, string>? ValidatePublish(PublishRequest request, out ShopRedeemMode mode) {
        var errors = new Dictionary<string, string>();
        mode = ShopRedeemMode.MutualConfirm;

        var title = request.Title?.Trim() ?? string.Empty;
        if (title.Length == 0) {
            errors["title"] = "心愿得有个名字哦~";
        } else if (title.Length > 60) {
            errors["title"] = "心愿名称不能超过 60 个字符。";
        }
        CheckLength(errors, request.Description, 300, "description", "心愿描述");
        CheckLength(errors, request.CoverUrl, 500, "coverUrl", "封面图片地址");
        if (request.Price is < 1 or > 99999) {
            errors["price"] = "标价范围不合法，范围 1 ~ 99999";
        }
        if (request.ListingDays is < 1 or > 3650) {
            errors["listingDays"] = "上架时间要在 1 到 3650 天之间";
        }
        if (request.ValidDays is < 1 or > 3650) {
            errors["validDays"] = "过期时间要在 1 到 3650 天之间";
        }
        switch (request.RedeemMode) {
            case "instant":
                mode = ShopRedeemMode.Instant;
                break;
            case "mutualConfirm" or null or "":
                break;
            default:
                errors["redeemMode"] = "请选择核销方式";
                break;
        }

        return errors.Count == 0 ? null : errors;
    }

    private static Dictionary<string, string>? ValidatePreset(PresetRequest request, out ShopRedeemMode mode) {
        var errors = new Dictionary<string, string>();
        mode = ShopRedeemMode.MutualConfirm;

        var title = request.Title?.Trim() ?? string.Empty;
        if (title.Length == 0) {
            errors["title"] = "请填写心愿名称";
        } else if (title.Length > 60) {
            errors["title"] = "心愿名称不能超过 60 个字符。";
        }
        CheckLength(errors, request.Description, 300, "description", "心愿描述");
        CheckLength(errors, request.CoverUrl, 500, "coverUrl", "封面图片地址");
        if (request.SortOrder is < 0 or > 9999) {
            errors["sortOrder"] = "排序值要在 0 到 9999 之间";
        }
        switch (request.RedeemMode) {
            case "instant":
                mode = ShopRedeemMode.Instant;
                break;
            case "mutualConfirm" or null or "":
                break;
            default:
                errors["redeemMode"] = "请选择核销方式";
                break;
        }

        return errors.Count == 0 ? null : errors;
    }

    private static void CheckLength(Dictionary<string, string> errors, string? value, int max, string field, string label) {
        if (value?.Trim().Length > max) {
            errors[field] = $"{label}不能超过 {max} 个字符。";
        }
    }
}

public static partial class ApiV1Contracts {
    // ---------- 心意商城 ----------

    /// <param name="Status">listed、redeemed、pendingConfirm、used、listingExpired、expired</param>
    /// <param name="StatusName">状态的中文名（上架中、可使用、待履约、已使用…）</param>
    /// <param name="SellerRole">谁发布的；自己发布的不能自己兑换</param>
    /// <param name="RedeemMode">instant 立即使用 / mutualConfirm 双方确认</param>
    /// <param name="IsOnSale">是不是还能被兑换</param>
    /// <param name="IsFinal">是不是已经走到头了</param>
    public sealed record ShopCardData(
        int Id,
        string Title,
        string Description,
        string CoverUrl,
        string Cover,
        int Price,
        bool IsPrivate,
        string Status,
        string StatusName,
        string StatusTone,
        string SellerRole,
        string SellerName,
        string? BuyerRole,
        string? BuyerName,
        string RedeemMode,
        string RedeemName,
        DateTime ListedAt,
        DateTime? Deadline,
        int? DaysLeft,
        DateTime? UsedAt,
        bool IsOnSale,
        bool IsFinal,
        bool IsExpiringSoon);

    public sealed record ShopPage(
        ShopCardData[] Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext,
        int Balance,
        int OnSaleCount,
        string MyRole,
        int? Focus) : ApiResponse;

    public sealed record ShopActionData(bool Success, string Message) : ApiResponse;

    public sealed record WarehousePage(
        ShopCardData[] Holdings,
        ShopCardData[] Promises,
        int Balance,
        LedgerPage Ledger) : ApiResponse;

    public sealed record LedgerPage(
        HeartRecordData[] Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext);

    public sealed record HeartRecordData(
        long Id,
        int ChangeAmount,
        string Reason,
        string ReasonName,
        string Note,
        bool IsBackfill,
        DateTime CreatedAt);

    public sealed record AdminShopPage(
        ShopCardData[] Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext,
        HeartBalanceData[] Balances,
        ShopPresetData[] Presets) : ApiResponse;

    public sealed record HeartBalanceData(string Role, string Name, int Balance, int Earned, int Spent);

    public sealed record ShopPresetData(
        int Id,
        string Title,
        string Description,
        string? CoverUrl,
        string RedeemMode,
        bool IsActive,
        int SortOrder);

    public sealed record PresetSaved(int Id) : ApiResponse;
}
