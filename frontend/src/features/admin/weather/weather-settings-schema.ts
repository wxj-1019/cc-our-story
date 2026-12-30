import { z } from "zod";

export function weatherSettingsSchema(personalMode = false) {
  return z
    .object({
      enabled: z.boolean(),
      defaultCity: z.string().max(120, "默认城市最多 120 个字符"),
      boyCity: z.string().max(120, "男生城市最多 120 个字符"),
      girlCity: z.string().max(120, "女生城市最多 120 个字符"),
      ambientEnabled: z.boolean(),
      nearbyEnabled: z.boolean(),
      animationIntensity: z.enum(["subtle", "standard"]),
    })
    .superRefine((values, context) => {
      if (!values.enabled) return;

      if (personalMode) {
        if (!values.defaultCity.trim()) {
          context.addIssue({
            code: "custom",
            path: ["defaultCity"],
            message: "启用天气前请填写默认城市",
          });
        }
        return;
      }

      if (!values.boyCity.trim()) {
        context.addIssue({
          code: "custom",
          path: ["boyCity"],
          message: "启用天气前请填写男生城市",
        });
      }
      if (!values.girlCity.trim()) {
        context.addIssue({
          code: "custom",
          path: ["girlCity"],
          message: "启用天气前请填写女生城市",
        });
      }
    });
}

export type WeatherSettingsValues = z.input<
  ReturnType<typeof weatherSettingsSchema>
>;
