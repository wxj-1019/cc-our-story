// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Data;
using OurStory.Services.Archives;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Services.Accounts;
using OurStory.Services.Comments;
using OurStory.Services.Notifications;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using Microsoft.EntityFrameworkCore;
using JsonOptions = Microsoft.AspNetCore.Http.Json.JsonOptions;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>账号、留言后台、导出备份、通知的 v1 接口：谁能用、字段形状、写操作的结果。</summary>
public sealed class ApiV1AdminCoreTests : IDisposable {
    private readonly OurStoryDbContext _db;
    private int _boyId;

    public ApiV1AdminCoreTests() {
        _db = TestDoubles.Database("api-admin-core");
        _db.Users.AddRange(
            new User { Id = 10, UserName = "boy", Role = UserRole.Boy, IsActive = true },
            new User { Id = 11, UserName = "girl", Role = UserRole.Girl, IsActive = true });
        _db.SaveChanges();
        _boyId = 10;
    }

    [Fact]
    public async Task 账号列表没有密码哈希改密码先验当前密码() {
        var users = new UsersStub();
        var settings = new SettingsStub();

        var (page, status) = await SendAsync(await ApiV1Account.PageAsync(Context(), users, settings, ShanghaiClock()));

        Assert.Equal(200, status);
        Assert.Equal(2, page.GetProperty("accounts").GetArrayLength());
        Assert.Equal("boy", page.GetProperty("accounts")[0].GetProperty("userName").GetString());
        Assert.Equal("男主", page.GetProperty("accounts")[0].GetProperty("displayName").GetString());
        Assert.Equal("2026-12-20 18:00", page.GetProperty("accounts")[0].GetProperty("lastLoginAt").GetString());
        Assert.False(page.TryGetProperty("passwordHash", out _));
        Assert.False(page.TryGetProperty("password", out _));

        // 两次输入不一致
        Assert.Equal(422, (await SendAsync(await ApiV1Account.ChangePasswordAsync(Context(), new("old", "new-password-1", "another"), users, new AntiforgeryStub()))).Status);
        // 当前密码不对
        Assert.Equal(400, (await SendAsync(await ApiV1Account.ChangePasswordAsync(Context(), new("wrong", "new-password-1", "new-password-1"), users, new AntiforgeryStub()))).Status);
        // 改对了
        Assert.Equal(200, (await SendAsync(await ApiV1Account.ChangePasswordAsync(Context(), new("old", "new-password-1", "new-password-1"), users, new AntiforgeryStub()))).Status);
        Assert.Equal("new-password-1", users.NewPassword);
        Assert.Equal(401, (await SendAsync(await ApiV1Account.PageAsync(Context(null), users, settings, TestDoubles.Clock()), null)).Status);
    }

    [Fact]
    public async Task 留言列表放出压下删除和导出备份() {
        var comments = new CommentsStub(_db);
        _db.Moments.Add(new Moment { Title = "海边的下午", Slug = "sea", ContentHtml = "<p>正文</p>", Status = MomentStatus.Published });
        _db.SaveChanges();
        _db.Comments.Add(new Comment {
            MomentId = _db.Moments.Single().Id,
            AuthorName = "路过的人",
            Content = "写得真好。",
            IsApproved = false,
            CreatedAt = new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero)
        });
        _db.SaveChanges();

        var (page, status) = await SendAsync(await ApiV1AdminComments.PageAsync(Context(), null, comments, ShanghaiClock()));
        Assert.Equal(200, status);
        var item = page.GetProperty("items")[0];
        Assert.Equal("海边的下午", item.GetProperty("momentTitle").GetString());
        Assert.Equal("/moments/sea", item.GetProperty("momentUrl").GetString());
        Assert.Equal("路过的人", item.GetProperty("authorName").GetString());
        Assert.Equal("写得真好。", item.GetProperty("content").GetString());
        Assert.False(item.GetProperty("isApproved").GetBoolean());
        Assert.Equal("guest", item.GetProperty("source").GetString());
        Assert.Equal("2026-12-20 18:00", item.GetProperty("createdAt").GetString());
        // 访客的邮箱和指纹不带出去
        Assert.False(item.TryGetProperty("authorMail", out _));
        Assert.False(item.TryGetProperty("visitorHash", out _));

        var id = _db.Comments.Single().Id;
        Assert.Equal(200, (await SendAsync(await ApiV1AdminComments.ToggleAsync(Context(), id, new(true), comments, new AntiforgeryStub()))).Status);
        Assert.Equal(200, (await SendAsync(await ApiV1AdminComments.DeleteAsync(Context(), id, comments, new AntiforgeryStub()))).Status);
        Assert.Equal(404, (await SendAsync(await ApiV1AdminComments.DeleteAsync(Context(), id, comments, new AntiforgeryStub()))).Status);

