// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;
using SkiaSharp;

namespace OurStory.Services.Storage;

// 派生图只对本地目录有意义：OSS 那边交给它自己的图片处理参数
internal sealed class ThumbnailService(
    StoragePaths paths,
    IMemoryCache cache,
    ILogger<ThumbnailService> logger) : IThumbnailService {
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static readonly SKSamplingOptions Sampling = new(SKFilterMode.Linear, SKMipmapMode.Linear);

    public async Task<string?> EnsureAsync(string objectKey, ImageVariant? variant = null, CancellationToken cancellationToken = default) {
        var wanted = variant ?? ImageVariant.Cover;
        var source = SourcePath(objectKey);
        if (source is null) {
            return null;
        }

        // 规格各占一个目录，连着原来的扩展名再加一层 .webp：
        // 不同格式的同名文件不会撞在一起
        var cached = Path.Combine(paths.ThumbnailsRoot, wanted.Name, Relative(objectKey) + ".webp");
        if (IsFresh(cached, source)) {
            return cached;
        }

        await Gate.WaitAsync(cancellationToken);

        // 先写到旁边的临时文件，写完再换到正式位置，所以正式位置上的文件要么还没有、要么是完整的。
        // 直接往正式位置写的话，写到一半它就已经「存在且比原图新」，这期间到达的请求不走上面那把锁，
        // 会把它当成现成的派生图发出去：Windows 上文件还被占着，直接 500；
        // 别的系统上发出去的可能是半个文件，还会被浏览器按不可变缓存记住。
        var temporary = $"{cached}.{Guid.NewGuid():N}.tmp";

        try {
            if (IsFresh(cached, source)) {
                return cached;
            }

            _ = Directory.CreateDirectory(Path.GetDirectoryName(cached)!);

            using var decoded = LoadOriented(source);
            using var resized = Resize(decoded, wanted);
            using var image = SKImage.FromBitmap(resized);
            using var data = image.Encode(SKEncodedImageFormat.Webp, 80);
            await using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                data.SaveTo(output);
                await output.FlushAsync(cancellationToken);
            }

            File.Move(temporary, cached, overwrite: true);
            return cached;
        } catch (Exception exception) when (
            exception is InvalidDataException
                or NotSupportedException
                or ArgumentException
                or IOException
                or UnauthorizedAccessException) {
            logger.LogWarning(exception, "生成派生图失败：{ObjectKey}", objectKey);
            return null;
        } finally {
            // 没能换到正式位置的临时文件（生成失败，或者请求中途被取消）不留着占地方。
            TryDelete(temporary);
            _ = Gate.Release();
        }
    }

    public async Task<ImageSize?> MeasureAsync(string objectKey, CancellationToken cancellationToken = default) {
        var source = SourcePath(objectKey);
        if (source is null) {
            return null;
        }

        var key = SizeCacheKey(objectKey);
        var stamp = File.GetLastWriteTimeUtc(source).Ticks;
        if (cache.TryGetValue<CachedImageSize>(key, out var hit) && hit is not null && hit.Stamp == stamp) {
            return hit.Size;
        }

        ImageSize? size = null;

        try {
            using var codec = SKCodec.Create(source);
            if (codec is null) {
                throw new InvalidDataException("无法识别图片格式。");
            }

            var info = codec.Info;
            size = Swapped(codec.EncodedOrigin)
                ? new ImageSize(info.Height, info.Width)
                : new ImageSize(info.Width, info.Height);
        } catch (Exception exception) when (
            exception is InvalidDataException
                or NotSupportedException
                or ArgumentException
                or IOException
                or UnauthorizedAccessException) {
            logger.LogWarning(exception, "读取图片尺寸失败：{ObjectKey}", objectKey);
        }

        _ = cache.Set(key, new CachedImageSize(stamp, size), TimeSpan.FromHours(12));
        await Task.CompletedTask;
        return size;
    }

    public async Task ClearAsync(string objectKey, CancellationToken cancellationToken = default) {
        if (!ObjectKeyFactory.IsSafe(objectKey)) {
            return;
        }

        cache.Remove(SizeCacheKey(objectKey));
        await Gate.WaitAsync(cancellationToken);

        try {
            if (!Directory.Exists(paths.ThumbnailsRoot)) {
                return;
            }

            var relative = Relative(objectKey) + ".webp";
            foreach (var variant in Directory.EnumerateDirectories(paths.ThumbnailsRoot)) {
                var cached = Path.Combine(variant, relative);
                if (File.Exists(cached)) {
                    File.Delete(cached);
                }
            }
        } catch (Exception exception) when (exception is IOException or UnauthorizedAccessException) {
            logger.LogWarning(exception, "清理图片派生缓存失败：{ObjectKey}", objectKey);
        } finally {
            _ = Gate.Release();
        }
    }

    private static SKBitmap LoadOriented(string source) {
        using var codec = SKCodec.Create(source);
        if (codec is null) {
            throw new InvalidDataException("无法识别图片格式。");
        }

        var bitmap = SKBitmap.Decode(codec);
        return bitmap is null
            ? throw new InvalidDataException("无法解码图片。")
            : AutoOrient(bitmap, codec.EncodedOrigin);
    }

    private static SKBitmap AutoOrient(SKBitmap bitmap, SKEncodedOrigin origin) {
        if (origin == SKEncodedOrigin.TopLeft) {
            return bitmap;
        }

        var swapped = Swapped(origin);
        var result = new SKBitmap(
            swapped ? bitmap.Height : bitmap.Width,
            swapped ? bitmap.Width : bitmap.Height,
            bitmap.Info.ColorType,
            bitmap.Info.AlphaType);

        using (var canvas = new SKCanvas(result)) {
            canvas.Clear();
            switch (origin) {
                case SKEncodedOrigin.TopRight:
                    canvas.Translate(result.Width, 0);
                    canvas.Scale(-1, 1);
                    break;
                case SKEncodedOrigin.BottomRight:
                    canvas.Translate(result.Width, result.Height);
                    canvas.RotateDegrees(180);
                    break;
                case SKEncodedOrigin.BottomLeft:
                    canvas.Translate(0, result.Height);
                    canvas.Scale(1, -1);
                    break;
                case SKEncodedOrigin.RightTop:
                    canvas.Concat(new SKMatrix {
                        ScaleX = 0,
                        SkewX = -1,
                        TransX = bitmap.Height,
                        SkewY = 1,
                        ScaleY = 0,
                        TransY = 0,
                        Persp0 = 0,
                        Persp1 = 0,
                        Persp2 = 1
                    });
                    break;
                case SKEncodedOrigin.LeftBottom:
                    canvas.Concat(new SKMatrix {
                        ScaleX = 0,
                        SkewX = 1,
                        TransX = 0,
                        SkewY = -1,
                        ScaleY = 0,
                        TransY = bitmap.Width,
                        Persp0 = 0,
                        Persp1 = 0,
                        Persp2 = 1
                    });
                    break;
                case SKEncodedOrigin.LeftTop:
                    canvas.Concat(new SKMatrix {
                        ScaleX = 0,
                        SkewX = 1,
                        TransX = 0,
                        SkewY = 1,
                        ScaleY = 0,
                        TransY = 0,
                        Persp0 = 0,
                        Persp1 = 0,
                        Persp2 = 1
                    });
                    break;
                case SKEncodedOrigin.RightBottom:
                    canvas.Concat(new SKMatrix {
                        ScaleX = 0,
                        SkewX = -1,
                        TransX = bitmap.Height,
                        SkewY = -1,
                        ScaleY = 0,
                        TransY = bitmap.Width,
                        Persp0 = 0,
                        Persp1 = 0,
                        Persp2 = 1
                    });
                    break;
                default:
                    bitmap.Dispose();
                    return result;
            }

            canvas.DrawBitmap(bitmap, 0, 0);
        }

        bitmap.Dispose();
        return result;
    }

    private static SKBitmap Resize(SKBitmap source, ImageVariant wanted) {
        if (wanted.Crop) {
            var scale = Math.Max(wanted.Width / (float)source.Width, wanted.Height / (float)source.Height);
            var cropWidth = wanted.Width / scale;
            var cropHeight = wanted.Height / scale;
            var left = (source.Width - cropWidth) / 2;
            var top = (source.Height - cropHeight) / 2;
            return DrawScaled(
                source,
                new SKRect(left, top, left + cropWidth, top + cropHeight),
                wanted.Width,
                wanted.Height);
        }

        // 只压过宽的那些，本来就窄的原样留着，别放大糊了
        var width = Math.Min(source.Width, wanted.Width);
        var height = Math.Max(1, (int)Math.Round(source.Height * width / (float)source.Width));
        return DrawScaled(source, new SKRect(0, 0, source.Width, source.Height), width, height);
    }

    private static SKBitmap DrawScaled(SKBitmap source, SKRect crop, int width, int height) {
        var result = new SKBitmap(width, height, source.Info.ColorType, source.Info.AlphaType);
        using var canvas = new SKCanvas(result);
        using var image = SKImage.FromBitmap(source);
        canvas.Clear();
        canvas.DrawImage(image, crop, new SKRect(0, 0, width, height), Sampling);
        return result;
    }

    private static bool Swapped(SKEncodedOrigin origin) =>
        origin is SKEncodedOrigin.LeftTop
            or SKEncodedOrigin.RightTop
            or SKEncodedOrigin.RightBottom
            or SKEncodedOrigin.LeftBottom;

    private string? SourcePath(string objectKey) {
        if (!ObjectKeyFactory.IsSafe(objectKey)) {
            return null;
        }

        var source = Path.Combine(paths.UploadsRoot, Relative(objectKey));
        return File.Exists(source) ? source : null;
    }

    private static string Relative(string objectKey) =>
        objectKey.Replace('\\', '/').Trim('/').Replace('/', Path.DirectorySeparatorChar);

    private static bool IsFresh(string cached, string source) =>
        File.Exists(cached) && File.GetLastWriteTimeUtc(cached) >= File.GetLastWriteTimeUtc(source);

    private static void TryDelete(string path) {
        try {
            if (File.Exists(path)) {
                File.Delete(path);
            }
        } catch (Exception exception) when (exception is IOException or UnauthorizedAccessException) {
            // 删不掉就留着，不值得让这次请求跟着失败
        }
    }

    private static string SizeCacheKey(string objectKey) => $"image-size:{objectKey.Replace('\\', '/').Trim('/')}";

    private sealed record CachedImageSize(long Stamp, ImageSize? Size);
}
