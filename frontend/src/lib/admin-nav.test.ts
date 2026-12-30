import { describe, expect, it } from "vitest";
import { ADMIN_SECTIONS, adminSections, isAdminActive } from "./admin-nav";

describe("后台栏目", () => {
  it("和旧后台一样是 13 项，地址各不相同", () => {
    expect(ADMIN_SECTIONS).toHaveLength(13);
    expect(new Set(ADMIN_SECTIONS.map((section) => section.href)).size).toBe(
      13,
    );
    expect(ADMIN_SECTIONS.map((section) => section.href)).toEqual([
      "/admin",
      "/admin/moments",
      "/admin/anniversaries",
      "/admin/affinity",
      "/admin/shop",
      "/admin/comments",
      "/admin/atmosphere",
      "/admin/cycles",
      "/admin/media",
      "/admin/notifications",
      "/admin/backup",
      "/admin/settings",
      "/admin/account",
    ]);
  });

  it("个人模式的站点不留情侣栏目", () => {
    const personal = adminSections(true).map((section) => section.href);

    expect(personal).not.toContain("/admin/affinity");
    expect(personal).not.toContain("/admin/cycles");
    expect(personal).not.toContain("/admin/shop");
    expect(personal).not.toContain("/admin/atmosphere");
    expect(personal).toHaveLength(9);
    expect(adminSections(false)).toHaveLength(13);
  });

  it("还没迁到新前端的栏目不标成就绪", () => {
    const ready = adminSections(false)
      .filter((section) => section.ready)
      .map((section) => section.href);

    expect(ready).toEqual([
      "/admin",
      "/admin/moments",
      "/admin/anniversaries",
      "/admin/affinity",
      "/admin/shop",
      "/admin/comments",
      "/admin/atmosphere",
      "/admin/cycles",
      "/admin/media",
      "/admin/notifications",
      "/admin/backup",
      "/admin/settings",
      "/admin/account",
    ]);
  });
});

describe("isAdminActive", () => {
  it("总览只在根路径时才算当前栏目", () => {
    expect(isAdminActive("/admin", "/admin")).toBe(true);
    expect(isAdminActive("/admin/moments", "/admin")).toBe(false);
  });

  it("其余栏目：路径在它之后继续细分才算，前缀相同的别的地址不算", () => {
    expect(isAdminActive("/admin/moments", "/admin/moments")).toBe(true);
    expect(isAdminActive("/admin/moments/edit/3", "/admin/moments")).toBe(true);
    expect(isAdminActive("/admin/moments-archive", "/admin/moments")).toBe(
      false,
    );
    expect(isAdminActive("/", "/admin/account")).toBe(false);
  });
});
