// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Services.Settings;
using OurStory.Web.Infrastructure;
using System.Globalization;

namespace OurStory.Web.Api.V1;

/// <summary>站点设置：数据库中的内容设置，以及配置文件中的时区、OSS 与 SMTP 参数。</summary>
/// <remarks>
/// OSS AccessKeySecret、SMTP 密码、SMTP 用户名与发件邮箱只写不读，空白（包括纯空白）都表示保留原值；本接口不提供清除这些值的操作。
/// 保存顺序与旧后台一致：先写 <see cref="ISettingsService"/>，再写 <see cref="ActiveConfiguration"/>，两处不组成跨存储事务。
/// </remarks>
public static class ApiV1Settings {
    private static readonly string[] LoveStartedAtFormats = [
        "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd HH:mm", "yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd"
    ];

    /// <summary>与旧后台相同的 45 个输入；枚举只接受字符串键，密钥和邮箱字段留空时保留。</summary>
    public sealed record SettingsRequest {
        public string? TimeZone { get; set; } = "Asia/Shanghai";
        public string? StorageDriver { get; set; }
        public string? OssRegion { get; set; }
        public string? OssBucket { get; set; }
        public string? OssAccessKeyId { get; set; }
        public string? OssAccessKeySecret { get; set; }
        public string? OssPublicBaseUrl { get; set; }
        public string? OssApiEndpoint { get; set; }
        public bool EmailEnabled { get; set; }
        public string? EmailHost { get; set; }
        public int EmailPort { get; set; } = 587;
        public string? EmailSecurity { get; set; } = "startTls";
        public string? EmailUsername { get; set; }
        public string? EmailPassword { get; set; }
        public string? EmailSenderEmail { get; set; }
        public string? EmailSenderName { get; set; } = "Our Story";
        public string? EmailSiteBaseUrl { get; set; }
        public string? SiteTitle { get; set; }
        public string? SiteDescription { get; set; }
        public string? BoyName { get; set; }
        public string? GirlName { get; set; }
        public string? BoyAvatar { get; set; }
        public string? GirlAvatar { get; set; }
        public string? BoySentence { get; set; }
        public string? GirlSentence { get; set; }
        public string? LoveStartedAt { get; set; }
        public string? HomeSentence { get; set; }
        public string? DailyNote { get; set; }
        public string? LoveLetters { get; set; }
        public string? ColorMode { get; set; } = "auto";
        public int MomentsPageSize { get; set; } = 10;
        public int HeartbeatDailyLimit { get; set; } = 99;
        public bool CommentsRequireMail { get; set; }
        public bool AllowGuestComments { get; set; } = true;
        public bool MembersOnly { get; set; }
        public bool PersonalMode { get; set; }
        public int RewardVisit { get; set; } = 3;
        public int RewardHeartbeat { get; set; } = 2;
        public int RewardMoment { get; set; } = 8;
        public int RewardAnniversary { get; set; } = 12;
        public int RewardAffinity { get; set; } = 5;
        public int ShopPriceMin { get; set; } = 5;
        public int ShopPriceMax { get; set; } = 500;
        public int ShopListingDays { get; set; } = 30;
        public int ShopValidDays { get; set; } = 30;
    }

