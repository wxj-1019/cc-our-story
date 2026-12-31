// Copyright (c) 2026 Keeleycenc.
// Licensed under the MIT License.
// See LICENSE file in the project root for full license information.

using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OurStory.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddTarot : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "tarot_readings",
                columns: table => new
                {
                    Id = table.Column<long>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    UserId = table.Column<int>(type: "INTEGER", nullable: false),
                    Role = table.Column<int>(type: "INTEGER", nullable: false),
                    Day = table.Column<string>(type: "TEXT", maxLength: 10, nullable: false),
                    Spread = table.Column<int>(type: "INTEGER", nullable: false),
                    Question = table.Column<string>(type: "TEXT", maxLength: 200, nullable: false),
                    CardsJson = table.Column<string>(type: "TEXT", nullable: false),
                    AiStatus = table.Column<int>(type: "INTEGER", nullable: false),
                    AiText = table.Column<string>(type: "TEXT", maxLength: 800, nullable: true),
                    AiStamp = table.Column<string>(type: "TEXT", maxLength: 64, nullable: true),
                    AiUpdatedAt = table.Column<long>(type: "INTEGER", nullable: true),
                    CreatedAt = table.Column<long>(type: "INTEGER", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_tarot_readings", x => x.Id);
                    table.ForeignKey(
                        name: "FK_tarot_readings_users_UserId",
                        column: x => x.UserId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_tarot_readings_AiStatus",
                table: "tarot_readings",
                column: "AiStatus");

            migrationBuilder.CreateIndex(
                name: "IX_tarot_readings_Day",
                table: "tarot_readings",
                column: "Day");

            migrationBuilder.CreateIndex(
                name: "IX_tarot_readings_UserId_CreatedAt",
                table: "tarot_readings",
                columns: new[] { "UserId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_tarot_readings_UserId_Day",
                table: "tarot_readings",
                columns: new[] { "UserId", "Day" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "tarot_readings");
        }
    }
}
