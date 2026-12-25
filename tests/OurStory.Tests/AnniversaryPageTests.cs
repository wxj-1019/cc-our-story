// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Anniversaries;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Xunit;
using AnniversariesPage = OurStory.Web.Pages.Anniversaries.IndexModel;

namespace OurStory.Tests;

/// <summary>
/// 纪念日旧页面的几个取数入口：时间轴和年度提醒怎么排、怎么分批，月历怎么算。
/// 月历排格子的计算在 AnniversaryCalendar（有自己的测试），这里盯的是页面交出去的样子。
/// 排法和 /api/v1/anniversaries 共用同一份（AnniversaryLists），那一头有 ApiV1DiscoverTests。
/// </summary>
public class AnniversaryPageTests {
    [Fact]
    public async Task 时间轴按原来的日期从近到远同一天按编号倒序每批最多十条() {
        var page = Build([
            Item(1, "早", new DateOnly(2020, 1, 1)),
            Item(3, "同一天甲", new DateOnly(2024, 5, 1)),
            Item(9, "同一天乙", new DateOnly(2024, 5, 1))], out _);

        var json = await JsonAsync(page.OnGetTimelineAsync(0, 10));

        Assert.Equal([9, 3, 1], Ids(json));
        Assert.False(json.GetProperty("hasMore").GetBoolean());
    }

