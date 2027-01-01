// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Globalization;
using OurStory.Core.Models;
using OurStory.Services.Heartbeats;

namespace OurStory.Web.Api.V1;

/// <summary>首页一次读取所需的安全聚合数据。</summary>
public static class ApiV1Home {
    public static ApiV1Contracts.Home Build(
        SiteSettings site,
        IReadOnlyList<MomentCard> latestMoments,
        IReadOnlyList<OnThisDayCard> onThisDay,
        int momentsCount,
        int anniversariesCount,
        AnniversaryOccurrence? nextAnniversary,
        DateOnly today,
        int shopCount,
        IReadOnlyList<ShopItemCard> latestShopItems,
        HeartbeatSummary heartbeat,
        string heartbeatToken,
        string loveLetter,
        string cycleStatus,
        string tarotStatus,
        int loveDays,
        long nowUnixMs,
        long loveStartedAtUnixMs,
        Func<string?, string> cover) {
        var personal = site.PersonalMode;

        // 个人模式下站点对访客表现成「一个人的记录」：情侣相关的数据在这里统一清空，
        // 不依赖每个调用方都记得传空值。纪念日是自己的日子，个人模式照常预告。
        return new ApiV1Contracts.Home(
            site.ToHomeSite(),
            latestMoments.Select(moment => moment.ToData(cover, personal)).ToList(),
            onThisDay.Select(item => item.ToData(cover)).ToList(),
            momentsCount,
            anniversariesCount,
            nextAnniversary is null ? null : ApiV1Anniversaries.ToData(nextAnniversary, today, cover),
            personal ? 0 : shopCount,
            personal ? [] : latestShopItems.Select(item => item.ToData(cover)).ToList(),
            personal ? new HeartbeatSummary().ToData() : heartbeat.ToData(),
            personal ? string.Empty : heartbeatToken,
            personal ? string.Empty : loveLetter,
            cycleStatus,
            tarotStatus,
            heartbeat.Role == "guest",
            heartbeat.Role switch {
                "boy" => site.BoyName,
                "girl" => site.GirlName,
                _ => "路过的朋友"
            },
            personal ? 0 : loveDays,
            nowUnixMs,
            personal ? 0 : loveStartedAtUnixMs,
            // 相恋开始的时间按站点时区原样显示，不让浏览器按访客所在的时区去换算。
            personal ? string.Empty : site.LoveStartedAt.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture));
    }
}
