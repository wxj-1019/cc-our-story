// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;
using OurStory.Core;
using OurStory.Core.Configuration;
using OurStory.Core.Entities;
using OurStory.Core.Models;
using OurStory.Core.Options;
using OurStory.Data;
using OurStory.Services.LlmAtmosphere;
using OurStory.Web.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace OurStory.Web.Api.V1;

/// <summary>
/// 氛围组：总开关和公用规矩、角色清单（新建、修改、复制、删除），以及一次试写。
/// </summary>
/// <remarks>
/// 角色配置存在配置文件里（<see cref="ActiveConfiguration"/>），不走数据库。
/// API Key 只写不读：只告诉「有没有」，留空就是不变。
/// </remarks>
public static class ApiV1Atmosphere {
    private const int TopicChoices = 10;

    public sealed record SettingsRequest(
        bool Enabled,
        bool IncludeProtected,
        int MaxCommentsPerMoment,
        int QuietMinutes,
        int RecentDays,
        int SweepMinutes,
        int TimeoutSeconds,
        int MaxImages);

    public sealed record MemberRequest(
        string? Id,
        string? Name,
        string? BaseUrl,
        string? Model,
        string? ApiKey,
        string? AvatarUrl,
        string? Prompt,
        bool Enabled,
        bool AllowImages,
        int CommentChance,
        int ReplyChance,
        int DelayMinMinutes,
        int DelayMaxMinutes,
        int MaxOutputTokens);

    public sealed record TestRequest(int TopicId, bool Persist);

    /// <summary>总览：公用规矩、角色、每个角色留过多少言，以及可以拿来试写的最近几条记录。</summary>
    public static async Task<IResult> PageAsync(HttpContext context, ActiveConfiguration configuration, OurStoryDbContext db) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;

        var options = configuration.LlmAtmosphere;
        var tallies = await db.Comments
            .Where(comment => comment.LlmMemberId != null)
            .GroupBy(comment => comment.LlmMemberId!)
            .Select(group => new { MemberId = group.Key, Count = group.Count() })
            .AsNoTracking()
            .ToListAsync(context.RequestAborted);
        var counts = tallies.ToDictionary(item => item.MemberId, item => item.Count, StringComparer.OrdinalIgnoreCase);
        var topics = await db.Moments
            .AsNoTracking()
            .Where(moment => moment.Status == MomentStatus.Published && moment.AllowComment)
            .OrderByDescending(moment => moment.CreatedAt)
            .Take(TopicChoices)
            .Select(moment => new { moment.Id, moment.Title })
            .ToListAsync(context.RequestAborted);

