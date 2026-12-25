// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Globalization;
using OurStory.Core.Models;
using OurStory.Services.Search;
using OurStory.Services.Settings;
using OurStory.Web.Infrastructure;

namespace OurStory.Web.Api.V1;

/// <summary>搜索结果的安全响应形状。</summary>
public static class ApiV1Search {
    public static ApiV1Contracts.SearchPage Build(
        PagedList<SearchHit> items,
        string query,
        SiteSettings site,
        Func<string?, string> cover) => new(
            [.. items.Items.Select(hit => ToData(hit, site.PersonalMode ? 0 : hit.LoveDay, cover))],
            items.Page,
            items.PageSize,
            items.TotalCount,
            items.TotalPages,
            items.HasPrevious,
            items.HasNext,
            query);

    private static ApiV1Contracts.SearchHitData ToData(SearchHit hit, int loveDay, Func<string?, string> cover) => new(
        hit.Id,
        hit.Source.Key(),
        hit.SourceName,
        hit.Title,
        hit.Url,
        new ApiV1Contracts.SearchSnippetData(hit.Snippet.Before, hit.Snippet.Match, hit.Snippet.After),
        hit.Excerpt,
        hit.CoverUrl,
        cover(hit.CoverUrl),
        hit.Mood,
        hit.Location,
        hit.Kind?.Key(),
        hit.Kind is { } kind ? AnniversaryKinds.Name(kind) : null,
        hit.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        loveDay,
        hit.IsProtected,
        hit.IsLocked,
        hit.IsPrivate,
        hit.AuthorName,
        hit.ActionHint);
}
