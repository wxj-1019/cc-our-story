// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Services.Albums;
using OurStory.Services.Anniversaries;
using OurStory.Services.Reviews;
using OurStory.Services.Search;
using OurStory.Services.Settings;
using OurStory.Services.Storage;
using OurStory.Web.Api.V1;
using OurStory.Web.Infrastructure;
using System.Text.Json;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 照片墙、搜索、年度回顾、纪念日四个只读接口交给前端的形状。
/// 能看到什么由服务层按访问者决定（各有自己的测试），这里盯的是：交出去的字段里不多带东西，个人模式不带双人信息。
/// </summary>
public class ApiV1DiscoverTests {
    // ---------- 照片墙 ----------

    [Fact]
    public async Task 照片的三个地址都换算好尺寸读出来才给() {
        List<AlbumPhoto> photos = [
            Photo(SearchSource.Moment, 3, "/uploads/2026/sea.jpg", new DateOnly(2026, 8, 14)) with { Mood = "开心", Location = "青岛" },
            Photo(SearchSource.Anniversary, 9, "https://img.example.com/day.png", new DateOnly(2020, 4, 20)),
            Photo(SearchSource.Moment, 4, "/uploads/2026/gone.jpg", new DateOnly(2026, 1, 1))
        ];
        var result = new AlbumResult(
            new PagedList<AlbumPhoto>(photos, 2, 24, 30),
            new AlbumOptions([new("2026", 2), new("2020", 1)], [new("开心", 2)], [new("青岛", 2)]));
        var measured = new List<string>();

        var json = await JsonAsync(Results.Json(await ApiV1Album.BuildAsync(result, new AlbumFilter(2026, "开心", null), Media(), (url, _) => {
            measured.Add(url);
            return Task.FromResult<ImageSize?>(url.EndsWith("sea.jpg", StringComparison.Ordinal) ? new ImageSize(1600, 1100) : null);
        })));

        var items = json.GetProperty("items");
        var sea = items[0];
        Assert.Equal("moment", sea.GetProperty("source").GetString());
        Assert.Equal("点点滴滴", sea.GetProperty("sourceName").GetString());
        Assert.Equal(3, sea.GetProperty("sourceId").GetInt32());
        Assert.Equal("/moments/sea", sea.GetProperty("url").GetString());
        Assert.Equal("海边", sea.GetProperty("title").GetString());
        Assert.Equal("/uploads/2026/sea.jpg", sea.GetProperty("imageUrl").GetString());
        Assert.Equal("/media/thumb/2026/sea.jpg", sea.GetProperty("thumb").GetString());
        Assert.Equal("/media/preview/2026/sea.jpg", sea.GetProperty("preview").GetString());
        Assert.Equal(1600, sea.GetProperty("width").GetInt32());
        Assert.Equal(1100, sea.GetProperty("height").GetInt32());
        Assert.Equal("2026-08-14", sea.GetProperty("date").GetString());
        Assert.Equal("开心", sea.GetProperty("mood").GetString());
        Assert.Equal("青岛", sea.GetProperty("location").GetString());

        // 站外的图压不了：三个地址都是它自己，尺寸没有
        var day = items[1];
        Assert.Equal("anniversary", day.GetProperty("source").GetString());
        Assert.Equal("纪念日", day.GetProperty("sourceName").GetString());
        Assert.Equal("https://img.example.com/day.png", day.GetProperty("thumb").GetString());
        Assert.Equal(JsonValueKind.Null, day.GetProperty("width").ValueKind);
        Assert.Equal(JsonValueKind.Null, day.GetProperty("height").ValueKind);
        Assert.Equal(string.Empty, day.GetProperty("mood").GetString());
        Assert.Equal(string.Empty, day.GetProperty("location").GetString());

        // 读不出尺寸的（文件没了）也是 null，交给样式里的默认比例
        Assert.Equal(JsonValueKind.Null, items[2].GetProperty("width").ValueKind);
        Assert.Equal(3, measured.Count);

        Assert.Equal(2, json.GetProperty("page").GetInt32());
        Assert.Equal(24, json.GetProperty("pageSize").GetInt32());
        Assert.Equal(30, json.GetProperty("totalCount").GetInt32());
        Assert.True(json.GetProperty("hasPrevious").GetBoolean());
        // 30 张分两页，第二页就是最后一页
        Assert.Equal(2, json.GetProperty("totalPages").GetInt32());
        Assert.False(json.GetProperty("hasNext").GetBoolean());
        Assert.Equal(2026, json.GetProperty("filters").GetProperty("year").GetInt32());
        Assert.Equal("开心", json.GetProperty("filters").GetProperty("mood").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("filters").GetProperty("location").ValueKind);
        var years = json.GetProperty("options").GetProperty("years");
        Assert.Equal(("2026", 2), (years[0].GetProperty("value").GetString(), years[0].GetProperty("count").GetInt32()));
        Assert.Equal("青岛", json.GetProperty("options").GetProperty("locations")[0].GetProperty("value").GetString());
    }

