// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core.Entities;
using OurStory.Services.Accounts;
using OurStory.Services.Settings;
using OurStory.Core.Time;
using OurStory.Web.Infrastructure;
using System.Globalization;

namespace OurStory.Web.Api.V1;

/// <summary>账号：账号列表和改自己的口令。口令只写不读。</summary>
public static class ApiV1Account {
    public sealed record PasswordRequest(string? CurrentPassword, string? NewPassword, string? ConfirmPassword);

    /// <summary>账号列表：登录名、角色、称呼、最近登录时间；没有口令哈希。</summary>
    public static async Task<IResult> PageAsync(HttpContext context, IUserService users, ISettingsService settings, SiteClock clock) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var site = await settings.GetAsync(context.RequestAborted);
        var accounts = await users.ListAsync(context.RequestAborted);
        var data = accounts.Select(account => new ApiV1Contracts.AdminAccountData(
            account.Id,
            account.UserName,
            account.Role.Key(),
            site.RoleName(account.Role),
            account.LastLoginAt is { } lastLogin
                ? clock.ToLocal(lastLogin).ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)
                : null)).ToArray();
        return Results.Json(new ApiV1Contracts.AdminAccountPage(data), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>改自己的口令：先验当前口令，两次输入要一致。</summary>
    public static async Task<IResult> ChangePasswordAsync(HttpContext context, PasswordRequest request, IUserService users, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (string.IsNullOrWhiteSpace(request.CurrentPassword)) {
            return ApiV1Contracts.Fail("请输入当前口令", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["currentPassword"] = "请输入当前口令" });
        }
        if (string.IsNullOrWhiteSpace(request.NewPassword) || request.NewPassword.Length < 8) {
            return ApiV1Contracts.Fail("新口令至少 8 位", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["newPassword"] = "新口令至少 8 位" });
        }
        if (request.NewPassword.Length > 128) {
            return ApiV1Contracts.Fail("新口令不能超过 128 个字符。", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["newPassword"] = "新口令不能超过 128 个字符。" });
        }
        if (!string.Equals(request.NewPassword, request.ConfirmPassword, StringComparison.Ordinal)) {
            return ApiV1Contracts.Fail("两次输入的新口令不一样。", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["confirmPassword"] = "两次输入的新口令不一样。" });
        }

        if (context.User.UserId() is not { } userId) {
            return ApiV1Contracts.Fail("请先登录后台。", StatusCodes.Status401Unauthorized);
        }

        return await users.ChangePasswordAsync(userId, request.CurrentPassword, request.NewPassword, context.RequestAborted)
            ? Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail("当前口令不对。", StatusCodes.Status400BadRequest);
    }
}

public static partial class ApiV1Contracts {
    /// <param name="LastLoginAt">最近登录时间，站点时区；还没登录过就是 null</param>
    public sealed record AdminAccountData(int Id, string UserName, string Role, string DisplayName, string? LastLoginAt);

    public sealed record AdminAccountPage(AdminAccountData[] Accounts) : ApiResponse;
}
