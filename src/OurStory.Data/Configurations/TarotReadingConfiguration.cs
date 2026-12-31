// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using OurStory.Core.Entities;

namespace OurStory.Data.Configurations;

/// <summary>
/// 表示 TarotReadingConfiguration
/// </summary>
public class TarotReadingConfiguration : IEntityTypeConfiguration<TarotReading> {
    /// <summary>
    /// 配置塔罗占卜记录实体的数据库映射
    /// </summary>
    public void Configure(EntityTypeBuilder<TarotReading> builder) {
        _ = builder.ToTable("tarot_readings");

        _ = builder.HasKey(reading => reading.Id);

        _ = builder.Property(reading => reading.Day).HasMaxLength(10).IsRequired();
        _ = builder.Property(reading => reading.Question).HasMaxLength(200).IsRequired();
        _ = builder.Property(reading => reading.CardsJson).IsRequired();
        _ = builder.Property(reading => reading.AiText).HasMaxLength(800);
        _ = builder.Property(reading => reading.AiStamp).HasMaxLength(64);

        // 历史按人倒序翻页；后台按状态找排队中的记录；每日次数按天统计
        _ = builder.HasIndex(reading => new { reading.UserId, reading.CreatedAt });
        _ = builder.HasIndex(reading => reading.AiStatus);
        _ = builder.HasIndex(reading => new { reading.UserId, reading.Day });
        _ = builder.HasIndex(reading => reading.Day);

        _ = builder.HasOne(reading => reading.User)
            .WithMany()
            .HasForeignKey(reading => reading.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
