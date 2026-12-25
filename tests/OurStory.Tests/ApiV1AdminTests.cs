// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Moments;
using OurStory.Services.Storage;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Encodings.Web;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>后台点点滴滴接口：谁能用、校验、密码不外泄、保存前后的值</summary>
public sealed class ApiV1AdminTests : IDisposable {
    private const int Boy = 10;
    private static readonly AntiforgeryStub Valid = new();

    private readonly OurStoryDbContext _db;
    private readonly MomentService _moments;
    private readonly SiteClock _clock = TestDoubles.Clock();

    public ApiV1AdminTests() {
        _db = TestDoubles.Database("api-admin");
        _ = _db.Users.Add(new User { Id = Boy, UserName = "boy", Role = UserRole.Boy });
        _ = _db.SaveChanges();
        _moments = new MomentService(
            _db, new SettingsStub(), new MarkdownRenderer(), TestDoubles.NoPoints(),
            TestDoubles.Notifications(), TestDoubles.Atmosphere(), _clock);
    }

    public void Dispose() {
        GC.SuppressFinalize(this);
        _db.Dispose();
    }

    // ---------- 校验 ----------

    [Fact]
    public void 标题为空或过长时错误落在标题字段上() {
        Assert.Equal("标题不能为空。", ApiV1Admin.Validate(Request(title: "   "))!["title"]);
        Assert.Equal("标题不能超过 180 个字符。", ApiV1Admin.Validate(Request(title: new string('长', 181)))!["title"]);
    }

    [Fact]
    public void 各项长度上限各自报错() {
        var errors = ApiV1Admin.Validate(new ApiV1Admin.MomentSaveRequest(
            Title: "标题", Slug: new string('a', 81), Content: "", Summary: new string('s', 401),
            CoverUrl: new string('u', 501), Mood: new string('m', 33), Location: new string('l', 121),
            MomentDate: null, Password: new string('p', 129), ClearPassword: false,
            Status: null, AllowComment: null));

        Assert.Equal(
            new[] { "coverUrl", "location", "mood", "password", "slug", "summary" },
            errors!.Keys.Order(StringComparer.Ordinal).ToArray());
    }

    [Fact]
    public void 封面地址只认站内相对地址和完整的http地址() {
        foreach (var allowed in new[] { "/uploads/a.jpg", " https://images.example/a.jpg ", "HTTP://example.com/b.png" }) {
            Assert.Null(CoverError(allowed));
        }

        foreach (var blocked in new[] { "javascript:alert(1)", "data:image/svg+xml,x", "//evil.example/a.jpg", "ftp://example.com/a.jpg" }) {
            Assert.NotNull(CoverError(blocked));
        }
    }

    /// <summary>这一份表单在封面地址上的报错；没有就是 null。</summary>
    private static string? CoverError(string? coverUrl) =>
        ApiV1Admin.Validate(Request(coverUrl: coverUrl))?.GetValueOrDefault("coverUrl");

    [Fact]
    public void 状态和日期不合法时各自报错() {
        Assert.Equal("状态只能是「已发布」或「草稿」。", ApiV1Admin.Validate(Request(status: "archived"))!["status"]);
        Assert.Equal("发生日期的格式不对。", ApiV1Admin.Validate(Request(momentDate: "2026-13-45"))!["momentDate"]);
        Assert.Null(ApiV1Admin.Validate(Request(status: " DRAFT ")));

        foreach (var date in new[] { "2026-12-25", "2026-12-25T10:30", "2026-12-25T10:30:45", "2026-12-25 10:30", "2026-12-25 10:30:45" }) {
            Assert.True(ApiV1Admin.TryParseDate(date, out _), date);
        }
    }

    // ---------- 登录与防伪 ----------

    [Fact]
    public void 没登录直接401并且不许缓存() {
        var context = Context(signedIn: false);

        var denied = ApiV1Admin.Deny(context)!;

        Assert.Equal(StatusCodes.Status401Unauthorized, ((IStatusCodeHttpResult)denied).StatusCode);
        Assert.Equal("no-store", context.Response.Headers.CacheControl.ToString());
        Assert.Null(ApiV1Admin.Deny(Context()));
    }

