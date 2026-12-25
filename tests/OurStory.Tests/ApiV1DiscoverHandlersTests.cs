// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Services.Anniversaries;
using OurStory.Services.Storage;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 发现与回看接口里「地址里的参数怎么读」「按访问者怎么取数」这一段。
/// 交出去的字段形状在 ApiV1DiscoverTests。
/// </summary>
public class ApiV1DiscoverHandlersTests {
    // ---------- 地址里的参数 ----------

    [Fact]
    public void 数字只认一串数() {
        Assert.Equal(12, ApiV1Params.Number("12"));
        Assert.Equal(0, ApiV1Params.Number("0000"));
        Assert.Equal(int.MaxValue, ApiV1Params.Number("2147483647"));
        // 带正负号、小数点、空白、全角数字的，还有放不进整数的，都按「没给」处理
        foreach (var text in new string?[] { null, "", "abc", "-3", "+3", " 12", "12 ", "3.0", "1e3", "2147483648", "１２", "12abc" }) {
            Assert.Null(ApiV1Params.Number(text));
        }
    }

    [Theory]
    [InlineData(null, 1)]
    [InlineData("", 1)]
    [InlineData("abc", 1)]
    [InlineData("0", 1)]
    [InlineData("-3", 1)]
    [InlineData("2", 2)]
    [InlineData("0002", 2)]
    [InlineData("100000", ApiV1Params.MaxPage)]
    [InlineData("2147483647", ApiV1Params.MaxPage)]
    public void 页码读不出来或是非正数都当第一页大得离谱的夹到上限(string? page, int expected) {
        Assert.Equal(expected, ApiV1Params.Page(page));
    }

    /// <summary>服务里按「(页码 - 1) × 每页条数」算偏移量，页码不夹的话乘出来是负数。</summary>
    [Fact]
    public void 页码夹到上限以后算偏移量不会溢出() {
        var page = ApiV1Params.Page("2147483647");

        Assert.Equal(ApiV1Params.MaxPage, page);
        Assert.Equal((ApiV1Params.MaxPage - 1) * 24, (page - 1) * 24);
    }

    [Fact]
    public void 年度回顾的年份四位而且已经到来的才认() {
        Assert.Equal((null, true), ApiV1Review.ResolveYear(null, 2026));
        Assert.Equal((null, true), ApiV1Review.ResolveYear("", 2026));
        Assert.Equal((2026, true), ApiV1Review.ResolveYear("2026", 2026));
        Assert.Equal((2025, true), ApiV1Review.ResolveYear("2025", 2026));
        Assert.Equal((1000, true), ApiV1Review.ResolveYear("1000", 2026));
        // 还没到来的
        Assert.Equal((2999, false), ApiV1Review.ResolveYear("2999", 2026));
        // 不是四位的
        Assert.Equal((25, false), ApiV1Review.ResolveYear("25", 2026));
        Assert.Equal((999, false), ApiV1Review.ResolveYear("999", 2026));
        // 0 年
        Assert.Equal((0, false), ApiV1Review.ResolveYear("0000", 2026));
        // 读不出数字的，和放不进整数的
        Assert.Equal((null, false), ApiV1Review.ResolveYear("abcd", 2026));
        Assert.Equal((null, false), ApiV1Review.ResolveYear("99999999999", 2026));
        Assert.Equal((null, false), ApiV1Review.ResolveYear(" 2025", 2026));
    }

    [Theory]
    [InlineData("1", true)]
    [InlineData("true", true)]
    [InlineData("TRUE", true)]
    [InlineData("True", true)]
    [InlineData(null, false)]
    [InlineData("", false)]
    [InlineData("0", false)]
    [InlineData("false", false)]
    [InlineData("yes", false)]
    public void 闰月标记只认一和真不分大小写(string? leap, bool expected) {
        Assert.Equal(expected, ApiV1Anniversaries.IsLeap(leap));
    }

    // ---------- 纪念日列表 ----------

    [Fact]
    public async Task 纪念日列表对访客不问私密有几条也不带私密的日子() {
        var service = new AnniversaryServiceSpy(Items());

        var (json, status) = await SendAsync(await ApiV1Anniversaries.GetAsync(
            false, null, null, null, false, service, TestDoubles.Clock(), Media(), default));

        Assert.Equal(200, status);
        Assert.False(service.OwnerRequested);
        Assert.Equal(0, service.PrivateCountAsked);
        Assert.Equal(3, json.GetProperty("totalCount").GetInt32());
        Assert.Equal(0, json.GetProperty("privateCount").GetInt32());
        // 时间轴按原来的日期从近到远
        Assert.Equal([4, 3, 1], Ids(json.GetProperty("timeline")));
        Assert.DoesNotContain("只给两个人看", json.GetRawText());
    }

