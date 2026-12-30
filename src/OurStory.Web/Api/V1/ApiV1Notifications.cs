// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Services.Notifications;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>通知设置：每个人的接收渠道、设备清单、对方的就绪情况，以及测试邮件。</summary>
public static class ApiV1Notifications {
    public sealed record PreferencesRequest(
        bool Enabled,
        bool WebPushEnabled,
        bool EmailEnabled,
        bool Moments,
        bool Anniversaries,
        bool Shop,
        bool MissYou,
        bool Comments,
        bool Affinity,
        bool Cycle,
        string? EmailAddress,
        string? RemindAt);

    public sealed record TestEmailRequest(string? Address);

    /// <summary>读当前账号的通知设置、设备、对方的就绪情况和站点邮件是否配好。</summary>
    public static async Task<IResult> PageAsync(HttpContext context, INotificationService notifications) {
        if (Deny(context) is { } denied) return denied;

        var userId = context.User.UserId()!.Value;
        var setting = await notifications.GetSettingAsync(userId, context.RequestAborted);
        var preferences = NotificationPreferences.From(setting);
        var devices = await notifications.GetDevicesAsync(userId, context.RequestAborted);
        var partner = await notifications.GetPartnerReadinessAsync(userId, context.RequestAborted);
        return Results.Json(new ApiV1Contracts.NotificationsPage(
            new ApiV1Contracts.NotificationPreferencesData(
                preferences.Enabled,
                preferences.WebPushEnabled,
                preferences.EmailEnabled,
                preferences.Moments,
                preferences.Anniversaries,
                preferences.Shop,
                preferences.MissYou,
                preferences.Comments,
                preferences.Affinity,
                preferences.Cycle,
                !string.IsNullOrWhiteSpace(preferences.EmailAddress),
                TimeSpan.FromMinutes(preferences.RemindMinutes).ToString(@"hh\:mm")),
            notifications.IsEmailConfigured,
            notifications.PublicKey,
            devices.Select(device => new ApiV1Contracts.PushDeviceData(device.Id, device.Name, device.CreatedAt, device.LastPushedAt)).ToArray(),
            new ApiV1Contracts.PartnerReadinessData(partner.Enabled, partner.Devices, partner.WebPushEnabled, partner.EmailEnabled, partner.EmailAddressConfigured)), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>保存当前账号的通知设置；站点没配邮件渠道时，邮箱相关的保留原样。</summary>
    public static async Task<IResult> SaveAsync(HttpContext context, PreferencesRequest request, INotificationService notifications, IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (string.IsNullOrWhiteSpace(request.RemindAt) || !TimeOnly.TryParse(request.RemindAt, out var remindAt)) {
            return ApiV1Contracts.Fail("提醒时间要写成 21:00 这样", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["remindAt"] = "提醒时间要写成 21:00 这样" });
        }
        if (request.EmailAddress?.Length > 320) {
            return ApiV1Contracts.Fail("邮箱地址不能超过 320 个字符", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["emailAddress"] = "邮箱地址不能超过 320 个字符" });
        }
        var userId = context.User.UserId()!.Value;
        var existing = await notifications.GetSettingAsync(userId, context.RequestAborted);
        var address = request.EmailAddress?.Trim() ?? string.Empty;
        if (notifications.IsEmailConfigured) {
            if (address.Length > 0 && !EmailOptions.IsValidAddress(address)) {
                return ApiV1Contracts.Fail("当前账号的邮箱地址不合法。", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["emailAddress"] = "当前账号的邮箱地址不合法。" });
            }
            var effectiveAddress = address.Length == 0 ? existing.EmailAddress : address;
            if (request.EmailEnabled && !EmailOptions.IsValidAddress(effectiveAddress)) {
                return ApiV1Contracts.Fail("请填写当前账号接收通知的邮箱地址。", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["emailAddress"] = "请填写当前账号接收通知的邮箱地址。" });
            }
        }

        var preferences = new NotificationPreferences {
            Enabled = request.Enabled,
            WebPushEnabled = request.WebPushEnabled,
            EmailEnabled = notifications.IsEmailConfigured ? request.EmailEnabled : existing.EmailEnabled,
            Moments = request.Moments,
            Anniversaries = request.Anniversaries,
            Shop = request.Shop,
            MissYou = request.MissYou,
            Comments = request.Comments,
            Affinity = request.Affinity,
            Cycle = request.Cycle,
            // 邮箱只写不读：站点没配邮件渠道，或这次留空，都保留服务器上的原值。
            EmailAddress = notifications.IsEmailConfigured && address.Length > 0 ? address : existing.EmailAddress,
            RemindMinutes = remindAt.Hour * 60 + remindAt.Minute
        };
        await notifications.SaveSettingAsync(userId, preferences, context.RequestAborted);
        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>给当前账号填的那个邮箱发一封测试邮件。</summary>
    public static async Task<IResult> TestEmailAsync(HttpContext context, TestEmailRequest request, INotificationService notifications, IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (!notifications.IsEmailConfigured) {
            return ApiV1Contracts.Fail("站点邮件服务尚未启用或配置完整。", StatusCodes.Status400BadRequest);
        }
        var userId = context.User.UserId()!.Value;
        var existing = await notifications.GetSettingAsync(userId, context.RequestAborted);
        // 输入框留空时使用服务器已保存的地址；地址本身不从读取接口回显。
        var address = string.IsNullOrWhiteSpace(request.Address) ? existing.EmailAddress : request.Address.Trim();
        if (string.IsNullOrWhiteSpace(address)) {
            return ApiV1Contracts.Fail("请填写当前账号接收通知的邮箱地址。", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["address"] = "请填写当前账号接收通知的邮箱地址。" });
        }
        if (!EmailOptions.IsValidAddress(address)) {
            return ApiV1Contracts.Fail("当前账号的邮箱地址不合法。", StatusCodes.Status422UnprocessableEntity, new Dictionary<string, string> { ["address"] = "当前账号的邮箱地址不合法。" });
        }

        var origin = $"{context.Request.Scheme}://{context.Request.Host}{context.Request.PathBase}";
        var result = await notifications.SendTestEmailAsync(userId, address, origin, context.RequestAborted);
        var message = result.Reason switch {
            EmailFailureReason.None => "测试邮件已发送到当前账号填写的邮箱。",
            EmailFailureReason.NotConfigured => "邮箱地址或站点邮件配置不完整，测试邮件未发送。",
            EmailFailureReason.ConnectionFailed => "无法连接 SMTP 服务，请让站点管理员检查 Host、端口与加密方式。",
            EmailFailureReason.AuthenticationFailed => "SMTP 认证失败，请让站点管理员检查用户名、密码或邮箱授权码。",
            _ => "SMTP 已连接，但邮件发送失败；安全详情已写入站点日志。"
        };
        return Results.Json(new ApiV1Contracts.EmailTestData(result.Sent > 0, message), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>移除一台设备。</summary>
    public static async Task<IResult> RemoveDeviceAsync(HttpContext context, long id, INotificationService notifications, IAntiforgery antiforgery) {
        if (Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var removed = await notifications.RemoveDeviceAsync(context.User.UserId()!.Value, id, context.RequestAborted);
        return removed
            ? Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK)
            : ApiV1Contracts.Fail("没找到这台设备，可能已经被移除啦", StatusCodes.Status404NotFound);
    }

    private static IResult? Deny(HttpContext context) {
        context.Response.Headers.CacheControl = "no-store";
        if (context.User.UserId() is not null && context.User.Role() is UserRole.Boy or UserRole.Girl) return null;

        return context.User.IsOwner()
            ? ApiV1Contracts.Fail("请先登录后台。", StatusCodes.Status401Unauthorized)
            : ApiV1Contracts.Fail("请先登录后台。", StatusCodes.Status401Unauthorized);
    }
}

public static partial class ApiV1Contracts {
    public sealed record NotificationPreferencesData(
        bool Enabled,
        bool WebPushEnabled,
        bool EmailEnabled,
        bool Moments,
        bool Anniversaries,
        bool Shop,
        bool MissYou,
        bool Comments,
        bool Affinity,
        bool Cycle,
        bool HasEmailAddress,
        string RemindAt);

    public sealed record PushDeviceData(long Id, string Name, DateTime CreatedAt, DateTime? LastPushedAt);

    public sealed record PartnerReadinessData(bool Enabled, int Devices, bool WebPushEnabled, bool EmailEnabled, bool EmailAddressConfigured);

    public sealed record NotificationsPage(
        NotificationPreferencesData Preferences,
        bool EmailConfigured,
        string PublicKey,
        PushDeviceData[] Devices,
        PartnerReadinessData Partner) : ApiResponse;

    public sealed record EmailTestData(bool Sent, string Message) : ApiResponse;
}
