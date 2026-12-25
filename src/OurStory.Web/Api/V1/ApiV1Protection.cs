// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Antiforgery;

namespace OurStory.Web.Api.V1;

/// <summary>v1 写接口共用的防伪校验。</summary>
internal static class ApiV1Protection {
    public static async Task<IResult?> ValidateAsync(HttpContext context, IAntiforgery antiforgery) {
        if (await antiforgery.IsRequestValidAsync(context)) return null;

        return ApiV1Contracts.Fail("页面已过期，请刷新后重试。", StatusCodes.Status400BadRequest);
    }
}
