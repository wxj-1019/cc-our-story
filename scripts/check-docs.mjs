#!/usr/bin/env node
// 迭代文档校验：docs/TODO.md、docs/DONE.md 的结构，以及 AGENTS.md / README.md 里「待办速览」是否与 TODO 同步。
//
// 用法：
//   node scripts/check-docs.mjs          # 校验（CI 与非 --write 时使用），有问题退出码 1
//   node scripts/check-docs.mjs --write  # 按 docs/TODO.md 重新生成 AGENTS.md / README.md 的速览块
//
// 速览块由 <!-- TODO-SUMMARY:START --> 与 <!-- TODO-SUMMARY:END --> 包裹，内容由本脚本生成，不要手改。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const write = process.argv.includes("--write");

const TODO_FILE = "docs/TODO.md";
const DONE_FILE = "docs/DONE.md";
const AGENTS_FILE = "AGENTS.md";
const README_FILE = "README.md";

const START = "<!-- TODO-SUMMARY:START -->";
const END = "<!-- TODO-SUMMARY:END -->";
const NOTE =
  "<!-- 本块由 scripts/check-docs.mjs 从 docs/TODO.md 生成，勿手改；更新 TODO 后运行 node scripts/check-docs.mjs --write -->";

const GROUPS = [
  { key: "p1", label: "P0 / P1", section: /^P0 \/ P1/ },
  { key: "p2", label: "P2", section: /^P2\b/ },
  { key: "eng", label: "质量与工程", section: /^质量与工程/ },
];

const errors = [];
const fail = (message) => errors.push(message);

const read = (path) => readFileSync(join(ROOT, path), "utf8");

// ---------- docs/TODO.md ----------
const ID_RE = /^[A-Z]+-\d{2}$/;
const ITEM_RE = /^- \[([ xX])\] \*\*([A-Za-z]+-\d{2}) · (.+?)\*\*(.*)$/;

function parseTodo(text) {
  const lines = text.split(/\r?\n/);
  const items = [];
  const sections = new Set();
  let section = "";
  let current = null;
  for (const line of lines) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) {
      section = heading[1].trim();
      sections.add(section);
      current = null;
      continue;
    }
    const item = ITEM_RE.exec(line);
    if (item) {
      if (item[1].toLowerCase() === "x") {
        fail(`${TODO_FILE}: 已勾选的条目应删除并记入 ${DONE_FILE}：${line.slice(0, 40)}…`);
      }
      const group = GROUPS.find((g) => g.section.test(section));
      if (!group) {
        fail(`${TODO_FILE}: 条目 ${item[2]} 不在可识别的分组下（章节：${section || "无"}）`);
      }
      current = {
        id: item[2],
        title: item[3].trim(),
        group: group?.key ?? "unknown",
        sub: 0,
        line: lines.indexOf(line) + 1,
      };
      if (!ID_RE.test(current.id)) fail(`${TODO_FILE}: 编号格式应为「域-两位数字」：${current.id}`);
      if (items.some((i) => i.id === current.id)) fail(`${TODO_FILE}: 编号重复：${current.id}`);
      if (current.title.length < 4) fail(`${TODO_FILE}: 编号 ${current.id} 的标题过短`);
      items.push(current);
      continue;
    }
    if (current && /^\s{2,}- /.test(line)) {
      current.sub += 1;
    } else if (line.trim() !== "" && !/^\s/.test(line)) {
      current = null;
    }
  }
  for (const g of GROUPS) {
    if (![...sections].some((s) => g.section.test(s))) {
      fail(`${TODO_FILE}: 缺少「${g.label}」章节`);
    }
  }
  for (const it of items) {
    if (it.sub < 1) fail(`${TODO_FILE}: 条目 ${it.id} 缺少子项（证据 / 建议 / 工作量）`);
  }
  return items;
}

// ---------- docs/DONE.md ----------
const DONE_RE = /^- \[(\d{4}-\d{2}-\d{2})\] (.+)$/;
const LEADING_ID_RE = /^([A-Z]+-\d{2}) · /;

