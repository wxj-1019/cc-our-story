// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using System.Text.Json;

namespace OurStory.Web.Infrastructure;

/// <summary>枚举交给前端时的写法：小驼峰的英文，例如 firstMeeting、lunar。</summary>
public static class EnumText {
    /// <summary>把枚举值写成前端认的键。</summary>
    public static string Key<T>(this T value) where T : struct, Enum =>
        JsonNamingPolicy.CamelCase.ConvertName(value.ToString());
}
