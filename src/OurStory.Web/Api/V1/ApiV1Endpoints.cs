// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using OurStory.Core;
using OurStory.Core.Abstractions;
using OurStory.Core.Configuration;
using OurStory.Core.Models;
using OurStory.Core.Time;
using OurStory.Services.Accounts;
using OurStory.Services.Albums;
using OurStory.Services.Anniversaries;
using OurStory.Services.Archives;
using OurStory.Services.Comments;
using OurStory.Services.Cycles;
using OurStory.Data;
using OurStory.Services.HeartPoints;
using OurStory.Services.Heartbeats;
using OurStory.Services.LlmAtmosphere;
using OurStory.Services.Notifications;
using OurStory.Services.Moments;
using OurStory.Services.Reviews;
using OurStory.Services.Search;
using OurStory.Services.Settings;
using OurStory.Services.Shop;
using OurStory.Services.Tarot;
using OurStory.Services.Storage;
using OurStory.Services.Weather;
using System.Security.Cryptography;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 供 Next.js 使用的版本化 JSON 接口。
/// </summary>
/// <remarks>
/// 每个接口都标明了返回类型：开发环境下导出的 /openapi/v1.json 据此生成前端的类型，
/// 前端不再手写。改动这里的响应形状后要重新生成（见 frontend/package.json 的 gen:api）。
/// </remarks>
public static class ApiV1Endpoints {
    private const string NoStore = "no-store";

