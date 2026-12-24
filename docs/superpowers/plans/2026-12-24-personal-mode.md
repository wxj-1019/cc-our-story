# 个人记录模式 实施计划（已实施并验证）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户暂时不是情侣时，可以在后台开启「个人记录模式」，隐藏情侣互动内容；不删除任何数据，关闭开关即可恢复。

**Architecture:** `SiteSettings.PersonalMode` 默认 false，通过 `SettingsService` 持久化。`SitePrivacy` 中间件在读取设置后，统一隐藏情侣专属前台、后台和 API 路径。首页按设置选择双人或个人布局，年度回顾过滤「心动」「在一起」卡片，前后台导航按设置过滤入口。

**Tech Stack:** ASP.NET Core Razor Pages、现有 `ISettingsService`、现有 `SitePrivacy` 中间件、xUnit。

---

## 隐藏范围

| 类别 | 隐藏内容 | 保留内容 |
|---|---|---|
| 首页 | 双人头像、相恋天数、心动统计、情侣互动卡片 | 个人标题、记录数、点点滴滴、纪念日、那年今日 |
| 前台导航 | 心有灵犀、花信如期、心意商城 | 点点滴滴、纪念日、年度回顾、搜索 |
| 后台导航 | 心有灵犀、花信如期、心意商城、氛围组 | 记录、纪念日、留言、图片、通知、导出备份、设置、账号 |
| 直接 URL | `/affinity`、`/cycles`、`/shop`、`/admin/affinity`、`/admin/cycles`、`/admin/shop`、`/admin/atmosphere` | 其它现有页面 |
| API | `/api/heartbeat`、`/api/atmosphere`、`/api/cycle-insight` | 其它接口 |
| 年度回顾 | 「心动」「在一起」两张指标卡 | 记录、照片、字数、留言、月份、心情、最常被翻开 |

不删除数据库记录、设置或历史内容。隐藏只影响展示和访问。

## 文件改动

- `src/OurStory.Core/Models/SiteSettings.cs`：新增 `PersonalMode` 和 `SettingKeys.PersonalMode`。
- `src/OurStory.Services/Settings/Services/SettingsService.cs`：保存与读取该键。
- `src/OurStory.Web/Infrastructure/SitePrivacy.cs`：新增 `PersonalHiddenPaths` 与 `IsPersonalHidden`。
- `src/OurStory.Web/Pages/Index.cshtml(.cs)`：个人首页、功能卡片过滤，个人模式不查询情侣服务。
- `src/OurStory.Web/Pages/Shared/_Layout.cshtml`：前台导航过滤。
- `src/OurStory.Web/Areas/Admin/Pages/Shared/_AdminLayout.cshtml`：后台菜单过滤。
- `src/OurStory.Web/Areas/Admin/Pages/Settings.cshtml(.cs)`：新增开关及保存逻辑。
- `src/OurStory.Web/Pages/Review/Index.cshtml(.cs)`：注入 `ISettingsService`，新增 `PersonalMode` 属性并过滤卡片。
- `src/OurStory.Web/wwwroot/assets/home.css`：个人首页摘要样式。
- `tests/OurStory.Tests/PersonalModeTests.cs`：路由隐藏与保留测试。
- `tests/OurStory.Tests/SitePrivacySettingsTests.cs`：默认关闭、立即生效、后台保存测试。
- `tests/OurStory.Tests/AnnualReviewPageTests.cs`：个人模式传递测试。

## 实际实现

中间件在读取设置后、成员可见性判断前执行：

```csharp
if (site.PersonalMode && IsPersonalHidden(context.Request.Path)) {
    context.Response.Redirect("/");
    return false;
}
```

隐藏路径同时覆盖直接访问和登录访问，避免只藏导航但旧链接仍可使用。个人首页只显示站点标题、记录文案、瞬间数与重要日子数。个人模式下不查询心愿、心动、心有灵犀和花信服务。

年度页注入 `ISettingsService`，将 `PersonalMode` 暴露给视图，并过滤 `heart` 和 `clock` 两张卡片。

后台开关与「整站仅情侣可见」一样，在全部校验完成后再赋值，避免其他字段校验失败时提前生效。

## 测试与验收

- 新增 21 个相关测试通过：10 个情侣页面/API 隐藏用例、7 个记录功能保留用例、设置与页面用例。
- 全量测试为 **609 个，失败 0 个**。
- 真实开启后，首页 `class="couple"`、`class="together"`、`class="heart-board"` 均为 0，个人摘要正常显示。
- `/affinity`、`/cycles`、`/shop`、`/admin/affinity`、`/api/heartbeat`、`/api/cycle-insight/test` 均返回 302 到 `/`。
- `/moments`、`/anniversaries`、`/search`、`/review` 继续正常；后台页面仍要求登录。
- 年度页不再出现心动和在一起卡片。
- 关闭开关后，双人首页、相关路由和年度页指标恢复；随后按用户当前需求重新开启。

## 使用方式

到「后台 → 站点设置 → 个人记录模式」打开「隐藏情侣互动内容」。该设置默认关闭，不改变原项目的双人空间默认行为。需要恢复时关闭同一开关即可。