    [Fact]
    public async Task 没过防伪校验时不保存也不删除() {
        var invalid = new AntiforgeryStub { Valid = false };

        var (created, status) = await SendAsync(await ApiV1Admin.CreateAsync(Context(), Request(title: "第一版"), _moments, _clock, invalid));
        Assert.Equal(StatusCodes.Status400BadRequest, status);
        Assert.Empty(_db.Moments);

        var existing = await SeedAsync("kept");
        var (_, deleteStatus) = await SendAsync(await ApiV1Admin.DeleteAsync(Context(), existing.Id, _moments, invalid));
        Assert.Equal(StatusCodes.Status400BadRequest, deleteStatus);
        Assert.NotNull(await _moments.GetByIdAsync(existing.Id, CancellationToken.None));
    }

    // ---------- 契约里不出现密码 ----------

    [Fact]
    public async Task 编辑契约只说有没有密码不发密码本身() {
        var moment = await SeedAsync("locked", password: "s3cret-暗号", status: MomentStatus.Draft);

        var (json, _) = await SendAsync(ApiV1Admin.Edit(moment, _clock));

        Assert.True(json.GetProperty("hasPassword").GetBoolean());
        Assert.DoesNotContain("s3cret", json.GetRawText(), StringComparison.Ordinal);
        Assert.Equal("draft", json.GetProperty("status").GetString());
        Assert.Equal("/moments/locked", json.GetProperty("url").GetString());
        // 按站点时区显示；时刻不带时区标记，由前端原样填进日期输入框
        Assert.Equal(_clock.ToLocal(moment.MomentDate).ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture), json.GetProperty("momentDate").GetString());
    }

    [Fact]
    public async Task 列表契约区分草稿和已发布且不含密码() {
        _ = await SeedAsync("open");
        _ = await SeedAsync("draft", password: "hidden", status: MomentStatus.Draft);
        var items = await _moments.ListForAdminAsync(1, ApiV1Admin.PageSize);
        var root = Path.GetTempPath();
        var media = new MediaUrls(new StoragePaths(root, root, "/uploads"), TestDoubles.Configuration());

        var (json, _) = await SendAsync(ApiV1Admin.Page(items, media, new SiteSettings { BoyName = "他" }, _clock));

        var draft = json.GetProperty("items").EnumerateArray().Single(item => item.GetProperty("slug").GetString() == "draft");
        Assert.Equal("draft", draft.GetProperty("status").GetString());
        Assert.True(draft.GetProperty("isProtected").GetBoolean());
        Assert.Equal("/moments/draft", draft.GetProperty("url").GetString());
        Assert.Equal("他", draft.GetProperty("authorName").GetString());
        Assert.DoesNotContain("hidden", json.GetRawText(), StringComparison.Ordinal);
    }

    // ---------- 表单到服务层模型的换算 ----------

    [Fact]
    public void 不填新密码时沿用原来的明确去掉才清掉() {
        var existing = new Moment { Password = "old" };

        Assert.Equal("old", ApiV1Admin.ToEditModel(Request(password: null), existing, _clock).Password);
        Assert.Equal("old", ApiV1Admin.ToEditModel(Request(password: "   "), existing, _clock).Password);
        Assert.Equal(" new ", ApiV1Admin.ToEditModel(Request(password: " new "), existing, _clock).Password);
        Assert.Null(ApiV1Admin.ToEditModel(Request(password: "new", clearPassword: true), existing, _clock).Password);
        Assert.Equal("new", ApiV1Admin.ToEditModel(Request(password: "new"), null, _clock).Password);
    }

    [Fact]
    public void 没填的可选项沿用原值新建时用默认值() {
        var existing = new Moment {
            Status = MomentStatus.Draft,
            AllowComment = false,
            MomentDate = new DateTimeOffset(2025, 1, 2, 3, 4, 0, TimeSpan.Zero)
        };

        var kept = ApiV1Admin.ToEditModel(Request(momentDate: null, status: null, allowComment: null), existing, _clock);

        Assert.Equal(MomentStatus.Draft, kept.Status);
        Assert.False(kept.AllowComment);
        Assert.Equal(_clock.ToLocal(existing.MomentDate), kept.MomentDate);

        var created = ApiV1Admin.ToEditModel(Request(momentDate: "2026-05-20T14:30"), null, _clock);

        Assert.Equal(new DateTime(2026, 5, 20, 14, 30, 0), created.MomentDate);
        Assert.Equal(MomentStatus.Published, created.Status);
        Assert.True(created.AllowComment);
    }

    // ---------- 走真实服务的增删改 ----------

    [Fact]
    public async Task 新建后返回服务端定下的地址和作者() {
        var (json, status) = await SendAsync(
            await ApiV1Admin.CreateAsync(Context(), Request(title: " 海边 ", slug: "sea", momentDate: "2026-05-20"), _moments, _clock, Valid));

        Assert.Equal(StatusCodes.Status201Created, status);
        Assert.Equal("sea", json.GetProperty("slug").GetString());
        Assert.Equal("/moments/sea", json.GetProperty("url").GetString());

        var saved = await _moments.GetByIdAsync(json.GetProperty("id").GetInt32(), CancellationToken.None);
        Assert.Equal("海边", saved!.Title);
        Assert.Equal(Boy, saved.AuthorId);
        // 发生日期按站点时区理解，存进去再读出来还是同一个墙上时钟
        Assert.Equal(new DateTime(2026, 5, 20, 0, 0, 0), _clock.ToLocal(saved.MomentDate));
    }

    [Fact]
    public async Task 地址短名留空时返回保存后重新生成的那一个() {
        var id = (await SeedAsync("old-name")).Id;

        var (renamed, _) = await SendAsync(
            await ApiV1Admin.UpdateAsync(Context(), id, Request(title: "New Name", slug: ""), _moments, _clock, Valid));

        Assert.Equal("new-name", renamed.GetProperty("slug").GetString());
        Assert.Equal("/moments/new-name", renamed.GetProperty("url").GetString());

        var (kept, _) = await SendAsync(
            await ApiV1Admin.UpdateAsync(Context(), id, Request(title: "第三个标题", slug: "new-name"), _moments, _clock, Valid));

        Assert.Equal("new-name", kept.GetProperty("slug").GetString());
    }

    [Fact]
    public async Task 更新时不填密码锁还在也能改密码能去掉() {
        var id = (await SeedAsync("locked", password: "1234")).Id;

        _ = await ApiV1Admin.UpdateAsync(Context(), id, Request(title: "改了标题"), _moments, _clock, Valid);
        Assert.Equal("1234", (await _moments.GetByIdAsync(id, CancellationToken.None))!.Password);

        _ = await ApiV1Admin.UpdateAsync(Context(), id, Request(title: "改了标题", password: "5678"), _moments, _clock, Valid);
        Assert.Equal("5678", (await _moments.GetByIdAsync(id, CancellationToken.None))!.Password);

        var (cleared, _) = await SendAsync(
            await ApiV1Admin.UpdateAsync(Context(), id, Request(clearPassword: true), _moments, _clock, Valid));

        Assert.True(cleared.GetProperty("ok").GetBoolean());
        Assert.Null((await _moments.GetByIdAsync(id, CancellationToken.None))!.Password);
    }

    [Fact]
    public async Task 更新时没传状态草稿不会被发布() {
        var id = (await SeedAsync("draft", status: MomentStatus.Draft)).Id;

        foreach (var untouched in new string?[] { null, "", "  " }) {
            _ = await ApiV1Admin.UpdateAsync(Context(), id, Request(title: "动了一下", status: untouched), _moments, _clock, Valid);
            Assert.Equal(MomentStatus.Draft, (await _moments.GetByIdAsync(id, CancellationToken.None))!.Status);
        }

        _ = await ApiV1Admin.UpdateAsync(Context(), id, Request(status: "published"), _moments, _clock, Valid);
        Assert.Equal(MomentStatus.Published, (await _moments.GetByIdAsync(id, CancellationToken.None))!.Status);
    }

    [Fact]
    public async Task 校验不通过时按字段返回并且什么都不写() {
        var id = (await SeedAsync("kept")).Id;

        var (json, status) = await SendAsync(
            await ApiV1Admin.UpdateAsync(Context(), id, Request(title: ""), _moments, _clock, Valid));

        Assert.Equal(StatusCodes.Status422UnprocessableEntity, status);
        Assert.False(json.GetProperty("ok").GetBoolean());
        Assert.Equal("标题不能为空。", json.GetProperty("errors").GetProperty("title").GetString());
        Assert.Equal("kept", (await _moments.GetByIdAsync(id, CancellationToken.None))!.Title);
    }

    [Fact]
    public async Task 更新或删除不存在的记录返回404() {
        var (updated, status) = await SendAsync(await ApiV1Admin.UpdateAsync(Context(), 999, Request(), _moments, _clock, Valid));
        Assert.Equal(StatusCodes.Status404NotFound, status);

        var (deleted, deleteStatus) = await SendAsync(await ApiV1Admin.DeleteAsync(Context(), 999, _moments, Valid));
        Assert.Equal(StatusCodes.Status404NotFound, deleteStatus);
        Assert.Equal("这条记录不存在。", deleted.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 删除后记录不再存在() {
        var id = (await SeedAsync("gone")).Id;

        var (json, status) = await SendAsync(await ApiV1Admin.DeleteAsync(Context(), id, _moments, Valid));

        Assert.Equal(StatusCodes.Status200OK, status);
        Assert.True(json.GetProperty("ok").GetBoolean());
        Assert.Null(await _moments.GetByIdAsync(id, CancellationToken.None));
    }

    // ---------- 上传与预览 ----------

    [Fact]
    public async Task 上传成功返回可以直接贴进正文的地址() {
        var attachments = new AttachmentStub();

        var (json, status) = await SendAsync(await ApiV1Admin.UploadAsync(Context(), Photo(), attachments, Valid));

        Assert.Equal(StatusCodes.Status200OK, status);
        Assert.Equal("/uploads/2026/new.jpg", json.GetProperty("url").GetString());
        Assert.True(attachments.Called);
    }

    [Fact]
    public async Task 没选图片或者没登录都不碰存储() {
        var attachments = new AttachmentStub();

        var (_, status) = await SendAsync(await ApiV1Admin.UploadAsync(Context(), null, attachments, Valid));
        Assert.Equal(StatusCodes.Status400BadRequest, status);

        var (_, denied) = await SendAsync(await ApiV1Admin.UploadAsync(Context(signedIn: false), Photo(), attachments, Valid), signedIn: false);
        Assert.Equal(StatusCodes.Status401Unauthorized, denied);

        Assert.False(attachments.Called);
    }

    [Fact]
    public async Task 上传失败时把存储给的原因原样带回() {
        var attachments = new AttachmentStub { Result = UploadResult.Fail("只支持这些格式：jpg、png。") };

        var (json, status) = await SendAsync(await ApiV1Admin.UploadAsync(Context(), Photo(), attachments, Valid));

        Assert.Equal(StatusCodes.Status400BadRequest, status);
        Assert.Equal("只支持这些格式：jpg、png。", json.GetProperty("message").GetString());
    }

    [Fact]
    public async Task 预览用和正文一样的Markdown规则() {
        var article = NoImageArticle();

        var (json, status) = await SendAsync(
            await ApiV1Admin.PreviewAsync(Context(), new("**加粗**\n\n## 小标题"), new MarkdownRenderer(), article, Valid));

        Assert.Equal(StatusCodes.Status200OK, status);
        var html = json.GetProperty("html").GetString();
        Assert.Contains("<strong>加粗</strong>", html, StringComparison.Ordinal);
        // 小标题带锚点 id，和前台正文渲染出来的一样
        Assert.Contains("<h2 id=", html, StringComparison.Ordinal);
        Assert.Contains("小标题</h2>", html, StringComparison.Ordinal);
    }

    // ---------- 辅助 ----------

    private static ApiV1Admin.MomentSaveRequest Request(
        string? title = "标题",
        string? slug = "slug",
        string? coverUrl = null,
        string? momentDate = "2026-05-20",
        string? password = null,
        bool? clearPassword = false,
        string? status = "published",
        bool? allowComment = true) => new(
        title, slug, Content: "正文", Summary: null, CoverUrl: coverUrl, Mood: null, Location: null,
        MomentDate: momentDate, Password: password, ClearPassword: clearPassword,
        Status: status, AllowComment: allowComment);

    private static DefaultHttpContext Context(bool signedIn = true) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (signedIn) {
            var identity = new GenericIdentity("boy", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, Boy.ToString(CultureInfo.InvariantCulture)));
            context.User = new ClaimsPrincipal(identity);
        }

        return context;
    }

    private async Task<Moment> SeedAsync(string slug, string? password = null, MomentStatus status = MomentStatus.Published) {
        var moment = new Moment {
            Title = slug,
            Slug = slug,
            AuthorId = Boy,
            Content = "正文",
            ContentHtml = "<p>正文</p>",
            CoverUrl = "/uploads/2026/row.jpg",
            MomentDate = new DateTimeOffset(2026, 5, 20, 6, 30, 0, TimeSpan.Zero),
            Password = password,
            Status = status
        };
        _ = _db.Moments.Add(moment);
        _ = await _db.SaveChangesAsync();
        return moment;
    }

    private static FormFile Photo() {
        var stream = new MemoryStream([0xFF, 0xD8, 0xFF, 0xE0]);
        return new FormFile(stream, 0, stream.Length, "file", "photo.jpg") {
            Headers = new HeaderDictionary(),
            ContentType = "image/jpeg"
        };
    }

    /// <summary>正文里没有图片时不会去碰磁盘，路径指到临时目录就够了。</summary>
    private static ArticleMedia NoImageArticle() {
        var root = Path.GetTempPath();
        var paths = new StoragePaths(root, root, "/uploads");
        return new ArticleMedia(
            new MediaUrls(paths, TestDoubles.Configuration()),
            new ThumbnailService(paths, new MemoryCache(new MemoryCacheOptions()), NullLogger<ThumbnailService>.Instance),
            HtmlEncoder.Default);
    }

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result, bool signedIn = true) {
        var context = Context(signedIn);
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        return (JsonDocument.Parse(await reader.ReadToEndAsync()).RootElement, context.Response.StatusCode);
    }

    private sealed class AntiforgeryStub : IAntiforgery {
        public bool Valid { get; init; } = true;

        public AntiforgeryTokenSet GetAndStoreTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");

        public AntiforgeryTokenSet GetTokens(HttpContext context) => new("request", "cookie", "__RequestVerificationToken", "X-CSRF-Token");

        public Task<bool> IsRequestValidAsync(HttpContext context) => Task.FromResult(Valid);

        public Task ValidateRequestAsync(HttpContext context) =>
            Valid ? Task.CompletedTask : throw new AntiforgeryValidationException("invalid");

        public void SetCookieTokenAndHeader(HttpContext context) { }
    }

    private sealed class AttachmentStub : IAttachmentService {
        public bool Called { get; private set; }
        public UploadResult Result { get; init; } = UploadResult.Ok("/uploads/2026/new.jpg", "ourstory/public/2026/new.jpg");

        public string DriverName => "local";

        public Task<UploadResult> UploadAsync(Stream content, string fileName, long length, CancellationToken cancellationToken = default) {
            Called = true;
            return Task.FromResult(Result);
        }
    }
}
