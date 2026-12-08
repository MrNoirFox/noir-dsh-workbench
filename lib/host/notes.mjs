/**
 * 笔记契约（从 agent-notes 内联）
 *
 * 职责：解析 frontmatter、扫描笔记目录、把绝对路径折成笔记根内相对路径、
 *       读取单篇正文；供工作台与笔记浮窗复用。
 * 边界：只读笔记根内 Markdown；不写笔记、不注册工具、零第三方依赖。
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

/** 单篇笔记读取上限。 */
const MAX_FILE_BYTES = 1024 * 1024
/** 单次读取返回的正文上限。 */
const MAX_BODY_CHARS = 12000
/** 分类与条目的描述上限；超出截断。 */
const MAX_DESC_CHARS = 60
/** 目录层级上限：分类算第 1 层。 */
const MAX_DEPTH = 3
/** 层描述文件名；它本身不是笔记。 */
const LAYER_FILE = '_index.md'
/** 没有目录归属的散装笔记归到这里。 */
const OTHER = 'other'

function text(value) {
  return value === undefined || value === null ? '' : String(value)
}

function errorText(error) {
  return error instanceof Error && error.message ? error.message : text(error)
}

/** 笔记根：$NOTES_HOME，缺省 ~/.agent-notes。 */
export function resolveRoot(env = process.env) {
  const configured = text(env.NOTES_HOME).trim()
  return configured === '' ? join(homedir(), '.agent-notes') : configured
}

// ────────────────────────────────────────────────────────────────────────────
// 解析
// ────────────────────────────────────────────────────────────────────────────

/** 去掉 YAML 标量的包裹引号。 */
function unquote(value) {
  const raw = text(value).trim()
  if (raw.length >= 2) {
    const first = raw[0]
    const last = raw[raw.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      const inner = raw.slice(1, -1)
      return first === '"' ? inner.replace(/\\(["'\\])/g, '$1') : inner.replace(/''/g, "'")
    }
  }
  return raw
}

/** 拆 frontmatter 与正文；没有合法 frontmatter 时整份文件都算正文。支持 | / > 块标量与续行。 */
export function splitFrontmatter(source) {
  const normalized = text(source).replace(/^\uFEFF/, '')
  const lines = normalized.split(/\r?\n/)
  if (lines.length === 0 || lines[0].trim() !== '---') return { entries: {}, body: normalized }

  let end = -1
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === '---') {
      end = index
      break
    }
  }
  if (end < 0) return { entries: {}, body: normalized }

  const entries = {}
  let pendingKey = ''
  let pendingStyle = ''
  let pendingLines = []

  const flush = () => {
    if (pendingKey === '') return
    entries[pendingKey] = pendingLines.join(pendingStyle === '>' ? ' ' : '\n').trim()
    pendingKey = ''
    pendingStyle = ''
    pendingLines = []
  }

  for (const line of lines.slice(1, end)) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue

    // 续行：缩进且已有待收的键，属于块标量或折行文本。
    if (/^\s+\S/.test(line) && pendingKey !== '') {
      pendingLines.push(line.trim())
      continue
    }

    const match = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/)
    if (match === null) continue

    flush()
    const value = match[2].trim()
    if (value === '|' || value === '>') {
      pendingKey = match[1]
      pendingStyle = value
      continue
    }
    entries[match[1]] = unquote(value)
  }
  flush()

  return { entries, body: lines.slice(end + 1).join('\n') }
}

/** 场景描述压到预算内。 */
function clipDescription(value) {
  const raw = text(value).trim()
  if (raw.length <= MAX_DESC_CHARS) return raw
  return `${raw.slice(0, MAX_DESC_CHARS)}…`
}

/** 读一个目录的层描述（`_index.md`），缺字段时留空。 */
export function readLayerMeta(filePath) {
  try {
    const { entries } = splitFrontmatter(readFileSync(filePath, 'utf8'))
    const order = Number(unquote(entries.order).trim())
    return {
      name: unquote(entries.name).trim(),
      description: unquote(entries.description).trim(),
      order: Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER,
    }
  } catch {
    return { name: '', description: '', order: Number.MAX_SAFE_INTEGER }
  }
}

