/**
 * noir-dsh-workbench —— 调用统计（工作台段的独立数据源）
 *
 * 职责：解析 $DSH_HOME/sessions 下的会话事件日志，提取 skill 调用与笔记读取，
 *       维护增量索引，按本地自然日/自然周聚合出「全部 / 今天 / 近 7 天」。
 * 边界：只读会话日志；只写 $DSH_HOME/storages/skill-usage/index.json；
 *       不修改任何 skill、笔记或会话文件。
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { resolveRoot as resolveNotesRoot } from './notes.mjs';
import * as agentNotes from './notes.mjs';
import { skillLoadsOf } from './records.mjs';
import { text } from './util.mjs';

/** 索引文件格式版本；结构变化时递增并重建。 */
export const INDEX_VERSION = 1;
/** 首次建索引只回填最近多少天的会话（用户确认口径）。 */
const BACKFILL_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 每解析几个文件让出一次事件循环，避免一次性卡住 Host。 */
const YIELD_EVERY = 4;
/** zstd 帧魔数：28 B5 2F FD。 */
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const READ_TOOL = 'read';

/** 用户级 DSH 根：$DSH_HOME，未设置时退回 ~/.dsh。 */
export function resolveHome(env = process.env) {
  const configured = text(env.DSH_HOME).trim();
  return configured === '' ? join(homedir(), '.dsh') : configured;
}

function sessionsRoot(home) {
  return join(home, 'sessions');
}

function indexPath(home) {
  return join(home, 'storages', 'skill-usage', 'index.json');
}

