// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using OurStory.Core.Models;
using OurStory.Web.Infrastructure;
using System.Globalization;
using System.Security.Claims;

namespace OurStory.Web.Api.V1;

/// <summary>Next.js 首次渲染所需的安全引导数据，不包含任何业务私密内容。</summary>
public static class ApiV1Bootstrap {
    public static ApiV1Contracts.Bootstrap Create(
        ClaimsPrincipal? user,
        SiteSettings site,
        DateOnly today,
        string csrfToken) {
        var owner = user.IsOwner();
        var role = user.Role();

        return new ApiV1Contracts.Bootstrap(
            owner,
            owner
                ? new ApiV1Contracts.BootstrapUser(
                    user.UserId() ?? 0,
                    user?.Identity?.Name ?? string.Empty,
                    role.ToString().ToLowerInvariant(),
                    // 个人模式的站点不带走任何双人信息，称呼也就不给。
                    site.PersonalMode ? string.Empty : site.RoleName(role))
                : null,
            site.ToPublic(),
            today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            csrfToken);
    }
}