    public static IEndpointRouteBuilder MapApiV1(this IEndpointRouteBuilder endpoints) {
        var group = endpoints.MapGroup("/api/v1").WithTags("OurStory v1");

        _ = group.MapGet("/me", async (
            HttpContext context,
            ISettingsService settings,
            SiteClock clock,
            IAntiforgery antiforgery) => {
            context.Response.Headers.CacheControl = NoStore;
            var site = await settings.GetAsync(context.RequestAborted);
            var tokens = antiforgery.GetAndStoreTokens(context);
            return Results.Json(ApiV1Bootstrap.Create(
                context.User,
                site,
                clock.Today,
                tokens.RequestToken ?? string.Empty), statusCode: StatusCodes.Status200OK);
        })
            .Produces<ApiV1Contracts.Bootstrap>()
            .AllowAnonymous();

        _ = group.MapGet("/home", async (
            HttpContext context,
            ISettingsService settings,
            IMomentService moments,
            IAnniversaryService anniversaries,
            IHeartbeatService heartbeats,
            IShopService shop,
            ICycleService cycles,
            ITarotService tarot,
            VisitorIdentityAccessor visitors,
            HeartbeatTokenService tokens,
            MomentUnlockStore unlocks,
            SiteClock clock,
            MediaUrls media) => {
            context.Response.Headers.CacheControl = NoStore;
            var site = await settings.GetAsync(context.RequestAborted);
            var viewer = new MomentViewer(context.User.IsOwner(), unlocks.UnlockedIds());
            var latestMoments = await moments.GetLatestAsync(3, viewer, context.RequestAborted);
            var onThisDay = await moments.GetOnThisDayAsync(viewer, clock.Today, context.RequestAborted);
            var momentsCount = await moments.CountPublishedAsync(context.RequestAborted);
            // 首页要预告「下一个日子」，所以把当前访问者能看到的纪念日整个取回来；数量就是这份名单的长度
            // （和 CountForViewerAsync 同一个口径：访客看不到私密的）。
            var anniversaryItems = await anniversaries.GetForViewerAsync(context.User.IsOwner(), context.RequestAborted);
            var anniversariesCount = anniversaryItems.Count;
            var nextAnniversary = ApiV1Anniversaries.Next(anniversaryItems);

            IReadOnlyList<ShopItemCard> latestShopItems = [];
            var shopCount = 0;
            HeartbeatSummary heartbeat = new();
            var heartbeatToken = string.Empty;
            var loveLetter = string.Empty;
            var cycleStatus = "登录后查看 · 仅限情侣";
            // 塔罗占卜个人模式也有，所以不在下面的 if 里
            var tarotStatus = await tarot.GetHomeStatusAsync(context.User.UserId(), context.RequestAborted);

            if (!site.PersonalMode) {
                var shopViewer = new ShopViewer(context.User.Role(), context.User.UserId());
                var latestShop = await shop.GetPageAsync(
                    new ShopQuery(PageSize: 3, Status: ShopItemStatus.Listed), shopViewer, context.RequestAborted);
                latestShopItems = latestShop.Items;
                shopCount = latestShop.TotalCount;

                var who = await visitors.GetAsync(context.RequestAborted);
                heartbeat = await heartbeats.GetSummaryAsync(who, context.RequestAborted);
                heartbeatToken = tokens.Issue(who);

                cycleStatus = context.User.UserId() is { } cycleUserId
                    ? await cycles.GetHomeStatusAsync(cycleUserId, context.RequestAborted)
                    : "登录后查看 · 仅限情侣";
                loveLetter = site.LoveLetters.Count == 0
                    ? string.Empty
                    : site.LoveLetters[RandomNumberGenerator.GetInt32(site.LoveLetters.Count)];
            }

            return Results.Json(ApiV1Home.Build(
                site,
                latestMoments,
                onThisDay,
                momentsCount,
                anniversariesCount,
                nextAnniversary,
                clock.Today,
                shopCount,
                latestShopItems,
                heartbeat,
                heartbeatToken,
                loveLetter,
                cycleStatus,
                tarotStatus,
                LoveTimeline.DayNumber(clock.LocalNow, site.LoveStartedAt),
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                clock.ToUtc(site.LoveStartedAt).ToUnixTimeMilliseconds(),
                media.Cover), statusCode: StatusCodes.Status200OK);
        })
            .Produces<ApiV1Contracts.Home>();

        // 页码一律按字符串接、经 ApiV1Params.Page 转：写成 int 的话，地址里带了非数字（?page=abc）会在绑定时就报 400，
        // 回来的是一段异常文字而不是约定好的结构化错误。
        _ = group.MapGet("/moments", async (
            HttpContext context,
            string? page,
            ISettingsService settings,
            IMomentService moments,
            MomentUnlockStore unlocks,
            SiteClock clock,
            MediaUrls media) => {
            context.Response.Headers.CacheControl = NoStore;
            var site = await settings.GetAsync(context.RequestAborted);
            var viewer = new MomentViewer(context.User.IsOwner(), unlocks.UnlockedIds());
            var items = await moments.GetPageAsync(ApiV1Params.Page(page), viewer, context.RequestAborted);
            return ApiV1Moments.Page(items, LoveTimeline.DayNumber(clock.LocalNow, site.LoveStartedAt), site.PersonalMode, media.Cover);
        })
            .Produces<ApiV1Contracts.MomentsPage>();

        _ = group.MapGet("/moments/{slug}", async (
            string slug,
            HttpContext context,
            ISettingsService settings,
            IMomentService moments,
            MomentUnlockStore unlocks,
            ArticleMedia articleMedia) => {
            context.Response.Headers.CacheControl = NoStore;
            var site = await settings.GetAsync(context.RequestAborted);
            var viewer = new MomentViewer(context.User.IsOwner(), unlocks.UnlockedIds());
            var detail = await moments.GetDetailAsync(slug, viewer, context.RequestAborted);
            if (detail is null) {
                return ApiV1Contracts.Fail("这段记录不存在。", StatusCodes.Status404NotFound);
            }

            var html = await articleMedia.RenderHtmlAsync(detail.ContentHtml, $"moment-{detail.Slug}", context.RequestAborted);
            return ApiV1Moments.Detail(detail, html, site);
        })
            .Produces<ApiV1Contracts.MomentDetailResponse>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = group.MapGet("/moments/{slug}/comments", async (
            string slug,
            HttpContext context,
            IMomentService moments,
            ICommentService comments,
            MomentUnlockStore unlocks) => {
            context.Response.Headers.CacheControl = NoStore;
            var viewer = new MomentViewer(context.User.IsOwner(), unlocks.UnlockedIds());
            var detail = await moments.GetDetailAsync(slug, viewer, context.RequestAborted);
            if (detail is null) {
                return ApiV1Contracts.Fail("这段记录不存在。", StatusCodes.Status404NotFound);
            }

            IReadOnlyList<CommentNode> nodes = detail.IsLocked
                ? []
                : await comments.GetTreeAsync(detail.Id, context.RequestAborted);
            return ApiV1Comments.Tree(detail, nodes);
        })
            .Produces<ApiV1Contracts.CommentsTree>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = group.MapPost("/moments/{slug}/unlock", (
            string slug,
            HttpContext context,
            IMomentService moments,
            MomentUnlockStore unlocks,
            VisitorIdentityAccessor visitors,
            UnlockAttemptLimiter limiter,
            IAntiforgery antiforgery,
            ApiV1Moments.UnlockRequest request) =>
            ApiV1Moments.UnlockAsync(context, slug, request, moments, unlocks, visitors, limiter, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status429TooManyRequests);

        _ = group.MapPost("/moments/{slug}/view", (
            string slug,
            HttpContext context,
            ISettingsService settings,
            IMomentService moments,
            MomentUnlockStore unlocks,
            IAnnualReviewService reviews,
            IAntiforgery antiforgery) =>
            ApiV1Moments.RecordViewAsync(context, slug, settings, moments, unlocks, reviews, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = group.MapPost("/moments/{slug}/comments", (
            string slug,
            HttpContext context,
            ISettingsService settings,
            IMomentService moments,
            ICommentService comments,
            MomentUnlockStore unlocks,
            VisitorIdentityAccessor visitors,
            IAntiforgery antiforgery,
            ApiV1Comments.CommentRequest request) =>
            ApiV1Comments.AddAsync(
                context, slug, request, settings, moments, comments, unlocks, visitors, antiforgery))
            .Produces<ApiV1Contracts.CommentCreated>(StatusCodes.Status201Created)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = group.MapPost("/visit", async (
            HttpContext context,
            IAntiforgery antiforgery) => {
            context.Response.Headers.CacheControl = NoStore;
            if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;
            await DailyVisitReward.AwardAsync(context);
            return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
        })
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest);

        _ = group.MapGet("/album", async (
            HttpContext context,
            string? page,
            string? year,
            string? mood,
            string? location,
            IAlbumService albums,
            MomentUnlockStore unlocks,
            MediaUrls media,
            IThumbnailService thumbnails) => {
            context.Response.Headers.CacheControl = NoStore;
            var viewer = new MomentViewer(context.User.IsOwner(), unlocks.UnlockedIds());
            var filter = AlbumFilter.Parse(ApiV1Params.Number(year), mood, location);
            var result = await albums.GetPageAsync(ApiV1Params.Page(page), ApiV1Album.PageSize, viewer, filter, context.RequestAborted);
            // 本地存的图读出真实尺寸，墙上的照片才排得成各自的长相；存在别处的图读不出来，按默认比例排
            return Results.Json(await ApiV1Album.BuildAsync(result, filter, media, (url, token) =>
                media.LocalKey(url) is { } key
                    ? thumbnails.MeasureAsync(key, token)
                    : Task.FromResult<ImageSize?>(null), context.RequestAborted));
        })
            .Produces<ApiV1Contracts.AlbumPage>();

        _ = group.MapGet("/search", async (
            HttpContext context,
            string? q,
            string? page,
            ISettingsService settings,
            ISearchService search,
            MomentUnlockStore unlocks,
            MediaUrls media) => {
            context.Response.Headers.CacheControl = NoStore;
            var site = await settings.GetAsync(context.RequestAborted);
            var viewer = new MomentViewer(context.User.IsOwner(), unlocks.UnlockedIds());
            // 和旧页面一样：首尾的空白去掉，多个关键词用空格隔开
            var query = q?.Trim() ?? string.Empty;
            var items = await search.SearchAsync(query, ApiV1Params.Page(page), viewer, context.RequestAborted);
            return Results.Json(ApiV1Search.Build(items, query, site, media.Cover));
        })
            .Produces<ApiV1Contracts.SearchPage>();

        _ = group.MapGet("/review", async (
            HttpContext context,
            string? year,
            ISettingsService settings,
            IAnnualReviewService reviews,
            MomentUnlockStore unlocks,
            SiteClock clock) => {
            context.Response.Headers.CacheControl = NoStore;
            var site = await settings.GetAsync(context.RequestAborted);
            var viewer = new MomentViewer(context.User.IsOwner(), unlocks.UnlockedIds());
            // 四位数字、而且已经到来的年份才认；别的按「没有这一年」处理，页面据此回到默认那一年
            var (requested, supported) = ApiV1Review.ResolveYear(year, clock.Today.Year);
            if (!supported) {
                return ApiV1Contracts.Fail("这个年份还不能回顾。", StatusCodes.Status404NotFound);
            }

            var thisYear = clock.Today.Year;
            var years = (await reviews.GetYearsAsync(viewer, context.RequestAborted)).Where(item => item <= thisYear).ToArray();
            var review = await reviews.GetAsync(requested ?? ReviewYears.Default(years, thisYear), viewer, context.RequestAborted);
            return Results.Json(ApiV1Review.Build(review, years, site.PersonalMode));
        })
            .Produces<ApiV1Contracts.Review>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = group.MapGet("/anniversaries", (
            HttpContext context,
            string? calendar,
            string? year,
            string? month,
            string? leap,
            IAnniversaryService anniversaries,
            SiteClock clock,
            MediaUrls media) => {
            context.Response.Headers.CacheControl = NoStore;
            return ApiV1Anniversaries.GetAsync(
                context.User.IsOwner(),
                calendar,
                ApiV1Params.Number(year),
                ApiV1Params.Number(month),
                ApiV1Anniversaries.IsLeap(leap),
                anniversaries,
                clock,
                media,
                context.RequestAborted);
        })
            .Produces<ApiV1Contracts.Anniversaries>();

        _ = group.MapGet("/anniversaries/{id:int}", (
            int id,
            HttpContext context,
            IAnniversaryService anniversaries,
            ArticleMedia articleMedia,
            SiteClock clock,
            MediaUrls media) => {
            context.Response.Headers.CacheControl = NoStore;
            return ApiV1Anniversaries.GetDetailAsync(
                id,
                context.User.IsOwner(),
                anniversaries,
                articleMedia,
                clock,
                media,
                context.RequestAborted);
        })
            .Produces<ApiV1Contracts.AnniversaryDetail>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = group.MapPost("/auth/login", (
            HttpContext context,
            IUserService users,
            IAntiforgery antiforgery,
            LoginAttemptLimiter limiter,
            ApiV1Auth.LoginRequest request) =>
            ApiV1Auth.LoginAsync(context, users, request, antiforgery, limiter))
            .Produces<ApiV1Contracts.LoginResult>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status429TooManyRequests)
            .AllowAnonymous();

        _ = group.MapPost("/auth/logout", (
            HttpContext context,
            IAntiforgery antiforgery) =>
            ApiV1Auth.LogoutAsync(context, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .AllowAnonymous();

        // ---------- 首页天气 ----------
        _ = group.MapGet("/weather", (
            HttpContext context,
            IWeatherService weather,
            ActiveConfiguration configuration,
            ISettingsService settings,
            SiteClock clock) => ApiV1Weather.DefaultAsync(context, weather, configuration, settings, clock))
            .Produces<ApiV1Contracts.HomeWeatherData>()
            .Produces(StatusCodes.Status204NoContent)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status503ServiceUnavailable)
            .AllowAnonymous();

        _ = group.MapPost("/weather/nearby", (
            HttpContext context,
            IWeatherService weather,
            ActiveConfiguration configuration,
            IAntiforgery antiforgery,
            NearbyWeatherLimiter limiter,
            SiteClock clock,
            ApiV1Weather.NearbyRequest request) => ApiV1Weather.NearbyAsync(
                context, request, weather, configuration, antiforgery, limiter, clock))
            .Produces<ApiV1Contracts.WeatherData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status429TooManyRequests)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status503ServiceUnavailable)
            .AllowAnonymous();

        // 后台接口：每个处理器开头都过一遍 ApiV1Admin.Deny（没登录直接 401，不跳转登录页），
        // 写操作再过防伪校验。
        var admin = group.MapGroup("/admin");

        _ = admin.MapGet("/weather", (
            HttpContext context,
            ActiveConfiguration configuration,
            ISettingsService settings) => ApiV1Weather.SettingsAsync(context, configuration, settings))
            .Produces<ApiV1Contracts.WeatherSettingsData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/weather", (
            HttpContext context,
            ActiveConfiguration configuration,
            ISettingsService settings,
            IAntiforgery antiforgery,
            ApiV1Weather.SettingsRequest request) => ApiV1Weather.SaveSettingsAsync(context, request, configuration, settings, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status500InternalServerError);