    // ---------- 搜索 ----------

    // 片段和封面是搜索服务对上锁命中清空的（SearchServiceTests），这里只看接口原样交出去、不自己再拼东西
    [Fact]
    public async Task 上锁的命中交出去时没有片段和封面只有一句提示() {
        var hit = new SearchHit {
            Id = 5,
            Source = SearchSource.Moment,
            Title = "写给未来的一封信",
            Url = "/moments/letter-to-future",
            Snippet = SearchSnippet.None,
            Excerpt = "这段回忆已上锁，输入密码后才能查看",
            CoverUrl = string.Empty,
            Mood = "认真",
            Location = "家",
            Date = new DateOnly(2026, 8, 16),
            LoveDay = 2300,
            IsProtected = true,
            IsLocked = true,
            AuthorName = "小予"
        };

        var json = await JsonAsync(Results.Json(ApiV1Search.Build(new PagedList<SearchHit>([hit], 1, 10, 1), "未来", new SiteSettings(), Cover)));

        var item = json.GetProperty("items")[0];
        Assert.Equal("moment", item.GetProperty("source").GetString());
        Assert.Equal("点点滴滴", item.GetProperty("sourceName").GetString());
        Assert.Equal("写给未来的一封信", item.GetProperty("title").GetString());
        Assert.Equal(string.Empty, item.GetProperty("snippet").GetProperty("before").GetString());
        Assert.Equal(string.Empty, item.GetProperty("snippet").GetProperty("match").GetString());
        Assert.Equal(string.Empty, item.GetProperty("snippet").GetProperty("after").GetString());
        Assert.Equal("这段回忆已上锁，输入密码后才能查看", item.GetProperty("excerpt").GetString());
        Assert.Equal(string.Empty, item.GetProperty("coverUrl").GetString());
        Assert.Equal(string.Empty, item.GetProperty("cover").GetString());
        Assert.Equal("认真", item.GetProperty("mood").GetString());
        Assert.Equal("家", item.GetProperty("location").GetString());
        Assert.Equal("2026-08-16", item.GetProperty("date").GetString());
        Assert.Equal(2300, item.GetProperty("loveDay").GetInt32());
        Assert.True(item.GetProperty("isProtected").GetBoolean());
        Assert.True(item.GetProperty("isLocked").GetBoolean());
        Assert.False(item.GetProperty("isPrivate").GetBoolean());
        Assert.Equal("输入密码打开", item.GetProperty("actionHint").GetString());
        Assert.Equal("未来", json.GetProperty("query").GetString());
        Assert.Equal(1, json.GetProperty("totalCount").GetInt32());
        Assert.False(json.GetProperty("hasNext").GetBoolean());
    }

