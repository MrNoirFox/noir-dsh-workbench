/**
 * 构建合并后的工作台分片
 *
 * 职责：按文件名顺序拼接 src/client/ 下的片段，注入 marked 与 DOMPurify，
 *       写入 lib/client.js；再把 src/host.js 与 src/host/ 复制到 lib/。
 * 边界：只读 src/ 与 vendor/，只写 lib/；不碰其他文件。
 */

import { copyFile, cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const MARKED_PLACEHOLDER = '    // @markdown-renderer';
const PURIFY_PLACEHOLDER = '    // @html-sanitizer';

const clientDir = join(root, 'src', 'client');
const names = (await readdir(clientDir)).filter((name) => name.endsWith('.js')).sort();
if (names.length === 0) throw new Error('src/client 下没有可拼接的片段');

const parts = [];
for (const name of names) parts.push(await readFile(join(clientDir, name), 'utf8'));
const clientSource = parts.join('\n');

const markedSource = await readFile(join(root, 'vendor', 'marked.min.js'), 'utf8');
const purifySource = await readFile(join(root, 'vendor', 'purify.min.js'), 'utf8');

for (const placeholder of [MARKED_PLACEHOLDER, PURIFY_PLACEHOLDER]) {
  if (!clientSource.includes(placeholder)) {
    throw new Error('客户端缺少占位行：' + placeholder.trim());
  }
}

const indent = (source) => source
  .split('\n')
  .map((line) => (line === '' ? '' : '      ' + line))
  .join('\n');

const markedInjection = [
  '    // marked v15（vendor/marked.min.js，MIT）——由 tools/build.mjs 注入，勿手改',
  '    var markedApi = (function () {',
  '      var module = { exports: {} };',
  '      var exports = module.exports;',
  indent(markedSource),
  '      return module.exports;',
  '    })();',
  "    var marked = markedApi && typeof markedApi.parse === 'function' ? markedApi : markedApi.marked;",
].join('\n');

const purifyInjection = [
  '    // DOMPurify 3（vendor/purify.min.js，Apache-2.0 / MPL-2.0）——由 tools/build.mjs 注入，勿手改',
  '    var purifyApi = (function () {',
  '      var module = { exports: {} };',
  '      var exports = module.exports;',
  indent(purifySource),
  '      return module.exports;',
  '    })();',
  '    var purify = (function (api) {',
  "      if (api && typeof api.sanitize === 'function') return api;",
  "      if (typeof api === 'function') {",
  "        try { var instance = api(window); if (instance && typeof instance.sanitize === 'function') return instance; } catch (error) { /* 无 DOM 环境 */ }",
  '      }',
  '      if (api && api.default) {',
  "        if (typeof api.default === 'function') { try { var fromDefault = api.default(window); if (fromDefault && typeof fromDefault.sanitize === 'function') return fromDefault; } catch (error) { /* 无 DOM 环境 */ } }",
  "        if (api.default && typeof api.default.sanitize === 'function') return api.default;",
  '      }',
  '      return null;',
  '    })(purifyApi);',
].join('\n');

const clientOutput = clientSource
  .replace(MARKED_PLACEHOLDER, markedInjection)
  .replace(PURIFY_PLACEHOLDER, purifyInjection);

await mkdir(join(root, 'lib'), { recursive: true });
await writeFile(join(root, 'lib', 'client.js'), clientOutput, 'utf8');
await copyFile(join(root, 'src', 'host.js'), join(root, 'lib', 'host.js'));
await cp(join(root, 'src', 'host'), join(root, 'lib', 'host'), { recursive: true });

console.log('built lib/client.js (' + clientOutput.length + ' bytes), lib/host.js, lib/host/');
