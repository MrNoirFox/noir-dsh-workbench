// ── 共享外壳与骨架（原 dsh-plugin-ui 客户端分片）──
var ui = (function () {
    var react = require('react');
    var jsxRuntime = require('react/jsx-runtime');
    var jsx = jsxRuntime.jsx;
    var jsxs = jsxRuntime.jsxs;
    var useState = react.useState;
    var useEffect = react.useEffect;
    var useRef = react.useRef;

    // ────────────────────────────────────────────────────────────────────
    // 样式：结构语言取自 bgm-assistant（20px 卡片圆角、13/12px 字号阶梯、
    // 两级阴影、150ms 入场动画）；颜色固定取 DSH 浅色主题的静态色板，
    // 不跟随明暗主题，也不使用任何品牌色。
    // 令牌挂在 .dsui_root 上，不写 :root，避免污染宿主。
    // ────────────────────────────────────────────────────────────────────
    var CSS_ID = 'dsh-plugin-ui/style';
    var MARGIN = 8;
    var DRAG_THRESHOLD = 3;
    var PILL_HEIGHT = 40;
    var DEFAULT_CARD_MAX_HEIGHT = 360;
    var DEFAULT_POSITION_KEY = 'noir-dsh-workbench:position';
    /** 旧包留下的位置键：新键没有值时读一次，拖一次后落成新键。 */
    var LEGACY_POSITION_KEYS = {
      'noir-dsh-workbench:position': 'dsh-plugin-ui:position',
      'noir-dsh-workbench:position:balance': 'dsh-balance-plugin:position',
      'noir-dsh-workbench:position:notes': 'dsh-notes-panel:position',
      'noir-dsh-workbench:position:skill': 'dsh-skill-panel:position',
    };

    var CSS = [
      '.dsui_root{position:fixed;z-index:40;pointer-events:auto;font-family:inherit;font-size:12.5px;line-height:1.45;color:var(--dsui-text,#0f0f0f);--dsui-text:var(--dsw-static-neutral-900,#0f0f0f);--dsui-text-muted:var(--dsw-static-neutral-bluish-700,#61666b);--dsui-text-weak:var(--dsw-static-neutral-bluish-500,#979da6);--dsui-surface:#fff;--dsui-surface-alt:var(--dsw-static-neutral-bluish-60,#f5f6f7);--dsui-hover:rgba(38,49,72,.06);--dsui-hairline:rgba(0,0,0,.04);--dsui-border:rgba(0,0,0,.1);--dsui-border-strong:rgba(0,0,0,.12);--dsui-shadow-card:0 2px 4px rgba(0,0,0,.06),0 6px 14px rgba(0,0,0,.1);--dsui-shadow-panel:0 3px 10px rgba(0,0,0,.1),0 12px 28px rgba(0,0,0,.14);--dsui-r-card:20px;--dsui-r-control:10px;--dsui-r-cell:8px;--dsui-dur-fast:150ms;--dsui-ease:cubic-bezier(.22,1,.36,1)}',
      '.dsui_pill{display:flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;border:1px solid var(--dsui-border);background:var(--dsui-surface);box-shadow:var(--dsui-shadow-card);cursor:grab;touch-action:none;user-select:none;white-space:nowrap;transition:border-color var(--dsui-dur-fast) var(--dsui-ease),box-shadow var(--dsui-dur-fast) var(--dsui-ease),transform var(--dsui-dur-fast) var(--dsui-ease)}',
      '.dsui_pill:hover{border-color:rgba(0,0,0,.18);box-shadow:var(--dsui-shadow-panel);transform:translateY(-1px)}',
      '.dsui_pill[data-open]{border-color:var(--dsui-border-strong);background:var(--dsui-surface-alt)}',
      '.dsui_root_dragging .dsui_pill{cursor:grabbing;transform:none;box-shadow:var(--dsui-shadow-panel)}',
      '.dsui_card{position:absolute;right:0;top:calc(100% + 8px);background:var(--dsui-surface);color:var(--dsui-text);border:1px solid var(--dsui-border);border-radius:var(--dsui-r-card);box-shadow:var(--dsui-shadow-panel);animation:dsuiCardIn var(--dsui-dur-fast) var(--dsui-ease) both}',
      '.dsui_card_up{bottom:calc(100% + 8px);top:auto}',
      '@keyframes dsuiCardIn{from{opacity:0;transform:translateY(4px) scale(.98)}to{opacity:1;transform:none}}',
      '@media (prefers-reduced-motion: reduce){.dsui_card{animation:none}}'
    ].join('\n');

    // ────────────────────────────────────────────────────────────────────
    // 位置
    // ────────────────────────────────────────────────────────────────────
    function clampPosition(x, y, width, height) {
      var maxX = Math.max(MARGIN, window.innerWidth - width - MARGIN);
      var maxY = Math.max(MARGIN, window.innerHeight - height - MARGIN);
      return {
        x: Math.min(Math.max(MARGIN, x), maxX),
        y: Math.min(Math.max(MARGIN, y), maxY)
      };
    }

    function defaultPosition(initial) {
      if (typeof initial === 'function') return initial();
      if (initial !== null && initial !== undefined) {
        return { x: Number(initial.x) || 0, y: Number(initial.y) || 0 };
      }
      return { x: window.innerWidth - 200, y: window.innerHeight - 56 };
    }

    function readPosition(key, initial) {
      try {
        var raw = window.localStorage.getItem(key);
        if (raw === null && LEGACY_POSITION_KEYS[key] !== undefined) {
          raw = window.localStorage.getItem(LEGACY_POSITION_KEYS[key]);
        }
        if (raw !== null) {
          var parsed = JSON.parse(raw);
          if (parsed !== null && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
            // 挂载前量不到自身尺寸，先按视口钳一次，resize 时再精确钳
            return clampPosition(parsed.x, parsed.y, 0, 0);
          }
        }
      } catch (error) { /* 存储不可用或内容损坏：用默认位置 */ }
      return defaultPosition(initial);
    }

    function writePosition(key, position) {
      try {
        window.localStorage.setItem(key, JSON.stringify(position));
      } catch (error) { /* 存储不可用：位置仅在本次会话有效 */ }
    }

    // ────────────────────────────────────────────────────────────────────
    // 设置：浮窗显示开关与位置重置（工作台写，浮窗订阅）
    // ────────────────────────────────────────────────────────────────────
    var SETTINGS_KEY = 'noir-dsh-workbench:settings';
    var LEGACY_SETTINGS_KEY = 'dsh-plugin-ui:settings';
    var SETTINGS_EVENT = 'noir-dsh-workbench:settings';
    var RESET_EVENT = 'noir-dsh-workbench:reset-position';
    var SETTING_KEYS = ['balance', 'notes', 'skill'];

    function readSettings() {
      var defaults = { balance: true, notes: true, skill: true };
      try {
        var raw = window.localStorage.getItem(SETTINGS_KEY);
        if (raw === null) {
          // 旧包的设置：读一次并搬进新键，之后只认新键
          var legacy = window.localStorage.getItem(LEGACY_SETTINGS_KEY);
          if (legacy === null) return defaults;
          raw = legacy;
          try { window.localStorage.setItem(SETTINGS_KEY, legacy); } catch (error) { /* 存储不可用 */ }
        }
        var parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object') return defaults;
        var next = { balance: true, notes: true, skill: true };
        SETTING_KEYS.forEach(function (key) {
          next[key] = parsed[key] !== false;
        });
        return next;
      } catch (error) {
        return defaults;
      }
    }

    function writeSettings(patch) {
      var next = readSettings();
      if (patch !== null && patch !== undefined && typeof patch === 'object') {
        SETTING_KEYS.forEach(function (key) {
          if (Object.prototype.hasOwnProperty.call(patch, key)) next[key] = patch[key] !== false;
        });
      }
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch (error) { /* 存储不可用：只广播，不持久 */ }
      try {
        window.dispatchEvent(new CustomEvent(SETTINGS_EVENT));
      } catch (error) { /* 老浏览器忽略 */ }
      return next;
    }

    function resetPositions() {
      try {
        window.dispatchEvent(new CustomEvent(RESET_EVENT));
      } catch (error) { /* 老浏览器忽略 */ }
    }

    /** 订阅一个开关；工作台写设置后，浮窗立即跟随。 */
    function useUiSetting(key) {
      var pair = useState(function () { return readSettings()[key] !== false; });
      var value = pair[0];
      var setValue = pair[1];
      useEffect(function () {
        var sync = function () { setValue(readSettings()[key] !== false); };
        window.addEventListener(SETTINGS_EVENT, sync);
        window.addEventListener('storage', sync);
        return function () {
          window.removeEventListener(SETTINGS_EVENT, sync);
          window.removeEventListener('storage', sync);
        };
      }, [key]);
      return value;
    }

    /**
     * 在会话里定位到某一轮：先停掉自动跟尾，再滚动居中并短暂高亮。
     * 会话打开后可能仍跟随底部，因此滚动后会多次校正，直到目标留在视口内。
     */
    function locateTurn(turn) {
      var started = Date.now();
      var done = false;
      var scroller = document.querySelector('[data-conversation-scroll]');
      var find = function () {
        if (done) return;
        var element = document.querySelector('[data-chat-turn="' + turn + '"]');
        if (element !== null) {
          done = true;
          // 像用户一样向上滚一下，解除会话的自动跟尾
          try {
            if (scroller !== null) scroller.scrollTop = Math.max(0, scroller.scrollTop - 200);
          } catch (error) { /* 忽略 */ }
          var settle = function () {
            try { element.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch (error) { /* 忽略 */ }
          };
          settle();
          // 会话可能在布局后反复回到底部：短时间内持续校正，压住自动跟尾
          var until = Date.now() + 2400;
          var timer = window.setInterval(function () {
            if (Date.now() > until) {
              window.clearInterval(timer);
              return;
            }
            var rect = element.getBoundingClientRect();
            if (rect.top < 120 || rect.bottom > window.innerHeight - 120) settle();
          }, 80);
          try {
            element.style.transition = 'box-shadow .25s ease';
            element.style.boxShadow = '0 0 0 2px rgba(77,107,254,.85)';
            window.setTimeout(function () { element.style.boxShadow = ''; }, 1800);
          } catch (error) { /* 忽略 */ }
          return;
        }
        // 历史未加载：向上滚一点，触发更早历史的加载
        if (scroller !== null) {
          try { scroller.scrollTop = Math.max(0, scroller.scrollTop - 1200); } catch (error) { /* 忽略 */ }
        }
        if (Date.now() - started > 5000) {
          done = true;
          return;
        }
        window.setTimeout(find, 150);
      };
      find();
    }

    // ────────────────────────────────────────────────────────────────────
    // 会话读取浮窗骨架（dsh-notes-panel / dsh-skill-panel 共用）
    // ────────────────────────────────────────────────────────────────────
    var POLL_MS = 4000;

    /**
     * 会话 id 桥。
     *
     * overlay 是 root 作用域，拿不到 session；所以另有插件在
     * conversation.session.header.utilities（session 作用域）注册 SessionBridge，
     * 把 props.sessionId 发布给同模块的浮窗。每个浮窗各建一个桥。
     */
    function createSessionBridge() {
      var ref = { id: null, listeners: new Set() };

      function publish(id) {
        if (ref.id === id) return;
        ref.id = id;
        ref.listeners.forEach(function (fn) { fn(id); });
      }

      function useCurrentSession() {
        var pair = useState(ref.id);
        var id = pair[0];
        var setId = pair[1];
        useEffect(function () {
          ref.listeners.add(setId);
          return function () { ref.listeners.delete(setId); };
        }, []);
        return id;
      }

      /** 不渲染任何东西，只把当前会话 id 交出去。 */
      function SessionBridge(props) {
        var sessionId = props.sessionId;
        useEffect(function () {
          if (sessionId !== undefined && sessionId !== null) publish(sessionId);
        }, [sessionId]);
        return null;
      }

      return { publish: publish, useCurrentSession: useCurrentSession, SessionBridge: SessionBridge };
    }

    /** 相对时间：刚刚 / N 分钟前 / 当天时刻 / 昨天 / 月-日。 */
    function fmtRelative(ts) {
      var value = Number(ts);
      if (!isFinite(value) || value <= 0) return '';
      var diff = Date.now() - value;
      if (diff < 60000) return '刚刚';
      if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
      var date = new Date(value);
      var pad = function (n) { return String(n).padStart(2, '0'); };
      var now = new Date();
      if (now.toDateString() === date.toDateString()) {
        return pad(date.getHours()) + ':' + pad(date.getMinutes());
      }
      var yesterday = new Date(now.getTime() - 86400000);
      if (yesterday.toDateString() === date.toDateString()) return '昨天';
      return (date.getMonth() + 1) + '-' + pad(date.getDate());
    }

    /** 读一次「本会话读取记录」路由；payload.ok 必须为 true。 */
    function fetchReads(route, sessionId) {
      return fetch(route + '?sessionId=' + encodeURIComponent(sessionId), {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
      })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        })
        .then(function (payload) {
          if (payload === null || typeof payload !== 'object' || payload.ok !== true) {
            throw new Error(payload && payload.error ? String(payload.error) : '读取失败');
          }
          return payload;
        });
    }

    /**
     * 当前会话的读取记录：首次拉取 + 每 4 秒轮询（页面可见时才拉）。
     *
     * @param settings.route      宿主路由，如 /dsh-notes-panel/reads
     * @param settings.sessionId  会话 id
     * @param settings.initial    () => 初始 state
     * @param settings.map        (payload) => 下一次完整 state
     * @returns 最新 state
     */
    function useSessionReads(settings) {
      var options = settings || {};
      var route = options.route;
      var sessionId = options.sessionId;
      var map = typeof options.map === 'function' ? options.map : function (payload) { return payload; };
      var initial = typeof options.initial === 'function' ? options.initial() : { loading: true, error: '' };
      var pair = useState(initial);
      var state = pair[0];
      var setState = pair[1];
      var mapRef = useRef(map);
      mapRef.current = map;

      useEffect(function () {
        if (sessionId === undefined || sessionId === null) return undefined;
        var alive = true;
        var load = function () {
          fetchReads(route, sessionId)
            .then(function (payload) {
              if (!alive) return;
              setState(mapRef.current(payload));
            })
            .catch(function (error) {
              if (!alive) return;
              setState(function (previous) {
                var next = {};
                Object.keys(previous).forEach(function (key) { next[key] = previous[key]; });
                next.loading = false;
                next.error = String(error && error.message ? error.message : error);
                return next;
              });
            });
        };
        load();
        var timer = window.setInterval(function () {
          if (document.visibilityState === 'visible') load();
        }, POLL_MS);
        return function () {
          alive = false;
          window.clearInterval(timer);
        };
      }, [sessionId, route]);

      return state;
    }

    /**
     * 读取记录列表的样式模板：胶囊圆点、分组、行、展开记录。
     *
     * @param prefix  类名前缀，如 dsnp / dssp
     * @param options.readEmpty  是否加「没有对话信息」提示的样式，默认 true
     */
    function readsCss(prefix, options) {
      var settings = options || {};
      var p = '.' + prefix + '_';
      var rules = [
        p + 'dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-static-neutral-300,#d4d4d4);flex:none;}',
        p + 'dot[data-live]{background:var(--dsw-static-green-500,#22c55e);}',
        p + 'count{font-variant-numeric:tabular-nums;font-weight:500;}',
        p + 'list{overflow:auto;padding:4px;flex:1;}',
        p + 'group{margin:2px 0;}',
        p + 'groupHead{display:flex;align-items:center;gap:6px;width:100%;padding:6px 10px;border-radius:var(--dsui-r-cell);border:0;background:none;font:inherit;font-size:11px;font-weight:600;color:var(--dsui-text-muted);text-align:left;cursor:pointer;}',
        p + 'groupHead:hover{background:var(--dsui-hover);color:var(--dsui-text);}',
        p + 'caret{width:10px;font-size:10px;line-height:1;text-align:center;color:var(--dsui-text-weak);transition:transform var(--dsui-dur-fast) var(--dsui-ease);}',
        p + 'group[data-collapsed="1"] ' + p + 'caret{transform:rotate(-90deg);}',
        p + 'group[data-collapsed="1"] ' + p + 'groupBody{display:none;}',
        p + 'groupName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        p + 'item{display:flex;align-items:baseline;gap:8px;width:100%;padding:6px 10px 6px 14px;border:0;background:none;font:inherit;text-align:left;border-radius:var(--dsui-r-cell);cursor:pointer;transition:background var(--dsui-dur-fast) var(--dsui-ease);}',
        p + 'item:hover{background:var(--dsui-hover);}',
        p + 'rowWrap{margin:0;}',
        p + 'itemCaret{flex:none;width:10px;text-align:center;color:var(--dsui-text-weak);font-size:10px;line-height:1;}',
        p + 'name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsui-text);}',
        p + 'badge{flex:none;min-width:18px;height:16px;padding:0 5px;border-radius:999px;background:var(--dsui-hover);color:var(--dsui-text-muted);font-size:10px;line-height:16px;text-align:center;font-weight:500;font-variant-numeric:tabular-nums;}',
        p + 'reads{display:flex;flex-direction:column;gap:1px;margin:1px 0 6px 18px;padding-left:8px;border-left:1px solid var(--dsui-hairline);}',
        p + 'read{display:flex;align-items:baseline;gap:8px;width:100%;padding:4px 8px;border:0;background:none;border-radius:var(--dsui-r-cell);font:inherit;text-align:left;cursor:pointer;}',
        p + 'read:hover{background:var(--dsui-hover);}',
        p + 'readTurn{flex:none;color:var(--dsui-text-muted);font-size:10px;font-variant-numeric:tabular-nums;}',
        p + 'readPrompt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsui-text);font-size:11px;}',
        p + 'readTime{flex:none;color:var(--dsui-text-weak);font-size:10px;}',
        p + 'empty{margin:8px 12px;padding:16px 12px;border:1px dashed var(--dsui-border-strong);border-radius:var(--dsui-r-control);background:var(--dsui-surface-alt);color:var(--dsui-text-muted);font-size:12px;text-align:center;}',
        p + 'err{padding:8px 12px;color:var(--dsw-static-red-600,#ec1313);font-size:12px;}',
      ];
      if (settings.readEmpty !== false) {
        rules.push(p + 'readEmpty{margin:2px 0 8px 18px;padding-left:8px;border-left:1px solid var(--dsui-hairline);color:var(--dsui-text-weak);font-size:10px;line-height:1.6;}');
      }
      return rules.join('');
    }

    /**
     * 读取记录列表：分组可折叠，行可展开成「第 N 轮 + 提示词 + 时间」，点记录跳转。
     *
     * @param settings.prefix       类名前缀，需与 readsCss 一致
     * @param settings.groups       [{ id, label, rows: [{ key, name, title, times, reads }] }]
     * @param settings.collapsed    分组折叠表
     * @param settings.expanded     行展开表
     * @param settings.badge        'always'（总是显示次数）| 'multi'（超过 1 次才显示）
     * @param settings.badgeTitle   (row) => 徽标的 title
     * @param settings.emptyReadText 展开后没有记录时显示的文字；不传则不显示
     * @param settings.onToggleGroup / onToggleRow / onJump
     */
    function SessionReadsList(settings) {
      var props = settings || {};
      var prefix = typeof props.prefix === 'string' && props.prefix !== '' ? props.prefix : 'dsui';
      var p = prefix + '_';
      var groups = Array.isArray(props.groups) ? props.groups : [];
      var collapsed = props.collapsed || {};
      var expanded = props.expanded || {};
      var badgeMode = props.badge === 'multi' ? 'multi' : 'always';
      var badgeTitle = typeof props.badgeTitle === 'function' ? props.badgeTitle : null;
      var emptyReadText = typeof props.emptyReadText === 'string' ? props.emptyReadText : null;
      var onToggleGroup = typeof props.onToggleGroup === 'function' ? props.onToggleGroup : function () {};
      var onToggleRow = typeof props.onToggleRow === 'function' ? props.onToggleRow : function () {};
      var onJump = typeof props.onJump === 'function' ? props.onJump : function () {};

      return jsx('div', {
        className: p + 'list',
        children: groups.map(function (group) {
          var isCollapsed = collapsed[group.id] === true;
          return jsxs('div', {
            className: p + 'group',
            'data-collapsed': isCollapsed ? '1' : undefined,
            children: [
              jsxs('button', {
                className: p + 'groupHead',
                type: 'button',
                'aria-expanded': isCollapsed ? 'false' : 'true',
                onClick: function () { onToggleGroup(group.id); },
                children: [
                  jsx('span', { className: p + 'caret', children: '▾' }, 'caret'),
                  jsx('span', { className: p + 'groupName', title: group.label, children: group.label }, 'name'),
                ],
              }, 'head'),
              jsx('div', {
                className: p + 'groupBody',
                children: group.rows.map(function (row, rowIndex) {
                  var isExpanded = expanded[row.key] === true;
                  var hasReads = Array.isArray(row.reads) && row.reads.length > 0;
                  var showBadge = badgeMode === 'always' || Number(row.times) > 1;
                  return jsxs('div', {
                    className: p + 'rowWrap',
                    children: [
                      jsxs('button', {
                        className: p + 'item',
                        type: 'button',
                        title: row.name || row.title,
                        'aria-expanded': isExpanded ? 'true' : 'false',
                        onClick: function () { onToggleRow(row.key); },
                        children: [
                          jsx('span', { className: p + 'name', children: row.title }, 'name'),
                          showBadge
                            ? jsx('span', {
                              className: p + 'badge',
                              title: badgeTitle !== null ? badgeTitle(row) : '×' + row.times,
                              children: '×' + row.times,
                            }, 'times')
                            : null,
                          jsx('span', { className: p + 'itemCaret', children: isExpanded ? '▾' : '▸' }, 'caret'),
                        ],
                      }, 'item'),
                      isExpanded && hasReads
                        ? jsx('div', {
                          className: p + 'reads',
                          children: row.reads.slice().reverse().map(function (read, readIndex) {
                            return jsxs('button', {
                              className: p + 'read',
                              type: 'button',
                              title: read.prompt || '',
                              onClick: function () { onJump(read); },
                              children: [
                                jsx('span', { className: p + 'readTurn', children: Number(read.turn) > 0 ? '第 ' + read.turn + ' 轮' : '本轮' }, 'turn'),
                                jsx('span', { className: p + 'readPrompt', children: read.prompt || '（无提示词）' }, 'prompt'),
                                jsx('span', { className: p + 'readTime', children: fmtRelative(read.at) }, 'time'),
                              ],
                            }, 'read-' + readIndex);
                          }),
                        }, 'reads')
                        : null,
                      isExpanded && !hasReads && emptyReadText !== null
                        ? jsx('div', { className: p + 'readEmpty', children: emptyReadText }, 'readEmpty')
                        : null,
                    ],
                  }, row.key + '-' + rowIndex);
                }),
              }, 'body'),
            ],
          }, group.id);
        }),
      }, 'list');
    }

    /** 幂等安装一份样式；组件卸载时移除自己装的那份。 */
    function installCss(ctx, id, css, label) {
      ctx.effect(function () {
        if (document.querySelector('style[data-plugin-css="' + id + '"]') !== null) {
          return function () {};
        }
        var style = document.createElement('style');
        style.dataset.pluginCss = id;
        style.textContent = css;
        document.head.appendChild(style);
        return function () {
          if (style.parentNode !== null) style.parentNode.removeChild(style);
        };
      }, label || 'dsh-plugin-ui: 样式');
    }

    // ────────────────────────────────────────────────────────────────────
    // 组件
    // ────────────────────────────────────────────────────────────────────

    /**
     * 可拖动胶囊浮窗。
     *
     * @param settings.open           是否展开卡片（由调用方持有）
     * @param settings.onOpenChange   (next: boolean) => void
     * @param settings.positionKey    localStorage 键；不同插件应各用一个
     * @param settings.initialPosition {x,y}、() => {x,y} 或省略（默认右下角）
     * @param settings.pill           胶囊内容
     * @param settings.children       卡片内容
     * @param settings.cardStyle      卡片容器样式（宽度、最大高度、内边距等）
     * @param settings.cardMaxHeight  判断向上/向下展开用的卡片高度上限
     * @param settings.closeOnOutside 点卡片外是否收起，默认 true
     * @param settings.closeOnEscape  按 Esc 是否收起，默认 true
     * @param settings.pillProps      追加到胶囊元素的属性（如 title）
     * @param settings.cardProps      追加到卡片元素的属性（如 aria-label）
     */
    function FloatingPanel(settings) {
      var props = settings || {};
      var open = props.open === true;
      var onOpenChange = typeof props.onOpenChange === 'function' ? props.onOpenChange : function () {};
      var positionKey = typeof props.positionKey === 'string' && props.positionKey !== ''
        ? props.positionKey
        : DEFAULT_POSITION_KEY;
      var cardMaxHeight = Number(props.cardMaxHeight) > 0 ? Number(props.cardMaxHeight) : DEFAULT_CARD_MAX_HEIGHT;
      var closeOnOutside = props.closeOnOutside !== false;
      var closeOnEscape = props.closeOnEscape !== false;
      var pillProps = props.pillProps || {};
      var cardProps = props.cardProps || {};

      var rootRef = useRef(null);
      var dragRef = useRef(null);
      var positionPair = useState(function () {
        return readPosition(positionKey, props.initialPosition);
      });
      var position = positionPair[0];
      var setPosition = positionPair[1];
      var draggingPair = useState(false);
      var dragging = draggingPair[0];
      var setDragging = draggingPair[1];
      var framePair = useState(0);
      var setFrame = framePair[1];

      // 卡片打开时：点击外部或 Esc 收起
      useEffect(function () {
        if (!open) return undefined;
        var onPointerDown = function (event) {
          var root = rootRef.current;
          if (root !== null && !root.contains(event.target)) onOpenChange(false);
        };
        var onKeyDown = function (event) {
          if (event.key === 'Escape') onOpenChange(false);
        };
        if (closeOnOutside) document.addEventListener('mousedown', onPointerDown, true);
        if (closeOnEscape) document.addEventListener('keydown', onKeyDown);
        return function () {
          document.removeEventListener('mousedown', onPointerDown, true);
          document.removeEventListener('keydown', onKeyDown);
        };
      }, [open, closeOnOutside, closeOnEscape, onOpenChange]);

      // 视口变化后把浮窗钳回可见范围，并重算卡片方向
      useEffect(function () {
        var onResize = function () {
          setPosition(function (current) {
            var root = rootRef.current;
            return clampPosition(
              current.x,
              current.y,
              root ? root.offsetWidth : 0,
              root ? root.offsetHeight : 0
            );
          });
          setFrame(function (value) { return value + 1; });
        };
        window.addEventListener('resize', onResize);
        return function () { window.removeEventListener('resize', onResize); };
      }, []);

      // 工作台点「重置位置」：清掉本浮窗记录的位置，回到默认坐标
      useEffect(function () {
        var onReset = function () {
          try {
            window.localStorage.removeItem(positionKey);
          } catch (error) { /* 存储不可用：忽略 */ }
          setPosition(defaultPosition(props.initialPosition));
        };
        window.addEventListener(RESET_EVENT, onReset);
        return function () { window.removeEventListener(RESET_EVENT, onReset); };
      }, [positionKey]);

      var onPointerDown = function (event) {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        var root = rootRef.current;
        if (root === null) return;
        var rect = root.getBoundingClientRect();
        dragRef.current = {
          pointerId: event.pointerId,
          clientX: event.clientX,
          clientY: event.clientY,
          left: rect.left,
          top: rect.top,
          moved: false
        };
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch (error) { /* 捕获失败仍可拖动 */ }
      };

      var onPointerMove = function (event) {
        var drag = dragRef.current;
        if (drag === null || drag.pointerId !== event.pointerId) return;
        var dx = event.clientX - drag.clientX;
        var dy = event.clientY - drag.clientY;
        if (!drag.moved) {
          if (Math.abs(dx) + Math.abs(dy) <= DRAG_THRESHOLD) return;
          drag.moved = true;
          setDragging(true);
        }
        var root = rootRef.current;
        setPosition(clampPosition(
          drag.left + dx,
          drag.top + dy,
          root ? root.offsetWidth : 0,
          root ? root.offsetHeight : 0
        ));
      };

      var onPointerUp = function (event) {
        var drag = dragRef.current;
        if (drag === null || drag.pointerId !== event.pointerId) return;
        dragRef.current = null;
        try {
          event.currentTarget.releasePointerCapture(event.pointerId);
        } catch (error) { /* 已释放 */ }
        if (drag.moved) {
          setDragging(false);
          setPosition(function (current) {
            writePosition(positionKey, current);
            return current;
          });
          return;
        }
        // 位移不达阈值 = 点击：开合卡片
        onOpenChange(!open);
      };

      var onPointerCancel = function () {
        dragRef.current = null;
        setDragging(false);
      };

      var rootClass = 'dsui_root' + (dragging ? ' dsui_root_dragging' : '');
      var rootStyle = { left: position.x + 'px', top: position.y + 'px' };

      var pillAttrs = Object.assign({
        className: 'dsui_pill',
        'data-open': open ? '1' : undefined
      }, pillProps);
      pillAttrs.onPointerDown = onPointerDown;
      pillAttrs.onPointerMove = onPointerMove;
      pillAttrs.onPointerUp = onPointerUp;
      pillAttrs.onPointerCancel = onPointerCancel;
      pillAttrs.children = props.pill;
      var pillNode = jsx('div', pillAttrs, 'pill');

      if (!open) {
        return jsx('div', { className: rootClass, style: rootStyle, ref: rootRef, children: pillNode }, 'closed');
      }

      // 下方剩余空间不够放大卡片时，翻到胶囊上方
      var flipUp = position.y + PILL_HEIGHT + cardMaxHeight > window.innerHeight;
      var cardAttrs = Object.assign({
        className: 'dsui_card' + (flipUp ? ' dsui_card_up' : '')
      }, cardProps);
      cardAttrs.style = Object.assign({}, props.cardStyle, cardProps.style);
      cardAttrs.children = props.children;
      var card = jsx('div', cardAttrs, 'card');

      return jsxs('div', { className: rootClass, style: rootStyle, ref: rootRef, children: [card, pillNode] }, 'open');
    }

    // ────────────────────────────────────────────────────────────────────
    // 装配
    // ────────────────────────────────────────────────────────────────────
    function apply(ctx) {
      ctx.effect(function () {
        if (document.querySelector('style[data-plugin-css="' + CSS_ID + '"]') !== null) {
          return function () {};
        }
        var style = document.createElement('style');
        style.dataset.plugin = 'dsh-plugin-ui';
        style.dataset.pluginCss = CSS_ID;
        style.textContent = CSS;
        document.head.appendChild(style);
        return function () {
          if (style.parentNode !== null) style.parentNode.removeChild(style);
        };
      }, 'dsh-plugin-ui: 样式');
    }
    return {
      FloatingPanel: FloatingPanel,
      readSettings: readSettings,
      writeSettings: writeSettings,
      resetPositions: resetPositions,
      useUiSetting: useUiSetting,
      locateTurn: locateTurn,
      createSessionBridge: createSessionBridge,
      fmtRelative: fmtRelative,
      fetchReads: fetchReads,
      useSessionReads: useSessionReads,
      readsCss: readsCss,
      SessionReadsList: SessionReadsList,
      installCss: installCss,
      apply: apply,
    };
    })();