        // 导出备份：返回的是 ZIP 下载，而不是一段 JSON
        var export = await ApiV1Backup.ExportAsync(Context(), new ArchiveStub(), new AntiforgeryStub());
        var file = Assert.IsType<PhysicalFileHttpResult>(export);
        Assert.Equal("application/zip", file.ContentType);
        Assert.StartsWith("cc-our-story-export-", file.FileDownloadName, StringComparison.Ordinal);
        var backup = await ApiV1Backup.BackupAsync(Context(), new ArchiveStub(), new AntiforgeryStub());
        Assert.StartsWith("cc-our-story-backup-", Assert.IsType<PhysicalFileHttpResult>(backup).FileDownloadName, StringComparison.Ordinal);
    }

    [Fact]
    public async Task 完整备份中途失败也会在响应结束时清掉半成品() {
        var context = Context();
        var completion = new CompletionFeature();
        context.Features.Set<IHttpResponseFeature>(completion);
        var archives = new ArchiveStub { FailBackup = true };

        _ = await Assert.ThrowsAsync<IOException>(() => ApiV1Backup.BackupAsync(context, archives, new AntiforgeryStub()));
        var zipPath = archives.ZipPath!;
        Assert.True(File.Exists(zipPath));

        Assert.NotNull(completion.Completed);
        await completion.Completed!();

        Assert.False(File.Exists(zipPath));
    }

    [Fact]
    public async Task 通知设置按人保存密钥不回显设备可移除() {
        var notifications = new NotificationsStub();

        var (page, status) = await SendAsync(await ApiV1Notifications.PageAsync(Context(), notifications));
        Assert.Equal(200, status);
        Assert.Equal("21:00", page.GetProperty("preferences").GetProperty("remindAt").GetString());
        Assert.True(page.GetProperty("preferences").GetProperty("hasEmailAddress").GetBoolean());
        Assert.False(page.GetProperty("preferences").TryGetProperty("emailAddress", out _));
        Assert.DoesNotContain("me@example.com", page.ToString(), StringComparison.Ordinal);
        Assert.Equal(1, page.GetProperty("devices").GetArrayLength());
        Assert.True(page.GetProperty("partner").GetProperty("enabled").GetBoolean());
        Assert.False(page.GetProperty("publicKey").GetString()!.Contains("private", StringComparison.OrdinalIgnoreCase));

        var saved = await ApiV1Notifications.SaveAsync(Context(), new(true, true, false, true, true, true, true, true, true, true, "me@example.com", "21:30"), notifications, new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(saved)).Status);
        Assert.Equal("me@example.com", notifications.Preferences.EmailAddress);
        Assert.Equal(21 * 60 + 30, notifications.Preferences.RemindMinutes);

        // 提醒时间写错：按字段回
        Assert.Equal(422, (await SendAsync(await ApiV1Notifications.SaveAsync(Context(), new(true, true, false, true, true, true, true, true, true, true, "me@example.com", "晚上九点"), notifications, new AntiforgeryStub()))).Status);

        // 站点没配邮件渠道：不能发测试邮件
        Assert.Equal(400, (await SendAsync(await ApiV1Notifications.TestEmailAsync(Context(), new("me@example.com"), notifications, new AntiforgeryStub()))).Status);

        // 移除设备：别人的不能动
        Assert.Equal(404, (await SendAsync(await ApiV1Notifications.RemoveDeviceAsync(Context(), 99, notifications, new AntiforgeryStub()))).Status);
    }

    [Fact]
    public async Task 通知邮箱按旧后台校验站点未配邮件时保留邮箱开关和地址() {
        var notifications = new NotificationsStub { EmailConfigured = true };
        var antiforgery = new AntiforgeryStub();

        var invalid = await ApiV1Notifications.SaveAsync(Context(),
            new(true, true, true, true, true, true, true, true, true, true, "not-an-email", "21:00"),
            notifications, antiforgery);
        Assert.Equal(422, (await SendAsync(invalid)).Status);
        var empty = new NotificationsStub { EmailConfigured = true, HasStoredEmail = false };
        Assert.Equal(422, (await SendAsync(await ApiV1Notifications.SaveAsync(Context(),
            new(true, true, true, true, true, true, true, true, true, true, "", "21:00"),
            empty, antiforgery))).Status);
        Assert.Equal(422, (await SendAsync(await ApiV1Notifications.TestEmailAsync(Context(), new("not-an-email"), notifications, antiforgery))).Status);

        Assert.Equal(200, (await SendAsync(await ApiV1Notifications.SaveAsync(Context(),
            new(true, true, true, true, true, true, true, true, true, true, "new@example.com", "21:00"),
            notifications, antiforgery))).Status);
        Assert.True(notifications.Preferences.EmailEnabled);
        Assert.Equal("new@example.com", notifications.Preferences.EmailAddress);

        // 留空保留原地址；测试邮件也可以直接使用服务器上的那一份，不必把邮箱回显到浏览器。
        Assert.Equal(200, (await SendAsync(await ApiV1Notifications.SaveAsync(Context(),
            new(true, true, true, true, true, true, true, true, true, true, "", "21:00"),
            notifications, antiforgery))).Status);
        Assert.Equal("new@example.com", notifications.Preferences.EmailAddress);
        Assert.Equal(200, (await SendAsync(await ApiV1Notifications.TestEmailAsync(Context(), new(null), notifications, antiforgery))).Status);
        Assert.Equal("new@example.com", notifications.TestEmailAddress);

        notifications.EmailConfigured = false;
        Assert.Equal(200, (await SendAsync(await ApiV1Notifications.SaveAsync(Context(),
            new(true, true, true, true, true, true, true, true, true, true, "ignored@example.com", "21:00"),
            notifications, antiforgery))).Status);
        // 没配站点邮件渠道时，旧后台保留原有的邮箱开关和地址，不用表单里的默认 false 把它清掉。
        Assert.True(notifications.Preferences.EmailEnabled);
        Assert.Equal("new@example.com", notifications.Preferences.EmailAddress);
    }

    public void Dispose() => _db.Dispose();

    private static SiteClock ShanghaiClock() =>
        new(new ActiveConfiguration(new ConfigurationStore("."), new OurStoryConfiguration {
            Site = new SiteOptions { TimeZone = "Asia/Shanghai" }
        }));

    private DefaultHttpContext Context(bool? signedIn = true) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (signedIn == true) {
            var identity = new GenericIdentity("boy", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, _boyId.ToString()));
            identity.AddClaim(new Claim(ClaimTypes.Role, "Boy"));
            context.User = new ClaimsPrincipal(identity);
        }

        return context;
    }

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result, bool? signedIn = true) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (signedIn == true) {
            var identity = new GenericIdentity("boy", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, "10"));
            identity.AddClaim(new Claim(ClaimTypes.Role, "Boy"));
            context.User = new ClaimsPrincipal(identity);
        }
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        return (JsonDocument.Parse(await reader.ReadToEndAsync()).RootElement, context.Response.StatusCode);
    }

    private sealed class UsersStub : IUserService {
        public string? NewPassword { get; private set; }

        public Task<IReadOnlyList<User>> ListAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<User>>([
                new User { Id = 10, UserName = "boy", Role = UserRole.Boy, LastLoginAt = DateTimeOffset.Parse("2026-12-20T10:00:00Z") },
                new User { Id = 11, UserName = "girl", Role = UserRole.Girl, LastLoginAt = null }
            ]);

        public Task<bool> ChangePasswordAsync(int id, string currentPassword, string newPassword, CancellationToken cancellationToken = default) {
            if (currentPassword != "old") return Task.FromResult(false);
            NewPassword = newPassword;
            return Task.FromResult(true);
        }

        public Task ResetPasswordAsync(int id, string newPassword, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task<User?> AuthenticateAsync(string userName, string password, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);

        public Task<User?> FindAsync(int id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);

        public Task<User?> FindByNameAsync(string userName, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);

        public Task<User?> FindByRoleAsync(UserRole role, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
    }

    private sealed class CommentsStub(OurStoryDbContext db) : ICommentService {
        public Task<PagedList<Comment>> ListForAdminAsync(int page, int pageSize, CancellationToken cancellationToken = default) =>
            Task.FromResult(new PagedList<Comment>([.. db.Comments.Include(comment => comment.Moment).ToList()], page, pageSize, db.Comments.Count()));

        public Task<IReadOnlyList<CommentNode>> GetTreeAsync(int momentId, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<CommentNode?> GetByIdAsync(int id, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<Comment> AddAsync(CommentSubmission model, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<int> CountAsync(CancellationToken cancellationToken = default) => Task.FromResult(0);

        public Task<bool> SetApprovedAsync(int id, bool approved, CancellationToken cancellationToken = default) {
            var comment = db.Comments.Single(item => item.Id == id);
            comment.IsApproved = approved;
            _ = db.SaveChanges();
            return Task.FromResult(true);
        }

        public Task<bool> DeleteAsync(int id, CancellationToken cancellationToken = default) {
            var comment = db.Comments.SingleOrDefault(item => item.Id == id);
            if (comment is null) return Task.FromResult(false);
            _ = db.Comments.Remove(comment);
            _ = db.SaveChanges();
            return Task.FromResult(true);
        }
    }

    private sealed class ArchiveStub : IDataArchiveService {
        public bool FailBackup { get; init; }

        public string? ZipPath { get; private set; }

        public Task<ContentExportResult> ExportAsync(string destinationDirectory, CancellationToken cancellationToken = default) =>
            Task.FromResult(new ContentExportResult(0, 0, 0, 0, []));

        public Task<BackupResult> BackupAsync(string zipPath, CancellationToken cancellationToken = default) {
            ZipPath = zipPath;
            File.WriteAllBytes(zipPath, [80, 75, 3, 4]);
            if (FailBackup) throw new IOException("模拟写盘失败");
            return Task.FromResult(new BackupResult(zipPath, 4));
        }
    }

    private sealed class NotificationsStub : INotificationService {
        public NotificationPreferences Preferences { get; private set; } = new() { Enabled = true, RemindMinutes = 21 * 60 };

        public bool IsConfigured => true;

        public bool IsEmailConfigured => EmailConfigured;

        public bool EmailConfigured { get; set; }

        public bool HasStoredEmail { get; set; } = true;

        public string? TestEmailAddress { get; private set; }

        public bool HasConfiguredChannel => true;

        public string PublicKey => "public-vapid-key";

        public Task<NotificationSetting> GetSettingAsync(int userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(new NotificationSetting { UserId = userId, EmailAddress = HasStoredEmail ? (string.IsNullOrWhiteSpace(Preferences.EmailAddress) ? "me@example.com" : Preferences.EmailAddress) : string.Empty, Enabled = true, WebPushEnabled = true, EmailEnabled = Preferences.EmailEnabled, Moments = true, Anniversaries = true, Shop = true, MissYou = true, Comments = true, Affinity = true, Cycle = true, RemindMinutes = 21 * 60 });

        public Task SaveSettingAsync(int userId, NotificationPreferences preferences, CancellationToken cancellationToken = default) {
            Preferences = preferences;
            return Task.CompletedTask;
        }

        public Task<PushDevice> RegisterDeviceAsync(int userId, PushDeviceRegistration registration, string? siteOrigin = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<bool> RemoveDeviceAsync(int userId, string endpoint, CancellationToken cancellationToken = default) => Task.FromResult(false);

        public Task<bool> RemoveDeviceAsync(int userId, long deviceId, CancellationToken cancellationToken = default) => Task.FromResult(deviceId == 1);

        public Task<PushDeviceOwnership> GetOwnershipAsync(int userId, string endpoint, CancellationToken cancellationToken = default) => Task.FromResult(PushDeviceOwnership.Unknown);

        public Task<PartnerReadiness> GetPartnerReadinessAsync(int userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(new PartnerReadiness(true, 1, true, false, false));

        public Task<IReadOnlyList<PushDeviceCard>> GetDevicesAsync(int userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<PushDeviceCard>>([new PushDeviceCard(1, "key-1", "这台手机", DateTime.UtcNow, null)]);

        public Task<NotificationDeliveryResult> SendAsync(NotificationRequest request, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<EmailDeliveryResult> SendTestEmailAsync(int userId, string emailAddress, string? siteOrigin = null, CancellationToken cancellationToken = default) {
            TestEmailAddress = emailAddress;
            return Task.FromResult(new EmailDeliveryResult(0, 0, EmailFailureReason.NotConfigured));
        }

        public Task<int?> GetPartnerIdAsync(int userId, CancellationToken cancellationToken = default) => Task.FromResult<int?>(11);
    }

    private sealed class CompletionFeature : HttpResponseFeature {
        public Func<Task>? Completed { get; private set; }

        public override void OnCompleted(Func<object, Task> callback, object state) =>
            Completed = () => callback(state);
    }

    private sealed class AntiforgeryStub : IAntiforgery {
        public bool Valid { get; init; } = true;

        public AntiforgeryTokenSet GetAndStoreTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");

        public AntiforgeryTokenSet GetTokens(HttpContext context) => GetAndStoreTokens(context);

        public Task<bool> IsRequestValidAsync(HttpContext context) => Task.FromResult(Valid);

        public Task ValidateRequestAsync(HttpContext context) =>
            Valid ? Task.CompletedTask : throw new AntiforgeryValidationException("invalid");

        public void SetCookieTokenAndHeader(HttpContext context) { }
    }
}
