/**
 * 会话记录公共函数（从 dsh-plugin-ui 内联）
 *
 * 职责：提示词摘要与 skill 加载判定，供笔记浮窗、Skill 浮窗与统计复用。
 * 边界：不读文件、不依赖 Cordis；只做事件到记录的纯函数转换。
 */

function text(value) {
  return value === undefined || value === null ? '' : String(value)
}

/** 跳过系统注入与时间戳，取一条 user/message 里的真实提示词摘要。 */
export function promptSummary(event) {
  const data = event !== null && typeof event === 'object' ? event.data : null
  const content = data !== null && typeof data === 'object' && data.content !== undefined ? data.content : data
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block === null || typeof block !== 'object' || block.type !== 'text') continue
    const value = text(block.text).trim()
    if (value === '') continue
    if (value.startsWith('<')) continue
    if (/^Time sampled/i.test(value)) continue
    parts.push(value)
  }
  const joined = parts.join('\n').trim()
  if (joined === '') return ''
  return joined.length > 80 ? joined.slice(0, 80) + '…' : joined
}

/**
 * 从一条事件提取 skill 加载：
 * - `skill` 工具调用 → source `model`
 * - `<skill_content name="...">` 注入 → source `user`
 */
export function skillLoadsOf(event) {
  if (event === null || typeof event !== 'object') return []
  if (event.type === 'tool/call') {
    const data = event.data
    if (data === null || typeof data !== 'object' || data.name !== 'skill') return []
    let args = null
    try {
      args = JSON.parse(typeof data.arguments === 'string' ? data.arguments : '')
    } catch {
      return []
    }
    if (args === null || typeof args !== 'object') return []
    const name = text(args.name).trim()
    return name === '' ? [] : [{ name, source: 'model' }]
  }
  if (event.type === 'user/message') {
    const data = event.data
    const content = data !== null && typeof data === 'object' && data.content !== undefined ? data.content : data
    if (!Array.isArray(content)) return []
    const loads = []
    for (const block of content) {
      if (block === null || typeof block !== 'object' || block.type !== 'text') continue
      const raw = text(block.text)
      const pattern = /<skill_content name="([^"]+)"/g
      let match = null
      while ((match = pattern.exec(raw)) !== null) {
        if (match[1] !== '') loads.push({ name: match[1], source: 'user' })
      }
    }
    return loads
  }
  return []
}