    /// <summary>读取全部非私密当前值；密钥和邮箱只报告是否已配置，不返回完整配置对象。</summary>
    public static async Task<IResult> PageAsync(HttpContext context, ISettingsService settings, ActiveConfiguration configuration) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var site = await settings.GetAsync(context.RequestAborted);
        var storage = configuration.Storage;
        var email = configuration.Email;
        return Results.Json(new ApiV1Contracts.AdminSettingsData {
            TimeZone = configuration.Site.TimeZone,
            StorageDriver = storage.Driver?.Key(),
            OssRegion = storage.Oss.Region,
            OssBucket = storage.Oss.Bucket,
            OssAccessKeyId = storage.Oss.AccessKeyId,
            HasOssAccessKeySecret = !string.IsNullOrWhiteSpace(storage.Oss.AccessKeySecret),
            OssPublicBaseUrl = storage.Oss.PublicBaseUrl,
            OssApiEndpoint = storage.Oss.ApiEndpoint,
            EmailEnabled = email.Enabled,
            EmailHost = email.Host,
            EmailPort = email.Port,
            EmailSecurity = email.Security.Key(),
            HasEmailUsername = !string.IsNullOrWhiteSpace(email.Username),
            HasEmailPassword = !string.IsNullOrWhiteSpace(email.Password),
            HasEmailSenderEmail = !string.IsNullOrWhiteSpace(email.SenderEmail),
            EmailSenderName = email.SenderName,
            EmailSiteBaseUrl = email.SiteBaseUrl,
            SiteTitle = site.SiteTitle,
            SiteDescription = site.SiteDescription,
            BoyName = site.BoyName,
            GirlName = site.GirlName,
            BoyAvatar = site.BoyAvatar,
            GirlAvatar = site.GirlAvatar,
            BoySentence = site.BoySentence,
            GirlSentence = site.GirlSentence,
            LoveStartedAt = site.LoveStartedAt.ToString("yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture),
            HomeSentence = site.HomeSentence,
            DailyNote = site.DailyNote,
            LoveLetters = string.Join('\n', site.LoveLetters),
            ColorMode = NormalizeColorMode(site.ColorMode),
            MomentsPageSize = site.MomentsPageSize,
            HeartbeatDailyLimit = site.HeartbeatDailyLimit,
            CommentsRequireMail = site.CommentsRequireMail,
            AllowGuestComments = site.AllowGuestComments,
            MembersOnly = site.MembersOnly,
            PersonalMode = site.PersonalMode,
            RewardVisit = site.RewardVisit,
            RewardHeartbeat = site.RewardHeartbeat,
            RewardMoment = site.RewardMoment,
            RewardAnniversary = site.RewardAnniversary,
            RewardAffinity = site.RewardAffinity,
            ShopPriceMin = site.ShopPriceMin,
            ShopPriceMax = site.ShopPriceMax,
            ShopListingDays = site.ShopListingDays,
            ShopValidDays = site.ShopValidDays,
            CanEditRewards = context.User.Role() == UserRole.Boy
        }, statusCode: StatusCodes.Status200OK);
    }

