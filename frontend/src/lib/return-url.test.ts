import { describe, expect, it } from "vitest";
import { albumReturnUrl, safeReturnUrl } from "./return-url";

describe("safeReturnUrl", () => {
  it("站内地址原样放行", () => {
    expect(safeReturnUrl("/moments/sea?page=2")).toBe("/moments/sea?page=2");
    expect(safeReturnUrl("/admin")).toBe("/admin");
    expect(safeReturnUrl(["/moments", "/admin"])).toBe("/moments");
  });

  it.each([
    ["空值", undefined],
    ["空串", ""],
    ["空白", "   "],
    ["外站地址", "https://evil.example/"],
    ["协议相对地址", "//evil.example/"],
    ["反斜杠变体", "/\\evil.example/"],
    ["中间带反斜杠", "/admin\\evil"],
    ["没有前导斜杠", "admin"],
    ["带控制字符", "/admin\n"],
    ["数组里是空的", []],
  ])("%s 一律退回默认地址", (_name, value) => {
    expect(safeReturnUrl(value as string | string[] | undefined)).toBe(
      "/admin",
    );
  });

  it("可以指定别的默认地址", () => {
    expect(safeReturnUrl("https://evil.example/", "/")).toBe("/");
  });
});

describe("albumReturnUrl", () => {
  it("只接受照片墙本身、查询参数和照片定位点", () => {
    expect(albumReturnUrl("/album")).toBe("/album");
    expect(albumReturnUrl("/album?year=2026&page=2")).toBe(
      "/album?year=2026&page=2",
    );
    expect(albumReturnUrl("/album#album-photo-moment-1-0")).toBe(
      "/album#album-photo-moment-1-0",
    );
  });

  it.each([
    undefined,
    "https://evil.example/album",
    "//evil.example/album",
    "/moments",
    "/album-evil",
    "/albuminate",
    "/album\\evil",
  ])("不接受伪造或其他来源：%s", (value) => {
    expect(albumReturnUrl(value)).toBeUndefined();
  });
});
