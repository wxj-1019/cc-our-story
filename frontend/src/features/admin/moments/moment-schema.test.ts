import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api-error";
import {
  dateInputValue,
  describeSaveFailure,
  isMomentField,
  momentSchema,
  momentValues,
  newMomentValues,
  savedMessage,
  toSaveRequest,
} from "./moment-schema";

const valid = {
  ...newMomentValues(),
  title: "海边的下午",
  content: "风很大。",
};

const check = (patch: Partial<typeof valid>) => {
  const result = momentSchema.safeParse({ ...valid, ...patch });
  return result.success ? null : (result.error.issues[0]?.message ?? null);
};

describe("momentSchema", () => {
  it("合格的值能过，前后空白顺手去掉", () => {
    const result = momentSchema.parse({
      ...valid,
      title: "  海边的下午  ",
      momentDate: "2026-12-22T15:40",
    });
    expect(result.title).toBe("海边的下午");
  });

  it("标题必填、最多 180 个字符", () => {
    expect(check({ title: "" })).toBe("标题不能为空。");
    expect(check({ title: "   " })).toBe("标题不能为空。");
    expect(check({ title: "标".repeat(181) })).toBe(
      "标题不能超过 180 个字符。",
    );
    expect(check({ title: "标".repeat(180) })).toBeNull();
  });

  it("各栏的长度上限和后端一致", () => {
    expect(check({ slug: "s".repeat(81) })).toBe(
      "地址短名不能超过 80 个字符。",
    );
    expect(check({ summary: "s".repeat(401) })).toBe(
      "摘要不能超过 400 个字符。",
    );
    expect(check({ mood: "m".repeat(33) })).toBe("心情不能超过 32 个字符。");
    expect(check({ location: "l".repeat(121) })).toBe(
      "地点不能超过 120 个字符。",
    );
    expect(check({ password: "p".repeat(129) })).toBe(
      "访问密码不能超过 128 个字符。",
    );
    expect(check({ coverUrl: "https://example.com/" + "a".repeat(482) })).toBe(
      "封面图地址不能超过 500 个字符。",
    );
  });

  it("正文可以空着：先存草稿再慢慢写是常事", () => {
    expect(check({ content: "" })).toBeNull();
  });

  it("发生日期可以留空：新建时按现在算，编辑时保持原样", () => {
    expect(check({ momentDate: "" })).toBeNull();
  });

  it("状态只有发布和草稿两种", () => {
    expect(check({ status: "archived" as never })).not.toBeNull();
  });
});

describe("封面图地址", () => {
  it("站内地址和完整的 http(s) 地址可以", () => {
    expect(check({ coverUrl: "/uploads/sea.jpg" })).toBeNull();
    expect(check({ coverUrl: "https://example.com/sea.jpg" })).toBeNull();
    expect(check({ coverUrl: "http://example.com/sea.jpg" })).toBeNull();
    expect(check({ coverUrl: "" })).toBeNull();
  });

  it("协议相对地址、javascript:、别的协议和没有协议的都不行", () => {
    const message = "封面图地址要以 / 开头，或者是完整的 http(s) 地址。";
    expect(check({ coverUrl: "//evil.example/sea.jpg" })).toBe(message);
    expect(check({ coverUrl: "javascript:alert(1)" })).toBe(message);
    expect(check({ coverUrl: "data:image/svg+xml,x" })).toBe(message);
    expect(check({ coverUrl: "ftp://example.com/sea.jpg" })).toBe(message);
    expect(check({ coverUrl: "example.com/sea.jpg" })).toBe(message);
  });
});

describe("newMomentValues / momentValues", () => {
  it("新建时全是空的，默认发布、允许留言、没有密码动作", () => {
    expect(newMomentValues()).toEqual({
      title: "",
      slug: "",
      content: "",
      summary: "",
      coverUrl: "",
      mood: "",
      location: "",
      momentDate: "",
      status: "published",
      allowComment: true,
      password: "",
      clearPassword: false,
    });
  });

  it("编辑时照着接口给的填，日期截到分钟，接口里的空值变成空串", () => {
    expect(
      momentValues({
        id: 3,
        title: "海边的下午",
        slug: "seaside",
        content: "风很大。",
        summary: null,
        coverUrl: null,
        mood: null,
        location: "青岛",
        momentDate: "2026-12-22T15:40:00",
        hasPassword: true,
        status: "Draft",
        allowComment: false,
        url: "/moments/seaside",
      }),
    ).toMatchObject({
      summary: "",
      coverUrl: "",
      mood: "",
      location: "青岛",
      momentDate: "2026-12-22T15:40",
      status: "draft",
      allowComment: false,
      // 接口从来没给过密码，这里当然也没有。
      password: "",
      clearPassword: false,
    });
  });

  it("接口里的状态大小写不固定，只有明确是草稿才算草稿", () => {
    const base = {
      id: 3,
      title: "t",
      slug: "s",
      content: "c",
      summary: null,
      coverUrl: null,
      mood: null,
      location: null,
      momentDate: "2026-12-22T15:40:00",
      hasPassword: false,
      allowComment: true,
      url: "/moments/s",
    };
    expect(momentValues({ ...base, status: "draft" }).status).toBe("draft");
    expect(momentValues({ ...base, status: "published" }).status).toBe(
      "published",
    );
    expect(momentValues({ ...base, status: "" }).status).toBe("published");
  });
});