    [Fact]
    public async Task 纪念日列表对登录成员带着私密的日子和私密条数() {
        var service = new AnniversaryServiceSpy(Items());

        var (json, status) = await SendAsync(await ApiV1Anniversaries.GetAsync(
            true, null, null, null, false, service, TestDoubles.Clock(), Media(), default));

        Assert.Equal(200, status);
        Assert.True(service.OwnerRequested);
        Assert.Equal(1, service.PrivateCountAsked);
        Assert.Equal(4, json.GetProperty("totalCount").GetInt32());
        Assert.Equal(1, json.GetProperty("privateCount").GetInt32());
        var timeline = json.GetProperty("timeline");
        Assert.Equal([4, 2, 3, 1], Ids(timeline));
        Assert.Equal([false, true, false, false], [.. timeline.EnumerateArray().Select(item => item.GetProperty("isPrivate").GetBoolean())]);
    }

    [Fact]
    public async Task 纪念日月历按地址里的历法年月和闰月来历法不分大小写() {
        var service = new AnniversaryServiceSpy([]);

        var lunar = (await JsonAsync(await ApiV1Anniversaries.GetAsync(
            false, "LUNAR", 2025, 6, true, service, TestDoubles.Clock(), Media(), default))).GetProperty("calendar");

        // 2025 年有闰六月
        Assert.True(lunar.GetProperty("lunar").GetBoolean());
        Assert.Equal(2025, lunar.GetProperty("year").GetInt32());
        Assert.Equal(6, lunar.GetProperty("month").GetInt32());
        Assert.True(lunar.GetProperty("leap").GetBoolean());
        Assert.Equal("6-leap", lunar.GetProperty("monthKey").GetString());

        // lunar 以外的都按公历看，包括没给历法的
        foreach (var name in new string?[] { "SOLAR", "solar", "whatever", null, "" }) {
            var solar = (await JsonAsync(await ApiV1Anniversaries.GetAsync(
                false, name, 2026, 4, false, service, TestDoubles.Clock(), Media(), default))).GetProperty("calendar");
            Assert.False(solar.GetProperty("lunar").GetBoolean());
            Assert.Equal("4", solar.GetProperty("monthKey").GetString());
        }
    }

