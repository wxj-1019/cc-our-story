// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Data;
using OurStory.Services.Settings;
using OurStory.Web.Api.V1;
using System.Security.Claims;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>站点设置的 v1 接口：完整回显、密钥保留、权限、校验与两处存储的保存顺序。</summary>
public sealed class ApiV1SettingsTests : IDisposable {
    private const string OssSecret = "OSS-SECRET-DO-NOT-RETURN";
    private const string SmtpPassword = "SMTP-PASSWORD-DO-NOT-RETURN";
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ourstory-settings-api", Guid.NewGuid().ToString("n"));
    private readonly OurStoryDbContext _db = TestDoubles.Database("api-settings");
    private readonly MemoryCache _cache = new(new MemoryCacheOptions());

    public ApiV1SettingsTests() => Directory.CreateDirectory(_root);

    [Fact]
    public async Task 读取返回全部非密钥字段和权限而不返回任何密钥或整份配置() {
        var settings = new SettingsStub(new SiteSettings {
            SiteTitle = "我们的站点",
            SiteDescription = "站点描述",
            BoyName = "阿明",
            GirlName = "小雪",
            BoyAvatar = "/boy.png",
            GirlAvatar = "/girl.png",
            BoySentence = "男主寄语",
            GirlSentence = "女主寄语",
            LoveStartedAt = new DateTime(2020, 1, 2, 3, 4, 0, DateTimeKind.Unspecified),
            HomeSentence = "首页文案",
            DailyNote = "第一行\n第二行",
            LoveLetters = ["第一句", "第二句"],
            ColorMode = "dark",
            MomentsPageSize = 20,
            HeartbeatDailyLimit = 88,
            CommentsRequireMail = true,
            AllowGuestComments = false,
            MembersOnly = true,
            PersonalMode = true,
            RewardVisit = 0,
            RewardHeartbeat = 2,
            RewardMoment = 19,
            RewardAnniversary = 20,
            RewardAffinity = 20,
            ShopPriceMin = 1,
            ShopPriceMax = 99999,
            ShopListingDays = 1,
            ShopValidDays = 3650
        });
        var configuration = Configuration(new OurStoryConfiguration {
            Site = new SiteOptions { TimeZone = "Asia/Tokyo" },
            Storage = new StorageOptions {
                Driver = StorageDriver.AliyunOss,
                Oss = new OssOptions {
                    Region = "cn-beijing",
                    Bucket = "love-bucket",
                    AccessKeyId = "public-access-key-id",
                    AccessKeySecret = OssSecret,
                    PublicBaseUrl = "https://img.example.com",
                    ApiEndpoint = "https://oss.example.com"
                }
            },
            Email = new EmailOptions {
                Enabled = true,
                Host = "smtp.example.com",
                Port = 465,
                Security = EmailSecurity.SslTls,
                Username = "smtp-user",
                Password = SmtpPassword,
                SenderEmail = "from@example.com",
                SenderName = "Our Story",
                SiteBaseUrl = "https://love.example.com"
            }
        });

        var (json, status) = await SendAsync(await ApiV1Settings.PageAsync(Context(), settings, configuration));

        Assert.Equal(200, status);
        Assert.True(json.GetProperty("ok").GetBoolean());
        using var expectedDocument = JsonDocument.Parse("""
            {
              "timeZone": "Asia/Tokyo",
              "storageDriver": "aliyunOss",
              "ossRegion": "cn-beijing",
              "ossBucket": "love-bucket",
              "ossAccessKeyId": "public-access-key-id",
              "hasOssAccessKeySecret": true,
              "ossPublicBaseUrl": "https://img.example.com",
              "ossApiEndpoint": "https://oss.example.com",
              "emailEnabled": true,
              "emailHost": "smtp.example.com",
              "emailPort": 465,
              "emailSecurity": "sslTls",
              "hasEmailUsername": true,
              "hasEmailPassword": true,
              "hasEmailSenderEmail": true,
              "emailSenderName": "Our Story",
              "emailSiteBaseUrl": "https://love.example.com",
              "siteTitle": "我们的站点",
              "siteDescription": "站点描述",
              "boyName": "阿明",
              "girlName": "小雪",
              "boyAvatar": "/boy.png",
              "girlAvatar": "/girl.png",
              "boySentence": "男主寄语",
              "girlSentence": "女主寄语",
              "loveStartedAt": "2020-01-02T03:04",
              "homeSentence": "首页文案",
              "dailyNote": "第一行\n第二行",
              "loveLetters": "第一句\n第二句",
              "colorMode": "dark",
              "momentsPageSize": 20,
              "heartbeatDailyLimit": 88,
              "commentsRequireMail": true,
              "allowGuestComments": false,
              "membersOnly": true,
              "personalMode": true,
              "rewardVisit": 0,
              "rewardHeartbeat": 2,
              "rewardMoment": 19,
              "rewardAnniversary": 20,
              "rewardAffinity": 20,
              "shopPriceMin": 1,
              "shopPriceMax": 99999,
              "shopListingDays": 1,
              "shopValidDays": 3650,
              "canEditRewards": true
            }
            """);
        var expected = expectedDocument.RootElement;
        Assert.Equal(expected.EnumerateObject().Count() + 1, json.EnumerateObject().Count());
        foreach (var property in expected.EnumerateObject()) {
            Assert.True(json.TryGetProperty(property.Name, out var actual), $"缺少字段 {property.Name}");
            Assert.Equal(property.Value.GetRawText(), actual.GetRawText());
        }

        Assert.False(json.TryGetProperty("ossAccessKeySecret", out _));
        Assert.False(json.TryGetProperty("emailPassword", out _));
        Assert.False(json.TryGetProperty("configuration", out _));
        Assert.False(json.TryGetProperty("current", out _));
        Assert.DoesNotContain(json.EnumerateObject(), property => property.Name.Contains("hash", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(OssSecret, json.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain(SmtpPassword, json.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain("smtp-user", json.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain("from@example.com", json.ToString(), StringComparison.Ordinal);
        Assert.False(json.TryGetProperty("emailUsername", out _));
        Assert.False(json.TryGetProperty("emailSenderEmail", out _));
    }

    [Fact]
    public async Task 密钥和邮箱留空都保留原值而不是清空() {
        var settings = new SettingsStub();
        var configuration = Configuration(new OurStoryConfiguration {
            Storage = new StorageOptions { Oss = new OssOptions { AccessKeySecret = OssSecret } },
            Email = new EmailOptions { Password = SmtpPassword, Username = "old-user@example.com", SenderEmail = "old-from@example.com" }
        });
        var request = ValidRequest() with {
            OssAccessKeySecret = " \t ",
            EmailPassword = string.Empty,
            EmailUsername = string.Empty,
            EmailSenderEmail = "  "
        };

        var (_, status) = await SendAsync(await ApiV1Settings.SaveAsync(Context(), request, settings, configuration, new AntiforgeryStub()));

        Assert.Equal(200, status);
        Assert.Equal(OssSecret, configuration.Storage.Oss.AccessKeySecret);
        Assert.Equal(SmtpPassword, configuration.Email.Password);
        Assert.Equal("old-user@example.com", configuration.Email.Username);
        Assert.Equal("old-from@example.com", configuration.Email.SenderEmail);

        // 启用邮件时，留空也会用服务器已有的用户名和发件邮箱做校验，而不是把空串当成必填值。
        var enabled = await ApiV1Settings.SaveAsync(Context(), request with { EmailEnabled = true }, settings, configuration, new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(enabled)).Status);
    }

    [Fact]
    public async Task 校验按字段返回四二二包括枚举邮件和二十上限() {
        var settings = new SettingsStub();
        var configuration = Configuration();
        var request = ValidRequest() with {
            TimeZone = new string('t', 65),
            StorageDriver = "1",
            OssRegion = new string('r', 65),
            EmailEnabled = true,
            EmailHost = " ",
            EmailPort = 0,
            EmailSecurity = "2",
            EmailUsername = "user@example.com",
            EmailPassword = string.Empty,
            EmailSenderEmail = "not-an-email",
            EmailSiteBaseUrl = "ftp://love.example.com",
            SiteTitle = " ",
            GirlName = new string('g', 33),
            LoveStartedAt = "not-a-date",
            MomentsPageSize = 101,
            HeartbeatDailyLimit = 0,
            RewardVisit = 21,
            RewardHeartbeat = -1,
            RewardMoment = 21,
            RewardAnniversary = 21,
            RewardAffinity = 21,
            ShopPriceMin = 0,
            ShopPriceMax = 0,
            ShopListingDays = 0,
            ShopValidDays = 3651
        };

        var (json, status) = await SendAsync(await ApiV1Settings.SaveAsync(Context(), request, settings, configuration, new AntiforgeryStub()));

        Assert.Equal(422, status);
        var errors = json.GetProperty("errors");
        string[] fields = [
            "timeZone", "storageDriver", "ossRegion", "emailHost", "emailPort", "emailSecurity",
            "emailPassword", "emailSenderEmail", "emailSiteBaseUrl", "siteTitle", "girlName",
            "loveStartedAt", "momentsPageSize", "heartbeatDailyLimit", "rewardVisit",
            "rewardHeartbeat", "rewardMoment", "rewardAnniversary", "rewardAffinity",
            "shopPriceMin", "shopPriceMax", "shopListingDays", "shopValidDays"
        ];
        Assert.Equal(fields.Order(StringComparer.Ordinal), errors.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal));
        foreach (var field in fields) {
            Assert.False(string.IsNullOrWhiteSpace(errors.GetProperty(field).GetString()));
        }
    }

    [Fact]
    public async Task 只有男方能改九项心意规则女方提交异常数值也只会保留原值() {
        var original = new SiteSettings {
            RewardVisit = 3,
            RewardHeartbeat = 2,
            RewardMoment = 8,
            RewardAnniversary = 12,
            RewardAffinity = 5,
            ShopPriceMin = 5,
            ShopPriceMax = 500,
            ShopListingDays = 30,
            ShopValidDays = 31
        };
        var settings = new SettingsStub(original);
        var configuration = Configuration();
        var malicious = ValidRequest() with {
            RewardVisit = int.MaxValue,
            RewardHeartbeat = -100,
            RewardMoment = 21,
            RewardAnniversary = 100,
            RewardAffinity = 0,
            ShopPriceMin = 99999,
            ShopPriceMax = 1,
            ShopListingDays = 0,
            ShopValidDays = -1
        };

        var (girlPage, _) = await SendAsync(await ApiV1Settings.PageAsync(Context(UserRole.Girl), settings, configuration));
        Assert.False(girlPage.GetProperty("canEditRewards").GetBoolean());
        var (_, girlStatus) = await SendAsync(await ApiV1Settings.SaveAsync(Context(UserRole.Girl), malicious, settings, configuration, new AntiforgeryStub()));

        Assert.Equal(200, girlStatus);
        AssertRewards(original, 3, 2, 8, 12, 5, 5, 500, 30, 31);

        var boyRequest = ValidRequest() with {
            RewardVisit = 0,
            RewardHeartbeat = 1,
            RewardMoment = 19,
            RewardAnniversary = 20,
            RewardAffinity = 20,
            ShopPriceMin = 10,
            ShopPriceMax = 1000,
            ShopListingDays = 60,
            ShopValidDays = 90
        };
        var (_, boyStatus) = await SendAsync(await ApiV1Settings.SaveAsync(Context(), boyRequest, settings, configuration, new AntiforgeryStub()));
        Assert.Equal(200, boyStatus);
        AssertRewards(original, 0, 1, 19, 20, 20, 10, 1000, 60, 90);
    }

    [Fact]
    public async Task 保存同时落到数据库和配置文件并保留旧页面的规范化行为() {
        var settings = new SettingsService(_db, _cache);
        var store = new ConfigurationStore(_root);
        var configuration = new ActiveConfiguration(store, new OurStoryConfiguration {
            Storage = new StorageOptions {
                Prefix = "keep/this-prefix",
                Oss = new OssOptions { AccessKeySecret = "old-oss-secret" }
            },
            Email = new EmailOptions { Password = "old-smtp-password" }
        });
        var request = ValidRequest() with {
            TimeZone = "  ",
            StorageDriver = "aliyunOss",
            OssRegion = " cn-shanghai ",
            OssBucket = " bucket ",
            OssAccessKeyId = " key-id ",
            OssAccessKeySecret = " new-oss-secret ",
            OssPublicBaseUrl = " https://images.example.com/// ",
            OssApiEndpoint = " https://oss-cn.example.com/ ",
            EmailEnabled = true,
            EmailHost = " smtp.example.com ",
            EmailPort = 465,
            EmailSecurity = "sslTls",
            EmailUsername = " user@example.com ",
            EmailPassword = " new-smtp-password ",
            EmailSenderEmail = " from@example.com ",
            EmailSenderName = "  ",
            EmailSiteBaseUrl = " https://love.example.com/ ",
            SiteTitle = " 新站点 ",
            ColorMode = "sepia",
            LoveStartedAt = "2025-06-07T08:09",
            LoveLetters = "  第一句  \n\n 第二句 \r\n",
            MomentsPageSize = 100,
            HeartbeatDailyLimit = 9999,
            RewardVisit = 0,
            RewardHeartbeat = 1,
            RewardMoment = 19,
            RewardAnniversary = 20,
            RewardAffinity = 20,
            ShopPriceMin = 1,
            ShopPriceMax = 99999,
            ShopListingDays = 1,
            ShopValidDays = 3650
        };

        var (_, status) = await SendAsync(await ApiV1Settings.SaveAsync(Context(), request, settings, configuration, new AntiforgeryStub()));

        Assert.Equal(200, status);
        var site = await new SettingsService(_db, _cache).GetAsync();
        Assert.Equal(" 新站点 ", site.SiteTitle);
        Assert.Equal(new DateTime(2025, 6, 7, 8, 9, 0), site.LoveStartedAt);
        Assert.Equal(["第一句", "第二句"], site.LoveLetters);
        Assert.Equal("auto", site.ColorMode);
        Assert.Equal(100, site.MomentsPageSize);
        Assert.Equal(9999, site.HeartbeatDailyLimit);
        AssertRewards(site, 0, 1, 19, 20, 20, 1, 99999, 1, 3650);

        var saved = store.Load(_ => null).Configuration;
        Assert.Equal("Asia/Shanghai", saved.Site.TimeZone);
        Assert.Equal("keep/this-prefix", saved.Storage.Prefix);
        Assert.Equal(StorageDriver.AliyunOss, saved.Storage.Driver);
        Assert.Equal("cn-shanghai", saved.Storage.Oss.Region);
        Assert.Equal("bucket", saved.Storage.Oss.Bucket);
        Assert.Equal("key-id", saved.Storage.Oss.AccessKeyId);
        Assert.Equal("new-oss-secret", saved.Storage.Oss.AccessKeySecret);
        Assert.Equal("https://images.example.com", saved.Storage.Oss.PublicBaseUrl);
        Assert.Equal("https://oss-cn.example.com", saved.Storage.Oss.ApiEndpoint);
        Assert.True(saved.Email.Enabled);
        Assert.Equal("smtp.example.com", saved.Email.Host);
        Assert.Equal(465, saved.Email.Port);
        Assert.Equal(EmailSecurity.SslTls, saved.Email.Security);
        Assert.Equal("user@example.com", saved.Email.Username);
        Assert.Equal(" new-smtp-password ", saved.Email.Password);
        Assert.Equal("from@example.com", saved.Email.SenderEmail);
        Assert.Equal("Our Story", saved.Email.SenderName);
        Assert.Equal("https://love.example.com", saved.Email.SiteBaseUrl);

        var defaults = await ApiV1Settings.SaveAsync(Context(), request with { LoveLetters = " \n\r\n " }, settings, configuration, new AntiforgeryStub());
        Assert.Equal(200, (await SendAsync(defaults)).Status);
        Assert.Equal(SiteSettings.DefaultLoveLetters, (await new SettingsService(_db, _cache).GetAsync()).LoveLetters);
    }

    [Fact]
    public async Task 数据库已保存而配置写入失败时返回五百且不回滚数据库() {
        var settings = new SettingsService(_db, _cache);
        var store = new ConfigurationStore(_root);
        Directory.CreateDirectory(store.FilePath);
        var configuration = new ActiveConfiguration(store, new OurStoryConfiguration());

        var (json, status) = await SendAsync(await ApiV1Settings.SaveAsync(
            Context(), ValidRequest() with { SiteTitle = "已经落库", TimeZone = "Asia/Tokyo" }, settings, configuration, new AntiforgeryStub()));

        Assert.Equal(500, status);
        Assert.Contains("内容已经保存", json.GetProperty("message").GetString(), StringComparison.Ordinal);
        Assert.Equal("已经落库", (await new SettingsService(_db, _cache).GetAsync()).SiteTitle);
        Assert.Equal("Asia/Shanghai", configuration.Site.TimeZone);
    }

    [Fact]
    public async Task 读写都要登录写操作还要防伪校验() {
        var site = new SiteSettings { SiteTitle = "Original" };
        var settings = new SettingsStub(site);
        var configuration = Configuration();

        Assert.Equal(401, (await SendAsync(await ApiV1Settings.PageAsync(Context(null), settings, configuration), null)).Status);
        Assert.Equal(401, (await SendAsync(await ApiV1Settings.SaveAsync(Context(null), ValidRequest(), settings, configuration, new AntiforgeryStub { Valid = false }), null)).Status);
        Assert.Equal(400, (await SendAsync(await ApiV1Settings.SaveAsync(Context(), ValidRequest(), settings, configuration, new AntiforgeryStub { Valid = false }))).Status);
        Assert.Equal("Original", site.SiteTitle);
        Assert.False(File.Exists(configuration.FilePath));
    }

    [Fact]
    public async Task 整站私密和个人模式可由接口保存且校验失败时保持原值() {
        var settings = new SettingsStub();
        var configuration = Configuration();
        var enabled = ValidRequest() with { MembersOnly = true, PersonalMode = true };

        Assert.Equal(200, (await SendAsync(await ApiV1Settings.SaveAsync(Context(), enabled, settings, configuration, new AntiforgeryStub()))).Status);
        var page = await SendAsync(await ApiV1Settings.PageAsync(Context(), settings, configuration));
        Assert.True(page.Json.GetProperty("membersOnly").GetBoolean());
        Assert.True(page.Json.GetProperty("personalMode").GetBoolean());

        var invalid = enabled with { MembersOnly = false, PersonalMode = false, ShopPriceMax = 0 };
        Assert.Equal(422, (await SendAsync(await ApiV1Settings.SaveAsync(Context(), invalid, settings, configuration, new AntiforgeryStub()))).Status);
        Assert.True((await settings.GetAsync()).MembersOnly);
        Assert.True((await settings.GetAsync()).PersonalMode);
    }

    public void Dispose() {
        _db.Dispose();
        _cache.Dispose();
        try {
            if (Directory.Exists(_root)) Directory.Delete(_root, true);
        } catch (IOException) {
            // 临时目录清理失败不影响测试结果。
        }
    }

    private ActiveConfiguration Configuration(OurStoryConfiguration? initial = null) =>
        new(new ConfigurationStore(_root), initial ?? new OurStoryConfiguration());

    private static ApiV1Settings.SettingsRequest ValidRequest() => new() {
        TimeZone = "Asia/Shanghai",
        StorageDriver = "local",
        OssRegion = "cn-beijing",
        OssBucket = "bucket",
        OssAccessKeyId = "key-id",
        OssAccessKeySecret = "new-oss-secret",
        OssPublicBaseUrl = "https://img.example.com",
        OssApiEndpoint = "https://oss.example.com",
        EmailEnabled = false,
        EmailHost = "smtp.example.com",
        EmailPort = 587,
        EmailSecurity = "startTls",
        EmailUsername = "user@example.com",
        EmailPassword = "new-email-password",
        EmailSenderEmail = "from@example.com",
        EmailSenderName = "Our Story",
        EmailSiteBaseUrl = "https://love.example.com",
        SiteTitle = "Our Story",
        SiteDescription = "Description",
        BoyName = "Boy",
        GirlName = "Girl",
        BoyAvatar = "/boy.png",
        GirlAvatar = "/girl.png",
        BoySentence = "Boy sentence",
        GirlSentence = "Girl sentence",
        LoveStartedAt = "2024-05-20T20:00",
        HomeSentence = "Home sentence",
        DailyNote = "Daily note",
        LoveLetters = "Love letter",
        ColorMode = "dark",
        MomentsPageSize = 10,
        HeartbeatDailyLimit = 99,
        CommentsRequireMail = true,
        AllowGuestComments = false,
        MembersOnly = false,
        PersonalMode = false,
        RewardVisit = 3,
        RewardHeartbeat = 2,
        RewardMoment = 8,
        RewardAnniversary = 12,
        RewardAffinity = 5,
        ShopPriceMin = 5,
        ShopPriceMax = 500,
        ShopListingDays = 30,
        ShopValidDays = 30
    };

    private static void AssertRewards(
        SiteSettings site,
        int visit,
        int heartbeat,
        int moment,
        int anniversary,
        int affinity,
        int priceMin,
        int priceMax,
        int listingDays,
        int validDays) {
        Assert.Equal(visit, site.RewardVisit);
        Assert.Equal(heartbeat, site.RewardHeartbeat);
        Assert.Equal(moment, site.RewardMoment);
        Assert.Equal(anniversary, site.RewardAnniversary);
        Assert.Equal(affinity, site.RewardAffinity);
        Assert.Equal(priceMin, site.ShopPriceMin);
        Assert.Equal(priceMax, site.ShopPriceMax);
        Assert.Equal(listingDays, site.ShopListingDays);
        Assert.Equal(validDays, site.ShopValidDays);
    }

    private static DefaultHttpContext Context(UserRole? role = UserRole.Boy) {
        var context = new DefaultHttpContext {
            RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider()
        };
        if (role is { } userRole) {
            var name = userRole == UserRole.Boy ? "boy" : "girl";
            var identity = new GenericIdentity(name, "Cookie");
            identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, userRole == UserRole.Boy ? "10" : "11"));
            identity.AddClaim(new Claim(ClaimTypes.Role, userRole.ToString()));
            context.User = new ClaimsPrincipal(identity);
        }

        return context;
    }

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result, UserRole? role = UserRole.Boy) {
        var context = Context(role);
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