    [Fact]
    public async Task 没上锁的命中片段分三段给封面换成缩略图() {
        var hit = new SearchHit {
            Id = 6,
            Source = SearchSource.Moment,
            Title = "海边的下午",
            Url = "/moments/seaside-afternoon",
            Snippet = new SearchSnippet("…你说", "海水", "比去年凉了…"),
            Excerpt = "摘要",
            CoverUrl = "/uploads/2026/sea.jpg",
            Date = new DateOnly(2026, 12, 22),
            LoveDay = 2400,
            AuthorName = "小予"
        };

        var json = await JsonAsync(Results.Json(ApiV1Search.Build(new PagedList<SearchHit>([hit], 1, 10, 12), "海水", new SiteSettings { BoyName = "阿明", GirlName = "小予" }, Cover)));

        var item = json.GetProperty("items")[0];
        Assert.Equal("…你说", item.GetProperty("snippet").GetProperty("before").GetString());
        Assert.Equal("海水", item.GetProperty("snippet").GetProperty("match").GetString());
        Assert.Equal("比去年凉了…", item.GetProperty("snippet").GetProperty("after").GetString());
        Assert.Equal("/uploads/2026/sea.jpg", item.GetProperty("coverUrl").GetString());
        Assert.Equal("/media/cover/2026/sea.jpg", item.GetProperty("cover").GetString());
        Assert.Equal("查看这段回忆", item.GetProperty("actionHint").GetString());
        Assert.Equal(JsonValueKind.Null, item.GetProperty("kind").ValueKind);
        Assert.Equal(JsonValueKind.Null, item.GetProperty("kindName").ValueKind);
        Assert.True(json.GetProperty("hasNext").GetBoolean());
        Assert.Equal(2, json.GetProperty("totalPages").GetInt32());
        // 站点设置里两个人的称呼不进搜索结果（命中的作者名是另一回事，照给）
        Assert.DoesNotContain("阿明", json.GetRawText());
    }

    [Fact]
    public async Task 纪念日的命中带分类个人模式下不带相恋天数() {
        var anniversary = new SearchHit {
            Id = 7,
            Source = SearchSource.Anniversary,
            Title = "小予的生日",
            Url = "/anniversaries/7",
            Snippet = SearchSnippet.Around("在家吃了一碗长寿面。", ["长寿面"]),
            Kind = AnniversaryKind.Birthday,
            Date = new DateOnly(1999, 6, 15),
            LoveDay = 900,
            IsPrivate = false,
            AuthorName = "阿明"
        };

        var json = await JsonAsync(Results.Json(ApiV1Search.Build(new PagedList<SearchHit>([anniversary], 1, 10, 1), "长寿面", new SiteSettings { PersonalMode = true }, Cover)));

        var item = json.GetProperty("items")[0];
        Assert.Equal("anniversary", item.GetProperty("source").GetString());
        Assert.Equal("纪念日", item.GetProperty("sourceName").GetString());
        Assert.Equal("birthday", item.GetProperty("kind").GetString());
        Assert.Equal("生日", item.GetProperty("kindName").GetString());
        Assert.Equal("1999-06-15", item.GetProperty("date").GetString());
        Assert.Equal("查看这个日子", item.GetProperty("actionHint").GetString());
        Assert.Equal("长寿面", item.GetProperty("snippet").GetProperty("match").GetString());
        Assert.Equal(0, item.GetProperty("loveDay").GetInt32());
    }

    // ---------- 年度回顾 ----------

    [Fact]
    public async Task 年度回顾的各项数字月份心情和最常翻开的一条() {
        var review = new AnnualReview {
            Year = 2026,
            MomentCount = 7,
            ImageCount = 12,
            WordCount = 3456,
            CommentCount = 9,
            HeartbeatCount = 800,
            TarotCount = 5,
            LoveDays = 2447,
            Months = [new MonthCount(1, 0), new MonthCount(2, 3), new MonthCount(12, 4)],
            TopMoods = [new MoodCount("开心", 3), new MoodCount("日常", 2)],
            MostViewed = new ReviewMoment { Title = "海边的下午", Slug = "seaside-afternoon", MomentDate = new DateTime(2026, 12, 22, 15, 40, 0), ViewCount = 18 }
        };

        var json = await JsonAsync(Results.Json(ApiV1Review.Build(review, [2026, 2025, 2024], personal: false)));

        Assert.Equal(2026, json.GetProperty("year").GetInt32());
        Assert.Equal([2026, 2025, 2024], json.GetProperty("years").EnumerateArray().Select(year => year.GetInt32()).ToArray());
        Assert.False(json.GetProperty("personalMode").GetBoolean());
        Assert.Equal(7, json.GetProperty("momentCount").GetInt32());
        Assert.Equal(12, json.GetProperty("imageCount").GetInt32());
        Assert.Equal(3456, json.GetProperty("wordCount").GetInt32());
        Assert.Equal(9, json.GetProperty("commentCount").GetInt32());
        Assert.Equal(800, json.GetProperty("heartbeatCount").GetInt32());
        Assert.Equal(5, json.GetProperty("tarotCount").GetInt32());
        Assert.Equal(2447, json.GetProperty("loveDays").GetInt32());
        Assert.Equal(2, json.GetProperty("months")[1].GetProperty("month").GetInt32());
        Assert.Equal(3, json.GetProperty("months")[1].GetProperty("count").GetInt32());
        Assert.Equal("开心", json.GetProperty("topMoods")[0].GetProperty("mood").GetString());
        var mostViewed = json.GetProperty("mostViewed");
        Assert.Equal("海边的下午", mostViewed.GetProperty("title").GetString());
        Assert.Equal("/moments/seaside-afternoon", mostViewed.GetProperty("url").GetString());
        Assert.Equal(18, mostViewed.GetProperty("viewCount").GetInt32());
        Assert.Equal("2026-12-22T15:40:00", mostViewed.GetProperty("momentDate").GetString());
    }

