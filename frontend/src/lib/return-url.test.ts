import { describe, expect, it } from "vitest";
import { safeReturnUrl } from "./return-url";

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
