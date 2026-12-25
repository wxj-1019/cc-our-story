// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Core.Time;
using OurStory.Services.Anniversaries;
using Xunit;

namespace OurStory.Tests;

/// <summary>纪念日月历的计算：怎么排格子、怎么认纪念日、贴着农历能算的范围边缘时不报错</summary>
public class AnniversaryCalendarTests {
    [Fact]
    public void 公历月历里每年重复的日子换到哪一年都在同一个日期() {
        var item = Item(1, "在一起", new DateOnly(2020, 4, 20));

        var month = AnniversaryCalendar.Build([item], today: new DateOnly(2026, 12, 25), year: 2031, month: 4);

        var hit = Assert.Single(month.Cells.SelectMany(cell => cell.Records));
        Assert.Equal(new DateOnly(2031, 4, 20), month.Cells.Single(cell => cell.Records.Count > 0).SolarDate);
        Assert.Equal(1, hit.Id);
        Assert.Equal("在一起", hit.Title);
        Assert.Equal("/anniversaries/1", hit.Url);
    }

    [Fact]
    public void 只发生一次的日子过了就不再出现() {
        var archived = Item(2, "毕业典礼", new DateOnly(2018, 6, 28), repeatYearly: false);

        var thatYear = AnniversaryCalendar.Build([archived], today: new DateOnly(2026, 12, 25), year: 2018, month: 6);
        var later = AnniversaryCalendar.Build([archived], today: new DateOnly(2026, 12, 25), year: 2031, month: 6);

        Assert.Single(thatYear.Cells.SelectMany(cell => cell.Records));
        Assert.Empty(later.Cells.SelectMany(cell => cell.Records));
    }

    [Fact]
    public void 农历月历里农历日子落在农历的那一天而不是公历的那一天() {
        var original = ChineseLunarCalendar.ToSolar(new ChineseLunarDate(2020, 7, 7));
        var qixi = new AnniversaryOccurrence(3, "七夕", string.Empty, string.Empty, string.Empty,
            AnniversaryKind.Festival, AnniversaryCalendarType.Lunar, original,
            ChineseLunarCalendar.RecurrenceInYear(new ChineseLunarDate(2020, 7, 7), 2026), 1, 0, true, false, "我们");

        var month = AnniversaryCalendar.Build([qixi], today: new DateOnly(2026, 12, 25), lunar: true, year: 2026, month: 7);

        var cell = month.Cells.Single(cell => cell.Records.Count > 0);
        Assert.Equal(new ChineseLunarDate(2026, 7, 7), cell.LunarDate);
        Assert.Equal("初七", cell.Primary);
        Assert.False(cell.Outside);
        Assert.Equal(ChineseLunarCalendar.RecurrenceInYear(new ChineseLunarDate(2020, 7, 7), 2026), cell.SolarDate);
        Assert.Equal("节日", AnniversaryKindsName(cell.Records[0]));
    }

    [Fact]
    public void 同一天有好几个日子时按标题排() {
        // 编号和原始日期的先后都和标题的先后不一样，排错了一眼就看得出
        var items = new[] {
            Item(1, "Day B", new DateOnly(2020, 4, 20)),
            Item(2, "Day C", new DateOnly(2021, 4, 20)),
            Item(3, "Day A", new DateOnly(2019, 4, 20))
        };

        var month = AnniversaryCalendar.Build(items, today: new DateOnly(2026, 12, 25), year: 2026, month: 4);

        var cell = month.Cells.Single(cell => cell.Records.Count > 0);
        Assert.Equal(["Day A", "Day B", "Day C"], cell.Records.Select(record => record.Title));
    }

    [Fact]
    public void 今天落在这一格且标出来() {
        var today = new DateOnly(2026, 12, 25);

        var month = AnniversaryCalendar.Build([], today, year: 2026, month: 12);

        var cell = month.Cells.Single(cell => cell.IsToday);
        Assert.Equal(today, cell.SolarDate);
        Assert.Equal("25", cell.Primary);
        Assert.Equal("星期五", cell.Weekday);
        Assert.False(cell.Weekend);
        Assert.Equal("2026 年 12 月 25 日", cell.SolarLabel);
        Assert.Equal(ChineseLunarCalendar.FromSolar(today).DisplayText, cell.LunarLabel);
    }

    [Fact]
    public void 贴着农历能算范围边缘的月份往里挪一格不报错() {
        var first = ChineseLunarCalendar.ToSolar(new ChineseLunarDate(ChineseLunarCalendar.MinimumYear, 1, 1));
        var last = ChineseLunarCalendar.ToSolar(new ChineseLunarDate(ChineseLunarCalendar.MaximumYear, 12,
            ChineseLunarCalendar.DaysInMonth(ChineseLunarCalendar.MaximumYear, 12)));

        // 1901 年 1 月的月历第一行里有 1900 年的日子，换不出农历：往后挪到放得下的那个月
        var early = AnniversaryCalendar.Build([], today: new DateOnly(2026, 12, 25), year: ChineseLunarCalendar.MinimumYear, month: 1);
        // 农历最后一年的腊月，最后一行有下一年初的日子：往前挪
        var late = AnniversaryCalendar.Build([], today: new DateOnly(2026, 12, 25), lunar: true,
            year: ChineseLunarCalendar.MaximumYear, month: 12);

        Assert.Equal(ChineseLunarCalendar.MinimumYear, early.Year);
        Assert.True(early.Month > 1);
        Assert.All(early.Cells, cell => Assert.InRange(cell.SolarDate, first, last));
        Assert.Equal(ChineseLunarCalendar.MaximumYear, late.Year);
        Assert.True(late.Month < 12);
        Assert.All(late.Cells, cell => Assert.InRange(cell.SolarDate, first, last));
        // 挪过以后上一个月、下一个月还是连着的
        Assert.Equal((early.Year, early.Month - 1, false), (early.Previous.Year, early.Previous.Month, early.Previous.Leap));
        Assert.Equal((late.Year, late.Month + 1, false), (late.Next.Year, late.Next.Month, late.Next.Leap));
    }

    [Fact]
    public void 公历纪念日早于农历能算的日子时农历月历照样算得出() {
        // 家里长辈的生日可能早于 1901 年，公历纪念日不要求能换成农历
        var elder = Item(4, "外婆的生日", new DateOnly(1899, 3, 8));

        var month = AnniversaryCalendar.Build([elder], today: new DateOnly(2026, 12, 25), lunar: true);

        // 年份下拉的起点夹回农历能算的第一年，别的照常
        Assert.Equal(ChineseLunarCalendar.MinimumYear, month.MinimumYear);
        Assert.Equal(35, month.Cells.Count);
    }

    private static string AnniversaryKindsName(CalendarRecord record) =>
        OurStory.Web.Infrastructure.AnniversaryKinds.Name(record.Kind);

    private static AnniversaryOccurrence Item(int id, string title, DateOnly original, bool repeatYearly = true) =>
        new(id, title, string.Empty, string.Empty, string.Empty,
            AnniversaryKind.Custom, AnniversaryCalendarType.Solar, original,
            repeatYearly ? new DateOnly(2099, original.Month, Math.Min(original.Day, 28)) : null,
            repeatYearly ? 1 : null, 0, repeatYearly, false, "我们");
}
