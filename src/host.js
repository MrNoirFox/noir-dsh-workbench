/**
 * noir-dsh-workbench —— 宿主半（合并版）
 *
 * 职责：一份接入同时提供工作台路由、笔记 / Skill 读取记录投影、余额路由。
 * 边界：只读 DSH 状态与笔记目录；不写文件（余额账本除外）、不改会话、不注册工具。
 *
 * 四段各自包在 IIFE 里，段内同名变量互不干扰；只通过 apply 暴露装配点。
 */

import { existsSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

import {
  readBody as readNoteFile,
  resolveRoot as resolveNotesRoot,
  scanNotes,
  splitFrontmatter,
} from './host/notes.mjs'
import * as agentNotes from './host/notes.mjs'
import { promptSummary, skillLoadsOf } from './host/records.mjs'
import { readStats } from './host/stats.js'
import { errorText, sendJson, text } from './host/util.mjs'

export const name = 'noir-dsh-workbench'
export const inject = ['webServer']

const workbench = (function () {
/**
 * dsh-skill-workbench —— 宿主半
 *
 * 职责：只读扫描 $DSH_HOME/skills、全局 AGENTS.md 与笔记目录，
 *       解析 frontmatter 与正文，通过 webServer 暴露只读 JSON 路由给浏览器半。
 * 边界：不写任何文件、不改 profile、不起子进程；路由恒返回 200 + JSON。
 */




/** 浏览器半读取的只读路由。 */
const ROUTE_STATE = '/noir-dsh-workbench/state';
/** 单篇笔记正文的只读路由。 */
const ROUTE_NOTE = '/noir-dsh-workbench/note';
/** 单份全局 AGENTS.md 正文的只读路由。 */
const ROUTE_AGENTS_BODY = '/noir-dsh-workbench/agents-body';
/** 调用统计的只读路由。 */
const ROUTE_STATS = '/noir-dsh-workbench/stats';

/** 单个 SKILL.md 的读取上限：正常 skill 只有几十 KB，超出视为异常文件。 */
const MAX_FILE_BYTES = 1024 * 1024;

/** frontmatter 的四个键，按 DSH 的解析规则：缺省允许对应表面。 */
const KEY_NAME = 'name';
const KEY_DESCRIPTION = 'description';
const KEY_DISABLE_MODEL = 'disable-model-invocation';
const KEY_USER_INVOCABLE = 'user-invocable';
/** 笔记没有声明分类时归到这里。 */
const NOTE_OTHER = 'other';

/** 用户级 DSH 根：$DSH_HOME，未设置环境变量时退回 ~/.dsh。 */
function resolveHome() {
  const configured = text(process.env.DSH_HOME).trim();
  return configured === '' ? join(homedir(), '.dsh') : configured;
}

/** 共享 agent 配置根：$DSH_AGENTS_HOME，未设置时退回 ~/.agents。 */
function resolveAgentsHome() {
  const configured = text(process.env.DSH_AGENTS_HOME).trim();
  return configured === '' ? join(homedir(), '.agents') : configured;
}

/** 技能根目录：$DSH_HOME/skills。 */
function resolveRoot() {
  return join(resolveHome(), 'skills');
}

/** 去掉 YAML 标量的包裹引号，并还原最常见的转义。 */
function unquote(value) {
  const raw = text(value).trim();
  if (raw.length >= 2) {
    const first = raw[0];
    const last = raw[raw.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      const inner = raw.slice(1, -1);
      return first === '"' ? inner.replace(/\\(["'\\])/g, '$1') : inner.replace(/''/g, "'");
    }
  }
  return raw;
}

/** 布尔标量：接受 YAML 布尔与大小写不敏感的 yes/no/on/off/1/0；其它值返回 undefined。 */
function parseBoolean(value) {
  const normalized = unquote(value).toLowerCase();
  if (normalized === 'true' || normalized === 'yes' || normalized === 'on' || normalized === '1') return true;
  if (normalized === 'false' || normalized === 'no' || normalized === 'off' || normalized === '0') return false;
  return undefined;
}

/** frontmatter 解析统一走 agent-notes 的 splitFrontmatter。 */

/** 解析一个 skill 文件；元数据缺失也保留条目，只在 errors 里说明。 */
function readSkill(filePath, fallbackName) {
  const info = statSync(filePath);
  if (!info.isFile()) {
    return { error: '不是一个普通文件' };
  }
  if (info.size > MAX_FILE_BYTES) {
    return { error: `文件超过 ${Math.round(MAX_FILE_BYTES / 1024)} KB，已跳过` };
  }

  const source = readFileSync(filePath, 'utf8');
  const { entries, body } = splitFrontmatter(source);
  const declaredName = unquote(entries[KEY_NAME]);
  const description = unquote(entries[KEY_DESCRIPTION]);
  const disableModel = parseBoolean(entries[KEY_DISABLE_MODEL]);
  const userInvocable = parseBoolean(entries[KEY_USER_INVOCABLE]);
  /** 写了键但值不是布尔：与「未声明」区分开，界面单独提示。 */
  const disableModelInvalid = entries[KEY_DISABLE_MODEL] !== undefined && disableModel === undefined;
  const userInvocableInvalid = entries[KEY_USER_INVOCABLE] !== undefined && userInvocable === undefined;

  const errors = [];
  if (declaredName === '') errors.push('缺少 name');
  if (description === '') errors.push('缺少 description');
  if (disableModelInvalid) errors.push('disable-model-invocation 不是合法的布尔值');
  if (userInvocableInvalid) errors.push('user-invocable 不是合法的布尔值');

  return {
    name: declaredName === '' ? fallbackName : declaredName,
    description,
    disableModelInvocation: disableModel === true,
    disableModelInvocationDeclared: disableModel !== undefined,
    disableModelInvocationInvalid: disableModelInvalid,
    userInvocable: userInvocable !== false,
    userInvocableDeclared: userInvocable !== undefined,
    userInvocableInvalid,
    path: filePath,
    body,
    errors,
  };
}

/** 扫描技能根的一级子项：目录里的 SKILL.md，或顶层的 <name>.md。 */
function scanSkills(root) {
  if (!existsSync(root)) {
    return { root, missing: true, skills: [] };
  }

  const skills = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;

    const fullPath = join(root, entry.name);
    let filePath = '';
    let fallbackName = entry.name;

    // Windows 的 junction 在 Dirent 里是符号链接而不是目录，要跟一次真实类型。
    const linkedDir = entry.isSymbolicLink() && statSync(fullPath, { throwIfNoEntry: false })?.isDirectory() === true;

    if (entry.isDirectory() || linkedDir) {
      const candidate = join(fullPath, 'SKILL.md');
      if (existsSync(candidate)) filePath = candidate;
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      filePath = fullPath;
      fallbackName = entry.name.replace(/\.md$/i, '');
    }

    if (filePath === '') continue;

    try {
      const skill = readSkill(filePath, fallbackName);
      if (skill.error !== undefined) {
        skills.push({
          name: fallbackName,
          description: '',
          disableModelInvocation: false,
          disableModelInvocationDeclared: false,
          disableModelInvocationInvalid: false,
          userInvocable: true,
          userInvocableDeclared: false,
          userInvocableInvalid: false,
          path: filePath,
          body: '',
          errors: [skill.error],
        });
        continue;
      }
      skills.push(skill);
    } catch (error) {
      skills.push({
        name: fallbackName,
        description: '',
        disableModelInvocation: false,
        disableModelInvocationDeclared: false,
        disableModelInvocationInvalid: false,
        userInvocable: true,
        userInvocableDeclared: false,
        userInvocableInvalid: false,
        path: filePath,
        body: '',
        errors: [`读取失败：${errorText(error)}`],
      });
    }
  }

  skills.sort((left, right) => left.name.localeCompare(right.name));
  return { root, missing: false, skills };
}

/** 直接按契约扫描笔记目录；目录不存在或不可读时给缺失状态。 */
function notesSnapshot() {
  const root = resolveNotesRoot();
  let scanned;
  try {
    scanned = scanNotes(root);
  } catch (error) {
    return { root, missing: true, categories: [], notes: [], layers: [], error: errorText(error) };
  }
  const notes = scanned.notes.map((note) => {
    const rel = note.rel;
    const slash = rel.lastIndexOf('/');
    return {
      name: note.name,
      category: slash === -1 ? NOTE_OTHER : rel.slice(0, rel.indexOf('/')),
      description: note.description,
      updated: note.updated,
      path: join(scanned.root, rel),
      rel,
      layer: slash === -1 ? '' : rel.slice(0, slash),
      errors: note.error === undefined ? [] : [note.error],
    };
  });

  const layers = [];
  const walk = (nodes) => {
    for (const node of nodes) {
      if (node.kind !== 'dir') continue;
      layers.push({ id: node.rel, name: node.name, description: node.description, order: node.order });
      walk(node.children);
    }
  };
  walk(scanned.tree);

  return {
    root: scanned.root,
    missing: scanned.missing,
    categories: scanned.tree
      .filter((node) => node.kind === 'dir')
      .map((node) => ({ id: node.id, name: node.name, description: node.description, order: node.order })),
    notes,
    layers,
    error: scanned.errors.join('；'),
  };
}

/** 读一篇笔记正文：路径限制在笔记根内。 */
function readNoteBody(relPath) {
  if (typeof relPath !== 'string' || relPath.trim() === '') return { error: '缺少路径' };
  const result = readNoteFile(resolveNotesRoot(), relPath);
  if (result.error !== '') return { error: result.error };
  return { body: result.body };
}

/** 全局 AGENTS 指令文件名：两个配置根下的同名文件。 */
const AGENTS_FILE = 'AGENTS.md';

/**
 * 全局 AGENTS 候选，按注入优先级排列：先 $DSH_HOME/AGENTS.md，
 * 再 $DSH_AGENTS_HOME/AGENTS.md，与 agent-instructions 的注入顺序一致。
 */
function agentsCandidates() {
  return [
    { scope: 'user', label: '用户全局', path: join(resolveHome(), AGENTS_FILE) },
    { scope: 'shared', label: '共享', path: join(resolveAgentsHome(), AGENTS_FILE) },
  ];
}

/** 扫描全局 AGENTS：只返回存在的文件，缺失的一层不占位。 */
function scanAgents() {
  const agents = [];
  for (const candidate of agentsCandidates()) {
    let info;
    try {
      if (!existsSync(candidate.path)) continue;
      info = statSync(candidate.path);
    } catch {
      /* 不可读的候选按不存在处理，与「只列存在的文件」一致 */
      continue;
    }
    if (!info.isFile()) continue;

    const errors = [];
    if (info.size > MAX_FILE_BYTES) errors.push(`文件超过 ${Math.round(MAX_FILE_BYTES / 1024)} KB，正文不展示`);

    agents.push({
      name: AGENTS_FILE,
      scope: candidate.scope,
      scopeLabel: candidate.label,
      path: candidate.path,
      bytes: info.size,
      mtime: info.mtimeMs,
      errors,
    });
  }
  return agents;
}

/** 读一份全局 AGENTS 正文：只接受候选路径，挡住其余文件读。 */
function readAgentsBody(requestedPath) {
  let matched = null;
  for (const candidate of agentsCandidates()) {
    if (candidate.path === requestedPath) matched = candidate;
  }
  if (matched === null) return { error: '路径不合法' };
  if (!existsSync(matched.path)) return { error: '文件不存在' };

  const info = statSync(matched.path);
  if (!info.isFile()) return { error: '不是一个普通文件' };
  if (info.size > MAX_FILE_BYTES) return { error: `文件超过 ${Math.round(MAX_FILE_BYTES / 1024)} KB` };

  /* AGENTS.md 没有 frontmatter 约定，正文原样返回，不剥离开头的 --- */
  return { body: readFileSync(matched.path, 'utf8') };
}

/** GET /dsh-skill-workbench/state */
function stateHandler(req, res) {
  try {
    const scanned = scanSkills(resolveRoot());
    const notes = notesSnapshot();
    sendJson(res, 200, {
      ok: true,
      root: scanned.root,
      missing: scanned.missing,
      scannedAt: Date.now(),
      skills: scanned.skills,
      agentsHome: resolveAgentsHome(),
      agents: scanAgents(),
      notesRoot: notes.root,
      notesMissing: notes.missing,
      noteCategories: notes.categories,
      noteLayers: notes.layers,
      noteError: notes.error,
      notes: notes.notes,
    });
  } catch (error) {
    sendJson(res, 200, {
      ok: false,
      root: resolveRoot(),
      missing: false,
      scannedAt: Date.now(),
      skills: [],
      agentsHome: resolveAgentsHome(),
      agents: [],
      notesRoot: '',
      notesMissing: false,
      noteCategories: [],
      noteLayers: [],
      noteError: '',
      notes: [],
      error: errorText(error),
    });
  }
}

/** GET /dsh-skill-workbench/note?path=<相对路径> */
function noteHandler(req, res) {
  let relPath = '';
  try {
    relPath = new URL(req.url ?? '/', 'http://localhost').searchParams.get('path') ?? '';
    const result = readNoteBody(relPath);
    if (result.error !== undefined) {
      sendJson(res, 200, { ok: false, path: relPath, body: '', error: result.error });
      return;
    }
    sendJson(res, 200, { ok: true, path: relPath, body: result.body });
  } catch (error) {
    sendJson(res, 200, { ok: false, path: relPath, body: '', error: errorText(error) });
  }
}

/** GET /dsh-skill-workbench/agents-body?path=<候选绝对路径> */
function agentsBodyHandler(req, res) {
  let requestedPath = '';
  try {
    requestedPath = new URL(req.url ?? '/', 'http://localhost').searchParams.get('path') ?? '';
    const result = readAgentsBody(requestedPath);
    if (result.error !== undefined) {
      sendJson(res, 200, { ok: false, path: requestedPath, body: '', error: result.error });
      return;
    }
    sendJson(res, 200, { ok: true, path: requestedPath, body: result.body });
  } catch (error) {
    sendJson(res, 200, { ok: false, path: requestedPath, body: '', error: errorText(error) });
  }
}

/** GET /dsh-skill-workbench/stats */
function statsHandler(req, res) {
  readStats()
    .then((body) => sendJson(res, 200, body))
    .catch((error) => sendJson(res, 200, {
      ok: false,
      generatedAt: Date.now(),
      backfillSince: 0,
      builtAt: 0,
      files: 0,
      skills: [],
      notes: [],
      totals: {
        skill: { total: 0, day: 0, week: 0 },
        note: { total: 0, day: 0, week: 0 },
      },
      fallback: false,
      error: errorText(error),
    }));
}

function apply(ctx) {
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ROUTE_STATE, handler: stateHandler }),
    'dsh-skill-workbench: state 路由',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ROUTE_NOTE, handler: noteHandler }),
    'dsh-skill-workbench: note 路由',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ROUTE_AGENTS_BODY, handler: agentsBodyHandler }),
    'dsh-skill-workbench: agents 路由',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ROUTE_STATS, handler: statsHandler }),
    'dsh-skill-workbench: stats 路由',
  );
}