    [Fact]
    public async Task 个人模式的年度回顾不带心动次数和相恋天数() {
        var review = new AnnualReview {
            Year = 2026,
            MomentCount = 3,
            HeartbeatCount = 800,
            TarotCount = 5,
            LoveDays = 2447,
            MostViewed = null
        };

        var json = await JsonAsync(Results.Json(ApiV1Review.Build(review, [2026], personal: true)));

        Assert.True(json.GetProperty("personalMode").GetBoolean());
        Assert.Equal(0, json.GetProperty("heartbeatCount").GetInt32());
        Assert.Equal(0, json.GetProperty("tarotCount").GetInt32());
        Assert.Equal(0, json.GetProperty("loveDays").GetInt32());
        Assert.Equal(3, json.GetProperty("momentCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("mostViewed").ValueKind);
    }

    // ---------- 纪念日 ----------

    [Fact]
    public async Task 纪念日页面按时间轴和每年提醒两种排法各给一遍() {
        var today = new DateOnly(2026, 12, 25);
        AnniversaryOccurrence[] items = [
            Item(1, "在一起", new DateOnly(2020, 4, 20), new DateOnly(2027, 4, 20), 116),
            Item(2, "外婆的生日", new DateOnly(1940, 10, 1), new DateOnly(2027, 10, 1), 280),
            Item(3, "毕业典礼", new DateOnly(2018, 6, 28), null, null, repeatYearly: false),
            Item(4, "明天的事", new DateOnly(2019, 12, 26), today.AddDays(1), 1)
        ];

        var json = await JsonAsync(Results.Json(ApiV1Anniversaries.Page(items, Calendar(today), today, privateCount: 0, Cover)));

        Assert.Equal("2026-12-25", json.GetProperty("today").GetString());
        Assert.Equal(4, json.GetProperty("totalCount").GetInt32());
        Assert.Equal(0, json.GetProperty("privateCount").GetInt32());
        // 时间轴按原来的日期从近到远
        Assert.Equal([1, 4, 3, 2], Ids(json.GetProperty("timeline")));
        // 每年提醒只列还会再来的，按剩余天数
        Assert.Equal([4, 1, 2], Ids(json.GetProperty("upcoming")));

        var first = json.GetProperty("timeline")[0];
        Assert.Equal("在一起", first.GetProperty("title").GetString());
        Assert.Equal("/anniversaries/1", first.GetProperty("url").GetString());
        Assert.Equal("写下的人", first.GetProperty("authorName").GetString());
        Assert.Equal("/uploads/2026/day.jpg", first.GetProperty("coverUrl").GetString());
        Assert.Equal("/media/cover/2026/day.jpg", first.GetProperty("cover").GetString());
        Assert.Equal("love", first.GetProperty("kind").GetString());
        Assert.Equal("恋爱纪念", first.GetProperty("kindName").GetString());
        Assert.Equal("solar", first.GetProperty("calendarType").GetString());
        Assert.Equal("公历", first.GetProperty("calendarName").GetString());
        // 公历纪念日也带上原来那个日子的农历写法（2020 年 4 月 20 日是农历三月廿八）
        Assert.Equal("农历三月廿八", first.GetProperty("lunarDate").GetString());
        Assert.Equal("2020-04-20", first.GetProperty("originalDate").GetString());
        Assert.Equal("2027-04-20", first.GetProperty("nextDate").GetString());
        Assert.Equal(116, first.GetProperty("daysUntil").GetInt32());
        // 「第几天」从原来那个日子数起，当天算第 1 天：2020-04-20 到 2026-12-25 是 2440 天
        Assert.Equal(2441, first.GetProperty("dayNumber").GetInt32());
        Assert.Equal(0, first.GetProperty("years").GetInt32());
        Assert.True(first.GetProperty("repeatYearly").GetBoolean());
        Assert.False(first.GetProperty("isArchived").GetBoolean());
        Assert.False(first.GetProperty("isToday").GetBoolean());

        // 已成历史的一次性日子：没有下一次，剩几天也是 null
        var archived = json.GetProperty("timeline")[2];
        Assert.Equal(3, archived.GetProperty("id").GetInt32());
        Assert.Equal(JsonValueKind.Null, archived.GetProperty("nextDate").ValueKind);
        Assert.Equal(JsonValueKind.Null, archived.GetProperty("daysUntil").ValueKind);
        Assert.True(archived.GetProperty("isArchived").GetBoolean());
        Assert.False(archived.GetProperty("repeatYearly").GetBoolean());

        // 今天的那个日子标出来
        AnniversaryOccurrence[] withToday = [Item(9, "就是今天", new DateOnly(2019, 12, 25), today, 0)];
        var isToday = await JsonAsync(Results.Json(ApiV1Anniversaries.Page(withToday, Calendar(today), today, privateCount: 0, Cover)));
        Assert.True(isToday.GetProperty("timeline")[0].GetProperty("isToday").GetBoolean());
    }

    [Fact]
    public async Task 纪念日详情带改写过的故事和前后篇() {
        var today = new DateOnly(2026, 12, 25);
        AnniversaryOccurrence[] items = [
            Item(1, "在一起", new DateOnly(2020, 4, 20), new DateOnly(2027, 4, 20), 116),
            Item(2, "外婆的生日", new DateOnly(1940, 10, 1), new DateOnly(2027, 10, 1), 280),
            Item(3, "毕业典礼", new DateOnly(2018, 6, 28), null, null, repeatYearly: false)
        ];
        const string html = "<p>两张站票</p><button data-lightbox=\"anniversary-3\"><img src=\"/media/preview/a.jpg\"></button>";
        var timeline = AnniversaryLists.Timeline(items);

        var json = await JsonAsync(Results.Json(ApiV1Anniversaries.Detail(timeline[1], html, timeline[0], timeline[2], today, Cover)));

        Assert.Equal(html, json.GetProperty("storyHtml").GetString());
        Assert.Equal(3, json.GetProperty("item").GetProperty("id").GetInt32());
        Assert.Equal(1, json.GetProperty("previous").GetProperty("id").GetInt32());
        Assert.Equal("在一起", json.GetProperty("previous").GetProperty("title").GetString());
        Assert.Equal("/anniversaries/1", json.GetProperty("previous").GetProperty("url").GetString());
        Assert.Equal(2, json.GetProperty("next").GetProperty("id").GetInt32());
        // 最早的一条没有后一篇
        var first = await JsonAsync(Results.Json(ApiV1Anniversaries.Detail(timeline[0], string.Empty, null, timeline[1], today, Cover)));
        Assert.Equal(JsonValueKind.Null, first.GetProperty("previous").ValueKind);
        Assert.Equal(string.Empty, first.GetProperty("storyHtml").GetString());
    }

    [Fact]
    public async Task 月历的格子月份下拉和上一个月下一个月() {
        var today = new DateOnly(2026, 12, 25);
        var calendar = AnniversaryCalendar.Build([Item(1, "在一起", new DateOnly(2020, 4, 20), new DateOnly(2027, 4, 20), 116)], today, year: 2026, month: 4);

        var json = await JsonAsync(Results.Json(ApiV1Anniversaries.Page([], calendar, today, privateCount: 3, Cover)));

        var month = json.GetProperty("calendar");
        Assert.False(month.GetProperty("lunar").GetBoolean());
        Assert.Equal(2026, month.GetProperty("year").GetInt32());
        Assert.Equal(4, month.GetProperty("month").GetInt32());
        Assert.False(month.GetProperty("leap").GetBoolean());
        Assert.Equal("4", month.GetProperty("monthKey").GetString());
        Assert.Equal(2020, month.GetProperty("minimumYear").GetInt32());
        Assert.Equal(2036, month.GetProperty("maximumYear").GetInt32());
        Assert.Equal(5, month.GetProperty("rows").GetInt32());
        Assert.Equal(35, month.GetProperty("cells").GetArrayLength());
        Assert.Equal("3 月", month.GetProperty("months")[2].GetProperty("label").GetString());
        Assert.Equal((2026, 3, false), (month.GetProperty("previous").GetProperty("year").GetInt32(), month.GetProperty("previous").GetProperty("month").GetInt32(), month.GetProperty("previous").GetProperty("leap").GetBoolean()));
        Assert.Equal((2026, 5, false), (month.GetProperty("next").GetProperty("year").GetInt32(), month.GetProperty("next").GetProperty("month").GetInt32(), month.GetProperty("next").GetProperty("leap").GetBoolean()));

        var cells = month.GetProperty("cells");
        Assert.Equal("2026-03-30", cells[0].GetProperty("solarDate").GetString());
        Assert.True(cells[0].GetProperty("outside").GetBoolean());
        Assert.Equal("30", cells[0].GetProperty("primary").GetString());
        Assert.Equal("星期一", cells[0].GetProperty("weekday").GetString());
        Assert.Equal("2026 年 3 月 30 日", cells[0].GetProperty("solarLabel").GetString());
        // 农历 2026 年的正月初一是公历 2 月 17 日，正月三十天：3 月 30 日是二月十二，4 月 20 日是三月初四
        Assert.Equal("农历 2026 年 二月十二", cells[0].GetProperty("lunarLabel").GetString());

        var hit = cells.EnumerateArray().Single(cell => cell.GetProperty("solarDate").GetString() == "2026-04-20");
        Assert.False(hit.GetProperty("outside").GetBoolean());
        Assert.Equal(2026, hit.GetProperty("solarYear").GetInt32());
        Assert.Equal(4, hit.GetProperty("solarMonth").GetInt32());
        Assert.Equal((2026, 3, 4, false), (hit.GetProperty("lunarYear").GetInt32(), hit.GetProperty("lunarMonth").GetInt32(), hit.GetProperty("lunarDay").GetInt32(), hit.GetProperty("lunarLeap").GetBoolean()));
        // 公历月历里公历的日子是主字，农历日名是副字
        Assert.Equal("20", hit.GetProperty("primary").GetString());
        Assert.Equal("初四", hit.GetProperty("secondary").GetString());
        var record = hit.GetProperty("records")[0];
        Assert.Equal(1, record.GetProperty("id").GetInt32());
        Assert.Equal("在一起", record.GetProperty("title").GetString());
        Assert.Equal("/anniversaries/1", record.GetProperty("url").GetString());
        Assert.Equal("love", record.GetProperty("kind").GetString());
        Assert.Equal("恋爱纪念", record.GetProperty("kindName").GetString());
        // 3 是调用方给的私密数量，原样带回
        Assert.Equal(3, json.GetProperty("privateCount").GetInt32());
    }

    [Fact]
    public async Task 农历月历的月份下拉里有闰月下一个月可能跨年() {
        var today = new DateOnly(2026, 12, 25);
        var leapYear = Enumerable.Range(2020, 12).First(year => ChineseLunarCalendar.LeapMonth(year) is { } leap && leap == 6);

        var json = await JsonAsync(Results.Json(ApiV1Anniversaries.Page([], Calendar(today, lunar: true, year: leapYear, month: 6, leap: true), today, privateCount: 0, Cover)));

        var month = json.GetProperty("calendar");
        Assert.True(month.GetProperty("lunar").GetBoolean());
        var options = month.GetProperty("months");
        Assert.Equal(13, options.GetArrayLength());
        Assert.Equal("6-leap", options[6].GetProperty("value").GetString());
        Assert.Equal("闰六月", options[6].GetProperty("label").GetString());
        // 正在看的就是闰六月：它的下一个月是七月，上一个月是六月
        Assert.True(month.GetProperty("leap").GetBoolean());
        Assert.Equal("6-leap", month.GetProperty("monthKey").GetString());
        Assert.Equal((leapYear, 7, false), (month.GetProperty("next").GetProperty("year").GetInt32(), month.GetProperty("next").GetProperty("month").GetInt32(), month.GetProperty("next").GetProperty("leap").GetBoolean()));
        Assert.Equal((leapYear, 6, false), (month.GetProperty("previous").GetProperty("year").GetInt32(), month.GetProperty("previous").GetProperty("month").GetInt32(), month.GetProperty("previous").GetProperty("leap").GetBoolean()));
        var cell = month.GetProperty("cells").EnumerateArray().First(cell => !cell.GetProperty("outside").GetBoolean());
        Assert.Equal("初一", cell.GetProperty("primary").GetString());
        Assert.True(cell.GetProperty("lunarLeap").GetBoolean());
        Assert.Equal(ChineseLunarCalendar.DaysInMonth(leapYear, 6, true),
            month.GetProperty("cells").EnumerateArray().Count(cell => !cell.GetProperty("outside").GetBoolean()));

        // 年底翻过去就跨年：腊月的下一个月是下一年的正月，正月的上一个月是上一年的腊月
        var twelfth = (await JsonAsync(Results.Json(ApiV1Anniversaries.Page([], Calendar(today, lunar: true, year: leapYear, month: 12), today, privateCount: 0, Cover))))
            .GetProperty("calendar");
        Assert.Equal((leapYear + 1, 1, false), (twelfth.GetProperty("next").GetProperty("year").GetInt32(), twelfth.GetProperty("next").GetProperty("month").GetInt32(), twelfth.GetProperty("next").GetProperty("leap").GetBoolean()));
        var firstMonth = (await JsonAsync(Results.Json(ApiV1Anniversaries.Page([], Calendar(today, lunar: true, year: leapYear + 1, month: 1), today, privateCount: 0, Cover))))
            .GetProperty("calendar");
        Assert.Equal((leapYear, 12, false), (firstMonth.GetProperty("previous").GetProperty("year").GetInt32(), firstMonth.GetProperty("previous").GetProperty("month").GetInt32(), firstMonth.GetProperty("previous").GetProperty("leap").GetBoolean()));
    }

    private static CalendarMonth Calendar(DateOnly today, bool lunar = false, int? year = null, int? month = null, bool leap = false) =>
        AnniversaryCalendar.Build([], today, lunar, year, month, leap);

    private static int[] Ids(JsonElement list) =>
        [.. list.EnumerateArray().Select(item => item.GetProperty("id").GetInt32())];

    private static AlbumPhoto Photo(SearchSource source, int sourceId, string image, DateOnly date) => new() {
        Source = source,
        SourceId = sourceId,
        Title = "海边",
        Url = source == SearchSource.Moment ? "/moments/sea" : "/anniversaries/9",
        ImageUrl = image,
        Date = date
    };

    private static AnniversaryOccurrence Item(int id, string title, DateOnly original, DateOnly? next, int? daysUntil, bool repeatYearly = true) =>
        new(id, title, string.Empty, string.Empty, "/uploads/2026/day.jpg",
            AnniversaryKind.Love, AnniversaryCalendarType.Solar, original, next, daysUntil, 0, repeatYearly, false, "写下的人");

    private static MediaUrls Media() =>
        new(new StoragePaths("/data/uploads", "/data/thumbs", "/uploads"),
            new ActiveConfiguration(new ConfigurationStore("."), new OurStoryConfiguration()));

    private static string Cover(string? url) => string.IsNullOrEmpty(url)
        ? string.Empty
        : url.Replace("/uploads/", "/media/cover/", StringComparison.Ordinal);

    private static async Task<JsonElement> JsonAsync(IResult result) {
        var context = new DefaultHttpContext();
        context.RequestServices = new ServiceCollection().Configure<JsonOptions>(options => { }).AddLogging().BuildServiceProvider();
        context.Response.Body = new MemoryStream();
        await result.ExecuteAsync(context);
        context.Response.Body.Seek(0, SeekOrigin.Begin);
        using var reader = new StreamReader(context.Response.Body);
        return JsonDocument.Parse(await reader.ReadToEndAsync()).RootElement;
    }
}
