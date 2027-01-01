// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;
using OurStory.Services.Comments;
using OurStory.Web.Infrastructure;
using Microsoft.AspNetCore.Http;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 供 Next 前端使用的响应类型。
/// </summary>
/// <remarks>
/// 只放页面用得上的字段：奖励数值、商城价格区间这类运营参数不发给访客；
/// 个人模式下的站点不带走双人信息（对方的称呼、头像、情话、相恋天数）；一条记录是谁写的照给。
/// 图片地址在这里就换算成可直接使用的缩略图地址，前端不再重复这套规则。
/// </remarks>
public static partial class ApiV1Contracts {
    /// <summary>所有成功响应都带 ok，前端据此统一判断。</summary>
    public abstract record ApiResponse {
        public bool Ok => true;
    }

    /// <summary>失败响应：一句给人看的提示，外加按字段名归类的错误。</summary>
    public sealed record ApiFailure(string Message, IReadOnlyDictionary<string, string>? Errors = null) {
        public bool Ok => false;
    }

    public static IResult Fail(string message, int statusCode) =>
        Results.Json(new ApiFailure(message), statusCode: statusCode);

    /// <summary>带按字段归类的错误的失败响应，编辑表单据此把提示放到各自的输入框旁边。</summary>
    public static IResult Fail(string message, int statusCode, IReadOnlyDictionary<string, string> errors) =>
        Results.Json(new ApiFailure(message, errors), statusCode: statusCode);

    /// <summary>成功但没有内容可返回。</summary>
    public sealed record Ack : ApiResponse;

    public sealed record LoginResult(string ReturnUrl) : ApiResponse;

    public sealed record Bootstrap(bool Authenticated, BootstrapUser? User, SitePublic Site, string Today, string CsrfToken) : ApiResponse;

    /// <param name="DisplayName">页面上怎么称呼这个人；个人模式下没有双人称呼，给空串。</param>
    public sealed record BootstrapUser(int Id, string UserName, string Role, string DisplayName);

    public sealed record SitePublic(string Title, string Description, string ColorMode, bool MembersOnly, bool PersonalMode);

    public sealed record Home(
        HomeSite Site,
        IReadOnlyList<MomentCardData> LatestMoments,
        IReadOnlyList<OnThisDayData> OnThisDay,
        int MomentsCount,
        int AnniversariesCount,
        /// <summary>首页预告的「下一个日子」：当前访问者能看到的、还会再来的日子里最近的那个；没有就为 null。</summary>
        AnniversaryData? NextAnniversary,
        int ShopCount,
        IReadOnlyList<ShopItemData> LatestShopItems,
        HeartbeatData Heartbeat,
        string HeartbeatToken,
        string LoveLetter,
        string CycleStatus,
        string TarotStatus,
        bool IsGuest,
        string RoleName,
        int LoveDays,
        long NowUnixMs,
        long LoveStartedAtUnixMs,
        string LoveStartedAt) : ApiResponse;

    /// <summary>首页用得到的站点展示信息。</summary>
    public sealed record HomeSite(
        string Title,
        string Description,
        bool PersonalMode,
        string HomeSentence,
        string DailyNote,
        string BoyName,
        string GirlName,
        string BoyAvatar,
        string GirlAvatar,
        string BoySentence,
        string GirlSentence,
        IReadOnlyList<string> LoveLetters);

    /// <summary>首页心动区的数字。旧模型 HeartbeatSummary 的属性没有标注必填，生成的类型里全是可选的。</summary>
    public sealed record HeartbeatData(
        string Role,
        int DailyLimit,
        IReadOnlyDictionary<string, int> Totals,
        HeartbeatStatsData Self,
        HeartbeatStatsData Display) : ApiResponse;

    public sealed record HeartbeatStatsData(int Total, int Today, int Streak, int Best);

    public sealed record MomentCardData(
        int Id,
        string Title,
        string Slug,
        string Excerpt,
        string CoverUrl,
        string Cover,
        string Mood,
        string Location,
        DateTime MomentDate,
        bool IsLocked,
        bool IsProtected,
        string AuthorName,
        int CommentCount,
        int LoveDay,
        string Url);