/** 只读扫描入口：供本包的快速自检与将来的复用，不参与路由装配。 */
/** 只读扫描入口仅供本包内部使用；不再对外导出。 */
  return { apply: apply };
})();
const notesReads = (function () {
/**
 * dsh-notes-panel —— 宿主半（Node / Cordis 插件）
 *
 * 职责：从会话日志投影「本会话读过哪些笔记」，供浮窗轮询。
 * 边界：不写笔记、不改会话记录、不注册工具；路由恒返回 200 + JSON。
 *
 * 读取记录按 agent-notes 契约判定：fold 的是本会话对笔记根内文件的 read 调用。
 */




const ROUTE_READS = '/noir-dsh-workbench/notes/reads'

/** 读取记录的投影键；与 dsh-notes 的投影互不影响。 */
const READS_KEY = 'dsh-notes-panel-reads'
/** 投影状态版本；fold 语义变化时加一（v2 记录轮次与提示词）。 */
const READS_VERSION = 2
/** 每篇笔记保留的加载记录上限。 */
const READS_LIMIT = 20

let hostCtx = null
let readsHandle = null
/** 投影诊断：只用于 ?debug=1 的探测，不影响返回。 */
const foldStats = { calls: 0, lastType: '', lastName: '', lastArgs: '', matched: 0 }


/** 笔记根、分类名与路径判定：直接用同包 notes 契约的导出。 */
function notesRoot() {
  return agentNotes.resolveRoot()
}

function categoryNames() {
  return agentNotes.categoryNames(notesRoot())
}

function noteRelPath(filePath) {
  return agentNotes.noteRelPath(filePath, notesRoot())
}


/** 折叠会话事件：turn/start 记轮次，user/message 记提示词，read 调用记一条加载记录。 */
function foldRead(state, event) {
  foldStats.calls += 1
  foldStats.lastType = typeof event.type === 'string' ? event.type : ''
  const statsData = event.data
  foldStats.lastName = statsData !== null && typeof statsData === 'object' ? text(statsData.name) : ''
  foldStats.lastArgs = statsData !== null && typeof statsData === 'object' ? text(statsData.arguments).slice(0, 160) : ''

  if (event.type === 'turn/start') {
    const turn = Number(statsData !== null && typeof statsData === 'object' ? statsData.turn : 0) || 0
    return { entries: state.entries, currentTurn: turn, currentPrompt: '' }
  }

  if (event.type === 'user/message') {
    if (state.currentPrompt !== '') return state
    const prompt = promptSummary(event)
    if (prompt === '') return state
    return { entries: state.entries, currentTurn: state.currentTurn, currentPrompt: prompt }
  }

  if (event.type !== 'tool/call') return state
  const data = event.data
  if (data === null || typeof data !== 'object' || data.name !== 'read') return state
  const raw = typeof data.arguments === 'string' ? data.arguments : ''
  if (raw === '') return state
  let args = null
  try {
    args = JSON.parse(raw)
  } catch {
    return state
  }
  if (args === null || typeof args !== 'object') return state
  const filePath = text(args.file_path ?? args.path).trim()
  if (filePath === '') return state
  const rel = noteRelPath(filePath)
  if (rel === '' || rel.split('/').pop() === '_index') return state
  const previous = state.entries[rel]
  foldStats.matched += 1
  const at = typeof event.time === 'number' ? event.time : 0
  const reads = previous !== undefined && Array.isArray(previous.reads) ? previous.reads.slice() : []
  reads.push({
    at,
    turn: Number(data.turn) || state.currentTurn,
    step: Number(data.step) || 0,
    prompt: state.currentPrompt,
  })
  if (reads.length > READS_LIMIT) reads.splice(0, reads.length - READS_LIMIT)
  const entries = Object.assign({}, state.entries)
  entries[rel] = {
    name: rel,
    rel,
    at,
    count: previous !== undefined && Number.isFinite(previous.count) ? previous.count + 1 : 1,
    reads,
  }
  return { entries, currentTurn: state.currentTurn, currentPrompt: state.currentPrompt }
}

const READS_SCHEMA = {
  parse(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('dsh-notes-panel-reads 状态必须是对象')
    }
    if (value.entries === null || typeof value.entries !== 'object' || Array.isArray(value.entries)) {
      throw new TypeError('dsh-notes-panel-reads 状态缺少 entries')
    }
    return value
  },
}

/** 从投影读一个会话的读取记录；Session 未打开或投影未就绪时给空列表。 */
function readsEntries(sessionId) {
  if (readsHandle === null) return []
  const sessions = hostCtx !== null && typeof hostCtx.get === 'function' ? hostCtx.get('sessions') : null
  if (sessions === null || sessions === undefined || typeof sessions.get !== 'function') return []
  const session = sessions.get(sessionId)
  if (session === null || session === undefined) return []
  const state = readsHandle.stateOf(session)
  return Object.values(state.entries ?? {})
    .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.name === 'string')
    .sort((left, right) => (Number(right.at) || 0) - (Number(left.at) || 0))
}