    [Fact]
    public async Task 时间轴分批下一批接着上一批每批最多十条() {
        var items = Enumerable.Range(1, 13).Select(id => Item(id, $"第 {id} 个", new DateOnly(2000, 1, 1))).ToArray();
        var page = Build(items, out _);

        var first = await JsonAsync(page.OnGetTimelineAsync(0, 50));
        var second = await JsonAsync(page.OnGetTimelineAsync(10, 50));
        var third = await JsonAsync(page.OnGetTimelineAsync(20, 10));

        Assert.Equal(10, first.GetProperty("items").GetArrayLength());
        Assert.True(first.GetProperty("hasMore").GetBoolean());
        Assert.Equal(3, second.GetProperty("items").GetArrayLength());
        Assert.False(second.GetProperty("hasMore").GetBoolean());
        Assert.Empty(third.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task 即将到来只列每年重复且还没成为历史的并按剩余天数从近到远() {
        var page = Build([
            Item(1, "一个月后", new DateOnly(2020, 5, 1), daysUntil: 30),
            Item(2, "五天后", new DateOnly(2019, 5, 1), daysUntil: 5),
            Item(3, "已成历史的一次性日子", new DateOnly(2019, 1, 1), archived: true, repeatYearly: false),
            Item(4, "每年重复但已成历史", new DateOnly(2019, 2, 1), archived: true)
        ], out _);

        var json = await JsonAsync(page.OnGetUpcomingAsync(0, 10));

        Assert.Equal([2, 1], Ids(json));
    }

    [Fact]
    public async Task 每条回忆带着页面上要显示的字段() {
        var original = new DateOnly(2020, 4, 20);
        var next = new DateOnly(2099, 4, 20);
        var page = Build([
            new AnniversaryOccurrence(7, "在一起", "从这一天起", "<p>从这一天起</p>", "/uploads/day.jpg",
                AnniversaryKind.Love, AnniversaryCalendarType.Solar, original, next, next.DayNumber - original.DayNumber,
                0, true, false, "阿明")
        ], out var clock);

        var item = (await JsonAsync(page.OnGetTimelineAsync(0, 10))).GetProperty("items")[0];

        Assert.Equal(7, item.GetProperty("id").GetInt32());
        Assert.Equal("/anniversaries/7", item.GetProperty("url").GetString());
        Assert.Equal("从这一天起", item.GetProperty("summary").GetString());
        Assert.Equal("阿明", item.GetProperty("authorName").GetString());
        Assert.Equal("/uploads/day.jpg", item.GetProperty("coverUrl").GetString());
        Assert.Equal("love", item.GetProperty("kind").GetString());
        Assert.Equal("恋爱纪念", item.GetProperty("kindName").GetString());
        Assert.Equal("solar", item.GetProperty("calendarType").GetString());
        Assert.Equal("公历", item.GetProperty("calendarName").GetString());
        // 公历纪念日不带农历短记
        Assert.Equal(string.Empty, item.GetProperty("lunarDate").GetString());
        Assert.Equal("2020-04-20", item.GetProperty("originalDate").GetString());
        Assert.Equal("2099-04-20", item.GetProperty("nextDate").GetString());
        Assert.True(item.GetProperty("repeatYearly").GetBoolean());
        Assert.False(item.GetProperty("isPrivate").GetBoolean());
        Assert.False(item.GetProperty("isArchived").GetBoolean());
        // 「第几天」从原来那个日子数起，当天算第 1 天；这里按日期相减算，不走页面用的那套数法
        Assert.Equal((clock.Today.ToDateTime(TimeOnly.MinValue) - original.ToDateTime(TimeOnly.MinValue)).Days + 1,
            item.GetProperty("dayNumber").GetInt32());
    }

    [Fact]
    public async Task 页面把访客身份交给服务私密数量只问登录成员() {
        AnniversaryOccurrence[] items = [Item(1, "早", new DateOnly(2020, 1, 1))];
        var guestSpy = new AnniversarySpy(items);
        var memberSpy = new AnniversarySpy(items);
        var clock = TestDoubles.Clock();
        var guest = new AnniversariesPage(guestSpy, clock) {
            PageContext = new PageContext { HttpContext = new DefaultHttpContext() }
        };
        var member = new AnniversariesPage(memberSpy, clock) {
            PageContext = new PageContext { HttpContext = new DefaultHttpContext { User = Member() } }
        };

        await guest.OnGetAsync(default);
        await member.OnGetAsync(default);

        // 访客连「有几条」都不该知道：页面给 0，也不去问服务
        Assert.False(guestSpy.OwnerRequested);
        Assert.Equal(0, guest.PrivateCount);
        Assert.Equal(0, guestSpy.PrivateCountAsked);
        Assert.Equal(clock.Today, guest.Today);
        // 登录成员拿到服务给的数
        Assert.True(memberSpy.OwnerRequested);
        Assert.Equal(AnniversarySpy.PrivateCount, member.PrivateCount);
        Assert.Equal(1, memberSpy.PrivateCountAsked);
    }

    [Fact]
    public async Task 公历月历从周一起排满整月并标出当天的纪念日() {
        var page = Build([
            Item(5, "在一起", new DateOnly(2020, 4, 20), kind: AnniversaryKind.Love),
            Item(6, "别的月份", new DateOnly(2021, 9, 9)),
            Item(7, "第一次见面", new DateOnly(2020, 4, 21), kind: AnniversaryKind.FirstMeeting)
        ], out _);

        var json = await JsonAsync(page.OnGetCalendarAsync("solar", 2020, 4, false));

        Assert.Equal("solar", json.GetProperty("calendar").GetString());
        Assert.Equal(2020, json.GetProperty("year").GetInt32());
        Assert.Equal(4, json.GetProperty("month").GetInt32());
        Assert.False(json.GetProperty("leap").GetBoolean());
        Assert.Equal("4", json.GetProperty("monthKey").GetString());
        // 2020 年 4 月 1 日是周三，前面空两天；2 + 30 = 32 天排成 5 行
        Assert.Equal(5, json.GetProperty("rows").GetInt32());
        var cells = json.GetProperty("cells");
        Assert.Equal(35, cells.GetArrayLength());
        Assert.Equal("2020-03-30", cells[0].GetProperty("solarDate").GetString());
        Assert.Equal("星期一", cells[0].GetProperty("weekday").GetString());
        Assert.True(cells[0].GetProperty("outside").GetBoolean());
        Assert.False(cells[0].GetProperty("weekend").GetBoolean());
        Assert.True(cells[6].GetProperty("weekend").GetBoolean());
        Assert.Equal("2020-05-03", cells[34].GetProperty("solarDate").GetString());

        var withRecord = cells.EnumerateArray().Single(cell => cell.GetProperty("solarDate").GetString() == "2020-04-20");
        Assert.False(withRecord.GetProperty("outside").GetBoolean());
        Assert.Equal("20", withRecord.GetProperty("primary").GetString());
        var record = withRecord.GetProperty("records")[0];
        Assert.Equal(5, record.GetProperty("id").GetInt32());
        Assert.Equal("在一起", record.GetProperty("title").GetString());
        Assert.Equal("/anniversaries/5", record.GetProperty("url").GetString());
        Assert.Equal("love", record.GetProperty("kind").GetString());
        Assert.Equal("恋爱纪念", record.GetProperty("kindName").GetString());
        Assert.Equal("heart", record.GetProperty("kindIcon").GetString());
        Assert.True(record.GetProperty("repeatYearly").GetBoolean());
        Assert.Equal("公历", record.GetProperty("calendarName").GetString());

        // 每年重复的纪念日换到别的年份也落在同一天
        var nextYear = await JsonAsync(page.OnGetCalendarAsync("solar", 2021, 4, false));
        Assert.Equal(5, nextYear.GetProperty("cells").EnumerateArray()
            .Single(cell => cell.GetProperty("solarDate").GetString() == "2021-04-20")
            .GetProperty("records")[0].GetProperty("id").GetInt32());

        Assert.Equal(2020, json.GetProperty("previous").GetProperty("year").GetInt32());
        Assert.Equal(3, json.GetProperty("previous").GetProperty("month").GetInt32());
        Assert.Equal(2020, json.GetProperty("next").GetProperty("year").GetInt32());
        Assert.Equal(5, json.GetProperty("next").GetProperty("month").GetInt32());
        Assert.Equal(12, json.GetProperty("months").GetArrayLength());
        Assert.Equal("4 月", json.GetProperty("months")[3].GetProperty("label").GetString());
        Assert.Equal("4", json.GetProperty("months")[3].GetProperty("value").GetString());
        // 年份下拉的范围：最早的一条记录所在的年份，到十年后
        Assert.Equal(2020, json.GetProperty("minimumYear").GetInt32());
        Assert.Equal(DateOnly.FromDateTime(TestDoubles.Clock().LocalNow).Year + 10, json.GetProperty("maximumYear").GetInt32());

        // 分类键全小写：旧页面的脚本和样式照它拼类名（kind-firstmeeting），小驼峰的键只给 /api/v1 用
        var firstMeeting = cells.EnumerateArray()
            .Single(cell => cell.GetProperty("solarDate").GetString() == "2020-04-21")
            .GetProperty("records")[0];
        Assert.Equal("firstmeeting", firstMeeting.GetProperty("kind").GetString());
        var timelineItems = (await JsonAsync(page.OnGetTimelineAsync(0, 10))).GetProperty("items").EnumerateArray().ToArray();
        Assert.Equal("firstmeeting", timelineItems.Single(item => item.GetProperty("id").GetInt32() == 7).GetProperty("kind").GetString());
        Assert.Equal("love", timelineItems.Single(item => item.GetProperty("id").GetInt32() == 5).GetProperty("kind").GetString());
    }

    [Fact]
    public async Task 农历月历按农历排格子闰月单独成月跨年时年份跟着变() {
        var qixi = ChineseLunarCalendar.ToSolar(new ChineseLunarDate(2020, 7, 7));
        var page = Build([LunarItem(8, "七夕", qixi), Item(9, "别的", new DateOnly(2020, 1, 1))], out var clock);
        var year = clock.Today.Year - 1;

        var json = await JsonAsync(page.OnGetCalendarAsync("lunar", year, 7, false));

        Assert.Equal("lunar", json.GetProperty("calendar").GetString());
        Assert.Equal(year, json.GetProperty("year").GetInt32());
        Assert.Equal("7", json.GetProperty("monthKey").GetString());
        var cells = json.GetProperty("cells").EnumerateArray().ToArray();
        Assert.Equal(5, json.GetProperty("rows").GetInt32());
        Assert.Equal(35, cells.Length);

        // 属于这个农历月的格子连成一段；首格的农历日名是初一
        var inside = cells.Where(cell => !cell.GetProperty("outside").GetBoolean()).ToArray();
        var first = inside[0];
        Assert.Equal("初一", first.GetProperty("primary").GetString());
        Assert.Equal(year, first.GetProperty("lunarYear").GetInt32());
        Assert.Equal(7, first.GetProperty("lunarMonth").GetInt32());
        Assert.Equal(new ChineseLunarDate(year, 7, 1).DisplayText, first.GetProperty("lunarLabel").GetString());
        Assert.Contains("年", first.GetProperty("solarLabel").GetString());
        // 农历月的天数
        Assert.Equal(ChineseLunarCalendar.DaysInMonth(year, 7), inside.Length);
        // 每年重复的农历纪念日落在农历七月初七那一格，不是落在它的公历日期上
        var hit = cells.Single(cell => cell.GetProperty("records").GetArrayLength() > 0);
        Assert.Equal("初七", hit.GetProperty("primary").GetString());

        var leapMonth = ChineseLunarCalendar.LeapMonth(year);
        var months = json.GetProperty("months");
        Assert.Equal(leapMonth is null ? 12 : 13, months.GetArrayLength());
        if (leapMonth is { } leap) {
            var option = months.EnumerateArray().Single(month => month.GetProperty("value").GetString() == $"{leap}-leap");
            Assert.Equal(ChineseLunarCalendar.MonthName(leap, true), option.GetProperty("label").GetString());
        }

        // 正月的前一个月是上一年的最后一个月（有闰月就是闰月），后一个月是二月
        var january = await JsonAsync(page.OnGetCalendarAsync("lunar", year, 1, false));
        var previousYear = year - 1;
        var previousLeap = ChineseLunarCalendar.LeapMonth(previousYear);
        Assert.Equal(previousYear, january.GetProperty("previous").GetProperty("year").GetInt32());
        Assert.Equal(previousLeap ?? 12, january.GetProperty("previous").GetProperty("month").GetInt32());
        Assert.Equal(previousLeap is not null, january.GetProperty("previous").GetProperty("leap").GetBoolean());
        Assert.Equal(year, january.GetProperty("next").GetProperty("year").GetInt32());
        Assert.Equal(2, january.GetProperty("next").GetProperty("month").GetInt32());
        // 农历的年份范围按农历年算：最早的一条在 2020 年 1 月 1 日，那天还在农历 2019 年；上限是十年后
        Assert.Equal(2019, january.GetProperty("minimumYear").GetInt32());
        Assert.Equal(ChineseLunarCalendar.FromSolar(clock.Today).Year + 10, january.GetProperty("maximumYear").GetInt32());
        // 看的年份比「十年后」还远时，范围跟着扩到那一年
        var far = clock.Today.Year + 20;
        Assert.Equal(far, (await JsonAsync(page.OnGetCalendarAsync("lunar", far, 1, false))).GetProperty("maximumYear").GetInt32());
    }

    [Fact]
    public async Task 不是闰月的月份就算地址里带了闰月也按平月算() {
        var page = Build([], out var clock);
        var year = Enumerable.Range(clock.Today.Year - 3, 7).First(candidate => ChineseLunarCalendar.LeapMonth(candidate) != 6);

        var json = await JsonAsync(page.OnGetCalendarAsync("lunar", year, 6, true));

        Assert.False(json.GetProperty("leap").GetBoolean());
        Assert.Equal("6", json.GetProperty("monthKey").GetString());
    }

    [Fact]
    public async Task 什么都不给时公历看本月农历看本农历月() {
        var page = Build([], out var clock);
        var today = clock.Today;

        var solar = await JsonAsync(page.OnGetCalendarAsync());
        var lunar = await JsonAsync(page.OnGetCalendarAsync("lunar"));
        var todayLunar = ChineseLunarCalendar.FromSolar(today);

        Assert.Equal("solar", solar.GetProperty("calendar").GetString());
        Assert.Equal(today.Year, solar.GetProperty("year").GetInt32());
        Assert.Equal(today.Month, solar.GetProperty("month").GetInt32());
        Assert.Equal("lunar", lunar.GetProperty("calendar").GetString());
        Assert.Equal(todayLunar.Year, lunar.GetProperty("year").GetInt32());
        Assert.Equal(todayLunar.Month, lunar.GetProperty("month").GetInt32());
        Assert.Equal(todayLunar.IsLeapMonth, lunar.GetProperty("leap").GetBoolean());
        Assert.Equal("lunar", (await JsonAsync(page.OnGetCalendarAsync("LUNAR"))).GetProperty("calendar").GetString());

        // 今天所在的格子标出来，整张月历只有这一格
        var marked = solar.GetProperty("cells").EnumerateArray()
            .Where(cell => cell.GetProperty("isToday").GetBoolean())
            .ToArray();
        Assert.Equal(today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), Assert.Single(marked).GetProperty("solarDate").GetString());
    }

    [Fact]
    public async Task 超出范围的年份和月份被夹回可计算的范围内() {
        var page = Build([], out _);

        var json = await JsonAsync(page.OnGetCalendarAsync("solar", 1, 15, false));

        Assert.Equal(ChineseLunarCalendar.MinimumYear, json.GetProperty("year").GetInt32());
        Assert.Equal(12, json.GetProperty("month").GetInt32());
        var lunar = await JsonAsync(page.OnGetCalendarAsync("lunar", 99999, 0, false));
        Assert.Equal(ChineseLunarCalendar.MaximumYear, lunar.GetProperty("year").GetInt32());
        Assert.Equal(1, lunar.GetProperty("month").GetInt32());
    }

    private static AnniversaryOccurrence Item(
        int id,
        string title,
        DateOnly original,
        bool repeatYearly = true,
        int? daysUntil = null,
        bool archived = false,
        AnniversaryKind kind = AnniversaryKind.Custom,
        bool isPrivate = false) {
        // 没特别说明的下一次日子放在很远的地方，免得和「已经过去」混在一起
        DateOnly? next = archived ? null : new DateOnly(2099, original.Month, Math.Min(original.Day, 28));
        return new AnniversaryOccurrence(id, title, string.Empty, string.Empty, string.Empty,
            kind, AnniversaryCalendarType.Solar, original, next,
            daysUntil ?? (next is { } date ? Math.Max(0, date.DayNumber - DateOnly.FromDateTime(TestDoubles.Clock().LocalNow).DayNumber) : null),
            0, repeatYearly, isPrivate, "我们");
    }

    private static AnniversaryOccurrence LunarItem(int id, string title, DateOnly original) {
        var next = ChineseLunarCalendar.RecurrenceInYear(ChineseLunarCalendar.FromSolar(original), DateOnly.FromDateTime(TestDoubles.Clock().LocalNow).Year + 1);
        return new AnniversaryOccurrence(id, title, string.Empty, string.Empty, string.Empty,
            AnniversaryKind.Festival, AnniversaryCalendarType.Lunar, original, next, 1, 0, true, false, "我们");
    }

    /** 登录成员的身份：已认证的声明主体就算，不看具体是哪一位。 */
    private static ClaimsPrincipal Member() =>
        new(new ClaimsIdentity([new Claim(ClaimTypes.Role, "Boy")], "Test"));

    private static AnniversariesPage Build(IReadOnlyList<AnniversaryOccurrence> items, out SiteClock clock) {
        clock = TestDoubles.Clock();
        return new AnniversariesPage(new AnniversarySpy(items), clock) {
            PageContext = new PageContext { HttpContext = new DefaultHttpContext() }
        };
    }

    private static int[] Ids(JsonElement json) =>
        [.. json.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("id").GetInt32())];

