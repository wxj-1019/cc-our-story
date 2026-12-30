// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.DependencyInjection;
using OurStory.Core.Configuration;
using OurStory.Services;
using OurStory.Services.Weather;
using Xunit;

namespace OurStory.Tests;

/// <summary>天气服务必须进入真实 DI 组合根，而不只是存在于单元测试里。</summary>
public sealed class WeatherRegistrationTests : IDisposable {
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ourstory-weather-di-" + Guid.NewGuid().ToString("n"));

    [Fact]
    public void 天气提供方和服务注册为进程内单例() {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddOurStory(new ConfigurationStore(_root), new OurStoryConfiguration(), _root);
        using var provider = services.BuildServiceProvider();

        Assert.NotNull(provider.GetService<IWeatherProvider>());
        var first = provider.GetService<IWeatherService>();
        Assert.NotNull(first);
        Assert.Same(first, provider.GetService<IWeatherService>());
    }

    public void Dispose() {
        GC.SuppressFinalize(this);
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