/** 分类目录 id → `_index.md` 的 name；缺省退回目录名。 */
export function categoryNames(root = resolveRoot()) {
  const value = {}
  const walk = (dir, depth) => {
    if (depth > 3) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)
      const meta = readLayerMeta(join(full, '_index.md'))
      value[relative(root, full).split(sep).join('/')] = meta.name === '' ? entry.name : meta.name
      walk(full, depth + 1)
    }
  }
  walk(resolve(root), 0)
  return value
}

/** 把绝对路径折成笔记根内的相对路径（去 .md、排除 .bak）；不在根内返回空串。 */
export function noteRelPath(filePath, root = resolveRoot()) {
  const raw = text(filePath).replace(/\\/g, '/').replace(/\/+$/, '')
  const base = text(root).replace(/\\/g, '/').replace(/\/+$/, '')
  if (raw === '' || base === '') return ''
  if (!raw.toLowerCase().startsWith(base.toLowerCase() + '/')) return ''
  let rel = raw.slice(base.length + 1)
  if (rel.toLowerCase().includes('.bak')) return ''
  if (rel.endsWith('.md')) rel = rel.slice(0, -3)
  return rel
}

// ────────────────────────────────────────────────────────────────────────────
// 扫描
// ────────────────────────────────────────────────────────────────────────────

/** 叶子节点：一篇笔记。 */
function makeNoteNode(fullPath, relPath) {
  const fallbackName = relPath.slice(relPath.lastIndexOf('/') + 1).replace(/\.md$/i, '')
  try {
    const info = statSync(fullPath)
    if (!info.isFile()) {
      return { kind: 'note', rel: relPath, name: fallbackName, description: '', updated: '', order: Number.MAX_SAFE_INTEGER }
    }
    if (info.size > MAX_FILE_BYTES) {
      return {
        kind: 'note',
        rel: relPath,
        name: fallbackName,
        description: '',
        updated: '',
        order: Number.MAX_SAFE_INTEGER,
        error: `文件超过 ${Math.round(MAX_FILE_BYTES / 1024)} KB，已跳过`,
      }
    }
    const { entries } = splitFrontmatter(readFileSync(fullPath, 'utf8'))
    return {
      kind: 'note',
      rel: relPath,
      name: unquote(entries.name).trim() === '' ? fallbackName : unquote(entries.name).trim(),
      description: unquote(entries.description).trim(),
      updated: unquote(entries.updated).trim(),
      order: Number.MAX_SAFE_INTEGER,
    }
  } catch (error) {
    return {
      kind: 'note',
      rel: relPath,
      name: fallbackName,
      description: '',
      updated: '',
      order: Number.MAX_SAFE_INTEGER,
      error: errorText(error),
    }
  }
}

function countLeaves(nodes) {
  let total = 0
  for (const node of nodes) {
    if (node.kind === 'note') total += 1
    else total += node.count
  }
  return total
}

/** 目录节点：一层分类或子类。 */
function makeDirNode(dirName, relPath, layer, children) {
  const meta = layer === null ? { name: '', description: '', order: Number.MAX_SAFE_INTEGER } : layer
  return {
    kind: 'dir',
    id: relPath,
    rel: relPath,
    name: meta.name === '' ? dirName : meta.name,
    description: meta.description,
    order: meta.order,
    children,
    count: countLeaves(children),
  }
}

/** 同层内：子类在前，再按 order、名字。 */
function sortNodes(nodes) {
  nodes.sort((left, right) => {
    const leftDir = left.kind === 'dir' ? 0 : 1
    const rightDir = right.kind === 'dir' ? 0 : 1
    if (leftDir !== rightDir) return leftDir - rightDir
    const leftOrder = typeof left.order === 'number' ? left.order : Number.MAX_SAFE_INTEGER
    const rightOrder = typeof right.order === 'number' ? right.order : Number.MAX_SAFE_INTEGER
    if (leftOrder !== rightOrder) return leftOrder - rightOrder
    return left.name.localeCompare(right.name)
  })
  return nodes
}