        return Results.Json(new ApiV1Contracts.AtmospherePage(
            new ApiV1Contracts.AtmosphereSettingsData(
                options.Enabled,
                options.IncludeProtected,
                options.MaxCommentsPerMoment,
                options.QuietMinutes,
                options.RecentDays,
                options.SweepMinutes,
                options.TimeoutSeconds,
                options.MaxImages),
            [.. options.Members.Select(member => Member(member, counts))],
            tallies.Where(item => options.Find(item.MemberId) is null).Sum(item => item.Count),
            [.. topics.Select(topic => new ApiV1Contracts.AtmosphereTopicData(topic.Id, topic.Title))]), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>保存这几条公用规矩。</summary>
    public static async Task<IResult> SaveSettings(HttpContext context, SettingsRequest request, ActiveConfiguration configuration, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (ValidateSettings(request) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        if (!configuration.Update(next => {
            var options = next.LlmAtmosphere;
            options.Enabled = request.Enabled;
            options.IncludeProtected = request.IncludeProtected;
            options.MaxCommentsPerMoment = request.MaxCommentsPerMoment;
            options.QuietMinutes = request.QuietMinutes;
            options.RecentDays = request.RecentDays;
            options.SweepMinutes = request.SweepMinutes;
            options.TimeoutSeconds = request.TimeoutSeconds;
            options.MaxImages = request.MaxImages;
        }, out var error)) {
            return ApiV1Contracts.Fail($"{configuration.FilePath} 无法写入：{error}", StatusCodes.Status500InternalServerError);
        }

        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>新建或修改一个角色；改已有角色时 API Key 留空表示不动。</summary>
    public static async Task<IResult> SaveMember(HttpContext context, MemberRequest request, ActiveConfiguration configuration, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        if (ValidateMember(context, request, configuration) is { } errors) {
            return ApiV1Contracts.Fail("还有几项没填好。", StatusCodes.Status422UnprocessableEntity, errors);
        }

        string? id = null;
        if (!configuration.Update(next => {
            var options = next.LlmAtmosphere;
            var member = options.Find(request.Id);
            if (member is null) {
                member = new LlmAtmosphereMember { Id = options.NewId() };
                options.Members.Add(member);
            }

            member.Name = request.Name!.Trim();
            member.BaseUrl = (request.BaseUrl ?? string.Empty).Trim().TrimEnd('/');
            member.Model = (request.Model ?? string.Empty).Trim();
            member.AvatarUrl = (request.AvatarUrl ?? string.Empty).Trim();
            member.Prompt = (request.Prompt ?? string.Empty).Trim();
            member.Enabled = request.Enabled;
            member.AllowImages = request.AllowImages;
            member.CommentChance = request.CommentChance;
            member.ReplyChance = request.ReplyChance;
            member.DelayMinMinutes = request.DelayMinMinutes;
            member.DelayMaxMinutes = request.DelayMaxMinutes;
            member.MaxOutputTokens = request.MaxOutputTokens;
            if (!string.IsNullOrWhiteSpace(request.ApiKey)) {
                member.ApiKey = request.ApiKey.Trim();
            }

            id = member.Id;
        }, out var error)) {
            return ApiV1Contracts.Fail($"{configuration.FilePath} 无法写入：{error}", StatusCodes.Status500InternalServerError);
        }

        return Results.Json(new ApiV1Contracts.AtmosphereMemberSaved(id ?? string.Empty), statusCode: StatusCodes.Status201Created);
    }

    /// <summary>删掉一个角色；它留过的言都还在。</summary>
    public static async Task<IResult> DeleteMember(HttpContext context, string id, ActiveConfiguration configuration, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        var removed = configuration.Update(next => {
            var member = next.LlmAtmosphere.Find(id);
            if (member is not null) {
                _ = next.LlmAtmosphere.Members.Remove(member);
            }
        }, out var error);
        if (!removed) {
            return ApiV1Contracts.Fail($"{configuration.FilePath} 无法写入：{error}", StatusCodes.Status500InternalServerError);
        }

        return Results.Json(new ApiV1Contracts.Ack(), statusCode: StatusCodes.Status200OK);
    }

    /// <summary>复制一个角色，副本默认停用。</summary>
    public static async Task<IResult> DuplicateMember(HttpContext context, string id, ActiveConfiguration configuration, IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        string? copyId = null;
        var saved = configuration.Update(next => {
            var options = next.LlmAtmosphere;
            if (options.Find(id) is not { } source) {
                return;
            }

            var copy = source.CopyAs(options.NewId(), options.UniqueName($"{source.Name} 副本"));
            options.Members.Add(copy);
            copyId = copy.Id;
        }, out var error);
        if (!saved) {
            return ApiV1Contracts.Fail($"{configuration.FilePath} 无法写入：{error}", StatusCodes.Status500InternalServerError);
        }

        return copyId is null
            ? ApiV1Contracts.Fail("未找到需要复制的角色，可能已经被删除。", StatusCodes.Status404NotFound)
            : Results.Json(new ApiV1Contracts.AtmosphereMemberSaved(copyId), statusCode: StatusCodes.Status201Created);
    }

    /// <summary>立即触发指定角色写一次：不受触发概率和延迟限制；persist 才写进评论区。</summary>
    public static async Task<IResult> TestMemberAsync(
        HttpContext context,
        string id,
        TestRequest request,
        ILlmAtmosphereService atmosphere,
        IAntiforgery antiforgery) {
        if (ApiV1Admin.Deny(context) is { } denied) return denied;
        if (await ApiV1Protection.ValidateAsync(context, antiforgery) is { } rejected) return rejected;

        AtmosphereProbe probe;
        try {
            probe = await atmosphere.ProbeAsync(id, request.TopicId, request.Persist, context.RequestAborted);
        } catch (Exception exception) when (exception is not OperationCanceledException) {
            probe = AtmosphereProbe.Blocked($"调用时抛了异常：{exception.Message}");
        }

        return Results.Json(new ApiV1Contracts.AtmosphereProbeData(probe.Ok, probe.Message, probe.Text), statusCode: StatusCodes.Status200OK);
    }

    private static ApiV1Contracts.AtmosphereMemberData Member(LlmAtmosphereMember member, IReadOnlyDictionary<string, int> counts) => new(
        member.Id,
        member.Name,
        member.AvatarUrl,
        member.BaseUrl,
        member.Model,
        !string.IsNullOrWhiteSpace(member.ApiKey),
        member.Prompt,
        member.Enabled,
        member.AllowImages,
        member.CommentChance,
        member.ReplyChance,
        member.DelayMinMinutes,
        member.DelayMaxMinutes,
        member.MaxOutputTokens,
        counts.GetValueOrDefault(member.Id, 0));

    private static Dictionary<string, string>? ValidateSettings(SettingsRequest request) {
        var errors = new Dictionary<string, string>();
        Range(errors, request.MaxCommentsPerMoment is < 1 or > 50, "maxCommentsPerMoment", "一条记录上最多留 1 到 50 条");
        Range(errors, request.QuietMinutes is < 0 or > 1440, "quietMinutes", "间隔要在 0 到 1440 分钟之间");
        Range(errors, request.RecentDays is < 1 or > 90, "recentDays", "回看天数要在 1 到 90 之间");
        Range(errors, request.SweepMinutes is < 1 or > 720, "sweepMinutes", "巡检间隔要在 1 到 720 分钟之间");
        Range(errors, request.TimeoutSeconds is < 5 or > 300, "timeoutSeconds", "超时要在 5 到 300 秒之间");
        Range(errors, request.MaxImages is < 0 or > 10, "maxImages", "一次最多发 0 到 10 张图");
        return errors.Count == 0 ? null : errors;
    }

    private static Dictionary<string, string>? ValidateMember(HttpContext context, MemberRequest request, ActiveConfiguration configuration) {
        var errors = new Dictionary<string, string>();
        if (string.IsNullOrWhiteSpace(request.Name)) {
            errors["name"] = "得给这位朋友起个名字";
        } else if (request.Name.Trim().Length > 32) {
            errors["name"] = "角色名字不能超过 32 个字符。";
        }
        if (string.IsNullOrWhiteSpace(request.BaseUrl)) {
            errors["baseUrl"] = "服务地址不能为空";
        } else if (request.BaseUrl.Trim().Length > 300) {
            errors["baseUrl"] = "服务地址不能超过 300 个字符。";
        }
        if (string.IsNullOrWhiteSpace(request.Model)) {
            errors["model"] = "模型名称不能为空";
        } else if (request.Model.Trim().Length > 120) {
            errors["model"] = "模型名称不能超过 120 个字符。";
        }
        CheckLength(errors, request.ApiKey, 300, "apiKey", "API Key");
        CheckLength(errors, request.AvatarUrl, 500, "avatarUrl", "头像地址");
        CheckLength(errors, request.Prompt, 2000, "prompt", "人设");
        Range(errors, request.CommentChance is < 0 or > 100, "commentChance", "留言概率要在 0 到 100 之间");
        Range(errors, request.ReplyChance is < 0 or > 100, "replyChance", "回复概率要在 0 到 100 之间");
        Range(errors, request.DelayMinMinutes is < 0 or > 1440, "delayMinMinutes", "最短等待要在 0 到 1440 分钟之间");
        Range(errors, request.DelayMaxMinutes is < 0 or > 1440, "delayMaxMinutes", "最长等待要在 0 到 1440 分钟之间");
        if (request.DelayMaxMinutes < request.DelayMinMinutes) {
            errors["delayMaxMinutes"] = "最长等待不能比最短等待还短。";
        }
        Range(errors, request.MaxOutputTokens is < 32 or > 4096, "maxOutputTokens", "输出上限要在 32 到 4096 之间");

        // 新角色还没有存过 Key：得先填一个才调得起来；改已有的留空就是不变
        var existing = configuration.LlmAtmosphere.Find(request.Id);
        var hasApiKey = !string.IsNullOrWhiteSpace(existing?.ApiKey);
        if (!hasApiKey && string.IsNullOrWhiteSpace(request.ApiKey)) {
            errors["apiKey"] = "得先填一个 API Key，这个角色才调得起来。";
        }

        return errors.Count == 0 ? null : errors;
    }

    private static void Range(Dictionary<string, string> errors, bool invalid, string field, string message) {
        if (invalid) errors[field] = message;
    }

    private static void CheckLength(Dictionary<string, string> errors, string? value, int max, string field, string label) {
        if (value?.Trim().Length > max) {
            errors[field] = $"{label}不能超过 {max} 个字符。";
        }
    }
}

public static partial class ApiV1Contracts {
    // ---------- 氛围组 ----------

    public sealed record AtmosphereSettingsData(
        bool Enabled,
        bool IncludeProtected,
        int MaxCommentsPerMoment,
        int QuietMinutes,
        int RecentDays,
        int SweepMinutes,
        int TimeoutSeconds,
        int MaxImages);

    /// <param name="HasApiKey">只告诉「有没有」；API Key 本身只写不读</param>
    /// <param name="CommentCount">这个角色到目前为止留了多少条言</param>
    public sealed record AtmosphereMemberData(
        string Id,
        string Name,
        string? AvatarUrl,
        string? BaseUrl,
        string? Model,
        bool HasApiKey,
        string? Prompt,
        bool Enabled,
        bool AllowImages,
        int CommentChance,
        int ReplyChance,
        int DelayMinMinutes,
        int DelayMaxMinutes,
        int MaxOutputTokens,
        int CommentCount);

    public sealed record AtmosphereTopicData(int Id, string Title);

    /// <param name="OrphanCount">已经删掉的角色留下的历史留言条数</param>
    public sealed record AtmospherePage(
        AtmosphereSettingsData Settings,
        AtmosphereMemberData[] Members,
        int OrphanCount,
        AtmosphereTopicData[] Topics) : ApiResponse;

    public sealed record AtmosphereMemberSaved(string Id) : ApiResponse;

    public sealed record AtmosphereProbeData(bool Ok, string Message, string Text);
}
