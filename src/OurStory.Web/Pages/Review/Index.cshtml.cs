// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Services.Settings;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Pages.Review;

/// <summary>
/// 年度回顾前台页面：<c>/review</c> 看最近一年，<c>/review/2025</c> 看指定的一年
/// </summary>
public class IndexModel(
    IAnnualReviewService reviews,
    MomentUnlockStore unlockStore,
    SiteClock clock,
    ISettingsService settingsService) : PageModel {
    /// <summary>
    /// 获取有记录的年份，从新到旧，用来切换年份
    /// </summary>
    public IReadOnlyList<int> Years { get; private set; } = [];

    /// <summary>
    /// 获取正在看的年份
    /// </summary>
    public int Year { get; private set; }

    /// <summary>
    /// 获取这一年的各项数字
    /// </summary>
    public AnnualReview Review { get; private set; } = new();

    /// <summary>获取是否为个人记录模式，开启后隐藏心动和在一起天数</summary>
    public bool PersonalMode { get; private set; }

    /// <summary>
    /// 处理 GET 请求
    /// </summary>
    public async Task<IActionResult> OnGetAsync(int? year, CancellationToken cancellationToken) {
        var viewer = new MomentViewer(User.IsOwner(), unlockStore.UnlockedIds());
        PersonalMode = (await settingsService.GetAsync(cancellationToken)).PersonalMode;
        var thisYear = clock.Today.Year;

        // 四位数字、而且已经到来的年份才认，其余回到默认那一年
        if (year is { } requested && !ReviewYears.IsSupported(requested, thisYear)) {
            return Redirect("/review");
        }

        Years = [.. (await reviews.GetYearsAsync(viewer, cancellationToken)).Where(item => item <= thisYear)];
        Year = year ?? ReviewYears.Default(Years, thisYear);
        Review = await reviews.GetAsync(Year, viewer, cancellationToken);

        return Page();
    }
}