/** 递归扫一层目录；每层的 `_index.md` 描述这一层。 */
function scanTree(dirPath, relPath, depth) {
  const nodes = []
  let layer = null
  let entries = []
  try {
    entries = readdirSync(dirPath, { withFileTypes: true })
  } catch {
    return { layer: null, nodes: [] }
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const fullPath = join(dirPath, entry.name)
    const childRel = `${relPath}/${entry.name}`

    if (entry.isDirectory()) {
      if (depth >= MAX_DEPTH) continue
      const child = scanTree(fullPath, childRel, depth + 1)
      if (child.nodes.length === 0) continue
      nodes.push(makeDirNode(entry.name, childRel, child.layer, child.nodes))
      continue
    }

    if (!entry.isFile()) continue
    const lower = entry.name.toLowerCase()
    if (lower === LAYER_FILE || lower === 'index.md') {
      layer = readLayerMeta(fullPath)
      continue
    }
    if (!lower.endsWith('.md')) continue
    nodes.push(makeNoteNode(fullPath, childRel))
  }

  return { layer, nodes: sortNodes(nodes) }
}

/** 扫笔记根：目录即分类，每层的 `_index.md` 提供名字与顺序。 */
export function scanNotes(root) {
  if (!existsSync(root)) return { root, missing: true, tree: [], notes: [], errors: [] }

  const tree = []
  const loose = []
  const errors = []

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    if (entry.name === 'index.json') {
      errors.push('index.json 已废弃：把它转成各分类目录的 _index.md（运行 notes migrate）')
      continue
    }
    const fullPath = join(root, entry.name)

    if (entry.isDirectory()) {
      const scanned = scanTree(fullPath, entry.name, 1)
      if (scanned.nodes.length === 0) continue
      tree.push({
        kind: 'dir',
        id: entry.name,
        rel: entry.name,
        name: scanned.layer === null || scanned.layer.name === '' ? entry.name : scanned.layer.name,
        description: scanned.layer === null ? '' : scanned.layer.description,
        order: scanned.layer === null ? Number.MAX_SAFE_INTEGER : scanned.layer.order,
        children: scanned.nodes,
        count: countLeaves(scanned.nodes),
      })
      continue
    }

    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      loose.push(makeNoteNode(fullPath, entry.name))
    }
  }

  if (loose.length > 0) {
    tree.push({
      kind: 'dir',
      id: OTHER,
      rel: OTHER,
      name: '未分类',
      description: '',
      order: Number.MAX_SAFE_INTEGER,
      children: sortNodes(loose),
      count: loose.length,
    })
  }

  sortNodes(tree)

  const notes = []
  const walk = (nodes) => {
    for (const node of nodes) {
      if (node.kind === 'note') notes.push(node)
      else walk(node.children)
    }
  }
  walk(tree)

  return { root, missing: false, tree, notes, errors }
}

// ────────────────────────────────────────────────────────────────────────────
// 读
// ────────────────────────────────────────────────────────────────────────────

/** 解析一次 read：命中时同时返回笔记条目。 */
function resolveRead(root, name) {
  const scanned = scanNotes(root)
  if (scanned.missing) return { text: '笔记目录还不存在：' + root }

  const wanted = text(name).trim()
  if (wanted === '') return { text: '请提供 name。' }
  const hits = scanned.notes.filter(
    (note) => note.name === wanted || note.rel === wanted || note.rel.replace(/\.md$/i, '') === wanted,
  )
  if (hits.length === 0) return { text: `没有名为「${wanted}」的笔记。先 action=list 看可用条目。` }
  if (hits.length > 1) {
    return { text: `有 ${hits.length} 篇同名笔记，请改用相对路径：${hits.map((note) => note.rel).join('、')}` }
  }

  const note = hits[0]
  const filePath = join(root, note.rel)
  const outside = relative(root, filePath)
  if (outside === '' || outside.startsWith('..')) return { text: '路径不合法。' }

  const info = statSync(filePath)
  if (info.size > MAX_FILE_BYTES) return { text: `文件超过 ${Math.round(MAX_FILE_BYTES / 1024)} KB，拒绝读取。` }

  const { body } = splitFrontmatter(readFileSync(filePath, 'utf8'))
  const trimmed = body.trim()
  const clipped = trimmed.length > MAX_BODY_CHARS
    ? `${trimmed.slice(0, MAX_BODY_CHARS)}\n\n（正文超过 ${MAX_BODY_CHARS} 字，已截断；完整内容见 ${filePath}）`
    : trimmed
  return { text: `# ${note.name}\n\n${clipped}`, note, body: clipped }
}

/** L2：只要正文（不含标题行），给工作台详情页用。 */
export function readBody(root, name) {
  const result = resolveRead(root, name)
  if (result.note === undefined) return { error: result.text, body: '', note: null }
  return { error: '', body: result.body, note: result.note }
}
