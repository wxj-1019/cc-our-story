import { expect, test } from "./fixtures";
import {
  dismissToasts,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn,
} from "./helpers";

function requestPayload(settings: Record<string, unknown>) {
  const payload = { ...settings };
  for (const key of [
    "ok",
    "hasOssAccessKeySecret",
    "hasEmailUsername",
    "hasEmailPassword",
    "hasEmailSenderEmail",
    "canEditRewards",
  ]) {
    delete payload[key];
  }
  return payload;
}

test.describe("站点设置", () => {
  test.describe.configure({ mode: "serial" });

  test("45 项表单只写私密字段，本地校验后保存并恢复；接口不回显邮箱或密钥", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    await signIn(page, "boy");
    const before = await (
      await page.request.get("/api/v1/admin/settings")
    ).json();
    expect(before).not.toHaveProperty("ossAccessKeySecret");
    expect(before).not.toHaveProperty("emailPassword");
    expect(before).not.toHaveProperty("emailUsername");
    expect(before).not.toHaveProperty("emailSenderEmail");

    await page.goto("/admin/settings");
    await expect(page.getByRole("form", { name: "站点设置" })).toBeVisible();
    await expect(
      page.getByLabel("OSS AccessKey Secret", { exact: true }),
    ).toHaveValue("");
    await expect(page.getByLabel("SMTP 用户名", { exact: true })).toHaveValue(
      "",
    );
    await expect(
      page.getByLabel("SMTP 密码 / 邮箱授权码", { exact: true }),
    ).toHaveValue("");
    await expect(
      page.getByLabel("通知发送邮箱（From）", { exact: true }),
    ).toHaveValue("");

    let writes = 0;
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/v1/admin/settings"
      )
        writes++;
    });
    const reward = page.getByLabel("每日来访", { exact: true });
    await reward.fill("21");
    await page.getByRole("button", { name: "保存设置" }).click();
    await expect(page.getByText("请在 0 到 20 之间填写整数")).toBeVisible();
    expect(writes).toBe(0);
    await reward.fill(String(before.rewardVisit));

    const description = `端到端设置 ${Date.now().toString(36)}`;
    try {
      await page.getByLabel("站点描述", { exact: true }).fill(description);
      await page.getByRole("button", { name: "保存设置" }).click();
      await expect(page.getByText("设置已经保存。")).toBeVisible();
      expect(writes).toBe(1);

      const saved = await (
        await page.request.get("/api/v1/admin/settings")
      ).json();
      expect(saved.siteDescription).toBe(description);
      expect(saved.timeZone).toBe(before.timeZone);
      expect(saved.rewardVisit).toBe(before.rewardVisit);
      expect(saved.hasOssAccessKeySecret).toBe(before.hasOssAccessKeySecret);
      expect(saved.hasEmailPassword).toBe(before.hasEmailPassword);
      expect(saved.hasEmailUsername).toBe(before.hasEmailUsername);
      expect(saved.hasEmailSenderEmail).toBe(before.hasEmailSenderEmail);
      await expect(
        page.getByLabel("OSS AccessKey Secret", { exact: true }),
      ).toHaveValue("");
      await expect(page.getByLabel("SMTP 用户名", { exact: true })).toHaveValue(
        "",
      );

      await expectNoHorizontalOverflow(page, "站点设置");
      await dismissToasts(page);
      await expectNoAxeViolations(page);
    } finally {
      const me = await (await page.request.get("/api/v1/me")).json();
      const restored = await page.request.post("/api/v1/admin/settings", {
        headers: { "x-csrf-token": me.csrfToken },
        data: requestPayload(before),
      });
      expect(restored.status(), "恢复设置应当成功").toBe(200);
    }
  });

  test("Girl 看不到心意规则，直接 API 提交也不能修改", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    await signIn(page, "girl");
    const before = await (
      await page.request.get("/api/v1/admin/settings")
    ).json();
    expect(before.canEditRewards).toBe(false);
    await page.goto("/admin/settings");
    await expect(
      page.getByRole("heading", { name: "心意与商城规则" }),
    ).toHaveCount(0);

    const me = await (await page.request.get("/api/v1/me")).json();
    const payload = {
      ...requestPayload(before),
      rewardVisit: before.rewardVisit === 20 ? 19 : 20,
      rewardHeartbeat: 20,
      rewardMoment: 20,
      rewardAnniversary: 20,
      rewardAffinity: 20,
      shopPriceMin: 1,
      shopPriceMax: 1,
      shopListingDays: 1,
      shopValidDays: 1,
    };
    const response = await page.request.post("/api/v1/admin/settings", {
      headers: { "x-csrf-token": me.csrfToken },
      data: payload,
    });
    expect(response.status()).toBe(200);

    const after = await (
      await page.request.get("/api/v1/admin/settings")
    ).json();
    for (const field of [
      "rewardVisit",
      "rewardHeartbeat",
      "rewardMoment",
      "rewardAnniversary",
      "rewardAffinity",
      "shopPriceMin",
      "shopPriceMax",
      "shopListingDays",
      "shopValidDays",
    ]) {
      expect(after[field], field).toBe(before[field]);
    }
  });
});