function readsHandler(req, res) {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const sessionId = url.searchParams.get('sessionId') ?? ''
    const wantDebug = url.searchParams.get('debug') === '1'
    const entries = sessionId === '' ? [] : readsEntries(sessionId)
    if (!wantDebug) {
      sendJson(res, 200, { ok: true, sessionId, entries, categories: categoryNames() })
      return
    }
    const sessions = hostCtx !== null && typeof hostCtx.get === 'function' ? hostCtx.get('sessions') : null
    const session = sessions !== null && typeof sessions.get === 'function' && sessionId !== '' ? sessions.get(sessionId) : null
    sendJson(res, 200, {
      ok: true,
      sessionId,
      entries,
      categories: categoryNames(),
      debug: {
        hasHandle: readsHandle !== null,
        hasSessions: sessions !== null && sessions !== undefined,
        sessionFound: session !== null && session !== undefined,
        root: notesRoot(),
        fold: foldStats,
      },
    })
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorText(error), entries: [] })
  }
}

function apply(ctx) {
  hostCtx = ctx

  // 读取记录：投影从会话日志派生；没有 sessionProjections / sessions 的部署里跳过。
  ctx.inject(['sessionProjections', 'sessions'], (readsCtx) => {
    readsCtx.effect(
      () => readsCtx.webServer.register({ kind: 'exact', path: ROUTE_READS, handler: readsHandler }),
      'dsh-notes-panel: reads route',
    )
    void (async () => {
      try {
        readsHandle = await readsCtx.sessionProjections.register({
          key: READS_KEY,
          stateVersion: READS_VERSION,
          stateSchema: READS_SCHEMA,
          init: () => ({ entries: {}, currentTurn: 0, currentPrompt: '' }),
          apply: foldRead,
        })
      } catch (error) {
        if (typeof readsCtx.logger?.warn === 'function') readsCtx.logger.warn('[dsh-notes-panel] 读取记录投影注册失败', error)
      }
    })()
  })
}
  return { apply: apply };
})();
const skillReads = (function () {
/**
 * dsh-skill-panel —— 宿主半（Node / Cordis 插件）
 *
 * 职责：从会话日志投影「本会话加载过哪些 skill」，供浮窗轮询。
 * 边界：不写文件、不改会话、不注册工具；路由恒返回 200 + JSON。
 *
 * 统计两类加载：skill 工具调用（模型加载）与 <skill_content> 注入（用户主动）。
 */



const ROUTE_READS = '/noir-dsh-workbench/skills/reads'
/** 投影键；与笔记浮窗互不影响。 */
const READS_KEY = 'dsh-skill-panel-reads'
/** 投影状态版本；fold 语义变化时加一。 */
const READS_VERSION = 1
/** 每个 skill 保留的加载记录上限。 */
const READS_LIMIT = 20

let hostCtx = null
let readsHandle = null



/** 追加一条加载记录；entries 以 skill 名为键。 */
function pushRead(state, name, event, source) {
  const at = typeof event.time === 'number' ? event.time : 0
  const data = event.data
  const turn = Number(data !== null && typeof data === 'object' ? data.turn : 0) || state.currentTurn
  const step = Number(data !== null && typeof data === 'object' ? data.step : 0) || 0
  const previous = state.entries[name]
  const reads = previous !== undefined && Array.isArray(previous.reads) ? previous.reads.slice() : []
  reads.push({ at, turn, step, prompt: state.currentPrompt, source })
  if (reads.length > READS_LIMIT) reads.splice(0, reads.length - READS_LIMIT)
  const entries = Object.assign({}, state.entries)
  entries[name] = {
    name,
    at,
    count: previous !== undefined && Number.isFinite(previous.count) ? previous.count + 1 : 1,
    reads,
  }
  return { entries, currentTurn: state.currentTurn, currentPrompt: state.currentPrompt }
}

/** 折叠会话事件：turn/start 记轮次，user/message 记提示词或显式 skill，skill 工具调用记模型加载。 */
function foldSkills(state, event) {
  if (event.type === 'turn/start') {
    const turn = Number(event.data !== null && typeof event.data === 'object' ? event.data.turn : 0) || 0
    return { entries: state.entries, currentTurn: turn, currentPrompt: '' }
  }

  const loads = skillLoadsOf(event)
  if (loads.length > 0) {
    let next = state
    for (const load of loads) next = pushRead(next, load.name, event, load.source)
    return next
  }

  if (event.type === 'user/message') {
    if (state.currentPrompt !== '') return state
    const prompt = promptSummary(event)
    if (prompt === '') return state
    return { entries: state.entries, currentTurn: state.currentTurn, currentPrompt: prompt }
  }

  return state
}

const READS_SCHEMA = {
  parse(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('dsh-skill-panel-reads 状态必须是对象')
    }
    if (value.entries === null || typeof value.entries !== 'object' || Array.isArray(value.entries)) {
      throw new TypeError('dsh-skill-panel-reads 状态缺少 entries')
    }
    return value
  },
}

/** 从投影读一个会话的加载记录；Session 未打开或投影未就绪时给空列表。 */
function readsEntries(sessionId) {
  if (readsHandle === null) return []
  const sessions = hostCtx !== null && typeof hostCtx.get === 'function' ? hostCtx.get('sessions') : null
  if (sessions === null || sessions === undefined || typeof sessions.get !== 'function') return []
  const session = sessions.get(sessionId)
  if (session === null || session === undefined) return []
  const state = readsHandle.stateOf(session)
  return Object.values(state.entries ?? {})
    .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.name === 'string')
    .sort((left, right) => (Number(right.at) || 0) - (Number(left.at) || 0))
}