    [Fact]
    public async Task 纪念日月历没给年月时看今天所在的那个月() {
        var clock = TestDoubles.Clock();

        var json = await JsonAsync(await ApiV1Anniversaries.GetAsync(
            false, null, null, null, false, new AnniversaryServiceSpy([]), clock, Media(), default));

        var calendar = json.GetProperty("calendar");
        Assert.Equal(clock.Today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), json.GetProperty("today").GetString());
        Assert.Equal(clock.Today.Year, calendar.GetProperty("year").GetInt32());
        Assert.Equal(clock.Today.Month, calendar.GetProperty("month").GetInt32());
        // 整张月历只有今天那一格标着今天
        var marked = calendar.GetProperty("cells").EnumerateArray()
            .Where(cell => cell.GetProperty("isToday").GetBoolean())
            .ToArray();
        Assert.Equal(clock.Today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            Assert.Single(marked).GetProperty("solarDate").GetString());
    }

    // ---------- 纪念日详情 ----------

    [Fact]
    public async Task 纪念日详情对访客来说私密的日子和不存在的一样是四十四() {
        var service = new AnniversaryServiceSpy(Items());

        foreach (var id in new[] { 2, 99, 0 }) {
            var (json, status) = await SendAsync(await ApiV1Anniversaries.GetDetailAsync(
                id, false, service, NoImageArticle(), TestDoubles.Clock(), Media(), default));

            Assert.Equal(404, status);
            Assert.False(json.GetProperty("ok").GetBoolean());
            Assert.Equal("这个日子不存在。", json.GetProperty("message").GetString());
            Assert.DoesNotContain("只给两个人看的故事", json.GetRawText());
        }
        Assert.False(service.OwnerRequested);
    }

    [Fact]
    public async Task 纪念日详情对登录成员讲得出私密的日子前后篇也从全部日子里找() {
        var service = new AnniversaryServiceSpy(Items());

        var (json, status) = await SendAsync(await ApiV1Anniversaries.GetDetailAsync(
            2, true, service, NoImageArticle(), TestDoubles.Clock(), Media(), default));

        Assert.Equal(200, status);
        Assert.True(service.OwnerRequested);
        Assert.Equal(2, json.GetProperty("item").GetProperty("id").GetInt32());
        Assert.True(json.GetProperty("item").GetProperty("isPrivate").GetBoolean());
        // 故事原样交出去，里面的图片换成了预览档
        var story = json.GetProperty("storyHtml").GetString();
        Assert.Contains("<p>只给两个人看的故事</p>", story);
        Assert.Contains("src=\"/media/preview/secret.jpg\"", story);
        // 时间轴从近到远是 4、2、3、1：2 的前一条是 4，后一条是 3
        Assert.Equal(4, json.GetProperty("previous").GetProperty("id").GetInt32());
        Assert.Equal(3, json.GetProperty("next").GetProperty("id").GetInt32());

        // 成员问一个没有的，也是 404
        var (missing, missingStatus) = await SendAsync(await ApiV1Anniversaries.GetDetailAsync(
            99, true, service, NoImageArticle(), TestDoubles.Clock(), Media(), default));
        Assert.Equal(404, missingStatus);
        Assert.False(missing.GetProperty("ok").GetBoolean());
    }

    [Fact]
    public async Task 访客看纪念日详情时前后篇跳过看不见的那一天() {
        var service = new AnniversaryServiceSpy(Items());

        var json = await JsonAsync(await ApiV1Anniversaries.GetDetailAsync(
            3, false, service, NoImageArticle(), TestDoubles.Clock(), Media(), default));

        // 访客的时间轴是 4、3、1：3 的前一条是 4，后一条是 1，中间私密的 2 不出现
        Assert.Equal(4, json.GetProperty("previous").GetProperty("id").GetInt32());
        Assert.Equal(1, json.GetProperty("next").GetProperty("id").GetInt32());
        Assert.Equal("/anniversaries/1", json.GetProperty("next").GetProperty("url").GetString());
        // 时间轴最早的一条没有后一篇
        var oldest = await JsonAsync(await ApiV1Anniversaries.GetDetailAsync(
            1, false, service, NoImageArticle(), TestDoubles.Clock(), Media(), default));
        Assert.Equal(JsonValueKind.Null, oldest.GetProperty("next").ValueKind);
    }

    /** 四个日子，原来的日期从近到远是 4、2（私密）、3、1；2 带一段有图片的故事。 */
    private static AnniversaryOccurrence[] Items() => [
        Item(1, "在一起", new DateOnly(2020, 4, 20)),
        Item(2, "只给两个人看", new DateOnly(2023, 5, 6), isPrivate: true,
            noteHtml: "<p>只给两个人看的故事</p><img src=\"/uploads/secret.jpg\" alt=\"合照\">"),
        Item(3, "第一次一起旅行", new DateOnly(2022, 10, 3)),
        Item(4, "搬进新家", new DateOnly(2024, 1, 1))
    ];

    private static AnniversaryOccurrence Item(int id, string title, DateOnly original, bool isPrivate = false, string noteHtml = "") =>
        new(id, title, string.Empty, noteHtml, string.Empty, AnniversaryKind.Custom, AnniversaryCalendarType.Solar,
            original, new DateOnly(2099, original.Month, Math.Min(original.Day, 28)), 1, 0, true, isPrivate, "我们");

    private static MediaUrls Media() =>
        new(new StoragePaths("/data/uploads", "/data/thumbs", "/uploads"),
            new ActiveConfiguration(new ConfigurationStore("."), new OurStoryConfiguration()));

    /// <summary>故事里的图片在测试机上没有原图：量不出尺寸，只把地址换成预览档。</summary>
    private static ArticleMedia NoImageArticle() {
        var root = Path.GetTempPath();
        var paths = new StoragePaths(root, root, "/uploads");
        return new ArticleMedia(
            new MediaUrls(paths, TestDoubles.Configuration()),
            new ThumbnailService(paths, new MemoryCache(new MemoryCacheOptions()), NullLogger<ThumbnailService>.Instance),
            HtmlEncoder.Default);
    }

    private static int[] Ids(JsonElement list) =>
        [.. list.EnumerateArray().Select(item => item.GetProperty("id").GetInt32())];

    private static async Task<JsonElement> JsonAsync(IResult result) => (await SendAsync(result)).Json;

    private static async Task<(JsonElement Json, int Status)> SendAsync(IResult result) {
        var context = new DefaultHttpContext();
        context.RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider();
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        return (JsonDocument.Parse(await reader.ReadToEndAsync()).RootElement, context.Response.StatusCode);
    }

    /** 能看到什么由服务层按访问者决定（AnniversaryServiceTests），这里照做，并记下接口是怎么问的。 */
    private sealed class AnniversaryServiceSpy(IReadOnlyList<AnniversaryOccurrence> items) : IAnniversaryService {
        public const int PrivateCount = 1;

        public bool OwnerRequested { get; private set; }

        public int PrivateCountAsked { get; private set; }

        public Task<IReadOnlyList<AnniversaryOccurrence>> GetForViewerAsync(bool isOwner, CancellationToken cancellationToken = default) {
            OwnerRequested = isOwner;
            return Task.FromResult(isOwner ? items : [.. items.Where(item => !item.IsPrivate)]);
        }

        public Task<int> CountPrivateAsync(CancellationToken cancellationToken = default) {
            PrivateCountAsked++;
            return Task.FromResult(PrivateCount);
        }

        public Task<IReadOnlyList<AnniversaryOccurrence>> GetAllAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<Anniversary?> GetByIdAsync(int id, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<int> CountForViewerAsync(bool isOwner, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<AnniversaryOccurrence?> GetOccurrenceAsync(int id, bool isOwner, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<Anniversary> CreateAsync(AnniversaryEditModel model, int? authorId, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<bool> UpdateAsync(int id, AnniversaryEditModel model, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<bool> DeleteAsync(int id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }
}