    /** 页面交出去的对象按线上的规矩（小驼峰）转成 JSON 再看。 */
    private static async Task<JsonElement> JsonAsync(Task<JsonResult> pending) {
        var result = await pending;
        return JsonSerializer.SerializeToElement(result.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
    }

    private sealed class AnniversarySpy(IReadOnlyList<AnniversaryOccurrence> items) : IAnniversaryService {
        public const int PrivateCount = 4;

        public bool OwnerRequested { get; private set; }

        public int PrivateCountAsked { get; private set; }

        public Task<IReadOnlyList<AnniversaryOccurrence>> GetForViewerAsync(bool isOwner, CancellationToken cancellationToken = default) {
            OwnerRequested = isOwner;
            return Task.FromResult(isOwner ? items : [.. items.Where(item => !item.IsPrivate)]);
        }

        public Task<IReadOnlyList<AnniversaryOccurrence>> GetAllAsync(CancellationToken cancellationToken = default) => Task.FromResult(items);

        public Task<Anniversary?> GetByIdAsync(int id, CancellationToken cancellationToken = default) => Task.FromResult<Anniversary?>(null);

        public Task<int> CountForViewerAsync(bool isOwner, CancellationToken cancellationToken = default) => Task.FromResult(items.Count);

        public Task<int> CountPrivateAsync(CancellationToken cancellationToken = default) {
            PrivateCountAsked++;
            return Task.FromResult(PrivateCount);
        }

        public Task<AnniversaryOccurrence?> GetOccurrenceAsync(int id, bool isOwner, CancellationToken cancellationToken = default) =>
            Task.FromResult(items.FirstOrDefault(item => item.Id == id));

        public Task<Anniversary> CreateAsync(AnniversaryEditModel model, int? authorId, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<bool> UpdateAsync(int id, AnniversaryEditModel model, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<bool> DeleteAsync(int id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }
}
