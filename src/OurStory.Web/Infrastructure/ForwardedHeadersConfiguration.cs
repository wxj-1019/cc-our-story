// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Builder;
using System.Net;

namespace OurStory.Web.Infrastructure;

/// <summary>只让明确的代理网段改写访客地址；不可信直连不能伪造限流分区。</summary>
public static class ForwardedHeadersConfiguration {
    public static void Configure(ForwardedHeadersOptions options, IEnumerable<string>? configuredNetworks) {
        options.KnownProxies.Clear();
        options.KnownIPNetworks.Clear();
        foreach (var configured in configuredNetworks ?? []) {
            var parts = configured.Split('/', StringSplitOptions.TrimEntries);
            if (parts.Length != 2
                || !IPAddress.TryParse(parts[0], out var address)
                || !int.TryParse(parts[1], out var prefix)
                || prefix < 0
                || prefix > (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork ? 32 : 128)) {
                continue;
            }

            options.KnownIPNetworks.Add(new System.Net.IPNetwork(address, prefix));
        }
    }
}