    /// <summary>保存设置；只有男方角色可以改九项心意与商城规则，女方提交的这些值一律忽略。</summary>
    public static async Task<IResult> SaveAsync(
        HttpContext context,
        SettingsRequest request,
        ISettingsService settings,
        ActiveConfiguration configuration,
        IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var canEditRewards = context.User.Role() == UserRole.Boy;
        if (Validate(request, canEditRewards, configuration, out var storageDriver, out var emailSecurity, out var loveStartedAt) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        var site = await settings.GetAsync(context.RequestAborted);
        site.SiteTitle = request.SiteTitle!;
        site.SiteDescription = request.SiteDescription ?? string.Empty;
        site.BoyName = request.BoyName!;
        site.GirlName = request.GirlName!;
        site.BoyAvatar = request.BoyAvatar ?? string.Empty;
        site.GirlAvatar = request.GirlAvatar ?? string.Empty;
        site.BoySentence = request.BoySentence ?? string.Empty;
        site.GirlSentence = request.GirlSentence ?? string.Empty;
        site.LoveStartedAt = loveStartedAt;
        site.HomeSentence = request.HomeSentence ?? string.Empty;
        site.DailyNote = request.DailyNote ?? string.Empty;
        site.ColorMode = NormalizeColorMode(request.ColorMode);
        site.MomentsPageSize = request.MomentsPageSize;
        site.HeartbeatDailyLimit = request.HeartbeatDailyLimit;
        site.CommentsRequireMail = request.CommentsRequireMail;
        site.AllowGuestComments = request.AllowGuestComments;

        if (canEditRewards) {
            site.RewardVisit = request.RewardVisit;
            site.RewardHeartbeat = request.RewardHeartbeat;
            site.RewardMoment = request.RewardMoment;
            site.RewardAnniversary = request.RewardAnniversary;
            site.RewardAffinity = request.RewardAffinity;
            site.ShopPriceMin = request.ShopPriceMin;
            site.ShopPriceMax = request.ShopPriceMax;
            site.ShopListingDays = request.ShopListingDays;
            site.ShopValidDays = request.ShopValidDays;
        }

        // 与旧后台相同：一行一句，去掉空行并修剪每行；完全没有内容时恢复默认情话。
        var letters = (request.LoveLetters ?? string.Empty)
            .Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .ToList();
        site.LoveLetters = letters.Count > 0 ? letters : SiteSettings.DefaultLoveLetters;
        site.MembersOnly = request.MembersOnly;
        site.PersonalMode = request.PersonalMode;

        await settings.SaveAsync(site, context.RequestAborted);

        // 数据库保存已经成功后才写配置；这里失败要明确报告部分成功，不能假装两处都未保存。
        if (!configuration.Update(next => SaveRuntimeOptions(next, request, storageDriver, emailSecurity), out var error)) {
            return ApiV1Contracts.Fail(
                $"内容已经保存，但 {configuration.FilePath} 无法写入：{error}",
                StatusCodes.Status500InternalServerError);
        }

        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    private static Dictionary<string, string>? Validate(
        SettingsRequest request,
        bool canEditRewards,
        ActiveConfiguration configuration,
        out StorageDriver? storageDriver,
        out EmailSecurity emailSecurity,
        out DateTime loveStartedAt) {
        var errors = new Dictionary<string, string>();
        storageDriver = null;
        emailSecurity = EmailSecurity.StartTls;
        loveStartedAt = default;

        Length(errors, request.TimeZone, 64, "timeZone", "站点时区");
        if (!string.IsNullOrWhiteSpace(request.StorageDriver)) {
            if (NamedEnum<StorageDriver>(request.StorageDriver, out var parsedDriver)) {
                storageDriver = parsedDriver;
            } else {
                errors["storageDriver"] = "请选择 local、aliyunOss，或留空自动选择存储方式。";
            }
        }
        Length(errors, request.OssRegion, 64, "ossRegion", "OSS Region");
        Length(errors, request.OssBucket, 64, "ossBucket", "OSS Bucket");
        Length(errors, request.OssAccessKeyId, 128, "ossAccessKeyId", "AccessKey ID");
        Length(errors, request.OssAccessKeySecret, 128, "ossAccessKeySecret", "AccessKey Secret");
        Length(errors, request.OssPublicBaseUrl, 200, "ossPublicBaseUrl", "OSS 对外访问域名");
        Length(errors, request.OssApiEndpoint, 200, "ossApiEndpoint", "OSS API Endpoint");

        Length(errors, request.EmailHost, 200, "emailHost", "SMTP Host");
        Range(errors, request.EmailPort is < 1 or > 65535, "emailPort", "SMTP 端口要在 1 到 65535 之间。");
        if (!NamedEnum<EmailSecurity>(request.EmailSecurity, out emailSecurity)) {
            errors["emailSecurity"] = "请选择 startTls、sslTls 或 none。";
        }
        Length(errors, request.EmailUsername, 320, "emailUsername", "SMTP 用户名");
        Length(errors, request.EmailPassword, 500, "emailPassword", "SMTP 密码");
        Length(errors, request.EmailSenderEmail, 320, "emailSenderEmail", "通知发送邮箱");
        Length(errors, request.EmailSenderName, 100, "emailSenderName", "发件人显示名称");
        Length(errors, request.EmailSiteBaseUrl, 500, "emailSiteBaseUrl", "站点公开地址");

        if (!string.IsNullOrWhiteSpace(request.EmailSenderEmail) && !EmailOptions.IsValidAddress(request.EmailSenderEmail)) {
            errors["emailSenderEmail"] = "通知发送邮箱地址不合法。";
        }
        if (!string.IsNullOrWhiteSpace(request.EmailSiteBaseUrl) && !EmailOptions.IsValidSiteBaseUrl(request.EmailSiteBaseUrl)) {
            errors["emailSiteBaseUrl"] = "站点公开地址必须是完整的 http:// 或 https:// 地址。";
        }
        if (request.EmailEnabled) {
            var senderEmail = string.IsNullOrWhiteSpace(request.EmailSenderEmail)
                ? configuration.Email.SenderEmail
                : request.EmailSenderEmail;
            var username = string.IsNullOrWhiteSpace(request.EmailUsername)
                ? configuration.Email.Username
                : request.EmailUsername;
            if (string.IsNullOrWhiteSpace(request.EmailHost)) {
                errors["emailHost"] = "启用邮件通知前请填写 SMTP Host。";
            }
            if (!EmailOptions.IsValidAddress(senderEmail)) {
                errors["emailSenderEmail"] = "启用邮件通知前请填写合法的通知发送邮箱。";
            }
            if (!EmailOptions.IsValidSiteBaseUrl(request.EmailSiteBaseUrl)) {
                errors["emailSiteBaseUrl"] = "启用邮件通知前请填写站点公开地址，确保邮件详情链接可以直接访问。";
            }
            if (!string.IsNullOrWhiteSpace(username)
                && string.IsNullOrWhiteSpace(request.EmailPassword)
                && string.IsNullOrWhiteSpace(configuration.Email.Password)) {
                errors["emailPassword"] = "SMTP 用户名已填写，请同时填写密码或邮箱授权码。";
            }
        }

        Required(errors, request.SiteTitle, 60, "siteTitle", "站点名称不能为空", "站点名称");
        Length(errors, request.SiteDescription, 120, "siteDescription", "站点描述");
        Required(errors, request.BoyName, 32, "boyName", "男主名字不能为空", "男主名字");
        Required(errors, request.GirlName, 32, "girlName", "女主名字不能为空", "女主名字");
        Length(errors, request.BoyAvatar, 500, "boyAvatar", "男主头像地址");
        Length(errors, request.GirlAvatar, 500, "girlAvatar", "女主头像地址");
        Length(errors, request.BoySentence, 60, "boySentence", "男主寄语");
        Length(errors, request.GirlSentence, 60, "girlSentence", "女主寄语");
        if (!DateTime.TryParseExact(request.LoveStartedAt?.Trim(), LoveStartedAtFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out loveStartedAt)) {
            errors["loveStartedAt"] = "请填写有效的在一起时间。";
        } else {
            loveStartedAt = DateTime.SpecifyKind(loveStartedAt, DateTimeKind.Unspecified);
        }
        Length(errors, request.HomeSentence, 200, "homeSentence", "首页介绍");
        Length(errors, request.DailyNote, 400, "dailyNote", "每日记录");
        Range(errors, request.MomentsPageSize is < 1 or > 100, "momentsPageSize", "每页条数要在 1 到 100 之间。");
        Range(errors, request.HeartbeatDailyLimit is < 1 or > 9999, "heartbeatDailyLimit", "每日上限要在 1 到 9999 之间。");

        if (canEditRewards) {
            // SettingsService 会把四项普通奖励钳到 0–20；新 API 直接拒绝 21–100，避免保存后再读值发生变化。
            Range(errors, request.RewardVisit is < HeartPointRules.MinReward or > HeartPointRules.MaxReward, "rewardVisit", "每日来访奖励要在 0 到 20 之间。");
            Range(errors, request.RewardHeartbeat is < HeartPointRules.MinReward or > HeartPointRules.MaxReward, "rewardHeartbeat", "每日首次想你奖励要在 0 到 20 之间。");
            Range(errors, request.RewardMoment is < HeartPointRules.MinReward or > HeartPointRules.MaxReward, "rewardMoment", "发布点点滴滴奖励要在 0 到 20 之间。");
            Range(errors, request.RewardAnniversary is < HeartPointRules.MinReward or > HeartPointRules.MaxReward, "rewardAnniversary", "发布纪念日奖励要在 0 到 20 之间。");
            Range(errors, request.RewardAffinity is < HeartPointRules.MinAffinityReward or > HeartPointRules.MaxReward, "rewardAffinity", "心有灵犀答题奖励要在 1 到 20 之间。");
            Range(errors, request.ShopPriceMin is < 1 or > 99999, "shopPriceMin", "心愿最低价格要在 1 到 99999 之间。");
            Range(errors, request.ShopPriceMax is < 1 or > 99999, "shopPriceMax", "心愿最高价格要在 1 到 99999 之间。");
            if (request.ShopPriceMax < request.ShopPriceMin) {
                errors["shopPriceMax"] = "心愿最高价格不能低于最低价格。";
            }
            Range(errors, request.ShopListingDays is < 1 or > 3650, "shopListingDays", "上架天数要在 1 到 3650 之间。");
            Range(errors, request.ShopValidDays is < 1 or > 3650, "shopValidDays", "过期天数要在 1 到 3650 之间。");
        }

        return errors.Count == 0 ? null : errors;
    }

    private static void SaveRuntimeOptions(
        OurStoryConfiguration next,
        SettingsRequest request,
        StorageDriver? storageDriver,
        EmailSecurity emailSecurity) {
        next.Site.TimeZone = string.IsNullOrWhiteSpace(request.TimeZone) ? "Asia/Shanghai" : request.TimeZone.Trim();
        next.Storage.Driver = storageDriver;
        next.Storage.Oss.Region = Trim(request.OssRegion);
        next.Storage.Oss.Bucket = Trim(request.OssBucket);
        next.Storage.Oss.AccessKeyId = Trim(request.OssAccessKeyId);
        if (!string.IsNullOrWhiteSpace(request.OssAccessKeySecret)) {
            next.Storage.Oss.AccessKeySecret = Trim(request.OssAccessKeySecret);
        }
        next.Storage.Oss.PublicBaseUrl = Trim(request.OssPublicBaseUrl).TrimEnd('/');
        next.Storage.Oss.ApiEndpoint = Trim(request.OssApiEndpoint).TrimEnd('/');

        next.Email.Enabled = request.EmailEnabled;
        next.Email.Host = Trim(request.EmailHost);
        next.Email.Port = request.EmailPort;
        next.Email.Security = emailSecurity;
        next.Email.Username = string.IsNullOrWhiteSpace(request.EmailUsername)
            ? next.Email.Username
            : request.EmailUsername.Trim();
        next.Email.SetPasswordIfProvided(request.EmailPassword);
        next.Email.SenderEmail = string.IsNullOrWhiteSpace(request.EmailSenderEmail)
            ? next.Email.SenderEmail
            : request.EmailSenderEmail.Trim();
        next.Email.SenderName = string.IsNullOrWhiteSpace(request.EmailSenderName) ? "Our Story" : request.EmailSenderName.Trim();
        next.Email.SiteBaseUrl = Trim(request.EmailSiteBaseUrl).TrimEnd('/');
    }

    private static string NormalizeColorMode(string? colorMode) => colorMode switch {
        "light" => "light",
        "dark" => "dark",
        _ => "auto"
    };

    private static bool NamedEnum<T>(string? text, out T value) where T : struct, Enum {
        var key = text?.Trim();
        return Enum.TryParse(key, ignoreCase: true, out value)
            && string.Equals(Enum.GetName(typeof(T), value), key, StringComparison.OrdinalIgnoreCase);
    }

    private static string Trim(string? value) => (value ?? string.Empty).Trim();

    private static void Length(Dictionary<string, string> errors, string? value, int max, string field, string label) {
        if (value?.Length > max) errors[field] = $"{label}不能超过 {max} 个字符。";
    }

    private static void Required(Dictionary<string, string> errors, string? value, int max, string field, string requiredMessage, string label) {
        if (string.IsNullOrWhiteSpace(value)) {
            errors[field] = requiredMessage;
        } else {
            Length(errors, value, max, field, label);
        }
    }

    private static void Range(Dictionary<string, string> errors, bool invalid, string field, string message) {
        if (invalid) errors[field] = message;
    }
}

public static partial class ApiV1Contracts {
    /// <summary>后台站点设置的完整非密钥视图；两个 Has 字段只表示密钥是否存在。</summary>
    public sealed record AdminSettingsData : ApiResponse {
        public string TimeZone { get; init; } = string.Empty;
        public string? StorageDriver { get; init; }
        public string OssRegion { get; init; } = string.Empty;
        public string OssBucket { get; init; } = string.Empty;
        public string OssAccessKeyId { get; init; } = string.Empty;
        public bool HasOssAccessKeySecret { get; init; }
        public string OssPublicBaseUrl { get; init; } = string.Empty;
        public string OssApiEndpoint { get; init; } = string.Empty;
        public bool EmailEnabled { get; init; }
        public string EmailHost { get; init; } = string.Empty;
        public int EmailPort { get; init; }
        public string EmailSecurity { get; init; } = string.Empty;
        public bool HasEmailUsername { get; init; }
        public bool HasEmailPassword { get; init; }
        public bool HasEmailSenderEmail { get; init; }
        public string EmailSenderName { get; init; } = string.Empty;
        public string EmailSiteBaseUrl { get; init; } = string.Empty;
        public string SiteTitle { get; init; } = string.Empty;
        public string SiteDescription { get; init; } = string.Empty;
        public string BoyName { get; init; } = string.Empty;
        public string GirlName { get; init; } = string.Empty;
        public string BoyAvatar { get; init; } = string.Empty;
        public string GirlAvatar { get; init; } = string.Empty;
        public string BoySentence { get; init; } = string.Empty;
        public string GirlSentence { get; init; } = string.Empty;
        public string LoveStartedAt { get; init; } = string.Empty;
        public string HomeSentence { get; init; } = string.Empty;
        public string DailyNote { get; init; } = string.Empty;
        public string LoveLetters { get; init; } = string.Empty;
        public string ColorMode { get; init; } = string.Empty;
        public int MomentsPageSize { get; init; }
        public int HeartbeatDailyLimit { get; init; }
        public bool CommentsRequireMail { get; init; }
        public bool AllowGuestComments { get; init; }
        public bool MembersOnly { get; init; }
        public bool PersonalMode { get; init; }
        public int RewardVisit { get; init; }
        public int RewardHeartbeat { get; init; }
        public int RewardMoment { get; init; }
        public int RewardAnniversary { get; init; }
        public int RewardAffinity { get; init; }
        public int ShopPriceMin { get; init; }
        public int ShopPriceMax { get; init; }
        public int ShopListingDays { get; init; }
        public int ShopValidDays { get; init; }
        public bool CanEditRewards { get; init; }
    }
}
