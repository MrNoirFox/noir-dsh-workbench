// ── Skill 浮窗（原 dsh-skill-panel 浏览器半）──
var skillPanel = (function (ui) {
    var react = require('react');
    var jsxRuntime = require('react/jsx-runtime');
    var jsx = jsxRuntime.jsx;
    var useState = react.useState;
    var FloatingPanel = ui.FloatingPanel;
    var SessionReadsList = ui.SessionReadsList;

    var ROUTE_READS = '/noir-dsh-workbench/skills/reads';
    var POSITION_KEY = 'noir-dsh-workbench:position:skill';
    var CSS_ID = 'dsh-skill-panel-style';
    var CSS = ui.readsCss('dssp', { readEmpty: false });
    var SOURCE_GROUPS = [
      { id: 'model', label: '模型加载' },
      { id: 'user', label: '用户主动' },
    ];

    var bridge = ui.createSessionBridge();
    var useCurrentSession = bridge.useCurrentSession;
    var SessionBridge = bridge.SessionBridge;

    /** 按「模型加载 / 用户主动」分组；同一 skill 两种来源都出现时各归一组。 */
    function groupEntries(entries) {
      var groups = [];
      SOURCE_GROUPS.forEach(function (definition) {
        var rows = [];
        entries.forEach(function (entry) {
          var reads = Array.isArray(entry.reads) ? entry.reads.filter(function (read) {
            return read.source === definition.id;
          }) : [];
          if (reads.length === 0) return;
          rows.push({
            key: definition.id + ':' + entry.name,
            name: entry.name,
            title: entry.name,
            times: reads.length,
            reads: reads,
          });
        });
        if (rows.length === 0) return;
        rows.sort(function (left, right) {
          var leftAt = left.reads.length > 0 ? Number(left.reads[left.reads.length - 1].at) || 0 : 0;
          var rightAt = right.reads.length > 0 ? Number(right.reads[right.reads.length - 1].at) || 0 : 0;
          return rightAt - leftAt;
        });
        groups.push({ id: definition.id, label: definition.label, rows: rows });
      });
      return groups;
    }

    /** 宿主 payload → 组件 state。 */
    function mapPayload(payload) {
      return {
        entries: Array.isArray(payload.entries) ? payload.entries : [],
        loading: false,
        error: '',
      };
    }

    function createWidget(ctx) {
      return function SkillPanel() {
        var visible = ui.useUiSetting('skill');
        var sessionId = useCurrentSession();
        var state = ui.useSessionReads({
          route: ROUTE_READS,
          sessionId: sessionId,
          initial: function () {
            return { entries: [], loading: true, error: '' };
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

        /** 打开本会话并定位到某次加载所在的轮次。 */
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
          body = jsx('div', { className: 'dssp_empty', children: '未检测到当前会话' }, 'empty');
        } else if (state.error !== '') {
          body = jsx('div', { className: 'dssp_err', children: state.error }, 'error');
        } else if (state.loading) {
          body = jsx('div', { className: 'dssp_empty', children: '读取中…' }, 'loading');
        } else if (count === 0) {
          body = jsx('div', { className: 'dssp_empty', children: '本会话还没加载过 skill' }, 'none');
        } else {
          body = jsx(SessionReadsList, {
            prefix: 'dssp',
            groups: groupEntries(entries),
            collapsed: collapsed,
            expanded: expanded,
            badge: 'always',
            badgeTitle: function (row) { return '加载 ' + row.times + ' 次'; },
            onToggleGroup: toggleGroup,
            onToggleRow: toggleRow,
            onJump: jumpToTurn,
          }, 'list');
        }

        var pill = [
          jsx('span', { className: 'dssp_dot', ...dotStyle, key: 'dot' }, 'dot'),
          jsx('span', { className: 'dssp_count', children: 'Skill ' + (hasSession ? count : '—') }, 'count'),
        ];

        if (!visible) return null;

        return jsx(FloatingPanel, {
          open: open,
          onOpenChange: setOpen,
          positionKey: POSITION_KEY,
          initialPosition: { x: window.innerWidth - 200, y: window.innerHeight - 156 },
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
      ui.installCss(ctx, CSS_ID, CSS, 'dsh-skill-panel: 样式');

      var Widget = createWidget(ctx);

      ctx.slots.inject('conversation.session.header.utilities', function () {
        return ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'skill-panel-bridge',
          order: 1000,
        }, SessionBridge);
      });

      ctx.slots.inject('shell.overlay', function () {
        return ctx.slots.register({
          name: 'shell.overlay',
          id: 'skill-panel',
          order: 41,
        }, Widget);
      });
    }
    return { apply: apply };
    })(ui);