        _ = admin.MapGet("/moments", async (
            HttpContext context,
            string? page,
            ISettingsService settings,
            IMomentService moments,
            SiteClock clock,
            MediaUrls media) => {
            if (ApiV1Admin.Deny(context) is { } denied) return denied;

            var site = await settings.GetAsync(context.RequestAborted);
            var items = await moments.ListForAdminAsync(ApiV1Params.Page(page), ApiV1Admin.PageSize, cancellationToken: context.RequestAborted);
            // 删掉某一页的最后一条后会停在空页上，这时退到最后一页。
            if (items.Items.Count == 0 && items.TotalCount > 0) {
                items = await moments.ListForAdminAsync(items.TotalPages, ApiV1Admin.PageSize, cancellationToken: context.RequestAborted);
            }

            return ApiV1Admin.Page(items, media, site, clock);
        })
            .Produces<ApiV1Contracts.AdminMomentsPage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapGet("/moments/{id}", async (
            int id,
            HttpContext context,
            IMomentService moments,
            SiteClock clock) => {
            if (ApiV1Admin.Deny(context) is { } denied) return denied;

            var moment = await moments.GetByIdAsync(id, context.RequestAborted);
            return moment is null
                ? ApiV1Contracts.Fail("这条记录不存在。", StatusCodes.Status404NotFound)
                : ApiV1Admin.Edit(moment, clock);
        })
            .Produces<ApiV1Contracts.AdminMomentEdit>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = admin.MapPost("/moments", (
            HttpContext context,
            IMomentService moments,
            SiteClock clock,
            IAntiforgery antiforgery,
            ApiV1Admin.MomentSaveRequest request) =>
            ApiV1Admin.CreateAsync(context, request, moments, clock, antiforgery))
            .Produces<ApiV1Contracts.AdminMomentSaved>(StatusCodes.Status201Created)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapPost("/moments/{id}", (
            int id,
            HttpContext context,
            IMomentService moments,
            SiteClock clock,
            IAntiforgery antiforgery,
            ApiV1Admin.MomentSaveRequest request) =>
            ApiV1Admin.UpdateAsync(context, id, request, moments, clock, antiforgery))
            .Produces<ApiV1Contracts.AdminMomentSaved>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapPost("/moments/{id}/delete", (
            int id,
            HttpContext context,
            IMomentService moments,
            IAntiforgery antiforgery) =>
            ApiV1Admin.DeleteAsync(context, id, moments, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = admin.MapPost("/media", (
            HttpContext context,
            IFormFile? file,
            IAttachmentService attachments,
            IAntiforgery antiforgery) =>
            ApiV1Admin.UploadAsync(context, file, attachments, antiforgery))
            // 带 IFormFile 的接口框架会自己要求防伪表单字段；这里由 ApiV1Protection 按请求头校验。
            .DisableAntiforgery()
            .Produces<ApiV1Contracts.MediaUploaded>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/markdown/preview", (
            HttpContext context,
            IMarkdownRenderer markdown,
            ArticleMedia articleMedia,
            IAntiforgery antiforgery,
            ApiV1Admin.MarkdownPreviewRequest request) =>
            ApiV1Admin.PreviewAsync(context, request, markdown, articleMedia, antiforgery))
            .Produces<ApiV1Contracts.MarkdownPreview>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        // ---------- 塔罗占卜 ----------
        _ = group.MapGet("/tarot", (
            HttpContext context,
            string? page,
            ITarotService tarot,
            SiteClock clock) => ApiV1Tarot.PageAsync(context, page, tarot, clock))
            .Produces<ApiV1Contracts.TarotPage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = group.MapPost("/tarot/shuffles", (
            HttpContext context,
            ITarotService tarot,
            IAntiforgery antiforgery) => ApiV1Tarot.ShuffleAsync(context, tarot, antiforgery))
            .Produces<ApiV1Contracts.TarotShuffleData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = group.MapPost("/tarot/readings", (
            HttpContext context,
            ITarotService tarot,
            IAntiforgery antiforgery,
            ApiV1Tarot.TarotDrawRequest request) => ApiV1Tarot.DrawAsync(context, request, tarot, antiforgery))
            .Produces<ApiV1Contracts.TarotReadingSaved>(StatusCodes.Status201Created)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status409Conflict)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status429TooManyRequests);

        _ = group.MapGet("/tarot/readings/{id:long}", (
            HttpContext context,
            long id,
            ITarotService tarot,
            SiteClock clock) => ApiV1Tarot.ReadingAsync(context, id, tarot, clock))
            .Produces<ApiV1Contracts.TarotReadingResponse>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = group.MapPost("/tarot/readings/{id:long}/interpret", (
            HttpContext context,
            long id,
            ITarotService tarot,
            SiteClock clock,
            IAntiforgery antiforgery) => ApiV1Tarot.InterpretAsync(context, id, tarot, clock, antiforgery))
            .Produces<ApiV1Contracts.TarotReadingResponse>(StatusCodes.Status202Accepted)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status409Conflict)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status429TooManyRequests);

        _ = admin.MapGet("/tarot", (
            HttpContext context,
            ActiveConfiguration configuration,
            ITarotInterpreter interpreter) => ApiV1Tarot.Settings(context, configuration, interpreter))
            .Produces<ApiV1Contracts.TarotSettingsData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/tarot", (
            HttpContext context,
            ApiV1Tarot.TarotSettingsRequest request,
            ActiveConfiguration configuration,
            IAntiforgery antiforgery) => ApiV1Tarot.SaveSettingsAsync(context, request, configuration, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status500InternalServerError);

        _ = admin.MapPost("/tarot/probe", (
            HttpContext context,
            ITarotInterpreter interpreter,
            IAntiforgery antiforgery) => ApiV1Tarot.ProbeAsync(context, interpreter, antiforgery))
            .Produces<ApiV1Contracts.TarotProbeData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        // ---------- 花信如期（个人模式下由 SitePrivacy 隐藏） ----------
        _ = group.MapGet("/cycles", (
            HttpContext context,
            string? year,
            string? month,
            string? page,
            ICycleService cycles,
            SiteClock clock) => ApiV1Cycles.DashboardAsync(context, year, month, page, cycles, clock))
            .Produces<ApiV1Contracts.CyclePage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = group.MapGet("/cycles/calendar", (
            HttpContext context,
            string? year,
            string? month,
            ICycleService cycles,
            SiteClock clock) => ApiV1Cycles.CalendarAsync(context, year, month, cycles, clock))
            .Produces<CycleCalendarPayload>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = group.MapPost("/cycles/start", (
            HttpContext context,
            ICycleService cycles,
            IAntiforgery antiforgery,
            ApiV1Cycles.StartRequest request) => ApiV1Cycles.StartAsync(context, request, cycles, antiforgery))
            .Produces<ApiV1Contracts.CycleWriteData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status409Conflict)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = group.MapPost("/cycles/end", (
            HttpContext context,
            ICycleService cycles,
            IAntiforgery antiforgery) => ApiV1Cycles.EndAsync(context, cycles, antiforgery))
            .Produces<ApiV1Contracts.CycleWriteData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status409Conflict)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = group.MapPost("/cycles/records", (
            HttpContext context,
            ICycleService cycles,
            IAntiforgery antiforgery,
            ApiV1Cycles.RecordRequest request) => ApiV1Cycles.CreateAsync(context, request, cycles, antiforgery))
            .Produces<ApiV1Contracts.CycleWriteData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status409Conflict)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = group.MapPost("/cycles/days", (
            HttpContext context,
            ICycleService cycles,
            IAntiforgery antiforgery,
            ApiV1Cycles.DayRequest request) => ApiV1Cycles.SaveDayAsync(context, request, cycles, antiforgery))
            .Produces<ApiV1Contracts.CycleWriteData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status409Conflict)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapGet("/cycles", (
            HttpContext context,
            ActiveConfiguration configuration,
            ICycleInsightService insight) => ApiV1Cycles.Settings(context, configuration, insight))
            .Produces<ApiV1Contracts.CycleSettingsData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/cycles", (
            HttpContext context,
            ActiveConfiguration configuration,
            IAntiforgery antiforgery,
            ApiV1Cycles.CycleSettingsRequest request) => ApiV1Cycles.SaveSettings(context, request, configuration, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapPost("/cycles/probe", (
            HttpContext context,
            ICycleService cycles,
            ICycleInsightService insight,
            IAntiforgery antiforgery) => ApiV1Cycles.ProbeAsync(context, cycles, insight, antiforgery))
            .Produces<ApiV1Contracts.CycleProbeData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        // ---------- 心意商城（个人模式下由 SitePrivacy 隐藏） ----------
        _ = group.MapGet("/shop", (
            HttpContext context,
            string? seller,
            string? page,
            string? focus,
            IShopService shop,
            IHeartPointService heartPoints,
            MediaUrls media) => ApiV1Shop.PageAsync(context, seller, page, focus, shop, heartPoints, media))
            .Produces<ApiV1Contracts.ShopPage>();

        _ = group.MapPost("/shop/{id:int}/purchase", (
            int id,
            HttpContext context,
            IShopService shop,
            IAntiforgery antiforgery) => ApiV1Shop.PurchaseAsync(context, id, shop, antiforgery))
            .Produces<ApiV1Contracts.ShopActionData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = group.MapGet("/shop/warehouse", (
            HttpContext context,
            string? page,
            IShopService shop,
            IHeartPointService heartPoints,
            MediaUrls media) => ApiV1Shop.WarehouseAsync(context, page, shop, heartPoints, media))
            .Produces<ApiV1Contracts.WarehousePage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = group.MapPost("/shop/{id:int}/use", (
            int id,
            HttpContext context,
            IShopService shop,
            IAntiforgery antiforgery) => ApiV1Shop.UseAsync(context, id, shop, antiforgery))
            .Produces<ApiV1Contracts.ShopActionData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = group.MapPost("/shop/{id:int}/confirm", (
            int id,
            HttpContext context,
            IShopService shop,
            IAntiforgery antiforgery) => ApiV1Shop.ConfirmAsync(context, id, shop, antiforgery))
            .Produces<ApiV1Contracts.ShopActionData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = group.MapPost("/shop/{id:int}/cancel", (
            int id,
            HttpContext context,
            IShopService shop,
            IAntiforgery antiforgery) => ApiV1Shop.CancelAsync(context, id, shop, antiforgery))
            .Produces<ApiV1Contracts.ShopActionData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status403Forbidden);

        _ = admin.MapGet("/shop", (
            HttpContext context,
            string? seller,
            string? status,
            string? page,
            IShopService shop,
            IHeartPointService heartPoints,
            MediaUrls media) => ApiV1Shop.AdminPageAsync(context, seller, status, page, shop, heartPoints, media))
            .Produces<ApiV1Contracts.AdminShopPage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/shop", (
            HttpContext context,
            IShopService shop,
            IAntiforgery antiforgery,
            ApiV1Shop.PublishRequest request) => ApiV1Shop.PublishAsync(context, request, shop, antiforgery))
            .Produces<ApiV1Contracts.ShopActionData>(StatusCodes.Status201Created)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapPost("/shop/presets", (
            HttpContext context,
            IShopService shop,
            IAntiforgery antiforgery,
            ApiV1Shop.PresetRequest request) => ApiV1Shop.CreatePresetAsync(context, request, shop, antiforgery))
            .Produces<ApiV1Contracts.PresetSaved>(StatusCodes.Status201Created)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapPost("/shop/presets/{id:int}/toggle", (
            int id,
            HttpContext context,
            IShopService shop,
            IAntiforgery antiforgery,
            ApiV1Shop.TogglePresetRequest request) => ApiV1Shop.TogglePresetAsync(context, id, request, shop, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = admin.MapPost("/shop/presets/{id:int}/delete", (
            int id,
            HttpContext context,
            IShopService shop,
            IAntiforgery antiforgery) => ApiV1Shop.DeletePresetAsync(context, id, shop, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        // ---------- 氛围组（个人模式下由 SitePrivacy 隐藏） ----------
        _ = admin.MapGet("/atmosphere", (
            HttpContext context,
            ActiveConfiguration configuration,
            OurStoryDbContext db) => ApiV1Atmosphere.PageAsync(context, configuration, db))
            .Produces<ApiV1Contracts.AtmospherePage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/atmosphere", (
            HttpContext context,
            ActiveConfiguration configuration,
            IAntiforgery antiforgery,
            ApiV1Atmosphere.SettingsRequest request) => ApiV1Atmosphere.SaveSettings(context, request, configuration, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status500InternalServerError);

        _ = admin.MapPost("/atmosphere/members", (
            HttpContext context,
            ActiveConfiguration configuration,
            IAntiforgery antiforgery,
            ApiV1Atmosphere.MemberRequest request) => ApiV1Atmosphere.SaveMember(context, request, configuration, antiforgery))
            .Produces<ApiV1Contracts.AtmosphereMemberSaved>(StatusCodes.Status201Created)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status500InternalServerError);

        _ = admin.MapPost("/atmosphere/members/{id}/delete", (
            string id,
            HttpContext context,
            ActiveConfiguration configuration,
            IAntiforgery antiforgery) => ApiV1Atmosphere.DeleteMember(context, id, configuration, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status500InternalServerError);

        _ = admin.MapPost("/atmosphere/members/{id}/duplicate", (
            string id,
            HttpContext context,
            ActiveConfiguration configuration,
            IAntiforgery antiforgery) => ApiV1Atmosphere.DuplicateMember(context, id, configuration, antiforgery))
            .Produces<ApiV1Contracts.AtmosphereMemberSaved>(StatusCodes.Status201Created)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status500InternalServerError);

        _ = admin.MapPost("/atmosphere/members/{id}/test", (
            string id,
            HttpContext context,
            ILlmAtmosphereService atmosphere,
            IAntiforgery antiforgery,
            ApiV1Atmosphere.TestRequest request) => ApiV1Atmosphere.TestMemberAsync(context, id, request, atmosphere, antiforgery))
            .Produces<ApiV1Contracts.AtmosphereProbeData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        // ---------- 后台纪念日 ----------
        _ = admin.MapGet("/anniversaries", (
            HttpContext context,
            string? page,
            IAnniversaryService anniversaries) => ApiV1AdminAnniversaries.PageAsync(context, page, anniversaries))
            .Produces<ApiV1Contracts.AdminAnniversariesPage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapGet("/anniversaries/{id:int}", (
            int id,
            HttpContext context,
            IAnniversaryService anniversaries) => ApiV1AdminAnniversaries.GetAsync(context, id, anniversaries))
            .Produces<ApiV1Contracts.AnniversaryEditData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = admin.MapPost("/anniversaries", (
            HttpContext context,
            IAnniversaryService anniversaries,
            IAntiforgery antiforgery,
            ApiV1AdminAnniversaries.SaveRequest request) => ApiV1AdminAnniversaries.SaveAsync(context, request, anniversaries, antiforgery))
            .Produces<ApiV1Contracts.AnniversarySaved>(StatusCodes.Status201Created)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapPost("/anniversaries/{id:int}/delete", (
            int id,
            HttpContext context,
            IAnniversaryService anniversaries,
            IAntiforgery antiforgery) => ApiV1AdminAnniversaries.DeleteAsync(context, id, anniversaries, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = admin.MapGet("/anniversaries/lunar-months", (
            HttpContext context,
            string? year) => ApiV1AdminAnniversaries.LunarMonths(context, year))
            .Produces<ApiV1Contracts.LunarMonthList>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        // ---------- 后台图片库 ----------
        _ = admin.MapGet("/media", (
            HttpContext context,
            string? page,
            IFileStorage storage,
            IAttachmentService attachments,
            MediaUrls media,
            SiteClock clock) => ApiV1AdminMedia.PageAsync(context, page, storage, attachments, media, clock))
            .Produces<ApiV1Contracts.MediaPage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/media/delete", (
            HttpContext context,
            IMediaLibraryService library,
            IAntiforgery antiforgery,
            ApiV1AdminMedia.DeleteRequest request) => ApiV1AdminMedia.DeleteAsync(context, request, library, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.MediaDeleteFailure>(StatusCodes.Status409Conflict);

        // ---------- 站点设置 ----------
        _ = admin.MapGet("/settings", (
            HttpContext context,
            ISettingsService settings,
            ActiveConfiguration configuration) => ApiV1Settings.PageAsync(context, settings, configuration))
            .Produces<ApiV1Contracts.AdminSettingsData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/settings", (
            HttpContext context,
            ISettingsService settings,
            ActiveConfiguration configuration,
            IAntiforgery antiforgery,
            ApiV1Settings.SettingsRequest request) => ApiV1Settings.SaveAsync(context, request, settings, configuration, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status500InternalServerError);

        // ---------- 账号、留言后台、导出备份、通知 ----------
        _ = admin.MapGet("/account", (
            HttpContext context,
            IUserService users,
            ISettingsService settings,
            SiteClock clock) => ApiV1Account.PageAsync(context, users, settings, clock))
            .Produces<ApiV1Contracts.AdminAccountPage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/account/password", (
            HttpContext context,
            IUserService users,
            IAntiforgery antiforgery,
            ApiV1Account.PasswordRequest request) => ApiV1Account.ChangePasswordAsync(context, request, users, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapGet("/comments", (
            HttpContext context,
            string? page,
            ICommentService comments,
            SiteClock clock) => ApiV1AdminComments.PageAsync(context, page, comments, clock))
            .Produces<ApiV1Contracts.AdminCommentsPage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/comments/{id:int}/toggle", (
            int id,
            HttpContext context,
            ICommentService comments,
            IAntiforgery antiforgery,
            ApiV1AdminComments.ToggleRequest request) => ApiV1AdminComments.ToggleAsync(context, id, request, comments, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = admin.MapPost("/comments/{id:int}/delete", (
            int id,
            HttpContext context,
            ICommentService comments,
            IAntiforgery antiforgery) => ApiV1AdminComments.DeleteAsync(context, id, comments, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        _ = admin.MapPost("/backup/export", (
            HttpContext context,
            IDataArchiveService archives,
            IAntiforgery antiforgery) => ApiV1Backup.ExportAsync(context, archives, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<FileContentResult>(contentType: "application/zip");

        _ = admin.MapPost("/backup/download", (
            HttpContext context,
            IDataArchiveService archives,
            IAntiforgery antiforgery) => ApiV1Backup.BackupAsync(context, archives, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<FileContentResult>(contentType: "application/zip");

        _ = admin.MapGet("/notifications", (
            HttpContext context,
            INotificationService notifications) => ApiV1Notifications.PageAsync(context, notifications))
            .Produces<ApiV1Contracts.NotificationsPage>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized);

        _ = admin.MapPost("/notifications", (
            HttpContext context,
            INotificationService notifications,
            IAntiforgery antiforgery,
            ApiV1Notifications.PreferencesRequest request) => ApiV1Notifications.SaveAsync(context, request, notifications, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapPost("/notifications/test-email", (
            HttpContext context,
            INotificationService notifications,
            IAntiforgery antiforgery,
            ApiV1Notifications.TestEmailRequest request) => ApiV1Notifications.TestEmailAsync(context, request, notifications, antiforgery))
            .Produces<ApiV1Contracts.EmailTestData>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status422UnprocessableEntity);

        _ = admin.MapPost("/notifications/devices/{id:long}/delete", (
            long id,
            HttpContext context,
            INotificationService notifications,
            IAntiforgery antiforgery) => ApiV1Notifications.RemoveDeviceAsync(context, id, notifications, antiforgery))
            .Produces<ApiV1Contracts.Ack>()
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status400BadRequest)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status401Unauthorized)
            .Produces<ApiV1Contracts.ApiFailure>(StatusCodes.Status404NotFound);

        return endpoints;
    }
}