describe("dateInputValue", () => {
  it("去掉秒和后面的部分", () => {
    expect(dateInputValue("2026-05-20T14:30:00")).toBe("2026-05-20T14:30");
    expect(dateInputValue("2026-05-20T14:30:00.315")).toBe("2026-05-20T14:30");
  });

  it("别的形状原样交回", () => {
    expect(dateInputValue("2026-05-20")).toBe("2026-05-20");
    expect(dateInputValue("")).toBe("");
  });
});

describe("toSaveRequest", () => {
  it("空串换成 null：表示「不改」或者「按默认」", () => {
    expect(
      toSaveRequest({
        ...valid,
        slug: "",
        summary: "",
        coverUrl: "",
        mood: "",
        location: "",
        momentDate: "",
        password: "",
      }),
    ).toEqual({
      title: "海边的下午",
      slug: null,
      content: "风很大。",
      summary: null,
      coverUrl: null,
      mood: null,
      location: null,
      momentDate: null,
      password: null,
      clearPassword: false,
      status: "published",
      allowComment: true,
    });
  });

  it("填了密码就带上", () => {
    expect(toSaveRequest({ ...valid, password: "我们的暗号" }).password).toBe(
      "我们的暗号",
    );
  });

  it("选了「去掉密码」：密码那一栏送 null，并明说要清掉", () => {
    // 就算密码框里还留着字，也是去掉。
    const body = toSaveRequest({
      ...valid,
      password: "残留的字",
      clearPassword: true,
    });
    expect(body.password).toBeNull();
    expect(body.clearPassword).toBe(true);
  });

  it("改了密码框以后又决定不填：密码留空，不勾清除，后端就保留原来的", () => {
    const body = toSaveRequest({
      ...valid,
      password: "",
      clearPassword: false,
    });
    expect(body.password).toBeNull();
    expect(body.clearPassword).toBe(false);
  });
});

describe("describeSaveFailure", () => {
  it("认得的栏目各自归类，总提示不重复念一遍", () => {
    const outcome = describeSaveFailure(
      new ApiError(422, "还有几项没填好。", {
        title: "这个标题已经用过了。",
        slug: "这个地址已经被占用了。",
      }),
    );

    expect(outcome).toEqual({
      message: null,
      fields: { title: "这个标题已经用过了。", slug: "这个地址已经被占用了。" },
      firstField: "title",
    });
  });

  it("后端给了表单里没有的栏目：并到一句话里，不吞掉", () => {
    const outcome = describeSaveFailure(
      new ApiError(422, "还有几项没填好。", {
        title: "这个标题已经用过了。",
        content: "正文里有不该有的东西。",
      }),
    );

    expect(outcome.fields).toEqual({ title: "这个标题已经用过了。" });
    expect(outcome.message).toBe("还有几项没填好。 正文里有不该有的东西。");
    expect(outcome.firstField).toBe("title");
  });

  it("记录已经不存在了：原话说出来", () => {
    const outcome = describeSaveFailure(new ApiError(404, "这条记录不存在。"));

    expect(outcome.message).toBe("这条记录不存在。");
    expect(outcome.firstField).toBeNull();
  });

  it("登录过期：提示原样给，等外面配上重新登录的入口", () => {
    const outcome = describeSaveFailure(new ApiError(401, "请先登录后台。"));

    expect(outcome.message).toBe("请先登录后台。");
  });

  it("断网或者后端挂了：给一句通用的话", () => {
    expect(describeSaveFailure(new TypeError("Failed to fetch")).message).toBe(
      "服务暂时没有响应，请稍后重试。",
    );
    expect(describeSaveFailure(new ApiError(500, "")).message).toBe(
      "服务暂时没有响应，请稍后重试。",
    );
  });

  it("不是 422 但带了栏目错误：栏目归栏目，原话也留着", () => {
    const outcome = describeSaveFailure(
      new ApiError(400, "保存失败了。", { title: "标题不合法。" }),
    );

    expect(outcome.message).toBe("保存失败了。");
    expect(outcome.fields.title).toBe("标题不合法。");
  });
});

describe("savedMessage", () => {
  it("新建的按发没发布说", () => {
    expect(savedMessage(true, "published")).toBe("已发布。");
    expect(savedMessage(true, "draft")).toBe("已存为草稿。");
  });

  it("修改的说「已保存」，发布了的再补一句", () => {
    expect(savedMessage(false, "draft")).toBe("修改已保存。");
    expect(savedMessage(false, "published")).toBe("修改已保存，已经发布。");
  });
});

describe("isMomentField", () => {
  it("只认表单里有的那几栏", () => {
    expect(isMomentField("title")).toBe(true);
    expect(isMomentField("momentDate")).toBe(true);
    expect(isMomentField("content")).toBe(false);
    expect(isMomentField("__proto__")).toBe(false);
  });
});