function parseDone(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("- [")) continue;
    const m = DONE_RE.exec(line);
    if (!m) {
      fail(`${DONE_FILE}: 记录格式应为「- [YYYY-MM-DD] …」：${line.slice(0, 50)}…`);
      continue;
    }
    const [, date, body] = m;
    const parsed = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(date)) {
      fail(`${DONE_FILE}: 日期无效：${date}`);
    }
    if (body.trim().length < 6) fail(`${DONE_FILE}: ${date} 的记录内容过短`);
    entries.push({ date, body, leadingId: LEADING_ID_RE.exec(body)?.[1] ?? null });
  }
  if (entries.length === 0) fail(`${DONE_FILE}: 没有任何完成记录`);
  return entries;
}

// ---------- 速览生成 ----------
function agentsSummary(items) {
  const out = [];
  for (const g of GROUPS) {
    const list = items.filter((i) => i.group === g.key);
    out.push(`**${g.label}**（${list.length} 项）`);
    for (const it of list) out.push(`- \`${it.id}\` ${it.title}`);
    out.push("");
  }
  out.push(`共 ${items.length} 项未完成，权威清单见 [\`${TODO_FILE}\`](${TODO_FILE})；已完成记录见 [\`${DONE_FILE}\`](${DONE_FILE})。`);
  return out.join("\n");
}

function readmeSummary(items) {
  const p1 = items.filter((i) => i.group === "p1");
  const out = p1.map((it) => `- \`${it.id}\` ${it.title}`);
  out.push("");
  out.push(
    `共 ${items.length} 项未完成（P0 / P1 ${p1.length} 项在列），完整清单见 [\`${TODO_FILE}\`](${TODO_FILE})，已完成记录见 [\`${DONE_FILE}\`](${DONE_FILE})，协作流程见 [\`${AGENTS_FILE}\`](${AGENTS_FILE})。`,
  );
  return out.join("\n");
}

function syncBlock(file, content) {
  const text = read(file);
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start === -1 || end === -1 || end < start) {
    fail(`${file}: 缺少速览标记 ${START} … ${END}`);
    return;
  }
  const desired = `${START}\n${NOTE}\n${content}\n${END}`;
  const current = text.slice(start, end + END.length);
  if (current === desired) return;
  if (write) {
    writeFileSync(join(ROOT, file), text.slice(0, start) + desired + text.slice(end + END.length));
    console.log(`check-docs: 已更新 ${file} 的速览块`);
  } else {
    fail(`${file}: 速览过期，运行 node scripts/check-docs.mjs --write 重新生成`);
  }
}

// ---------- 相对链接 ----------
function checkLinks(file) {
  const text = read(file);
  const base = dirname(join(ROOT, file));
  for (const m of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    let target = m[1].trim();
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    target = target.split("#")[0];
    if (!target) continue;
    const full = target.startsWith("/") ? join(ROOT, target) : resolve(base, target);
    if (!existsSync(full)) fail(`${file}: 相对链接指向不存在的文件：${m[1]}`);
  }
}

// ---------- 主流程 ----------
for (const file of [TODO_FILE, DONE_FILE, AGENTS_FILE, README_FILE]) {
  if (!existsSync(join(ROOT, file))) fail(`缺少文件：${file}`);
}
if (errors.length === 0) {
  const items = parseTodo(read(TODO_FILE));
  const done = parseDone(read(DONE_FILE));
  const openIds = new Set(items.map((i) => i.id));
  for (const entry of done) {
    if (entry.leadingId && openIds.has(entry.leadingId)) {
      fail(`${DONE_FILE}: ${entry.leadingId} 已记入完成记录，却仍留在 ${TODO_FILE}`);
    }
  }
  syncBlock(AGENTS_FILE, agentsSummary(items));
  syncBlock(README_FILE, readmeSummary(items));
  for (const file of [TODO_FILE, DONE_FILE, AGENTS_FILE]) checkLinks(file);
  if (errors.length === 0) {
    const counts = GROUPS.map((g) => `${g.label} ${items.filter((i) => i.group === g.key).length}`).join(" · ");
    console.log(
      `check-docs: ${TODO_FILE} ${items.length} 项未完成（${counts}）· ${DONE_FILE} ${done.length} 条已完成 · 速览同步 · 链接 OK`,
    );
  }
}
if (errors.length > 0) {
  console.error("check-docs: 发现以下问题：");
  for (const e of errors) console.error(`- ${e}`);
  process.exit(1);
}
