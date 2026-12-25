// 从运行中的后端导出接口文档，裁出前端用的 /api/v1，生成前端类型。
//
// 用法：先把后端跑起来（必须是开发环境，才会导出文档），再执行
//     npm run gen:api
// 后端不在 5180 端口时用 OPENAPI_ORIGIN 指定，例如 http://127.0.0.1:5080
//
// 产物有两份：openapi/v1.json 是裁剪后的文档快照，src/lib/api-schema.d.ts 是由它生成的类型。
// 改了后端接口的响应形状就要重新生成并一起提交；CI 会检查有没有忘记重新生成。
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import openapiTS, { astToString } from "openapi-typescript";

const origin = process.env.OPENAPI_ORIGIN ?? "http://127.0.0.1:5180";
const frontend = fileURLToPath(new URL("..", import.meta.url));
const snapshot = path.join(frontend, "openapi", "v1.json");
const output = path.join(frontend, "src", "lib", "api-schema.d.ts");

const response = await fetch(`${origin}/openapi/v1.json`);
if (!response.ok) {
  console.error(
    `取不到接口文档：GET ${origin}/openapi/v1.json 返回 ${response.status}。后端启动了吗？是开发环境吗？`,
  );
  process.exit(1);
}
const document = await response.json();

// 只保留给前端用的 v1 接口。文档里还有心跳、推送等旧接口，前端不通过这里取数。
const paths = Object.fromEntries(
  Object.entries(document.paths ?? {})
    .filter(([route]) => route.startsWith("/api/v1/"))
    .sort(([a], [b]) => a.localeCompare(b)),
);

const schemas = document.components?.schemas ?? {};
const used = new Set();
const collect = (node) => {
  if (Array.isArray(node)) {
    for (const item of node) collect(item);
    return;
  }
  if (!node || typeof node !== "object") return;
  const reference = node.$ref?.match(/^#\/components\/schemas\/(.+)$/);
  if (reference) {
    if (used.has(reference[1])) return;
    used.add(reference[1]);
    collect(schemas[reference[1]]);
  }
  for (const value of Object.values(node)) collect(value);
};
collect(paths);

// .NET 默认把整数写成 integer|string，前端会得到 number | string；接口实际只返回数字。
// 这个写法出现在各个属性（以及数组的元素）上，所以要一层层走下去改。
const narrowIntegers = (node) => {
  if (Array.isArray(node)) {
    for (const item of node) narrowIntegers(item);
    return;
  }
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node.type) && node.type.includes("integer")) {
    node.type = node.type.includes("null") ? ["null", "integer"] : "integer";
    delete node.pattern;
  }
  for (const value of Object.values(node)) narrowIntegers(value);
};

for (const name of used) {
  const schema = schemas[name];
  narrowIntegers(schema);
  // ok 是响应基类上的只读属性，.NET 把它当成可选的；每个响应都一定带它。
  if (schema.properties?.ok !== undefined) {
    schema.required = [...new Set([...(schema.required ?? []), "ok"])].sort();
  }
}

const trimmed = {
  openapi: document.openapi,
  info: document.info,
  // 地址随环境变化，不写进快照。
  servers: [{ url: "/" }],
  paths,
  components: {
    ...Object.fromEntries(
      Object.entries(document.components ?? {}).filter(
        ([key]) => key !== "schemas",
      ),
    ),
    schemas: Object.fromEntries(
      Object.entries(schemas)
        .filter(([name]) => used.has(name))
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  },
};

mkdirSync(path.dirname(snapshot), { recursive: true });
writeFileSync(snapshot, `${JSON.stringify(trimmed, null, 2)}\n`);

const banner = `// 由 scripts/generate-api.mjs 生成，不要手改。
// 来源是后端在开发环境导出的 /openapi/v1.json（快照见 openapi/v1.json）。
// 改了接口就在后端跑着的时候执行 npm run gen:api。

`;
writeFileSync(output, banner + astToString(await openapiTS(trimmed)));

console.log(
  `已生成 ${used.size} 个类型、${Object.keys(paths).length} 个接口 -> ${path.relative(frontend, output)}`,
);
