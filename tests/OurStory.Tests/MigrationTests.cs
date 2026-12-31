// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using OurStory.Core;
using OurStory.Core.Entities;
using OurStory.Data;
using Xunit;

namespace OurStory.Tests;

/// <summary>
/// 迁移链本身的测试
/// </summary>
public class MigrationTests {
    [Fact]
    public async Task 迁移可以从空库一路跑到最新() {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        await using var db = new OurStoryDbContext(
            new DbContextOptionsBuilder<OurStoryDbContext>().UseSqlite(connection).Options);

        await db.Database.MigrateAsync();

        var applied = await db.Database.GetAppliedMigrationsAsync();
        Assert.NotEmpty(applied);
        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
    }

    [Fact]
    public async Task 迁移之后心意与心愿的表可以读写() {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        await using var db = new OurStoryDbContext(
            new DbContextOptionsBuilder<OurStoryDbContext>().UseSqlite(connection).Options);

        await db.Database.MigrateAsync();

        var boy = new User { UserName = "boy", Role = UserRole.Boy, PasswordHash = "test" };
        _ = db.Users.Add(boy);
        _ = await db.SaveChangesAsync();

        _ = db.HeartPointEntries.Add(new HeartPointEntry {
            UserId = boy.Id,
            ChangeAmount = 12,
            Reason = HeartPointReason.AnniversaryPublished,
            SourceKey = "anniversary:2026-08-15",
            Note = "记下一个纪念日"
        });

        _ = db.ShopItems.Add(new ShopItem {
            Title = "洗碗券",
            Description = "今晚的碗我来洗",
            Price = 30,
            SellerId = boy.Id,
            ListingDays = 30,
            ValidDays = 30,
            ListingExpiresAt = DateTimeOffset.UtcNow.AddDays(30)
        });

        _ = await db.SaveChangesAsync();

        Assert.Equal(12, await db.HeartPointEntries.SumAsync(entry => entry.ChangeAmount));
        Assert.Equal(1, await db.ShopItems.CountAsync());
    }

    [Fact]
    public async Task 心有灵犀下线迁移会删掉四张表和通知里的心有灵犀开关() {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();
        await using var db = new OurStoryDbContext(
            new DbContextOptionsBuilder<OurStoryDbContext>().UseSqlite(connection).Options);

        // 先停在下线之前的最后一个版本：那时四张表和通知开关都还在。
        await db.Database.MigrateAsync("20260902090000_AddCycleNotificationSetting");
        Assert.Equal(
            ["affinity_answers", "affinity_daily_questions", "affinity_question_options", "affinity_questions"],
            await AffinityTablesAsync(db));
        Assert.Contains("Affinity", await NotificationColumnsAsync(db));

        await db.Database.MigrateAsync();

        Assert.Empty(await AffinityTablesAsync(db));
        var columns = await NotificationColumnsAsync(db);
        Assert.DoesNotContain("Affinity", columns);
        Assert.Contains("Cycle", columns);
    }

    [Fact]
    public async Task 塔罗迁移只加一张表和四个索引不动别的() {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();
        await using var db = new OurStoryDbContext(
            new DbContextOptionsBuilder<OurStoryDbContext>().UseSqlite(connection).Options);

        // 先停在加塔罗之前的版本
        await db.Database.MigrateAsync("20261231184552_RemoveAffinity");
        var before = await TablesAsync(db);
        Assert.DoesNotContain("tarot_readings", before);

        await db.Database.MigrateAsync();

        var after = await TablesAsync(db);
        Assert.Equal(before.Count + 1, after.Count);
        Assert.Equal(before.Append("tarot_readings").Order(StringComparer.Ordinal).ToList(), after.Order(StringComparer.Ordinal).ToList());
        Assert.Equal(
            ["IX_tarot_readings_AiStatus", "IX_tarot_readings_Day", "IX_tarot_readings_UserId_CreatedAt", "IX_tarot_readings_UserId_Day"],
            await TarotIndexesAsync(db));
        var columns = await TarotColumnsAsync(db);
        Assert.Contains("AiStamp", columns);
        Assert.Contains("AiUpdatedAt", columns);

        // 迁移建出来的表能直接读写，删用户时记录跟着删
        var boy = new User { UserName = "boy", Role = UserRole.Boy, PasswordHash = "test" };
        _ = db.Users.Add(boy);
        _ = db.TarotReadings.Add(new TarotReading {
            User = boy,
            Role = UserRole.Boy,
            Day = "2026-01-01",
            Spread = TarotSpread.Single,
            CardsJson = "[{\"index\":0,\"reversed\":false}]"
        });
        _ = await db.SaveChangesAsync();
        Assert.Equal(1, await db.TarotReadings.CountAsync());
        _ = db.Users.Remove(boy);
        _ = await db.SaveChangesAsync();
        Assert.Equal(0, await db.TarotReadings.CountAsync());
    }

    private static async Task<List<string>> TablesAsync(OurStoryDbContext db) {
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name";
        return await ReadAsync(command);
    }

    private static async Task<List<string>> TarotIndexesAsync(OurStoryDbContext db) {
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tarot_readings' AND name LIKE 'IX_%' ORDER BY name";
        return await ReadAsync(command);
    }

    private static async Task<List<string>> TarotColumnsAsync(OurStoryDbContext db) {
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = "PRAGMA table_info(tarot_readings)";
        return await ReadAsync(command, 1);
    }

    private static async Task<List<string>> AffinityTablesAsync(OurStoryDbContext db) {
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'affinity_%' ORDER BY name";
        return await ReadAsync(command);
    }

    private static async Task<List<string>> NotificationColumnsAsync(OurStoryDbContext db) {
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = "PRAGMA table_info(notification_settings)";
        return await ReadAsync(command, 1);
    }

    private static async Task<List<string>> ReadAsync(System.Data.Common.DbCommand command, int ordinal = 0) {
        var values = new List<string>();
        await using var reader = await command.ExecuteReaderAsync();
        while (await reader.ReadAsync()) {
            values.Add(reader.GetString(ordinal));
        }

        return values;
    }

    [Fact]
    public async Task 同一来源的流水在库上就是唯一的() {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        await using var db = new OurStoryDbContext(
            new DbContextOptionsBuilder<OurStoryDbContext>().UseSqlite(connection).Options);

        await db.Database.MigrateAsync();

        var boy = new User { UserName = "boy", Role = UserRole.Boy, PasswordHash = "test" };
        _ = db.Users.Add(boy);
        _ = await db.SaveChangesAsync();

        _ = db.HeartPointEntries.Add(Entry(boy.Id));
        _ = await db.SaveChangesAsync();

        _ = db.HeartPointEntries.Add(Entry(boy.Id));
        _ = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
    }

    private static HeartPointEntry Entry(int userId) => new() {
        UserId = userId,
        ChangeAmount = 2,
        Reason = HeartPointReason.DailyHeartbeat,
        SourceKey = "heartbeat:2026-08-15",
        Note = "今天想你了"
    };
}