    public sealed record OnThisDayData(
        string Title,
        string Slug,
        string CoverUrl,
        string Cover,
        DateTime MomentDate,
        int YearsAgo,
        string Url);

    public sealed record ShopItemData(
        int Id,
        string Title,
        string Description,
        string CoverUrl,
        string Cover,
        int Price,
        bool IsPrivate,
        string Status,
        string SellerName);

    public sealed record MomentsPage(
        IReadOnlyList<MomentCardData> Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext,
        int LoveDays) : ApiResponse;

    public sealed record MomentDetailData(
        int Id,
        string Title,
        string Slug,
        string Mood,
        string Location,
        DateTime MomentDate,
        bool IsLocked,
        bool IsProtected,
        bool AllowComment,
        string AuthorName,
        int LoveDay,
        int CommentCount,
        MomentLinkData? Previous,
        MomentLinkData? Next);

    public sealed record MomentLinkData(string Title, string Slug, string Url);

    public sealed record MomentDetailResponse(
        MomentDetailData Detail,
        string ContentHtml,
        CommentsConfig Comments) : ApiResponse;

    public sealed record CommentsConfig(bool AllowComment, bool RequireMail, bool AllowGuestComments, int TotalCount);

    public sealed record CommentsTree(IReadOnlyList<CommentNode> Items, int TotalCount) : ApiResponse;

    public sealed record CommentCreated(int Id, string Url) : ApiResponse;

    // ---------- 照片墙 ----------

    /// <summary>
    /// 照片墙里的一张照片。地址在这里就换算好：Thumb 铺在墙上，Preview 是等比的大图，ImageUrl 是原图。
    /// </summary>
    public sealed record AlbumPhotoData(
        string Source,
        string SourceName,
        int SourceId,
        string Title,
        string Url,
        string ImageUrl,
        string Thumb,
        string Preview,
        int? Width,
        int? Height,
        string Date,
        string Mood,
        string Location);

    /// <summary>筛选项的一个取值，以及在其余条件不变时选它还剩几张照片。</summary>
    public sealed record AlbumCountData(string Value, int Count);

    public sealed record AlbumOptionsData(
        IReadOnlyList<AlbumCountData> Years,
        IReadOnlyList<AlbumCountData> Moods,
        IReadOnlyList<AlbumCountData> Locations);

    /// <summary>这次生效的筛选条件，原样带回，页面上据此显示下拉选中的是哪一项。</summary>
    public sealed record AlbumFilters(int? Year, string? Mood, string? Location);

    public sealed record AlbumPage(
        IReadOnlyList<AlbumPhotoData> Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext,
        AlbumFilters Filters,
        AlbumOptionsData Options) : ApiResponse;

    // ---------- 搜索 ----------

    /// <summary>
    /// 命中片段的三段：前后两段原样显示，只有 Match 要高亮。
    /// 三段都是纯文本，正文里带 HTML 也不会被执行。
    /// </summary>
    public sealed record SearchSnippetData(string Before, string Match, string After);

    /// <summary>
    /// 搜索结果里的一条，点点滴滴和纪念日排在一起。
    /// 上锁又没解开的记录只露标题、心情和地点：片段是空的，封面是空的，摘要换成一句提示。
    /// </summary>
    public sealed record SearchHitData(
        int Id,
        string Source,
        string SourceName,
        string Title,
        string Url,
        SearchSnippetData Snippet,
        string Excerpt,
        string CoverUrl,
        string Cover,
        string Mood,
        string Location,
        string? Kind,
        string? KindName,
        string Date,
        int LoveDay,
        bool IsProtected,
        bool IsLocked,
        bool IsPrivate,
        string AuthorName,
        string ActionHint);

    public sealed record SearchPage(
        IReadOnlyList<SearchHitData> Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext,
        string Query) : ApiResponse;

    // ---------- 年度回顾 ----------

    public sealed record MonthData(int Month, int Count);

