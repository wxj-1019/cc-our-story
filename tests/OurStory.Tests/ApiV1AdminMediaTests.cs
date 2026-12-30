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
using OurStory.Core.Abstractions;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Data;
using OurStory.Services.Storage;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>后台图片库的 v1 接口：列表、删除和引用拦截。</summary>
public sealed class ApiV1AdminMediaTests : IAsyncDisposable {
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ourstory-media-api", Guid.NewGuid().ToString("n"));
    private readonly SqliteHarness _harness = SqliteHarness.Create();
    private readonly LocalFileStorage _storage;
    private readonly MediaLibraryService _library;
    private readonly AttachmentService _attachments;
    private int _boyId;

    public ApiV1AdminMediaTests() {
        (_boyId, _) = _harness.SeedCoupleAsync().GetAwaiter().GetResult();
        var paths = new StoragePaths(_root, Path.Combine(_root, "thumbs"), "/uploads");
        var configuration = TestDoubles.Configuration();
        _storage = new LocalFileStorage(paths, configuration, NullLogger<LocalFileStorage>.Instance);
        _attachments = new AttachmentService(_storage, configuration);
        _library = new MediaLibraryService(
            _harness.Db,
            _storage,
            new ThumbnailService(paths, new MemoryCache(new MemoryCacheOptions()), NullLogger<ThumbnailService>.Instance),
            configuration);
    }

    [Fact]
    public async Task 列表按时间倒序给三个地址页码停在最后一页() {
        WriteFile("ourstory/public/2026/photo.png");

        var (json, status) = await SendAsync(await ApiV1AdminMedia.PageAsync(Context(), null, _storage, _attachments, Media(), TestDoubles.Clock()));

        Assert.Equal(200, status);
        var item = json.GetProperty("items")[0];
        Assert.Equal("ourstory/public/2026/photo.png", item.GetProperty("objectKey").GetString());
        Assert.Equal("/uploads/ourstory/public/2026/photo.png", item.GetProperty("url").GetString());
        Assert.Equal("/media/cover/ourstory/public/2026/photo.png", item.GetProperty("thumbUrl").GetString());
        Assert.Equal("/media/preview/ourstory/public/2026/photo.png", item.GetProperty("previewUrl").GetString());
        Assert.Equal("photo.png", item.GetProperty("name").GetString());
        Assert.Equal("本地目录", json.GetProperty("driverName").GetString());
        Assert.Equal(1, json.GetProperty("totalPages").GetInt32());
        // 页码越界夹回最后一页，不报错
        var beyond = (await SendAsync(await ApiV1AdminMedia.PageAsync(Context(), "999", _storage, _attachments, Media(), TestDoubles.Clock()))).Json;
        Assert.Equal(1, beyond.GetProperty("page").GetInt32());
        Assert.Equal(401, (await SendAsync(await ApiV1AdminMedia.PageAsync(Context(null), null, _storage, _attachments, Media(), TestDoubles.Clock()), null)).Status);
    }

    [Fact]
    public async Task 有引用的地方先拦住删完引用才删得掉() {
        const string key = "ourstory/public/2026/photo.png";
        WriteFile(key);
        var storagePaths = new StoragePaths(_root, Path.Combine(_root, "thumbs"), "/uploads");
        var path = Path.Combine(_root, key.Replace('/', Path.DirectorySeparatorChar));
        Assert.True(File.Exists(path));
        _harness.Db.Moments.Add(new Moment { Title = "用到这张图", Slug = "uses-photo", ContentHtml = "<p>正文</p>", CoverUrl = $"/uploads/{key}", Status = MomentStatus.Published, AuthorId = _boyId });
        _harness.Db.SaveChanges();

        var (blocked, blockedStatus) = await SendAsync(await ApiV1AdminMedia.DeleteAsync(Context(), new(key), _library, new AntiforgeryStub()));
        Assert.Equal(409, blockedStatus);
        Assert.True(blocked.GetProperty("references").GetArrayLength() > 0);
        Assert.True(File.Exists(path));

        // 引用清掉以后就删得掉
        var moment = _harness.Db.Moments.Single();
        moment.CoverUrl = null;
        _harness.Db.SaveChanges();
        Assert.Equal(200, (await SendAsync(await ApiV1AdminMedia.DeleteAsync(Context(), new(key), _library, new AntiforgeryStub()))).Status);
        Assert.False(File.Exists(path));

        // 空的对象键和越界的对象键都不处理
        Assert.Equal(400, (await SendAsync(await ApiV1AdminMedia.DeleteAsync(Context(), new(" "), _library, new AntiforgeryStub()))).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1AdminMedia.DeleteAsync(Context(null), new(key), _library, new AntiforgeryStub()), null)).Status);
    }

    public async ValueTask DisposeAsync() {
        await _harness.DisposeAsync();
        try {
            if (Directory.Exists(_root)) Directory.Delete(_root, true);
        } catch (IOException) {
            // 临时目录留着就留着
        }
    }

    private void WriteFile(string key) {
        var path = Path.Combine(_root, key.Replace('/', Path.DirectorySeparatorChar));
        _ = Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, [1, 2, 3, 4]);
    }

    private static MediaUrls Media() =>
        new(new StoragePaths("/data/uploads", "/data/thumbs", "/uploads"), TestDoubles.Configuration());

    private static DefaultHttpContext Context(bool? signedIn = true) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (signedIn == true) {
            var identity = new GenericIdentity("boy", "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, "10"));
            identity.AddClaim(new Claim(ClaimTypes.Role, "Boy"));
            context.User = new ClaimsPrincipal(identity);
        }

        return context;
    }

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result, bool? signedIn = true) {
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

        public AntiforgeryTokenSet GetTokens(HttpContext context) => GetAndStoreTokens(context);

        public Task<bool> IsRequestValidAsync(HttpContext context) => Task.FromResult(Valid);

        public Task ValidateRequestAsync(HttpContext context) =>
            Valid ? Task.CompletedTask : throw new AntiforgeryValidationException("invalid");

        public void SetCookieTokenAndHeader(HttpContext context) { }
    }
}