function readsHandler(req, res) {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const sessionId = url.searchParams.get('sessionId') ?? ''
    const entries = sessionId === '' ? [] : readsEntries(sessionId)
    sendJson(res, 200, { ok: true, sessionId, entries })
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorText(error), entries: [] })
  }
}

function apply(ctx) {
  hostCtx = ctx
  ctx.inject(['sessionProjections', 'sessions'], (readsCtx) => {
    readsCtx.effect(
      () => readsCtx.webServer.register({ kind: 'exact', path: ROUTE_READS, handler: readsHandler }),
      'dsh-skill-panel: reads route',
    )
    void (async () => {
      try {
        readsHandle = await readsCtx.sessionProjections.register({
          key: READS_KEY,
          stateVersion: READS_VERSION,
          stateSchema: READS_SCHEMA,
          init: () => ({ entries: {}, currentTurn: 0, currentPrompt: '' }),
          apply: foldSkills,
        })
      } catch (error) {
        if (typeof readsCtx.logger?.warn === 'function') readsCtx.logger.warn('[dsh-skill-panel] 加载记录投影注册失败', error)
      }
    })()
  })
}
  return { apply: apply };
})();
const balance = (function () {
/**
 * dsh-balance-plugin —— 宿主半（Node / Cordis 插件）
 *
 * 两件事，各自一个数据来源：
 *   1. 账户余额 —— ctx.deepseekAccount.getBalance()（账户态），回退 DEEPSEEK_API_KEY + 官方 REST。
 *   2. 今日已用 —— 本地记账：观测到的余额净下降（充值/赠金不计入），按本地日切归档。
 *
 * 设计约束：
 *   - 只用 node: 内建模块，不 import 任何 @deepseek-ai 包（避免第三方包的解析面）。
 *   - 路由 handler 永远返回 200 + JSON，绝不抛异常、绝不长时间等待网络。
 *   - 一切注册（路由 / 定时器）都可回收，HMR 重载不产生重复注册。
 */



const VERSION = 2
const SCALE = 100000000
const PARTICIPANT_VERSION = '1.0.0'
const BALANCE_URL = 'https://api.deepseek.com/user/balance'
const STATE_FILE = '.dsh-balance-plugin-state.json'
/** 改名前的账本文件名；首次启动时迁移到新名字。 */
const LEGACY_STATE_FILE = '.dsh-balance-state.json'
const ROUTE_STATE = '/noir-dsh-workbench/balance'
const ROUTE_REFRESH = '/noir-dsh-workbench/balance/refresh'
const HISTORY_DAYS = 30

const DEFAULTS = {
  refreshMs: 60000,
  pollMs: 5000,
  currency: 'CNY',
  statePath: '',
}

let hostCtx = null
let config = { ...DEFAULTS }

/** 最近一次成功的余额快照；失败时保留旧值并标 stale。 */
let balance = null
/** 正在进行的余额刷新（去重）。 */
let refreshing = null

/** 本地记账账本（金额以 1e-8 元的整数存放，避免浮点漂移）。 */
let ledger = {
  version: VERSION,
  day: null,
  lastUnits: null,
  currency: null,
  todayUnits: 0,
  history: {},
}

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function warn(...args) {
  const logger = hostCtx && hostCtx.logger
  if (logger && typeof logger.warn === 'function') logger.warn('[dsh-balance-plugin]', ...args)
  else console.warn('[dsh-balance-plugin]', ...args)
}

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function statePath() {
  return config.statePath || join(dshHome(), STATE_FILE)
}

/** 读账本的位置：新文件优先；缺失且未自定义路径时，把改名前的旧文件搬到新名字。 */
function ledgerPath() {
  const primary = statePath()
  if (existsSync(primary) || config.statePath) return primary
  const legacy = join(dshHome(), LEGACY_STATE_FILE)
  if (!existsSync(legacy)) return primary
  try {
    renameSync(legacy, primary)
    return primary
  } catch (error) {
    warn('旧账本迁移失败，继续读旧文件：', errorText(error))
    return legacy
  }
}

function moneyOf(units) {
  return units / SCALE
}

function localDay(ts) {
  const d = new Date(num(ts) || Date.now())
  const pad = value => String(value).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// ────────────────────────────────────────────────────────────────────────────
// 本地记账
// ────────────────────────────────────────────────────────────────────────────

function loadLedger() {
  try {
    const parsed = JSON.parse(readFileSync(ledgerPath(), 'utf8'))
    if (!parsed || typeof parsed !== 'object') return
    ledger = {
      version: VERSION,
      day: typeof parsed.day === 'string' ? parsed.day : null,
      lastUnits: Number.isSafeInteger(parsed.lastUnits) ? parsed.lastUnits : null,
      currency: typeof parsed.currency === 'string' ? parsed.currency : null,
      todayUnits: Number.isSafeInteger(parsed.todayUnits) ? parsed.todayUnits : 0,
      history: parsed.history && typeof parsed.history === 'object' ? parsed.history : {},
    }
  } catch {
    // 首次运行、文件缺失或内容损坏：保持初始账本即可
  }
}

function saveLedger() {
  try {
    const path = statePath()
    const tmp = `${path}.tmp`
    writeFileSync(tmp, JSON.stringify(ledger), 'utf8')
    renameSync(tmp, path)
  } catch (error) {
    warn('账本写入失败', errorText(error))
  }
}

/** 跨天归档：当天用量进 history（保留最近 30 天），当日归零、基线待下次观测重置。 */
function ensureDay(ts) {
  const day = localDay(ts)
  if (ledger.day === day) return
  if (ledger.day && ledger.todayUnits !== 0) {
    ledger.history[ledger.day] = moneyOf(ledger.todayUnits)
    const keys = Object.keys(ledger.history).sort()
    while (keys.length > HISTORY_DAYS) delete ledger.history[keys.shift()]
  }
  ledger.day = day
  ledger.todayUnits = 0
  ledger.lastUnits = null
  saveLedger()
}

/** 观测一次余额：只把「净下降」记成消费。 */
function observe(total, currency, ts) {
  ensureDay(ts)
  const units = Math.round(num(total) * SCALE)
  const current = String(currency || config.currency).toUpperCase()
  if (ledger.lastUnits === null || ledger.currency !== current) {
    // 当日首次观测，或币种切换：只重置基线，不记差值
    ledger.currency = current
    ledger.lastUnits = units
    saveLedger()
    return
  }
  if (units < ledger.lastUnits) ledger.todayUnits += ledger.lastUnits - units
  ledger.lastUnits = units
  saveLedger()
}

// ────────────────────────────────────────────────────────────────────────────
// 余额
// ────────────────────────────────────────────────────────────────────────────

function walletOf(wallets, prefer) {
  const list = (Array.isArray(wallets) ? wallets : []).filter(wallet =>
    wallet && typeof wallet.currency === 'string' && wallet.balance !== undefined)
  if (list.length === 0) return null
  const preferred = String(prefer || 'CNY').toUpperCase()
  return list.find(wallet => wallet.currency.toUpperCase() === preferred && num(wallet.balance) > 0)
    || list.find(wallet => num(wallet.balance) > 0)
    || list.find(wallet => wallet.currency.toUpperCase() === preferred)
    || list[0]
}

function walletSum(wallets, currency) {
  return (Array.isArray(wallets) ? wallets : [])
    .filter(wallet => wallet && String(wallet.currency).toUpperCase() === currency)
    .reduce((sum, wallet) => sum + num(wallet.balance), 0)
}

/** 账户态余额（平台账户登录后可用，不需要 API key）。 */
async function readAccountBalance() {
  const account = hostCtx.get('deepseekAccount')
  if (!account || typeof account.getBalance !== 'function') return null
  const details = await account.getBalance({
    version: PARTICIPANT_VERSION,
    locale: 'zh-CN',
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
  })
  if (!details || details.status !== 'ready') return null
  const recharge = Array.isArray(details.value) ? details.value : []
  const bonus = Array.isArray(details.bonusWallets) ? details.bonusWallets : []
  const primary = walletOf(recharge, config.currency) || walletOf(bonus, config.currency)
  const currency = String((primary && primary.currency) || config.currency).toUpperCase()
  const toppedUp = walletSum(recharge, currency)
  const granted = walletSum(bonus, currency)
  return { currency, total: toppedUp + granted, toppedUp, granted, source: 'account' }
}

/** API key 回退：官方 REST 的 balance_infos（含多币种）。 */
async function readApiKeyBalance() {
  const credentials = hostCtx.get('credentials')
  if (!credentials || typeof credentials.resolve !== 'function') return { error: 'no-credentials-service' }
  const hit = await credentials.resolve('DEEPSEEK_API_KEY')
  if (!hit || !hit.value) return { error: 'no-api-key' }
  const response = await fetch(BALANCE_URL, {
    headers: { Authorization: `Bearer ${hit.value}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) return { error: `http-${response.status}` }
  const data = await response.json()
  const infos = Array.isArray(data && data.balance_infos) ? data.balance_infos : []
  if (infos.length === 0) return { error: 'no-balance-info' }
  const preferred = String(config.currency).toUpperCase()
  const picked = infos.find(info => String(info.currency).toUpperCase() === preferred && num(info.total_balance) > 0)
    || infos.find(info => num(info.total_balance) > 0)
    || infos.find(info => String(info.currency).toUpperCase() === preferred)
    || infos[0]
  return {
    currency: String(picked.currency || config.currency).toUpperCase(),
    total: num(picked.total_balance),
    toppedUp: num(picked.topped_up_balance),
    granted: num(picked.granted_balance),
    source: 'api-key',
  }
}

async function doRefresh() {
  let value = null
  let failure = null
  try {
    value = await readAccountBalance()
  } catch (error) {
    failure = errorText(error)
  }
  if (!value) {
    try {
      const fallback = await readApiKeyBalance()
      if (fallback && fallback.total !== undefined) value = fallback
      else failure = (fallback && fallback.error) || failure || 'balance-unavailable'
    } catch (error) {
      failure = errorText(error)
    }
  }
  if (value && value.total !== undefined) {
    balance = {
      currency: value.currency,
      total: value.total,
      toppedUp: value.toppedUp,
      granted: value.granted,
      at: Date.now(),
      source: value.source,
      stale: false,
      error: null,
    }
    observe(value.total, value.currency, balance.at)
    return
  }
  // 失败：保留最近成功值（标记陈旧），否则只记错误
  if (balance) balance = { ...balance, stale: true, error: failure }
  else balance = {
    currency: String(config.currency).toUpperCase(),
    total: null,
    toppedUp: null,
    granted: null,
    at: null,
    source: null,
    stale: false,
    error: failure,
  }
  warn('余额获取失败：', failure)
}

/** 缓存期内直接返回；进行中的请求复用。 */
function refreshBalance(force) {
  if (refreshing) return refreshing
  if (!force && balance && balance.at && Date.now() - balance.at < config.refreshMs) return Promise.resolve()
  refreshing = doRefresh().catch(error => warn('余额刷新异常：', errorText(error))).finally(() => { refreshing = null })
  return refreshing
}

// ────────────────────────────────────────────────────────────────────────────
// HTTP
// ────────────────────────────────────────────────────────────────────────────

function snapshot() {
  ensureDay(Date.now())
  return {
    ok: true,
    version: VERSION,
    now: Date.now(),
    client: { pollMs: config.pollMs },
    balance: balance
      ? {
        currency: balance.currency,
        total: balance.total,
        toppedUp: balance.toppedUp,
        granted: balance.granted,
        at: balance.at,
        source: balance.source,
        stale: balance.stale,
        error: balance.error,
      }
      : null,
    today: {
      day: ledger.day,
      used: moneyOf(ledger.todayUnits),
    },
  }
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise(resolve => setTimeout(resolve, ms))])
}

function stateHandler(req, res) {
  try {
    // 触发一次后台刷新（缓存期内是 no-op），路由本身立即返回缓存快照
    void refreshBalance(false)
    sendJson(res, 200, snapshot())
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorText(error), version: VERSION })
  }
}

async function refreshHandler(req, res) {
  try {
    await withTimeout(refreshBalance(true), 12000)
    sendJson(res, 200, snapshot())
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorText(error), version: VERSION })
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 插件装配
// ────────────────────────────────────────────────────────────────────────────

function normalizeConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const positive = (value, fallback) => {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : fallback
  }
  return {
    refreshMs: positive(input.refreshMs, DEFAULTS.refreshMs),
    pollMs: positive(input.pollMs, DEFAULTS.pollMs),
    currency: typeof input.currency === 'string' && input.currency.length === 3
      ? input.currency.toUpperCase()
      : DEFAULTS.currency,
    statePath: typeof input.statePath === 'string' ? input.statePath : DEFAULTS.statePath,
  }
}

function apply(ctx, rawConfig) {
  hostCtx = ctx
  config = normalizeConfig(rawConfig)
  loadLedger()
  ensureDay(Date.now())

  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ROUTE_STATE, handler: stateHandler }),
    'dsh-balance-plugin: state route',
  )
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ROUTE_REFRESH, handler: refreshHandler }),
    'dsh-balance-plugin: refresh route',
  )
  ctx.effect(() => {
    const timer = setInterval(() => { void refreshBalance(false) }, config.refreshMs)
    if (typeof timer.unref === 'function') timer.unref()
    void refreshBalance(true)
    return () => clearInterval(timer)
  }, 'dsh-balance-plugin: balance poller')
}
  return { apply: apply };
})();

export function apply(ctx, config) {
  workbench.apply(ctx)
  notesReads.apply(ctx)
  skillReads.apply(ctx)
  balance.apply(ctx, config)
}
