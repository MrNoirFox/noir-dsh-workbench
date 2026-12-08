// ── 笔记浮窗（原 dsh-notes-panel 浏览器半）──
var notesPanel = (function (ui) {
    var react = require('react');
    var jsxRuntime = require('react/jsx-runtime');
    var jsx = jsxRuntime.jsx;
    var useState = react.useState;
    var FloatingPanel = ui.FloatingPanel;
    var SessionReadsList = ui.SessionReadsList;

    var ROUTE_READS = '/noir-dsh-workbench/notes/reads';
    var POSITION_KEY = 'noir-dsh-workbench:position:notes';
    var CSS_ID = 'dsh-notes-panel-style';
    var CSS = ui.readsCss('dsnp');

    var bridge = ui.createSessionBridge();
    var useCurrentSession = bridge.useCurrentSession;
    var SessionBridge = bridge.SessionBridge;

    /** 把 `分类/标题.md` 拆成分类与标题。 */
    function parseName(name) {
      var clean = String(name === undefined || name === null ? '' : name).replace(/\.md$/, '');
      var index = clean.lastIndexOf('/');
      if (index === -1) return { category: '未分类', title: clean };
      return { category: clean.slice(0, index), title: clean.slice(index + 1) };
    }

    /** 按分类分组，组的先后顺序取首次出现的顺序；组名用分类目录 _index.md 的中文名。 */
    function groupEntries(entries, categories) {
      var groups = [];
      var index = {};
      entries.forEach(function (entry) {
        var parsed = parseName(entry.name);
        var id = parsed.category;
        var group = index[id];
        if (group === undefined) {
          group = { id: id, label: categories[id] || id, rows: [] };
          index[id] = group;
          groups.push(group);
        }
        group.rows.push({
          key: String(entry.name || '') + '@' + String(entry.at || ''),
          name: String(entry.name || ''),
          title: parsed.title,
          times: Number(entry.count) || 1,
          reads: Array.isArray(entry.reads) ? entry.reads : [],
        });
      });
      return groups;
    }

    /** 宿主 payload → 组件 state。 */
    function mapPayload(payload) {
      return {
        entries: Array.isArray(payload.entries) ? payload.entries : [],
        categories: payload.categories !== null && typeof payload.categories === 'object' ? payload.categories : {},
        loading: false,
        error: '',
      };
    }

    function createWidget(ctx) {
      return function NotesPanel() {
        var visible = ui.useUiSetting('notes');
        var sessionId = useCurrentSession();
        var state = ui.useSessionReads({
          route: ROUTE_READS,
          sessionId: sessionId,
          initial: function () {
            return { entries: [], categories: {}, loading: true, error: '' };
          },
          map: mapPayload,
        });
        var openPair = useState(false);
        var open = openPair[0];
        var setOpen = openPair[1];
        var collapsedPair = useState({});
        var collapsed = collapsedPair[0];
        var setCollapsed = collapsedPair[1];
        var expandedPair = useState({});
        var expanded = expandedPair[0];
        var setExpanded = expandedPair[1];

        var toggleGroup = function (id) {
          setCollapsed(function (previous) {
            var next = {};
            Object.keys(previous).forEach(function (key) { next[key] = previous[key]; });
            next[id] = previous[id] !== true;
            return next;
          });
        };

        var toggleRow = function (key) {
          setExpanded(function (previous) {
            var next = {};
            Object.keys(previous).forEach(function (name) { next[name] = previous[name]; });
            next[key] = previous[key] !== true;
            return next;
          });
        };

        /** 打开本会话并定位到某次读取所在的轮次。 */
        var jumpToTurn = function (read) {
          var current = sessionId !== undefined && sessionId !== null ? String(sessionId) : '';
          try {
            var uiWorkspace = ctx !== undefined && ctx !== null && typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : null;
            if (uiWorkspace !== null && uiWorkspace !== undefined && typeof uiWorkspace.openSession === 'function' && current !== '') {
              uiWorkspace.openSession(current);
            }
          } catch { /* 工作区服务不可用时忽略 */ }
          var turn = Number(read.turn) || 0;
          if (turn > 0) ui.locateTurn(turn);
        };

        var entries = state.entries;
        var count = entries.length;
        var hasSession = sessionId !== undefined && sessionId !== null;
        var dotStyle = hasSession ? { 'data-live': '1' } : {};

        var body = null;
        if (!hasSession) {
          body = jsx('div', { className: 'dsnp_empty', children: '未检测到当前会话' }, 'empty');
        } else if (state.error !== '') {
          body = jsx('div', { className: 'dsnp_err', children: state.error }, 'error');
        } else if (state.loading) {
          body = jsx('div', { className: 'dsnp_empty', children: '读取中…' }, 'loading');
        } else if (count === 0) {
          body = jsx('div', { className: 'dsnp_empty', children: '本会话还没读过笔记' }, 'none');
        } else {
          body = jsx(SessionReadsList, {
            prefix: 'dsnp',
            groups: groupEntries(entries, state.categories),
            collapsed: collapsed,
            expanded: expanded,
            badge: 'multi',
            badgeTitle: function (row) { return '读取 ' + row.times + ' 次'; },
            emptyReadText: '旧版记录没有对话信息',
            onToggleGroup: toggleGroup,
            onToggleRow: toggleRow,
            onJump: jumpToTurn,
          }, 'list');
        }

        var pill = [
          jsx('span', { className: 'dsnp_dot', ...dotStyle, key: 'dot' }, 'dot'),
          jsx('span', { className: 'dsnp_count', children: '笔记 ' + (hasSession ? count : '—') }, 'count'),
        ];

        if (!visible) return null;

        return jsx(FloatingPanel, {
          open: open,
          onOpenChange: setOpen,
          positionKey: POSITION_KEY,
          initialPosition: { x: window.innerWidth - 200, y: window.innerHeight - 108 },
          pill: pill,
          children: body,
          cardStyle: {
            width: '300px',
            maxHeight: '348px',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          },
          cardMaxHeight: 348,
        }, 'widget');
      };
    }

    function apply(ctx) {
      ui.installCss(ctx, CSS_ID, CSS, 'dsh-notes-panel: 样式');

      var Widget = createWidget(ctx);

      ctx.slots.inject('conversation.session.header.utilities', function () {
        return ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'notes-panel-bridge',
          order: 999,
        }, SessionBridge);
      });

      ctx.slots.inject('shell.overlay', function () {
        return ctx.slots.register({
          name: 'shell.overlay',
          id: 'notes-panel',
          order: 40,
        }, Widget);
      });
    }
    return { apply: apply };
    })(ui);
