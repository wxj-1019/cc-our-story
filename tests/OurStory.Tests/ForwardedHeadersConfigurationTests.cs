// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using OurStory.Core.Options;
using OurStory.Web.Infrastructure;
using System.Net;
using Xunit;

namespace OurStory.Tests;

/// <summary>只有明确的代理网段能改写访客地址，不能让直连客户端伪造限流分区。</summary>
public sealed class ForwardedHeadersConfigurationTests {
    [Fact]
    public void 默认信任回环和常见内网但不信任任意公网来源() {
        var options = new ForwardedHeadersOptions();

        ForwardedHeadersConfiguration.Configure(options, new SiteOptions().TrustedProxyNetworks);

        Assert.Contains(options.KnownIPNetworks, network => network.Contains(IPAddress.Parse("127.0.0.1")));
        Assert.Contains(options.KnownIPNetworks, network => network.Contains(IPAddress.Parse("172.20.0.8")));
        Assert.Contains(options.KnownIPNetworks, network => network.Contains(IPAddress.Parse("192.168.100.10")));
        Assert.DoesNotContain(options.KnownIPNetworks, network => network.Contains(IPAddress.Parse("203.0.113.10")));
    }

    [Theory]
    [InlineData("203.0.113.9", "198.51.100.8", "203.0.113.9")]
    [InlineData("127.0.0.1", "198.51.100.8", "198.51.100.8")]
    public async Task 中间件只接受受信代理改写的地址(string peer, string forwarded, string expected) {
        var options = new ForwardedHeadersOptions {
            ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,
            ForwardLimit = 2
        };
        ForwardedHeadersConfiguration.Configure(options, new SiteOptions().TrustedProxyNetworks);
        var middleware = new ForwardedHeadersMiddleware(
            _ => Task.CompletedTask,
            NullLoggerFactory.Instance,
            Options.Create(options));
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse(peer);
        context.Request.Headers["X-Forwarded-For"] = forwarded;

        await middleware.Invoke(context);

        Assert.Equal(IPAddress.Parse(expected), context.Connection.RemoteIpAddress);
    }

    [Fact]
    public void 公网代理必须显式配置且非法网段安全忽略() {
        var options = new ForwardedHeadersOptions();

        ForwardedHeadersConfiguration.Configure(options, ["203.0.113.7/32", "not-a-network"]);

        Assert.Single(options.KnownIPNetworks);
        Assert.Contains(options.KnownIPNetworks, network => network.Contains(IPAddress.Parse("203.0.113.7")));
        Assert.DoesNotContain(options.KnownIPNetworks, network => network.Contains(IPAddress.Parse("127.0.0.1")));
    }
}