function parseJson(value) {
  try {
    const parsed = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** 本地自然日零点（毫秒）。 */
function startOfLocalDay(time) {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** 近 7 个自然日的起点：今天零点往前推 6 天，用 Date 处理夏令时。 */
function startOfWeekWindow(now) {
  const date = new Date(startOfLocalDay(now));
  date.setDate(date.getDate() - 6);
  return date.getTime();
}

/** 扫描所有会话日志文件，返回 path/mtimeMs/size。 */
function listSessionFiles(home) {
  const files = [];
  const root = sessionsRoot(home);
  let projects;
  try {
    projects = readdirSync(root, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const project of projects) {
    if (!project.isDirectory() || project.name.startsWith('.')) continue;
    const projectDir = join(root, project.name);
    let sessions;
    try {
      sessions = readdirSync(projectDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const session of sessions) {
      if (!session.isDirectory() || session.name.startsWith('.')) continue;
      const file = join(projectDir, session.name, 'session.v4.jsonl.zstd');
      let info;
      try {
        info = statSync(file);
      } catch {
        continue;
      }
      if (!info.isFile()) continue;
      files.push({ path: file, mtimeMs: info.mtimeMs, size: info.size });
    }
  }
  return files;
}

/** 把多帧 zstd 文件解成事件数组；坏帧跳过，不阻塞整份会话。 */
function decodeSession(file) {
  let raw;
  try {
    raw = readFileSync(file);
  } catch {
    return [];
  }
  if (typeof zstdDecompressSync !== 'function') return [];

  const offsets = [];
  for (let index = 0; index + 4 <= raw.length; index += 1) {
    if (
      raw[index] === ZSTD_MAGIC[0] &&
      raw[index + 1] === ZSTD_MAGIC[1] &&
      raw[index + 2] === ZSTD_MAGIC[2] &&
      raw[index + 3] === ZSTD_MAGIC[3]
    ) {
      offsets.push(index);
    }
  }

  const events = [];
  for (let index = 0; index < offsets.length; index += 1) {
    const start = offsets[index];
    const end = index + 1 < offsets.length ? offsets[index + 1] : raw.length;
    let body;
    try {
      body = zstdDecompressSync(raw.subarray(start, end)).toString('utf8');
    } catch {
      continue;
    }
    for (const line of body.split('\n')) {
      if (line.trim() === '') continue;
      try {
        events.push(JSON.parse(line));
      } catch {
        /* 非 JSON 行：跳过 */
      }
    }
  }
  return events;
}

/** 把绝对路径折成笔记根内的相对路径（去 .md、排除 .bak）；不在根内返回空串。 */
function noteRelPath(filePath, root) {
  return agentNotes.noteRelPath(filePath, root);
}

/** 从一个会话的事件里提取调用记录：skill（模型/用户）与 note（读取）。 */
function extractCalls(events, notesRoot) {
  const calls = [];
  for (const event of events) {
    const time = Number(event && event.time) || 0;
    const data = event && event.data;
    if (!data) continue;

    if (event.type === 'tool/call' && data.name === READ_TOOL) {
      const args = parseJson(data.arguments);
      const name = noteRelPath(args.file_path !== undefined ? args.file_path : args.path, notesRoot);
      if (name !== '') calls.push({ kind: 'note', name, time, source: 'read' });
    }

    const loads = skillLoadsOf(event);
    for (const load of loads) calls.push({ kind: 'skill', name: load.name, time, source: load.source });
  }
  return calls;
}

function emptyIndex() {
  return { version: INDEX_VERSION, builtAt: 0, backfillSince: 0, files: {} };
}

function loadIndex(home) {
  const file = indexPath(home);
  if (!existsSync(file)) return emptyIndex();
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (!parsed || parsed.version !== INDEX_VERSION || typeof parsed.files !== 'object' || parsed.files === null) {
      return emptyIndex();
    }
    return {
      version: INDEX_VERSION,
      builtAt: Number(parsed.builtAt) || 0,
      backfillSince: Number(parsed.backfillSince) || 0,
      files: parsed.files,
    };
  } catch {
    return emptyIndex();
  }
}

function saveIndex(home, index) {
  const file = indexPath(home);
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(index), 'utf8');
  } catch {
    /* 索引写不进去时保持内存结果，下次请求再试 */
  }
}

/** 单例：同一时刻只跑一个建索引任务。 */
let buildTask = null;

/** 建索引：首次按 14 天回填，之后按 mtime+size 增量。 */
async function buildIndex(home) {
  const now = Date.now();
  const index = loadIndex(home);
  if (index.builtAt === 0 && index.backfillSince === 0) {
    index.backfillSince = now - BACKFILL_DAYS * DAY_MS;
  }
  const notesRoot = resolveNotesRoot();
  const files = listSessionFiles(home);
  const live = new Set(files.map((file) => file.path));
  let parsed = 0;
  let processed = 0;

  for (const file of files) {
    const cached = index.files[file.path];
    if (cached && cached.mtimeMs === file.mtimeMs && cached.size === file.size) continue;

    // 早于回填起点的旧会话不解析，也不写入索引，避免索引里堆满空记录。
    if (file.mtimeMs < index.backfillSince) continue;

    const calls = extractCalls(decodeSession(file.path), notesRoot)
      .filter((call) => call.time >= index.backfillSince);
    index.files[file.path] = { mtimeMs: file.mtimeMs, size: file.size, calls };
    parsed += 1;
    processed += 1;
    if (processed % YIELD_EVERY === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  // 清理已删除/移动的会话条目，避免总量越跑越大。
  for (const file of Object.keys(index.files)) {
    if (!live.has(file)) delete index.files[file];
  }

  if (parsed > 0 || index.builtAt === 0) {
    index.builtAt = now;
    saveIndex(home, index);
  }
  return { index, parsed };
}

/** 按窗口汇总；返回原始三档数字，排序交给前端。 */
export function summarize(index, now = Date.now()) {
  const todayStart = startOfLocalDay(now);
  const weekStart = startOfWeekWindow(now);
  const skills = new Map();
  const notes = new Map();

  const bump = (map, name, time) => {
    let row = map.get(name);
    if (!row) {
      row = { total: 0, day: 0, week: 0 };
      map.set(name, row);
    }
    row.total += 1;
    if (time >= todayStart) row.day += 1;
    if (time >= weekStart) row.week += 1;
  };

  for (const entry of Object.values(index.files)) {
    if (!entry || !Array.isArray(entry.calls)) continue;
    for (const call of entry.calls) {
      if (call.kind === 'skill') bump(skills, call.name, call.time);
      else if (call.kind === 'note') bump(notes, call.name, call.time);
    }
  }

  const rows = (map) => {
    const list = [];
    for (const [name, counts] of map.entries()) {
      list.push({ name, total: counts.total, day: counts.day, week: counts.week });
    }
    list.sort((left, right) => right.total - left.total || left.name.localeCompare(right.name));
    return list;
  };

  const sum = (list, key) => list.reduce((total, row) => total + row[key], 0);
  const skillRows = rows(skills);
  const noteRows = rows(notes);

  return {
    generatedAt: now,
    backfillSince: index.backfillSince,
    builtAt: index.builtAt,
    files: Object.keys(index.files).length,
    skills: skillRows,
    notes: noteRows,
    totals: {
      skill: { total: sum(skillRows, 'total'), day: sum(skillRows, 'day'), week: sum(skillRows, 'week') },
      note: { total: sum(noteRows, 'total'), day: sum(noteRows, 'day'), week: sum(noteRows, 'week') },
    },
    fallback: typeof zstdDecompressSync !== 'function',
  };
}

/** 路由调用入口：建索引（或复用单例）后返回聚合结果。 */
export async function readStats(home = resolveHome()) {
  if (buildTask === null) {
    buildTask = buildIndex(home).finally(() => {
      buildTask = null;
    });
  }
  const { index, parsed } = await buildTask;
  return { ok: true, ...summarize(index), parsed };
}