    public sealed record MoodData(string Mood, int Count);

    public sealed record ReviewMomentData(string Title, string Url, DateTime MomentDate, int ViewCount);

    /// <summary>
    /// 某一年的各项数字。个人模式下的站点不带心动次数和相恋天数（都是 0）。
    /// </summary>
    public sealed record Review(
        int Year,
        IReadOnlyList<int> Years,
        bool PersonalMode,
        int MomentCount,
        int ImageCount,
        int WordCount,
        int CommentCount,
        int HeartbeatCount,
        int LoveDays,
        int TarotCount,
        IReadOnlyList<MonthData> Months,
        IReadOnlyList<MoodData> TopMoods,
        ReviewMomentData? MostViewed) : ApiResponse;

    // ---------- 纪念日 ----------

    /// <summary>
    /// 一条纪念日。日期都是 yyyy-MM-dd；NextDate 和 DaysUntil 对已经成为历史的一次性日子是 null。
    /// LunarDate 是原来那个日子的农历写法（农历八月初八），公历纪念日也有。
    /// </summary>
    public sealed record AnniversaryData(
        int Id,
        string Title,
        string Url,
        string Summary,
        string CoverUrl,
        string Cover,
        string Kind,
        string KindName,
        string CalendarType,
        string CalendarName,
        string LunarDate,
        string OriginalDate,
        string? NextDate,
        int? DaysUntil,
        int DayNumber,
        int Years,
        bool RepeatYearly,
        bool IsPrivate,
        bool IsArchived,
        bool IsToday,
        string AuthorName);

    public sealed record CalendarRecordData(int Id, string Title, string Url, string Kind, string KindName);

    /// <summary>
    /// 月历里的一格。Primary 是格子里的主文字、Secondary 是副文字：公历月历里是「20 / 初八」，
    /// 农历月历里是「初八 / 3/17」。SolarLabel 和 LunarLabel 是读屏和提示用的完整写法。
    /// </summary>
    public sealed record CalendarCellData(
        string SolarDate,
        int SolarYear,
        int SolarMonth,
        int LunarYear,
        int LunarMonth,
        int LunarDay,
        bool LunarLeap,
        string Primary,
        string Secondary,
        string SolarLabel,
        string LunarLabel,
        string Weekday,
        bool Weekend,
        bool Outside,
        bool IsToday,
        IReadOnlyList<CalendarRecordData> Records);

    public sealed record CalendarTargetData(int Year, int Month, bool Leap);

    /// <summary>月份下拉里的一个选项：Value 是地址里的写法（平月「7」，闰月「7-leap」）。</summary>
    public sealed record CalendarMonthOptionData(string Value, string Label);

    public sealed record CalendarMonthData(
        bool Lunar,
        int Year,
        int Month,
        bool Leap,
        string MonthKey,
        int MinimumYear,
        int MaximumYear,
        int Rows,
        IReadOnlyList<CalendarMonthOptionData> Months,
        CalendarTargetData Previous,
        CalendarTargetData Next,
        IReadOnlyList<CalendarCellData> Cells);

    /// <summary>
    /// 纪念日页面一次要的全部内容。
    /// Timeline 按原来的日期从近到远；Upcoming 是每年重复、而且还没成为历史的，按剩余天数从近到远。
    /// PrivateCount 只有登录成员才拿到，访客这里是 0。
    /// </summary>
    public sealed record Anniversaries(
        string Today,
        int TotalCount,
        int PrivateCount,
        IReadOnlyList<AnniversaryData> Timeline,
        IReadOnlyList<AnniversaryData> Upcoming,
        CalendarMonthData Calendar) : ApiResponse;

    public sealed record AnniversaryLinkData(int Id, string Title, string Url);

    /// <summary>
    /// 一条纪念日的完整故事。StoryHtml 是服务端改写过图片的正文，和记录详情同一套做法。
    /// Previous 是时间轴上紧挨着的前一条（更近的那个日子），Next 是后一条（更早的那个日子）。
    /// </summary>
    public sealed record AnniversaryDetail(
        AnniversaryData Item,
        string StoryHtml,
        AnniversaryLinkData? Previous,
        AnniversaryLinkData? Next) : ApiResponse;

