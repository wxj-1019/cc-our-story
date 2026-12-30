// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Data;
using OurStory.Services.LlmAtmosphere;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>氛围组的 v1 接口：公用规矩、角色增删改复制、试写，以及 API Key 只写不读。</summary>
public sealed class ApiV1AtmosphereTests : IDisposable {
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ourstory-atmosphere-api", Guid.NewGuid().ToString("n"));
    private readonly OurStoryDbContext _db;

    public ApiV1AtmosphereTests() {
        _db = TestDoubles.Database("api-atmosphere");
        _db.Users.Add(new User { Id = 10, UserName = "boy", Role = UserRole.Boy, IsActive = true });
        _db.SaveChanges();
        _ = Directory.CreateDirectory(_root);
    }

    [Fact]
    public async Task 总览带着公用规矩角色和话题密钥只给有没有() {
        var configuration = Configuration();
        configuration.LlmAtmosphere.Members.Add(new LlmAtmosphereMember {
            Id = "m1",
            Name = "小暖",
            BaseUrl = "https://llm.example.com/v1",
            Model = "model-x",
            ApiKey = "secret-key-1",
            Enabled = true,
            Prompt = "温柔一点"
        });
        _db.Moments.Add(new Moment { Title = "海边的下午", Slug = "sea", ContentHtml = "<p>正文</p>", Status = MomentStatus.Published, AllowComment = true });
        _db.SaveChanges();

        var (json, status) = await SendAsync(await ApiV1Atmosphere.PageAsync(Context(), configuration, _db));

        Assert.Equal(200, status);
        var member = json.GetProperty("members")[0];
        Assert.Equal("小暖", member.GetProperty("name").GetString());
        Assert.True(member.GetProperty("hasApiKey").GetBoolean());
        Assert.False(member.TryGetProperty("apiKey", out _));
        Assert.Equal("温柔一点", member.GetProperty("prompt").GetString());
        Assert.Equal(0, member.GetProperty("commentCount").GetInt32());
        Assert.Equal("海边的下午", json.GetProperty("topics")[0].GetProperty("title").GetString());
        Assert.Equal(0, json.GetProperty("orphanCount").GetInt32());
        Assert.DoesNotContain("secret-key-1", json.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task 公用规矩按字段校验并保存() {
        var configuration = Configuration();

        var invalid = await ApiV1Atmosphere.SaveSettings(Context(), new(true, false, 99, 30, 3, 20, 60, 3), configuration, new AntiforgeryStub());
        Assert.Equal(422, (await SendAsync(invalid)).Status);

        var saved = await ApiV1Atmosphere.SaveSettings(Context(), new(true, false, 6, 30, 3, 20, 60, 3), configuration, new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(saved)).Status);
        Assert.True(configuration.LlmAtmosphere.Enabled);
        Assert.False(configuration.LlmAtmosphere.IncludeProtected);
        Assert.Equal(6, configuration.LlmAtmosphere.MaxCommentsPerMoment);
    }

    [Fact]
    public async Task 角色能建能改密钥留空就是不变复制默认停用() {
        var configuration = Configuration();

        // 新角色没填 Key：先拦下来
        var missing = await ApiV1Atmosphere.SaveMember(Context(), new(null, "小暖", "https://llm.example.com", "model-x", "", null, "温柔一点", true, false, 60, 70, 3, 90, 1024), configuration, new AntiforgeryStub());
        Assert.Equal(422, (await SendAsync(missing)).Status);

        var (created, createdStatus) = await SendAsync(await ApiV1Atmosphere.SaveMember(Context(), new(null, "小暖", "https://llm.example.com", "model-x", "secret-1", null, "温柔一点", true, false, 60, 70, 3, 90, 1024), configuration, new AntiforgeryStub()));
        Assert.Equal(201, createdStatus);
        var id = created.GetProperty("id").GetString()!;
        Assert.False(string.IsNullOrEmpty(id));

        // 改一次：Key 留空，原来的那份还在
        var (updated, updatedStatus) = await SendAsync(await ApiV1Atmosphere.SaveMember(Context(), new(id, "小暖二号", "https://llm.example.com", "model-y", "", null, "温柔一点", true, false, 60, 70, 3, 90, 1024), configuration, new AntiforgeryStub()));
        Assert.Equal(201, updatedStatus);
        var member = configuration.LlmAtmosphere.Find(id)!;
        Assert.Equal("小暖二号", member.Name);
        Assert.Equal("model-y", member.Model);
        Assert.Equal("secret-1", member.ApiKey);

        // 复制：有副本，默认停用
        var (copy, copyStatus) = await SendAsync(await ApiV1Atmosphere.DuplicateMember(Context(), id, configuration, new AntiforgeryStub()));
        Assert.Equal(201, copyStatus);
        var copyId = copy.GetProperty("id").GetString();
        Assert.False(configuration.LlmAtmosphere.Find(copyId)!.Enabled);

        // 删除：角色没了，历史留言的条数另算
        Assert.Equal(200, (await SendAsync(await ApiV1Atmosphere.DeleteMember(Context(), copyId!, configuration, new AntiforgeryStub()))).Status);
        Assert.Null(configuration.LlmAtmosphere.Find(copyId));
    }

    [Fact]
    public async Task 试写只回给调用方访客不能碰() {
        var configuration = Configuration();
        configuration.LlmAtmosphere.Members.Add(new LlmAtmosphereMember { Id = "m1", Name = "小暖", ApiKey = "secret" });
        var probe = new AtmosphereProbe(true, "这次写得不错", "模型通道连接正常。");
        var atmosphere = new AtmosphereStub(probe);

        var (json, status) = await SendAsync(await ApiV1Atmosphere.TestMemberAsync(Context(), "m1", new(0, false), atmosphere, new AntiforgeryStub()));

        Assert.Equal(200, status);
        Assert.True(json.GetProperty("ok").GetBoolean());
        Assert.Equal("这次写得不错", json.GetProperty("text").GetString());
        Assert.Equal(401, (await SendAsync(await ApiV1Atmosphere.TestMemberAsync(Context(null), "m1", new(0, false), atmosphere, new AntiforgeryStub()), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Atmosphere.PageAsync(Context(null), configuration, _db), null)).Status);
    }

    public void Dispose() {
        _db.Dispose();
        try {
            if (Directory.Exists(_root)) Directory.Delete(_root, true);
        } catch (IOException) {
            // 临时目录留着就留着
        }
    }

    private ActiveConfiguration Configuration() =>
        new(new ConfigurationStore(_root), new OurStoryConfiguration());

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

    private sealed class AtmosphereStub(AtmosphereProbe probe) : ILlmAtmosphereService {
        public Task<bool> RunAsync(LlmAtmosphereTrigger trigger, CancellationToken cancellationToken = default) => Task.FromResult(false);

        public Task<IReadOnlyList<LlmAtmosphereTrigger>> SweepAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<LlmAtmosphereTrigger>>([]);

        public Task<AtmosphereProbe> ProbeAsync(string memberId, int momentId, bool persist, CancellationToken cancellationToken = default) =>
            Task.FromResult(probe);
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
