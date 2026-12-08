/**
 * 宿主段共用的小工具
 *
 * 职责：字符串归一、错误文本与 JSON 响应，供四段宿主共用。
 * 边界：不读文件、不依赖 Cordis 与 DSH 服务；只做纯函数与一次 response.end。
 */

export function text(value) {
  return value === undefined || value === null ? '' : String(value)
}

export function errorText(error) {
  if (error instanceof Error && error.message) return error.message
  return text(error)
}

export function sendJson(res, statusCode, body) {
  try {
    const payload = JSON.stringify(body)
    res.statusCode = statusCode
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(payload)
  } catch {
    try {
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end('{"ok":false,"error":"response-failed"}')
    } catch { /* 连接已断开 */ }
  }
}