    /// <summary>后台列表里的一条记录：草稿和已发布的都在，带上状态好区分。</summary>
    public sealed record AdminMomentCard(
        int Id,
        string Title,
        string Slug,
        string Url,
        string Status,
        DateTime MomentDate,
        string? CoverUrl,
        string Cover,
        string AuthorName,
        bool IsProtected,
        bool AllowComment);

    public sealed record AdminMomentsPage(
        IReadOnlyList<AdminMomentCard> Items,
        int Page,
        int PageSize,
        int TotalCount,
        int TotalPages,
        bool HasPrevious,
        bool HasNext) : ApiResponse;

    /// <summary>
    /// 编辑表单要的整条记录。密码只说「有没有设」，不把密码本身发给浏览器；
    /// 保存时不填新密码就沿用原来的。
    /// </summary>
    public sealed record AdminMomentEdit(
        int Id,
        string Title,
        string Slug,
        string Content,
        string? Summary,
        string? CoverUrl,
        string? Mood,
        string? Location,
        DateTime MomentDate,
        bool HasPassword,
        string Status,
        bool AllowComment,
        string Url);

    public sealed record AdminMomentSaved(int Id, string Slug, string Url) : ApiResponse;

    public sealed record MediaUploaded(string Url) : ApiResponse;

    public sealed record MarkdownPreview(string Html) : ApiResponse;

    public static HeartbeatData ToData(this HeartbeatSummary heartbeat) => new(
        heartbeat.Role,
        heartbeat.DailyLimit,
        heartbeat.Totals,
        new HeartbeatStatsData(heartbeat.Self.Total, heartbeat.Self.Today, heartbeat.Self.Streak, heartbeat.Self.Best),
        new HeartbeatStatsData(heartbeat.Display.Total, heartbeat.Display.Today, heartbeat.Display.Streak, heartbeat.Display.Best));

    public static SitePublic ToPublic(this SiteSettings site) => new(
        site.SiteTitle,
        site.SiteDescription,
        site.ColorMode,
        site.MembersOnly,
        site.PersonalMode);

    public static HomeSite ToHomeSite(this SiteSettings site) => site.PersonalMode
        ? new HomeSite(site.SiteTitle, site.SiteDescription, true, site.HomeSentence, site.DailyNote,
            string.Empty, string.Empty, string.Empty, string.Empty, string.Empty, string.Empty, [])
        : new HomeSite(site.SiteTitle, site.SiteDescription, false, site.HomeSentence, site.DailyNote,
            site.BoyName, site.GirlName, site.BoyAvatar, site.GirlAvatar, site.BoySentence, site.GirlSentence, site.LoveLetters);

    public static MomentCardData ToData(this MomentCard card, Func<string?, string> cover, bool personal) => new(
        card.Id,
        card.Title,
        card.Slug,
        card.Excerpt,
        card.CoverUrl,
        cover(card.CoverUrl),
        card.Mood,
        card.Location,
        card.MomentDate,
        card.IsLocked,
        card.IsProtected,
        card.AuthorName,
        card.CommentCount,
        personal ? 0 : card.LoveDay,
        card.Url);

    public static MomentLinkData? ToData(this MomentLink? link) =>
        link is null ? null : new MomentLinkData(link.Title, link.Slug, link.Url);

    public static OnThisDayData ToData(this OnThisDayCard card, Func<string?, string> cover) => new(
        card.Title,
        card.Slug,
        card.CoverUrl,
        cover(card.CoverUrl),
        card.MomentDate,
        card.YearsAgo,
        card.Url);

    public static ShopItemData ToData(this ShopItemCard item, Func<string?, string> cover) => new(
        item.Id,
        item.Title,
        item.Description,
        item.CoverUrl,
        cover(item.CoverUrl),
        item.Price,
        item.IsPrivate,
        item.Status.Key(),
        item.SellerName);
}
