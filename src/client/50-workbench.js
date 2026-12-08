// ── 工作台（原 dsh-skill-workbench 浏览器半）──
var workbench = (function (ui) {
    var react = require('react');
    var jsxRuntime = require('react/jsx-runtime');
    var jsx = jsxRuntime.jsx;
    var jsxs = jsxRuntime.jsxs;
    var useState = react.useState;
    var useEffect = react.useEffect;
    var useLayoutEffect = react.useLayoutEffect;
    var useMemo = react.useMemo;
    var useRef = react.useRef;
    // @markdown-renderer
    // @html-sanitizer

    var ROUTE_STATE = '/noir-dsh-workbench/state';
    var ROUTE_NOTE = '/noir-dsh-workbench/note';
    var ROUTE_AGENTS_BODY = '/noir-dsh-workbench/agents-body';
    var ROUTE_STATS = '/noir-dsh-workbench/stats';
    /** 统计页的三档窗口：全部 / 今天 / 近 7 个自然日。 */
    var STATS_WINDOWS = [
      { value: 'all', label: '全部' },
      { value: 'day', label: '今天' },
      { value: 'week', label: '近 7 天' }
    ];
    /** 饼图段色：前 5 类 + 其他，明暗背景都可读。 */
    var PIE_COLORS = ['#4d6bfe', '#22c1a3', '#f5a524', '#a78bfa', '#f06a6a', '#94a3b8'];
    var PIE_OTHER_COLOR = '#94a3b8';
    /** 排行默认展示前 10 项，其余折叠。 */
    var RANK_LIMIT = 10;
    var PANEL_ID = 'skill-workbench';
    var PANEL_LABEL = '工作台';
    var BUILD_TAG = 'v27';
    /** 面板还没挂载时收到的外部跳转目标，挂载时取一次。 */
    var pendingTab = '';
    /** 面板还没挂载时收到的笔记定位目标（相对路径）。 */
    var pendingNote = '';

    // 分支树几何：照搬 bgm-assistant 的 branchMenu 常量
    var ROW = 32;
    var PAD = 5;
    var INDENT = 38;
    var TRUNK = 12;
    var RADIUS = 9;

    var rowY = function (k) { return PAD + k * ROW + ROW / 2; };
    var branchPath = function (k) {
      return 'M ' + TRUNK + ' ' + (rowY(k) - RADIUS) + ' A ' + RADIUS + ' ' + RADIUS + ' 0 0 0 ' + (TRUNK + RADIUS) + ' ' + rowY(k) + ' H ' + (INDENT - 8);
    };
    var reachPath = function (k) {
      return 'M ' + TRUNK + ' 0 V ' + (rowY(k) - RADIUS) + ' A ' + RADIUS + ' ' + RADIUS + ' 0 0 0 ' + (TRUNK + RADIUS) + ' ' + rowY(k) + ' H ' + (INDENT - 8);
    };
    var reachLength = function (k) {
      return rowY(k) - RADIUS + (Math.PI * RADIUS) / 2 + (INDENT - 8 - TRUNK - RADIUS);
    };

    // 按触发方式分两组：模型可自动触发 / 仅用户主动触发
    var TRIGGER_GROUPS = [
      { value: 'model', label: '模型可自动触发' },
      { value: 'user', label: '仅用户主动触发' }
    ];

    // ── 主题：只用 DSH alias token；强调色用 state-business-primary ──
    var T = {
      base: 'var(--dsw-alias-bg-base,#17191d)',
      surface: 'var(--dsw-alias-bg-layer-1,#1d2024)',
      card: 'var(--dsw-alias-card-fill,#26282d)',
      cardHover: 'var(--dsw-alias-card-fill-hover,#2c2f35)',
      hover: 'var(--dsw-alias-interactive-bg-hover,#ffffff0f)',
      active: 'var(--dsw-alias-interactive-bg-active,#ffffff1a)',
      line: 'var(--dsw-alias-border-l2,rgba(255,255,255,.16))',
      lineSoft: 'var(--dsw-alias-border-l1,rgba(255,255,255,.1))',
      lineStrong: 'var(--dsw-alias-border-l3,rgba(255,255,255,.22))',
      ink: 'var(--dsw-alias-label-primary,#e8eaed)',
      muted: 'var(--dsw-alias-label-secondary,#9aa0a6)',
      weak: 'var(--dsw-alias-label-tertiary,#7b8088)',
      accent: 'var(--dsw-alias-state-business-primary,#4d6bfe)',
      link: 'var(--dsw-alias-link,#4d6bfe)',
      code: 'var(--dsw-alias-markdown-code-block,#1a1c20)',
      error: 'var(--dsw-alias-state-error-primary,#e5484d)',
      warn: 'var(--dsw-alias-state-warn-primary,#d29922)',
      success: 'var(--dsw-alias-state-success-primary,#3fb950)',
      mono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
    };
    var accentSoft = 'color-mix(in srgb, ' + T.accent + ' 14%, transparent)';
    var accentLine = 'color-mix(in srgb, ' + T.accent + ' 34%, transparent)';
    var accentGlow = 'color-mix(in srgb, ' + T.accent + ' 55%, transparent)';
    var shadowCard = '0 1px 2px rgba(0,0,0,.06),0 18px 36px -28px rgba(0,0,0,.45)';
    var shadowFloat = '0 2px 4px rgba(0,0,0,.08),0 18px 36px -24px rgba(0,0,0,.5)';

    // 正文样式放进 Shadow DOM：宿主 CSS 不穿透；再对全部元素强制归零左缩进
    var MD_CSS = [
      ':host{display:block;color:' + T.ink + '}',
      '*{box-sizing:border-box;margin:0!important;padding:0!important;text-indent:0!important;transform:none!important}',
      '.md{max-width:84ch;color:' + T.ink + ';font-family:inherit;font-size:14px;line-height:1.95;word-break:break-word}',
      '.md h1,.md h2,.md h3,.md h4,.md h5,.md h6{margin:22px 0 10px!important;padding:0!important;color:' + T.ink + ';font-weight:600;line-height:1.4;letter-spacing:0!important;text-indent:0!important}',
      '.md h1{font-size:23px}.md h2{font-size:19px}.md h3{font-size:16px}.md h4{font-size:14px}',
      '.md h1:first-child,.md h2:first-child,.md h3:first-child{margin-top:0!important}',
      '.md p{margin:10px 0!important}',
      '.md ul,.md ol{margin:10px 0!important;padding-left:20px!important}',
      '.md li{margin:4px 0!important}',
      '.md a{color:' + T.link + ';text-decoration:none;border-bottom:1px solid ' + accentLine + '}',
      '.md a:hover{border-bottom-color:' + T.link + '}',
      '.md code{font-family:' + T.mono + ';font-size:12.5px}',
      '.md :not(pre)>code{padding:1px 5px!important;border:1px solid ' + T.lineSoft + ';border-radius:4px;background:' + T.code + ';color:' + T.ink + '}',
      '.md pre{margin:12px 0!important;padding:14px 16px!important;border:1px solid ' + T.lineSoft + ';border-radius:10px;overflow:auto;background:' + T.code + '}',
      '.md pre code{padding:0!important;font-size:12px;line-height:1.7}',
      '.md table{margin:12px 0!important;border-collapse:collapse;font-size:12.5px}',
      '.md th,.md td{padding:6px 11px!important;border:1px solid ' + T.line + ';text-align:left;vertical-align:top}',
      '.md th{background:' + T.card + ';color:' + T.ink + ';font-weight:600}',
      '.md blockquote{margin:12px 0!important;padding:2px 14px!important;border-left:3px solid ' + accentLine + ';color:' + T.muted + '}',
      '.md hr{margin:20px 0!important;border:none;border-top:1px solid ' + T.line + '}',
      '.md img{max-width:100%;height:auto}',
      '.md strong{color:' + T.ink + '}'
    ].join('\n');

    var CSS = [
      // 外壳与容器查询
      '.dswb_host,.dswb_host *,.dswb_host *::before,.dswb_host *::after{box-sizing:border-box}',
      '.dswb_host{height:100%;min-height:0;container-type:inline-size;display:flex;flex-direction:column}',
      '.dswb_root{flex:1;min-width:0;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) var(--dswb-side-width,292px);overflow:hidden;background:radial-gradient(1100px 560px at 18% -12%,' + accentSoft + ',transparent 60%),' + T.base + ';color:' + T.ink + ';font-family:inherit;line-height:1.72;transition:grid-template-columns .3s cubic-bezier(.23,1,.32,1)}',
      '.dswb_root[data-collapsed="1"]{--dswb-side-width:0px}',
      '.dswb_root :where(button){margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:inherit;cursor:pointer}',
      '.dswb_root button:focus-visible,.dswb_root tr:focus-visible{outline:2px solid ' + T.accent + ';outline-offset:2px}',

      // 右侧栏
      '.dswb_side{order:2;position:relative;z-index:2;display:flex;flex-direction:column;min-height:0;min-width:0;overflow:hidden;border-left:1px solid ' + T.line + ';background:' + T.surface + ';box-shadow:-16px 0 36px -24px rgba(0,0,0,.55);transition:opacity .2s ease}',
      '.dswb_root[data-collapsed="1"] .dswb_side{opacity:0;pointer-events:none}',
      '.dswb_sideTop{flex:none;display:flex;align-items:center;gap:6px;padding:10px 10px 6px 14px}',
      '.dswb_sideTitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:' + T.ink + ';font-size:13px;font-weight:600;letter-spacing:.01em}',
      '.dswb_iconBtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border:1px solid transparent;border-radius:7px;color:' + T.muted + '}',
      '.dswb_iconBtn:hover{background:' + T.hover + ';color:' + T.ink + '}',
      '.dswb_iconBtn:disabled{opacity:.4;cursor:default}',
      '.dswb_sideScroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:0 10px 8px}',

      // 分支树菜单
      '.dswb_tree{position:relative;display:flex;flex-direction:column;padding-left:12px}',
      '.dswb_tree::before{content:"";position:absolute;top:8px;bottom:0;left:0;width:2px;border-radius:1px;background:linear-gradient(to bottom,' + T.line + ' 0%,' + T.line + ' 55%,transparent 100%)}',
      '.dswb_section{display:flex;flex-direction:column}',
      '.dswb_head{display:block;width:100%;padding:8px 0;color:' + T.weak + ';font-size:12.5px;font-weight:500;text-align:left;transition:color .15s ease}',
      '.dswb_head:hover,.dswb_section[data-open] .dswb_head{color:' + T.ink + '}',
      '.dswb_foldBody{display:grid;grid-template-rows:0fr;transition:grid-template-rows .28s cubic-bezier(.23,1,.32,1)}',
      '.dswb_section[data-open] .dswb_foldBody{grid-template-rows:1fr}',
      '.dswb_fold{min-height:0;overflow:hidden}',
      '.dswb_treeBody{position:relative;padding:5px 0}',
      '.dswb_lines{position:absolute;top:0;left:0;opacity:0;pointer-events:none;transition:opacity .2s ease}',
      '.dswb_section[data-open] .dswb_lines{opacity:1}',
      '.dswb_base{fill:none;stroke:color-mix(in srgb,' + T.muted + ' 38%,transparent);stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}',
      '.dswb_reach{fill:none;stroke:' + T.accent + ';stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:var(--dash);stroke-dashoffset:var(--offset);transition:stroke-dashoffset .4s cubic-bezier(.23,1,.32,1)}',
      '.dswb_leaf{display:flex;align-items:center;width:100%;height:32px;padding:0 0 0 38px;border-radius:7px;color:' + T.muted + ';font-size:12px;text-align:left;transition:background .15s ease,color .15s ease}',
      '.dswb_leaf>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dswb_leaf:hover{background:' + T.hover + ';color:' + T.ink + '}',
      '.dswb_leaf[data-active]{color:' + T.accent + ';font-weight:600}',
      '.dswb_count{flex:none;margin-left:auto;padding-right:8px;color:' + T.weak + ';font-size:10px;font-weight:500}',
      '.dswb_count[data-tone="warn"]{color:' + T.warn + '}',
      '.dswb_count[data-tone="bad"]{color:' + T.error + '}',
      '.dswb_sideFoot{flex:none;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:10px 12px 12px;border-top:1px solid ' + T.lineSoft + ';color:' + T.weak + ';font-size:11.5px}',

      // 设置弹窗
      '.dswb_modalLayer{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.5)}',
      '.dswb_modal{display:flex;flex-direction:column;width:420px;max-width:100%;max-height:86%;padding:22px;border:1px solid ' + T.line + ';border-radius:16px;background:' + T.surface + ';box-shadow:' + shadowFloat + ';animation:dswbModalIn .15s cubic-bezier(.23,1,.32,1) both}',
      '@keyframes dswbModalIn{from{opacity:0;transform:scale(.98) translateY(4px)}to{opacity:1;transform:none}}',
      '@media (prefers-reduced-motion:reduce){.dswb_modal{animation:none}}',
      '.dswb_modalHead{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:18px}',
      '.dswb_modalTitle{margin:6px 0 0;color:' + T.ink + ';font-size:20px;line-height:1.35;font-weight:600;letter-spacing:-.01em}',
      '.dswb_modalBody{flex:1;min-height:0;overflow-y:auto}',
      '.dswb_setCard{padding:16px 18px;border:1px solid ' + T.line + ';border-radius:12px;background:' + T.card + '}',
      '.dswb_setHead{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:4px}',
      '.dswb_setTitle{color:' + T.weak + ';font-size:10px;font-weight:500;letter-spacing:.14em;text-transform:uppercase}',
      '.dswb_setRow{display:flex;align-items:center;justify-content:space-between;gap:12px;height:40px;border-top:1px solid ' + T.lineSoft + ';color:' + T.ink + ';font-size:13px}',
      '.dswb_setHead+.dswb_setRow{border-top:0}',
      '.dswb_switch{position:relative;flex:none;width:34px;height:20px;border:1px solid ' + T.line + ';border-radius:999px;background:' + T.weak + ';transition:background .15s ease,border-color .15s ease}',
      '.dswb_switch[data-on="1"]{background:' + T.accent + ';border-color:transparent}',
      '.dswb_switch::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;transition:transform .15s ease}',
      '.dswb_switch[data-on="1"]::after{transform:translateX(14px)}',
      '.dswb_resetBtn{height:26px;padding:0 10px;border:1px solid ' + T.line + ';border-radius:7px;background:' + T.surface + ';color:' + T.muted + ';font-size:11.5px;font-weight:500}',
      '.dswb_resetBtn:hover{color:' + T.ink + ';border-color:' + T.lineStrong + '}',
      '.dswb_setNotice{margin-top:10px;color:' + T.success + ';font-size:11.5px;line-height:1.6}',
      '.dswb_modalFoot{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;padding-top:16px;border-top:1px solid ' + T.lineSoft + '}',
      '.dswb_expand{position:absolute;top:12px;right:12px;z-index:6;display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 13px;border:1px solid ' + T.line + ';border-radius:999px;background:' + T.surface + ';color:' + T.muted + ';font-size:12px;box-shadow:' + shadowFloat + '}',
      '.dswb_expand:hover{color:' + T.ink + ';border-color:' + T.lineStrong + '}',

      // 主列
      '.dswb_main{order:1;position:relative;display:flex;flex-direction:column;min-width:0;min-height:0}',
      '.dswb_topbar{position:absolute;top:12px;left:0;right:0;z-index:5;display:flex;align-items:center;justify-content:center;gap:10px;pointer-events:none}',
      '.dswb_topbar>*{pointer-events:auto}',
      '.dswb_content{flex:1;min-height:0;overflow-y:auto;padding:74px 52px 90px}',
      '.dswb_wrap{max-width:1040px;margin:0 auto}',

      // 橡皮分段
      '.dswb_rs{position:relative;display:inline-grid;grid-auto-flow:column;padding:4px;border:1px solid ' + T.line + ';border-radius:12px;background:' + T.surface + ';box-shadow:' + shadowFloat + '}',
      '.dswb_rsItem{position:relative;z-index:1;height:32px;padding:0 22px;border-radius:9px;color:' + T.muted + ';font-size:12.5px;font-weight:500;transition:color .18s ease}',
      '.dswb_rsItem[data-on]{color:' + T.ink + '}',
      '.dswb_rsThumb{position:absolute;top:4px;height:32px;border-radius:9px;background:linear-gradient(180deg,' + T.cardHover + ',' + T.card + ');box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 2px 6px rgba(0,0,0,.22),0 12px 26px -14px ' + accentGlow + '}',
      '.dswb_refresh{flex:none;height:24px;padding:0 9px;border:1px solid ' + T.line + ';border-radius:6px;background:' + T.surface + ';color:' + T.muted + ';font-size:11px;font-weight:500;white-space:nowrap}',
      '.dswb_refresh:hover:not(:disabled){border-color:' + T.lineStrong + ';color:' + T.ink + '}',
      '.dswb_refresh:disabled{color:' + T.weak + ';cursor:default}',

      // 详情
      '.dswb_crumb{color:' + T.weak + ';font-size:10px;font-weight:500;letter-spacing:.12em;text-transform:uppercase}',
      '.dswb_crumb i{color:' + T.accent + ';font-style:normal}',
      '.dswb_ver{margin-left:8px;color:' + T.weak + ';font-size:9px;font-weight:500;letter-spacing:.06em;opacity:.7}',
      '.dswb_title{margin:12px 0 2px;color:' + T.ink + ';font-size:28px;line-height:1.3;font-weight:600;letter-spacing:-.03em;word-break:break-word}',
      '.dswb_info{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin:14px 0 20px}',
      '.dswb_infoBlock{margin:0;padding:16px 18px}',
      '.dswb_infoBlock dt{margin-bottom:9px;color:var(--dsw-alias-label-tertiary,#7b8088);font-size:10px;font-weight:500;letter-spacing:.14em;text-transform:uppercase}',
      '.dswb_infoBlock dd{margin:0;color:' + T.ink + ';font-size:13px;line-height:1.7;word-break:break-word}',
      '.dswb_flagLine{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px;line-height:1.6}',
      '.dswb_callTag{display:inline-flex;align-items:center;height:22px;padding:0 10px;border:1px solid transparent;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap}',
      '.dswb_callTag[data-tone="good"]{background:color-mix(in srgb,' + T.success + ' 12%,transparent);border-color:color-mix(in srgb,' + T.success + ' 45%,transparent);color:' + T.success + '}',
      '.dswb_callTag[data-tone="warn"]{background:color-mix(in srgb,' + T.warn + ' 12%,transparent);border-color:color-mix(in srgb,' + T.warn + ' 45%,transparent);color:' + T.warn + '}',
      '.dswb_callTag[data-tone="bad"]{background:color-mix(in srgb,' + T.error + ' 10%,transparent);border-color:color-mix(in srgb,' + T.error + ' 45%,transparent);color:' + T.error + '}',
      '.dswb_tag{display:inline-flex;align-items:center;height:19px;padding:0 6px;border:1px solid ' + T.line + ';border-radius:4px;color:' + T.muted + ';font-size:10px;font-weight:500;white-space:nowrap}',
      '.dswb_tag[data-tone="accent"]{border-color:' + accentLine + ';background:' + accentSoft + ';color:' + T.accent + ';font-weight:600}',
      '.dswb_tag[data-tone="bad"]{border-color:color-mix(in srgb,' + T.error + ' 55%,transparent);color:' + T.error + '}',
      '.dswb_tag[data-tone="warn"]{border-color:color-mix(in srgb,' + T.warn + ' 55%,transparent);color:' + T.warn + '}',
      '.dswb_errorBlock{margin:0 0 16px;padding:10px 12px;border:1px solid color-mix(in srgb,' + T.error + ' 55%,transparent);border-radius:8px;background:color-mix(in srgb,' + T.error + ' 8%,transparent);color:' + T.error + ';font-size:12px;line-height:1.7;white-space:normal;word-break:break-word}',

      // 卡片
      '.dswb_card{border:1px solid ' + T.line + ';border-radius:16px;background:' + T.card + ';box-shadow:' + shadowCard + ';transition:transform .28s cubic-bezier(.23,1,.32,1),box-shadow .28s ease,border-color .2s ease,background .2s ease}',
      '.dswb_lift:hover{transform:translateY(-2px);border-color:' + T.lineStrong + ';background:' + T.cardHover + ';box-shadow:0 4px 10px rgba(0,0,0,.1),0 26px 44px -28px ' + accentGlow + '}',

      // 正文纸卡
      '.dswb_paper{padding:30px 34px}',
      '.dswb_paperHead{display:flex;align-items:baseline;justify-content:space-between;gap:14px;padding-bottom:14px;margin-bottom:20px;border-bottom:1px dashed ' + T.line + '}',
      '.dswb_paperTitle{color:' + T.ink + ';font-size:13px;font-weight:600;letter-spacing:.02em}',
      '.dswb_paperPath{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:' + T.weak + ';font-family:' + T.mono + ';font-size:10.5px}',
      '.dswb_mdHost{display:block;min-height:1px}',

      // 状态与空态
      '.dswb_state{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:50vh;padding:40px 24px;border:1px dashed ' + T.lineStrong + ';border-radius:18px;background:' + T.card + ';color:' + T.weak + ';text-align:center;font-size:12px}',
      '.dswb_state[data-tone="error"]{border-color:color-mix(in srgb,' + T.error + ' 55%,transparent)}',
      '.dswb_stateTitle{color:' + T.ink + ';font-size:15px;font-weight:600}',
      '.dswb_stateText{max-width:56ch;line-height:1.7;word-break:break-word}',
      '.dswb_retry{margin-top:4px;height:32px;padding:0 16px;border:1px solid ' + T.line + ';border-radius:8px;background:' + T.surface + ';color:' + T.ink + ';font-size:12px}',
      '.dswb_retry:hover{border-color:' + T.lineStrong + '}',

      // 统计页
      '.dswb_statsNav{display:flex;flex-direction:column;gap:2px;padding:4px 0}',
      '.dswb_navItem{display:flex;align-items:center;gap:9px;width:100%;height:36px;padding:0 11px;border-radius:8px;color:' + T.muted + ';font-size:12.5px;text-align:left}',
      '.dswb_navItem:hover{background:' + T.hover + ';color:' + T.ink + '}',
      '.dswb_navItem[data-on]{background:' + accentSoft + ';color:' + T.accent + ';font-weight:600}',
      '.dswb_navDot{flex:none;width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.75}',
      '.dswb_hero{display:flex;align-items:center;gap:22px;padding:4px 2px 20px}',
      '.dswb_heroMain{display:flex;flex-direction:column;gap:4px}',
      '.dswb_heroLabel{color:' + T.weak + ';font-size:10px;font-weight:500;letter-spacing:.12em;text-transform:uppercase}',
      '.dswb_heroValueRow{display:flex;align-items:baseline;gap:7px}',
      '.dswb_heroValue{color:' + T.ink + ';font-size:44px;font-weight:600;letter-spacing:-.035em;line-height:1;font-variant-numeric:tabular-nums}',
      '.dswb_heroUnit{color:' + T.weak + ';font-size:11px}',
      '.dswb_heroSide{display:flex;flex-direction:column;gap:6px;padding-left:20px;border-left:1px solid ' + T.lineSoft + '}',
      '.dswb_heroRow{display:flex;align-items:baseline;gap:8px;font-size:11px;color:' + T.muted + '}',
      '.dswb_heroRow b{color:' + T.ink + ';font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}',
      '.dswb_statsPanel{padding:22px 24px}',
      '.dswb_ovGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:16px}',
      '.dswb_ovHead{display:flex;align-items:baseline;justify-content:space-between;gap:12px;width:100%}',
      '.dswb_ovTitle{color:' + T.ink + ';font-size:13.5px;font-weight:600}',
      '.dswb_ovTotal{color:' + T.weak + ';font-size:11px}',
      '.dswb_ovTotal b{color:' + T.ink + ';font-size:17px;font-weight:600;font-variant-numeric:tabular-nums}',
      '.dswb_ovBody{display:flex;align-items:center;gap:20px;margin-top:14px;min-width:0}',
      '.dswb_ring{flex:none}',
      '.dswb_legend{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;margin-top:4px}',
      '.dswb_legendRow{display:flex;align-items:center;gap:8px;min-width:0;font-size:12px;color:' + T.ink + '}',
      '.dswb_legendDot{flex:none;width:9px;height:9px;border-radius:3px}',
      '.dswb_legendName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dswb_legendCount{color:' + T.muted + ';font-variant-numeric:tabular-nums}',
      '.dswb_legendPct{width:48px;text-align:right;color:' + T.weak + ';font-variant-numeric:tabular-nums}',
      '.dswb_rankGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:16px}',
      '.dswb_rankCard{padding:20px 22px}',
      '.dswb_rankHead{display:flex;align-items:baseline;justify-content:space-between;gap:12px}',
      '.dswb_rankTitle{color:' + T.ink + ';font-size:14px;font-weight:600}',
      '.dswb_cardBadge{color:' + T.weak + ';font-size:11px}',
      '.dswb_rankTable{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}',
      '.dswb_rankTable th{padding:7px 8px;color:' + T.weak + ';font-weight:500;text-align:left;border-bottom:1px solid ' + T.lineSoft + '}',
      '.dswb_rankTable th:first-child{width:38%}',
      '.dswb_rankTable td{padding:7px 8px;border-bottom:1px solid ' + T.lineSoft + '}',
      '.dswb_rankTable tr:last-child td{border-bottom:0}',
      '.dswb_rankTable .dswb_num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.dswb_rankName{max-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:' + T.ink + '}',
      '.dswb_barCell{width:34%}',
      '.dswb_bar{height:6px;border-radius:3px;background:' + T.lineSoft + ';overflow:hidden}',
      '.dswb_bar i{display:block;height:100%;border-radius:3px;background:' + T.accent + '}',
      '.dswb_rankToggle{display:block;width:100%;margin-top:10px;padding:7px 0;border:1px solid ' + T.line + ';border-radius:8px;background:' + T.surface + ';color:' + T.muted + ';font-size:11.5px;text-align:center}',
      '.dswb_rankToggle:hover{color:' + T.ink + ';border-color:' + T.lineStrong + '}',
      '.dswb_statsEmpty{padding:18px;text-align:center;color:' + T.weak + ';font-size:12px}',
      '@container (max-width:860px){.dswb_ovGrid{grid-template-columns:1fr}.dswb_rankGrid{grid-template-columns:1fr}.dswb_hero{gap:16px}.dswb_heroValue{font-size:36px}}',

      // 窄容器
      '@container (max-width:860px){.dswb_root{--dswb-side-width:232px}.dswb_content{padding:74px 24px 60px}.dswb_paper{padding:22px 20px}}',
      '@container (max-width:620px){.dswb_root{--dswb-side-width:196px}.dswb_content{padding:66px 16px 48px}.dswb_topbar{gap:6px}.dswb_rsItem{padding:0 14px}.dswb_ovBody{flex-direction:column;align-items:stretch}.dswb_legend{width:100%}}'
    ].join('\n');

    // ── 小工具 ──
    function textOf(value) {
      return value === undefined || value === null ? '' : String(value);
    }

    function errorText(error) {
      if (error instanceof Error && error.message) return error.message;
      return textOf(error) || '未知错误';
    }

    function escapeHtml(value) {
      return String(value).replace(/[&<>"']/g, function (ch) {
        if (ch === '&') return '&amp;';
        if (ch === '<') return '&lt;';
        if (ch === '>') return '&gt;';
        if (ch === '"') return '&quot;';
        return '&#39;';
      });
    }

    /** 字节数转人读大小：0 与非法值返回空串，叶子行不显示尾巴。 */
    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !isFinite(bytes) || bytes <= 0) return '';
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
      return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + ' MB';
    }

    /** 毫秒时间戳转 `YYYY-MM-DD HH:mm`，供 AGENTS 的修改时间用。 */
    function formatTime(value) {
      if (typeof value !== 'number' || !isFinite(value) || value <= 0) return '';
      var date = new Date(value);
      if (isNaN(date.getTime())) return '';
      var pad = function (number) { return number < 10 ? '0' + number : String(number); };
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
        + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
    }

    /** 只做 Markdown 解析；消毒与 DOM 构建在 MarkdownBody 里完成。 */
    function renderMarkdown(body) {
      var source = typeof body === 'string' ? body : '';
      if (source.trim() === '') return '';
      if (marked && typeof marked.parse === 'function') {
        try {
          var output = marked.parse(source, { gfm: true, breaks: false });
          if (typeof window !== 'undefined') {
            window.__dswbDebug = { body: source, html: output };
          }
          return output;
        } catch (error) {
          return '<p>' + escapeHtml('正文渲染失败：' + errorText(error)) + '</p>';
        }
      }
      return '<pre>' + escapeHtml(source) + '</pre>';
    }

    /** 把列表项里嵌套的列表与结构性块提升到列表外，消掉逐层缩进；列表项自身的段落不动。 */
    function flattenMarkdown(root) {
      var selector = [
        'li > ul', 'li > ol',
        'li > h1', 'li > h2', 'li > h3', 'li > h4', 'li > h5', 'li > h6',
        'li > table', 'li > pre',
        'ul > :not(li)', 'ol > :not(li)'
      ].join(', ');
      var guard = 0;
      while (guard < 60) {
        guard += 1;
        var candidates = Array.prototype.slice.call(root.querySelectorAll(selector));
        if (candidates.length === 0) break;
        var groups = new Map();
        candidates.forEach(function (node) {
          var holder = node.parentNode;
          if (holder === null) return;
          var list = holder.tagName === 'LI' ? holder.parentNode : holder;
          if (list === null || list.parentNode === null) return;
          if (!groups.has(list)) groups.set(list, []);
          groups.get(list).push(node);
        });
        if (groups.size === 0) break;
        groups.forEach(function (nodes, list) {
          var anchor = list.nextSibling;
          nodes.forEach(function (node) {
            list.parentNode.insertBefore(node, anchor);
          });
        });
      }
    }

    /** 消毒后直接构建 DOM 节点，并压平嵌套列表。 */
    function buildMarkdownElement(html) {
      var wrapper = document.createElement('div');
      wrapper.className = 'md';
      var sanitized = null;
      if (purify && typeof purify.sanitize === 'function') {
        try {
          sanitized = purify.sanitize(html, {
            RETURN_DOM_FRAGMENT: true,
            USE_PROFILES: { html: true },
            ADD_ATTR: ['target', 'rel'],
            FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed'],
            FORBID_ATTR: ['style']
          });
        } catch (error) {
          sanitized = null;
        }
      }
      if (sanitized === null) {
        var pre = document.createElement('pre');
        pre.textContent = html;
        wrapper.appendChild(pre);
        return wrapper;
      }
      if (sanitized.nodeType === 11) {
        wrapper.appendChild(sanitized);
      } else if (sanitized.nodeType === 1) {
        // 某些 DOMPurify 版本返回 body 元素：搬子节点，别把 body 嵌进 div
        while (sanitized.firstChild !== null) wrapper.appendChild(sanitized.firstChild);
      } else {
        wrapper.appendChild(document.createTextNode(String(sanitized)));
      }
      flattenMarkdown(wrapper);
      return wrapper;
    }

    function skillKey(skill) {
      return textOf(skill.path) !== '' ? skill.path : skill.name;
    }

    /** 叶子：只显示名字，行尾不再挂触发面标记 */
    function leafOf(skill) {
      return { value: skillKey(skill), label: skill.name, trailing: null };
    }

    /** 按触发方式分组：模型可自动触发 / 仅用户主动触发 */
    function sectionsOf(skills) {
      var buckets = { model: [], user: [] };
      skills.forEach(function (skill) {
        var modelAuto = skill.disableModelInvocation !== true;
        buckets[modelAuto ? 'model' : 'user'].push(leafOf(skill));
      });
      return TRIGGER_GROUPS
        .map(function (group) {
          return { value: group.value, label: group.label, children: buckets[group.value] };
        })
        .filter(function (section) { return section.children.length > 0; });
    }

    /** 笔记的稳定键：相对路径，跨分类唯一 */
    function noteKey(note) {
      return 'note:' + textOf(note.rel);
    }

    /** 笔记显示名：分类用 _index.md 的中文名，缺省退回目录 id；_index 显示为「索引」。 */
    function noteDisplayName(rel, layers) {
      var value = textOf(rel);
      var slash = value.lastIndexOf('/');
      if (slash === -1) return value;
      var dir = value.slice(0, slash);
      var title = value.slice(slash + 1);
      var label = dir;
      for (var index = 0; index < layers.length; index += 1) {
        if (textOf(layers[index].id) === dir) {
          label = textOf(layers[index].name) || dir;
          break;
        }
      }
      if (title === '_index') title = '索引';
      return label + ' / ' + title;
    }

    /** 笔记叶子 */
    function leafOfNote(note) {
      return { value: noteKey(note), label: note.name, trailing: null };
    }

    /** 按笔记所在层分组：每层用 _index.md 的名字，子层拼成「分类 › 子类 › …」 */
    function sectionsOfNotes(notes, categories, layers) {
      var orderOf = new Map();
      var topLabel = new Map();
      categories.forEach(function (category) {
        orderOf.set(category.id, category.order || 0);
        topLabel.set(category.id, category.name);
      });
      var layerLabel = new Map();
      (layers || []).forEach(function (layer) {
        layerLabel.set(layer.id, textOf(layer.name));
      });

      var grouped = new Map();
      notes.forEach(function (note) {
        var layer = textOf(note.layer).trim();
        var key = layer === '' ? 'other' : layer;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(note);
      });

      function labelOf(key) {
        if (key === 'other') return '未分类';
        var parts = key.split('/');
        var top = topLabel.get(parts[0]) || parts[0];
        if (parts.length === 1) return top;
        var subs = parts.slice(1).map(function (part, index) {
          var id = parts.slice(0, index + 2).join('/');
          var name = layerLabel.get(id);
          return name === undefined || name === '' ? part : name;
        });
        return top + ' › ' + subs.join(' › ');
      }

      var keys = [];
      grouped.forEach(function (_list, key) { keys.push(key); });
      keys.sort(function (left, right) {
        var leftTop = left === 'other' ? '~' : left.split('/')[0];
        var rightTop = right === 'other' ? '~' : right.split('/')[0];
        var leftOrder = orderOf.has(leftTop) ? orderOf.get(leftTop) : 9999;
        var rightOrder = orderOf.has(rightTop) ? orderOf.get(rightTop) : 9999;
        return leftOrder - rightOrder || left.localeCompare(right);
      });

      return keys.map(function (key) {
        return { value: key, label: labelOf(key), children: grouped.get(key).map(leafOfNote) };
      });
    }

    /** AGENTS 的稳定键：完整路径，跨候选根唯一 */
    function agentsKey(agent) {
      return 'agents:' + textOf(agent.path);
    }

    /** AGENTS 叶子：名字是文件名，行尾挂文件大小 */
    function leafOfAgents(agent) {
      var size = formatBytes(agent.bytes);
      return { value: agentsKey(agent), label: agent.name, trailing: size === '' ? null : { text: size, tone: null } };
    }

    /** 按作用域分组：每个存在的候选根一组，空组不显示 */
    function sectionsOfAgents(agents) {
      var sections = [];
      agents.forEach(function (agent) {
        var value = textOf(agent.scope) === '' ? 'other' : textOf(agent.scope);
        var label = textOf(agent.scopeLabel) === '' ? value : textOf(agent.scopeLabel);
        var section = null;
        for (var index = 0; index < sections.length; index += 1) {
          if (sections[index].value === value) section = sections[index];
        }
        if (section === null) {
          section = { value: value, label: label, children: [] };
          sections.push(section);
        }
        section.children.push(leafOfAgents(agent));
      });
      return sections;
    }

    function sectionOf(sections, key) {
      for (var index = 0; index < sections.length; index += 1) {        var section = sections[index];
        for (var leafIndex = 0; leafIndex < section.children.length; leafIndex += 1) {
          if (section.children[leafIndex].value === key) return section.value;
        }
      }
      return null;
    }

    // ── 分支树菜单 ──
    function SkillTree(props) {
      var sections = props.sections;
      var active = props.active;
      var open = props.open;
      var onToggle = props.onToggle;
      var onSelect = props.onSelect;

      var sectionNodes = sections.map(function (item) {
        var isOpen = open.has(item.value);
        var height = PAD * 2 + item.children.length * ROW;
        var lastRow = item.children.length - 1;

        var basePaths = [];
        if (lastRow >= 0) {
          basePaths.push(jsx('path', {
            className: 'dswb_base',
            d: 'M ' + TRUNK + ' 0 V ' + (rowY(lastRow) - RADIUS)
          }, 'trunk'));
        }
        item.children.forEach(function (leaf, leafPosition) {
          basePaths.push(jsx('path', { className: 'dswb_base', d: branchPath(leafPosition) }, 'base-' + leaf.value));
        });

        var reachPaths = item.children.map(function (leaf, leafPosition) {
          var length = reachLength(leafPosition);
          return jsx('path', {
            className: 'dswb_reach',
            d: reachPath(leafPosition),
            style: { '--dash': length, '--offset': leaf.value === active ? 0 : length }
          }, 'reach-' + leaf.value);
        });

        var leaves = item.children.map(function (leaf) {
          return jsxs('button', {
            className: 'dswb_leaf',
            type: 'button',
            'data-active': leaf.value === active ? '1' : undefined,
            'aria-current': leaf.value === active ? 'page' : undefined,
            tabIndex: isOpen ? 0 : -1,
            onClick: function () { onSelect(leaf.value); },
            children: [
              jsx('span', { children: leaf.label }, 'label'),
              leaf.trailing === null
                ? null
                : jsx('span', { className: 'dswb_count', 'data-tone': leaf.trailing.tone, children: leaf.trailing.text }, 'count')
            ]
          }, leaf.value);
        });

        return jsxs('div', {
          className: 'dswb_section',
          'data-open': isOpen ? '1' : undefined,
          children: [
            jsx('button', {
              className: 'dswb_head',
              type: 'button',
              'aria-expanded': isOpen,
              onClick: function () { onToggle(item.value); },
              children: item.label
            }, 'head'),
            jsx('div', {
              className: 'dswb_foldBody',
              children: jsx('div', {
                className: 'dswb_fold',
                children: jsx('div', {
                  className: 'dswb_treeBody',
                  children: [
                    jsx('svg', {
                      className: 'dswb_lines',
                      width: INDENT,
                      height: height,
                      'aria-hidden': 'true',
                      children: basePaths.concat(reachPaths)
                    }, 'lines'),
                    leaves
                  ]
                }, 'tree')
              }, 'fold')
            }, 'body')
          ]
        }, item.value);
      });

      return jsx('nav', {
        className: 'dswb_tree',
        'aria-label': textOf(props.label) === '' ? 'Skill 分类' : textOf(props.label),
        children: sectionNodes
      }, 'tree');
    }

    // ── 橡皮分段 ──
    function Segment(props) {
      var items = props.items;
      var value = props.value;
      var onChange = props.onChange;

      var buttons = useRef(new Map());
      var thumb = useRef(null);
      var timer = useRef(null);

      var place = function (element, animate) {
        var target = thumb.current;
        if (target === null || element === undefined) return;
        target.style.transition = animate
          ? 'left .3s cubic-bezier(.23,1,.32,1), width .3s cubic-bezier(.23,1,.32,1)'
          : 'none';
        target.style.left = element.offsetLeft + 'px';
        target.style.width = element.offsetWidth + 'px';
        if (!animate) {
          void target.offsetHeight;
          target.style.transition = '';
        }
      };

      useLayoutEffect(function () {
        var target = thumb.current;
        var element = buttons.current.get(value);
        if (target === null || element === undefined) return;
        if (target.style.width === '' || target.style.width === '0px') place(element, false);
      }, [value, items.length]);

      useEffect(function () {
        return function () {
          if (timer.current !== null) window.clearTimeout(timer.current);
        };
      }, []);

      var change = function (next) {
        if (next === value) return;
        var from = buttons.current.get(value);
        var to = buttons.current.get(next);
        var target = thumb.current;
        if (timer.current !== null) {
          window.clearTimeout(timer.current);
          timer.current = null;
        }
        if (from !== undefined && to !== undefined && target !== null) {
          var left = Math.min(from.offsetLeft, to.offsetLeft);
          var right = Math.max(from.offsetLeft + from.offsetWidth, to.offsetLeft + to.offsetWidth);
          target.style.transition = 'left .1s ease, width .1s ease';
          target.style.left = left + 'px';
          target.style.width = (right - left) + 'px';
          timer.current = window.setTimeout(function () {
            timer.current = null;
            target.style.transition = 'left .3s cubic-bezier(.23,1,.32,1), width .3s cubic-bezier(.23,1,.32,1)';
            target.style.left = to.offsetLeft + 'px';
            target.style.width = to.offsetWidth + 'px';
          }, 90);
        }
        onChange(next);
      };

      var nodes = items.map(function (item) {
        return jsx('button', {
          className: 'dswb_rsItem',
          type: 'button',
          role: 'radio',
          'aria-checked': item.value === value,
          'data-on': item.value === value ? '1' : undefined,
          ref: function (element) {
            if (element === null) buttons.current.delete(item.value);
            else buttons.current.set(item.value, element);
          },
          onClick: function () { change(item.value); },
          children: item.label
        }, item.value);
      });

      return jsxs('div', {
        className: 'dswb_rs',
        role: 'radiogroup',
        'aria-label': '工作台视图',
        children: nodes.concat([jsx('span', { className: 'dswb_rsThumb', ref: thumb, 'aria-hidden': 'true' }, 'thumb')])
      }, 'segment');
    }

    // ── 面板 ──
    function SkillWorkbenchPanel() {
      var [data, setData] = useState(null);
      var [loading, setLoading] = useState(true);
      var [error, setError] = useState('');
      var [selected, setSelected] = useState('');
      var [tab, setTab] = useState(function () {
        var initial = pendingTab;
        pendingTab = '';
        return initial === 'note' || initial === 'agents' || initial === 'stats' ? initial : 'skill';
      });
      var [jumpNote, setJumpNote] = useState(function () {
        var initial = pendingNote;
        pendingNote = '';
        return initial;
      });
      var hasNotes = data !== null && Array.isArray(data.notes) && data.notes.length > 0;

      // 笔记目录为空时不出现 note 页签；从外部事件切过来也会被拉回。
      useEffect(function () {
        if (data === null) return;
        if (!hasNotes && tab === 'note') setTab('skill');
      }, [data, hasNotes, tab]);

      // 外部入口：笔记浮窗等通过 window 事件切到指定页签；带 note 时定位到该篇。
      useEffect(function () {
        var onOpen = function (openEvent) {
          var detail = openEvent !== null && openEvent !== undefined ? openEvent.detail : null;
          var next = detail !== null && detail !== undefined && typeof detail.tab === 'string' ? detail.tab : '';
          var note = detail !== null && detail !== undefined && typeof detail.note === 'string' ? detail.note : '';
          if (next === 'skill' || next === 'note' || next === 'agents' || next === 'stats') {
            pendingTab = '';
            setTab(next);
          }
          if (note !== '') setJumpNote(note);
        };
        window.addEventListener('dsh-workbench:open', onOpen);
        return function () { window.removeEventListener('dsh-workbench:open', onOpen); };
      }, []);
      var [collapsed, setCollapsed] = useState(false);
      var [noteBody, setNoteBody] = useState({ rel: '', body: '', loading: false, error: '' });
      var [agentsBody, setAgentsBody] = useState({ path: '', body: '', loading: false, error: '' });
      var [open, setOpen] = useState(function () {
        return new Set(TRIGGER_GROUPS.map(function (group) { return group.value; }));
      });
      var [reloadTick, setReloadTick] = useState(0);
      var [settingsOpen, setSettingsOpen] = useState(false);
      var [settings, setSettings] = useState(function () { return ui.readSettings(); });
      var [settingsNotice, setSettingsNotice] = useState('');
      var [statsState, setStatsState] = useState({ data: null, loading: false, error: '' });
      var [statsWindow, setStatsWindow] = useState('all');
      var contentRef = useRef(null);

      var toggleSetting = function (key) {
        var patch = {};
        patch[key] = !(settings[key] !== false);
        setSettings(ui.writeSettings(patch));
      };

      var onResetPositions = function () {
        ui.resetPositions();
        setSettingsNotice('已重置，胶囊会回到右下角');
      };

      useEffect(function () {
        if (settingsNotice === '') return undefined;
        var timer = window.setTimeout(function () { setSettingsNotice(''); }, 2400);
        return function () { window.clearTimeout(timer); };
      }, [settingsNotice]);

      useEffect(function () {
        if (!settingsOpen) return undefined;
        var onKeyDown = function (event) {
          if (event.key === 'Escape') setSettingsOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return function () { window.removeEventListener('keydown', onKeyDown); };
      }, [settingsOpen]);

      useEffect(function () {
        var alive = true;
        setLoading(true);
        fetch(ROUTE_STATE, {
          headers: { accept: 'application/json' },
          credentials: 'same-origin'
        })
          .then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
          })
          .then(function (payload) {
            if (!alive) return;
            setLoading(false);
            if (!payload || payload.ok !== true) {
              setError(payload && payload.error ? String(payload.error) : '宿主没有返回有效数据');
              return;
            }
            setError('');
            setData(payload);
          })
          .catch(function (reason) {
            if (!alive) return;
            setLoading(false);
            setError(errorText(reason));
          });
        return function () { alive = false; };
      }, [reloadTick]);

      // 统计页按需拉取；首次会在 Host 端建立索引，之后增量读取。
      useEffect(function () {
        if (tab !== 'stats') return undefined;
        var alive = true;
        setStatsState(function (previous) {
          return { data: previous.data, loading: true, error: '' };
        });
        fetch(ROUTE_STATS, {
          headers: { accept: 'application/json' },
          credentials: 'same-origin'
        })
          .then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
          })
          .then(function (payload) {
            if (!alive) return;
            if (!payload || payload.ok !== true) {
              setStatsState(function (previous) {
                return {
                  data: previous.data,
                  loading: false,
                  error: payload && payload.error ? String(payload.error) : '宿主没有返回统计数据'
                };
              });
              return;
            }
            setStatsState({ data: payload, loading: false, error: '' });
          })
          .catch(function (reason) {
            if (!alive) return;
            setStatsState(function (previous) {
              return { data: previous.data, loading: false, error: errorText(reason) };
            });
          });
        return function () { alive = false; };
      }, [tab, reloadTick]);

      var skills = data && Array.isArray(data.skills) ? data.skills : [];
      var notes = data && Array.isArray(data.notes) ? data.notes : [];

      // 定位到外部指定的笔记：数据就绪后选中并切到笔记页签。
      useEffect(function () {
        if (jumpNote === '' || data === null) return;
        var target = null;
        for (var index = 0; index < notes.length; index += 1) {
          if (textOf(notes[index].rel) === jumpNote) {
            target = notes[index];
            break;
          }
        }
        if (target === null) return;
        setTab('note');
        setSelected(noteKey(target));
        setJumpNote('');
      }, [jumpNote, data, notes]);

      var agents = data && Array.isArray(data.agents) ? data.agents : [];
      var noteCategories = data && Array.isArray(data.noteCategories) ? data.noteCategories : [];
      var noteLayers = data && Array.isArray(data.noteLayers) ? data.noteLayers : [];
      var skillSections = useMemo(function () { return sectionsOf(skills); }, [skills]);
      var noteSections = useMemo(function () { return sectionsOfNotes(notes, noteCategories, noteLayers); }, [notes, noteCategories, noteLayers]);
      var agentsSections = useMemo(function () { return sectionsOfAgents(agents); }, [agents]);

      var sections = tab === 'note' ? noteSections : tab === 'agents' ? agentsSections : skillSections;
      var pool = tab === 'note' ? notes : tab === 'agents' ? agents : skills;
      var keyOf = tab === 'note' ? noteKey : tab === 'agents' ? agentsKey : skillKey;

      var current = null;
      for (var index = 0; index < pool.length; index += 1) {
        if (keyOf(pool[index]) === selected) {
          current = pool[index];
          break;
        }
      }
      if (current === null && pool.length > 0) current = pool[0];

      useEffect(function () {
        var element = contentRef.current;
        if (element !== null) element.scrollTop = 0;
      }, [tab, current === null ? '' : keyOf(current)]);

      useEffect(function () {
        if (tab !== 'note') return;
        setOpen(function (previous) {
          var next = new Set(previous);
          noteSections.forEach(function (section) { next.add(section.value); });
          return next;
        });
      }, [tab, noteSections]);

      useEffect(function () {
        var rel = tab === 'note' && current !== null ? textOf(current.rel) : '';
        if (rel === '') return undefined;
        if (noteBody.rel === rel && noteBody.loading === false && noteBody.error === '') return undefined;

        var alive = true;
        setNoteBody({ rel: rel, body: '', loading: true, error: '' });
        fetch(ROUTE_NOTE + '?path=' + encodeURIComponent(rel), {
          headers: { accept: 'application/json' },
          credentials: 'same-origin'
        })
          .then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
          })
          .then(function (payload) {
            if (!alive) return;
            if (!payload || payload.ok !== true) {
              setNoteBody({ rel: rel, body: '', loading: false, error: payload && payload.error ? String(payload.error) : '宿主没有返回正文' });
              return;
            }
            setNoteBody({ rel: rel, body: textOf(payload.body), loading: false, error: '' });
          })
          .catch(function (reason) {
            if (!alive) return;
            setNoteBody({ rel: rel, body: '', loading: false, error: errorText(reason) });
          });
        return function () { alive = false; };
      }, [tab, current === null ? '' : textOf(current.rel), noteBody.rel, noteBody.loading, noteBody.error]);

      useEffect(function () {
        if (tab !== 'agents') return;
        setOpen(function (previous) {
          var next = new Set(previous);
          agentsSections.forEach(function (section) { next.add(section.value); });
          return next;
        });
      }, [tab, agentsSections]);

      useEffect(function () {
        var path = tab === 'agents' && current !== null ? textOf(current.path) : '';
        if (path === '') return undefined;
        if (agentsBody.path === path && agentsBody.loading === false && agentsBody.error === '') return undefined;

        var alive = true;
        setAgentsBody({ path: path, body: '', loading: true, error: '' });
        fetch(ROUTE_AGENTS_BODY + '?path=' + encodeURIComponent(path), {
          headers: { accept: 'application/json' },
          credentials: 'same-origin'
        })
          .then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
          })
          .then(function (payload) {
            if (!alive) return;
            if (!payload || payload.ok !== true) {
              setAgentsBody({ path: path, body: '', loading: false, error: payload && payload.error ? String(payload.error) : '宿主没有返回正文' });
              return;
            }
            setAgentsBody({ path: path, body: textOf(payload.body), loading: false, error: '' });
          })
          .catch(function (reason) {
            if (!alive) return;
            setAgentsBody({ path: path, body: '', loading: false, error: errorText(reason) });
          });
        return function () { alive = false; };
      }, [tab, current === null ? '' : textOf(current.path), agentsBody.path, agentsBody.loading, agentsBody.error]);

      var rootPath = data ? textOf(data.root) : '';
      var notesRootPath = data ? textOf(data.notesRoot) : '';

      var toggle = function (value) {
        setOpen(function (previous) {
          var next = new Set(previous);
          if (next.has(value)) next.delete(value);
          else next.add(value);
          return next;
        });
      };

      var select = function (key) {
        setSelected(key);
        var owner = sectionOf(sections, key);
        if (owner !== null) {
          setOpen(function (previous) {
            if (previous.has(owner)) return previous;
            return new Set([].concat(Array.from(previous), [owner]));
          });
        }
      };

      var changeTab = function (next) {
        setTab(next);
        setSelected('');
      };

      var header = jsx('div', {
        className: 'dswb_topbar',
        children: jsx(Segment, {
          items: [
            { value: 'agents', label: 'Agent' },
            { value: 'skill', label: 'Skill' }
          ].concat(hasNotes ? [{ value: 'note', label: 'Note' }] : []).concat([{ value: 'stats', label: '统计' }]),
          value: tab,
          onChange: changeTab
        }, 'segment')
      }, 'topbar');

      var busy = tab === 'stats' ? statsState.loading : loading;

      var side = jsxs('aside', {
        className: 'dswb_side',
        children: [
          jsxs('div', {
            className: 'dswb_sideTop',
            children: [
              jsx('span', {
                className: 'dswb_sideTitle',
                children: tab === 'note' ? 'Note Pipeline' : tab === 'agents' ? 'Agent Pipeline' : tab === 'stats' ? 'Usage Pipeline' : 'Skill Pipeline'
              }, 'title'),
              jsx('button', {
                className: 'dswb_iconBtn',
                type: 'button',
                title: '收起侧栏',
                'aria-label': '收起侧栏',
                onClick: function () { setCollapsed(true); },
                children: panelGlyph()
              }, 'collapse')
            ]
          }, 'top'),
          jsx('div', {
            className: 'dswb_sideScroll',
            children: tab === 'stats'
              ? jsx(StatsNav, { value: statsWindow, onChange: setStatsWindow }, 'statsNav')
              : data !== null && pool.length > 0
                ? jsx(SkillTree, {
                  sections: sections,
                  active: current === null ? '' : keyOf(current),
                  label: tab === 'note' ? '笔记分类' : tab === 'agents' ? 'AGENTS 分类' : 'Skill 分类',
                  open: open,
                  onToggle: toggle,
                  onSelect: select
                }, 'tree')
                : null
          }, 'scroll'),
          jsxs('div', {
            className: 'dswb_sideFoot',
            children: [
              jsx('button', {
                className: 'dswb_iconBtn',
                type: 'button',
                title: busy ? '刷新中…' : '刷新',
                'aria-label': '刷新',
                disabled: busy,
                onClick: function () { setReloadTick(reloadTick + 1); },
                children: refreshGlyph()
              }, 'refresh'),
              jsx('button', {
                className: 'dswb_iconBtn',
                type: 'button',
                title: '设置',
                'aria-label': '设置',
                onClick: function () { setSettingsOpen(true); },
                children: gearGlyph()
              }, 'settings')
            ]
          }, 'foot')
        ]
      }, 'side');

      var activeMissing = tab === 'note'
        ? data !== null && data.notesMissing === true
        : tab === 'agents'
          ? false
          : data !== null && data.missing === true;
      var activeRoot = tab === 'note'
        ? notesRootPath
        : tab === 'agents'
          ? textOf(data ? data.agentsHome : '')
          : rootPath;
      var activeCount = pool.length;

      var content = null;
      if (tab === 'stats') {
        content = jsx(StatsView, {
          state: statsState,
          windowValue: statsWindow,
          noteLayers: data !== null && Array.isArray(data.noteLayers) ? data.noteLayers : [],
          onRetry: function () { setReloadTick(reloadTick + 1); }
        }, 'stats');
      } else if (data === null && loading) {
        content = jsxs('div', {
          className: 'dswb_state',
          children: [
            jsx('div', { className: 'dswb_stateTitle', children: '正在读取技能、笔记与 AGENTS…' }, 'title'),
            jsx('div', { className: 'dswb_stateText', children: rootPath }, 'path')
          ]
        }, 'loading');
      } else if (data === null) {
        content = jsxs('div', {
          className: 'dswb_state',
          'data-tone': 'error',
          children: [
            jsx('div', { className: 'dswb_stateTitle', children: '读不到本地目录' }, 'title'),
            jsx('div', { className: 'dswb_stateText', children: error }, 'error'),
            jsx('button', {
              className: 'dswb_retry',
              type: 'button',
              onClick: function () { setReloadTick(reloadTick + 1); },
              children: '重试'
            }, 'retry')
          ]
        }, 'error');
      } else if (activeMissing) {
        content = jsxs('div', {
          className: 'dswb_state',
          children: [
            jsx('div', { className: 'dswb_stateTitle', children: '这个目录还不存在' }, 'title'),
            jsx('div', { className: 'dswb_stateText', children: activeRoot }, 'path'),
            jsx('div', {
              className: 'dswb_stateText',
              children: tab === 'note'
                ? '在 notes 下新建分类目录与 md 文件后点刷新。'
                : '在下面新建含 SKILL.md 的子目录后点刷新。'
            }, 'hint')
          ]
        }, 'missing');
      } else if (activeCount === 0) {
        content = jsxs('div', {
          className: 'dswb_state',
          children: [
            jsx('div', {
              className: 'dswb_stateTitle',
              children: tab === 'note' ? '笔记目录里还没有笔记' : tab === 'agents' ? '两个全局位置都没有 AGENTS.md' : '目录里还没有 skill'
            }, 'title'),
            jsx('div', {
              className: 'dswb_stateText',
              children: tab === 'agents'
                ? '$DSH_HOME/AGENTS.md 与 $DSH_AGENTS_HOME/AGENTS.md 都不存在'
                : activeRoot
            }, 'path')
          ]
        }, 'empty');
      } else {
        var body = tab === 'note'
          ? jsx(NoteDetailView, { note: current, categories: noteCategories, noteBody: noteBody }, 'note')
          : tab === 'agents'
            ? jsx(AgentsDetailView, { agent: current, agentsBody: agentsBody }, 'agents')
            : jsx(DetailView, { skill: current }, 'detail');
        content = jsxs('div', {
          children: [
            error !== ''
              ? jsx('div', {
                className: 'dswb_wrap',
                children: jsxs('div', {
                  className: 'dswb_errorBlock',
                  role: 'status',
                  children: ['刷新失败，仍显示上一次的数据：', error]
                }, 'stale')
              }, 'staleWrap')
              : null,
            body
          ]
        }, 'content');
      }

      var settingsModal = settingsOpen
        ? jsx('div', {
          className: 'dswb_modalLayer',
          onMouseDown: function (event) {
            if (event.target === event.currentTarget) setSettingsOpen(false);
          },
          children: jsxs('div', {
            className: 'dswb_modal',
            role: 'dialog',
            'aria-label': '设置',
            children: [
              jsxs('div', {
                className: 'dswb_modalHead',
                children: [
                  jsxs('div', {
                    children: [
                      jsxs('div', {
                        className: 'dswb_crumb',
                        children: ['工作台 · ', jsx('i', { children: '设置' }, 'accent')]
                      }, 'crumb'),
                      jsx('h2', { className: 'dswb_modalTitle', children: '设置' }, 'title')
                    ]
                  }, 'titles'),
                  jsx('button', {
                    className: 'dswb_iconBtn',
                    type: 'button',
                    title: '关闭',
                    'aria-label': '关闭设置',
                    onClick: function () { setSettingsOpen(false); },
                    children: closeGlyph()
                  }, 'close')
                ]
              }, 'head'),
              jsx('div', {
                className: 'dswb_modalBody',
                children: jsxs('section', {
                  className: 'dswb_setCard',
                  children: [
                    jsxs('div', {
                      className: 'dswb_setHead',
                      children: [
                        jsx('div', { className: 'dswb_setTitle', children: '浮窗显示' }, 'title'),
                        jsx('button', {
                          className: 'dswb_resetBtn',
                          type: 'button',
                          title: '把两个胶囊移回右下角默认坐标',
                          onClick: onResetPositions,
                          children: '重置位置'
                        }, 'reset')
                      ]
                    }, 'head'),
                    jsxs('div', {
                      className: 'dswb_setRow',
                      children: [
                        jsx('span', { className: 'dswb_setLabel', children: '余额胶囊' }, 'label'),
                        jsx('button', {
                          className: 'dswb_switch',
                          type: 'button',
                          role: 'switch',
                          'aria-label': '显示余额胶囊',
                          'aria-checked': settings.balance !== false ? 'true' : 'false',
                          'data-on': settings.balance !== false ? '1' : undefined,
                          onClick: function () { toggleSetting('balance'); }
                        }, 'balance')
                      ]
                    }, 'balance'),
                    jsxs('div', {
                      className: 'dswb_setRow',
                      children: [
                        jsx('span', { className: 'dswb_setLabel', children: '笔记胶囊' }, 'label'),
                        jsx('button', {
                          className: 'dswb_switch',
                          type: 'button',
                          role: 'switch',
                          'aria-label': '显示笔记胶囊',
                          'aria-checked': settings.notes !== false ? 'true' : 'false',
                          'data-on': settings.notes !== false ? '1' : undefined,
                          onClick: function () { toggleSetting('notes'); }
                        }, 'notes')
                      ]
                    }, 'notes'),
                    jsxs('div', {
                      className: 'dswb_setRow',
                      children: [
                        jsx('span', { className: 'dswb_setLabel', children: 'Skill 胶囊' }, 'label'),
                        jsx('button', {
                          className: 'dswb_switch',
                          type: 'button',
                          role: 'switch',
                          'aria-label': '显示 Skill 胶囊',
                          'aria-checked': settings.skill !== false ? 'true' : 'false',
                          'data-on': settings.skill !== false ? '1' : undefined,
                          onClick: function () { toggleSetting('skill'); }
                        }, 'skill')
                      ]
                    }, 'skill'),
                    settingsNotice === '' ? null : jsx('div', { className: 'dswb_setNotice', children: settingsNotice }, 'notice')
                  ]
                }, 'card')
              }, 'body'),
              jsx('div', {
                className: 'dswb_modalFoot',
                children: jsx('button', {
                  className: 'dswb_retry',
                  type: 'button',
                  onClick: function () { setSettingsOpen(false); },
                  children: '关闭'
                }, 'close')
              }, 'foot')
            ]
          }, 'modal')
        }, 'modalLayer')
        : null;

      var main = jsxs('main', {
        className: 'dswb_main',
        children: [
          header,
          collapsed
            ? jsxs('button', {
              className: 'dswb_expand',
              type: 'button',
              title: '展开侧栏',
              'aria-label': '展开侧栏',
              onClick: function () { setCollapsed(false); },
              children: [panelGlyph(), jsx('span', { children: '展开' }, 'text')]
            }, 'expand')
            : null,
          jsx('div', { className: 'dswb_content', ref: contentRef, children: content }, 'content'),
          settingsModal
        ]
      }, 'main');

      return jsx('div', {
        className: 'dswb_host',
        children: jsx('div', {
          className: 'dswb_root',
          'data-collapsed': collapsed ? '1' : undefined,
          children: [side, main]
        }, 'root')
      }, 'host');
    }

    // ── 面板图标：15px 描边方框 + 中缝 ──
    function panelGlyph() {
      return jsx('svg', {
        width: 15,
        height: 15,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        children: [
          jsx('rect', {
            x: 1.75,
            y: 2.75,
            width: 12.5,
            height: 10.5,
            rx: 2,
            stroke: 'currentColor',
            strokeWidth: 1.2
          }, 'frame'),
          jsx('path', { d: 'M6.4 2.75v10.5', stroke: 'currentColor', strokeWidth: 1.2 }, 'split')
        ]
      });
    }

    // ── 刷新图标：圆弧 + 箭头 ──
    function refreshGlyph() {
      return jsxs('svg', {
        width: 15,
        height: 15,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        children: [
          jsx('path', {
            d: 'M13.1 8a5.1 5.1 0 1 1-1.5-3.6',
            stroke: 'currentColor',
            strokeWidth: 1.3,
            strokeLinecap: 'round'
          }, 'arc'),
          jsx('path', {
            d: 'M13.3 2.7v3.1h-3.1',
            stroke: 'currentColor',
            strokeWidth: 1.3,
            strokeLinecap: 'round',
            strokeLinejoin: 'round'
          }, 'head')
        ]
      });
    }

    // ── 设置图标：齿轮 ──
    function gearGlyph() {
      return jsx('svg', {
        width: 15,
        height: 15,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        children: [
          jsx('circle', { cx: 8, cy: 8, r: 2.1, stroke: 'currentColor', strokeWidth: 1.3 }, 'hub'),
          jsx('path', {
            d: 'M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.7 3.7l1.1 1.1M11.2 11.2l1.1 1.1M12.3 3.7l-1.1 1.1M4.8 11.2l-1.1 1.1',
            stroke: 'currentColor',
            strokeWidth: 1.3,
            strokeLinecap: 'round'
          }, 'spokes')
        ]
      });
    }

    // ── 关闭图标：叉 ──
    function closeGlyph() {
      return jsx('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        children: jsx('path', {
          d: 'M4 4l8 8M12 4l-8 8',
          stroke: 'currentColor',
          strokeWidth: 1.3,
          strokeLinecap: 'round'
        }, 'cross')
      });
    }

    // ── 正文容器：Shadow DOM 隔离宿主样式 ──
    function MarkdownBody(props) {
      var hostRef = useRef(null);
      var html = props.html || '';

      useEffect(function () {
        var host = hostRef.current;
        if (host === null) return;
        var shadow = host.shadowRoot;
        if (shadow === null) shadow = host.attachShadow({ mode: 'open' });
        var style = document.createElement('style');
        style.textContent = MD_CSS;
        shadow.replaceChildren(style, buildMarkdownElement(html));
      }, [html]);

      return jsx('div', { ref: hostRef, className: 'dswb_mdHost' });
    }

    // ── 统计页：环形图、排行表与视图 ──
    function formatNumber(value) {
      var number = Number(value);
      if (!isFinite(number)) return '0';
      return number.toLocaleString('zh-CN');
    }

    function percentOf(value, total) {
      return total > 0 ? (value / total * 100).toFixed(1) + '%' : '0%';
    }

    function statsWindowLabel(value) {
      for (var index = 0; index < STATS_WINDOWS.length; index += 1) {
        if (STATS_WINDOWS[index].value === value) return STATS_WINDOWS[index].label;
      }
      return '全部';
    }

    function statsField(windowValue) {
      return windowValue === 'all' ? 'total' : windowValue;
    }

    function statsTotal(rows, field) {
      var total = 0;
      for (var index = 0; index < rows.length; index += 1) total += Number(rows[index][field]) || 0;
      return total;
    }

    /** 按当前窗口排序，取 Top 5 并把剩余合并成「其他」。 */
    function statsSegments(rows, field) {
      var visible = rows.filter(function (row) { return (Number(row[field]) || 0) > 0; }).slice();
      visible.sort(function (left, right) {
        return (Number(right[field]) || 0) - (Number(left[field]) || 0) || String(left.name).localeCompare(String(right.name));
      });
      var head = visible.slice(0, 5);
      var rest = visible.slice(5);
      var segments = head.map(function (row, index) {
        return { label: row.name, value: Number(row[field]) || 0, color: PIE_COLORS[index % PIE_COLORS.length] };
      });
      if (rest.length > 0) {
        segments.push({
          label: '其他 ' + rest.length + ' 项',
          value: statsTotal(rest, field),
          color: PIE_OTHER_COLOR
        });
      }
      return segments;
    }

    function RingChart(props) {
      var segments = props.segments;
      var total = props.total;
      var size = props.size || 176;
      var thickness = props.thickness || 20;
      var radius = (size - thickness) / 2;
      var circumference = 2 * Math.PI * radius;
      var center = size / 2;
      var offset = 0;
      var circles = segments.map(function (segment, index) {
        var length = total > 0 ? (segment.value / total) * circumference : 0;
        var gap = length > 2 ? 2 : 0;
        var dash = Math.max(0, length - gap) + ' ' + Math.max(0, circumference - length + gap);
        var node = jsx('circle', {
          cx: center,
          cy: center,
          r: radius,
          fill: 'none',
          stroke: segment.color,
          strokeWidth: thickness,
          strokeDasharray: dash,
          strokeDashoffset: -offset,
          transform: 'rotate(-90 ' + center + ' ' + center + ')'
        }, index);
        offset += length;
        return node;
      });
      if (total === 0) {
        circles = [jsx('circle', {
          cx: center,
          cy: center,
          r: radius,
          fill: 'none',
          stroke: T.lineSoft,
          strokeWidth: thickness
        }, 'empty')];
      }
      return jsx('svg', {
        className: 'dswb_ring',
        width: size,
        height: size,
        viewBox: '0 0 ' + size + ' ' + size,
        role: 'img',
        'aria-label': '调用次数与占比',
        children: circles.concat([
          jsx('text', {
            x: center,
            y: center - 1,
            textAnchor: 'middle',
            fill: T.ink,
            fontSize: Math.round(size / 6),
            fontWeight: 600,
            children: formatNumber(total)
          }, 'total'),
          jsx('text', {
            x: center,
            y: center + 17,
            textAnchor: 'middle',
            fill: T.weak,
            fontSize: 10,
            children: '次'
          }, 'unit')
        ])
      }, 'ring');
    }

    function RingLegend(props) {
      if (props.total === 0) {
        return jsx('div', { className: 'dswb_statsEmpty', children: '这个窗口没有记录' }, 'empty');
      }
      return jsx('div', {
        className: 'dswb_legend',
        children: props.segments.map(function (segment, index) {
          return jsxs('div', {
            className: 'dswb_legendRow',
            children: [
              jsx('span', { className: 'dswb_legendDot', style: { background: segment.color } }, 'dot'),
              jsx('span', { className: 'dswb_legendName', title: segment.label, children: segment.label }, 'name'),
              jsx('span', { className: 'dswb_legendCount', children: formatNumber(segment.value) }, 'count'),
              jsx('span', { className: 'dswb_legendPct', children: percentOf(segment.value, props.total) }, 'pct')
            ]
          }, index);
        })
      }, 'legend');
    }

    function StatsOverview(props) {
      var field = props.field;
      var rows = props.rows;
      var total = statsTotal(rows, field);
      var segments = statsSegments(rows, field);
      return jsxs('section', {
        className: 'dswb_card dswb_statsPanel',
        children: [
          jsxs('div', {
            className: 'dswb_ovHead',
            children: [
              jsx('span', { className: 'dswb_ovTitle', children: props.title }, 'title'),
              jsxs('span', { className: 'dswb_ovTotal', children: [jsx('b', { children: formatNumber(total) }, 'value'), ' 次'] }, 'total')
            ]
          }, 'head'),
          jsxs('div', {
            className: 'dswb_ovBody',
            children: [
              jsx(RingChart, { segments: segments, total: total, size: 160, thickness: 18 }, 'ring'),
              jsx(RingLegend, { segments: segments, total: total }, 'legend')
            ]
          }, 'body')
        ]
      }, props.kind);
    }

    function StatsRank(props) {
      var field = props.field;
      var rows = props.rows;
      var total = statsTotal(rows, field);
      var visible = rows.filter(function (row) { return (Number(row[field]) || 0) > 0; }).slice();
      visible.sort(function (left, right) {
        return (Number(right[field]) || 0) - (Number(left[field]) || 0) || String(left.name).localeCompare(String(right.name));
      });

      var expandedPair = useState(false);
      var expanded = expandedPair[0];
      var setExpanded = expandedPair[1];
      var shown = expanded ? visible : visible.slice(0, RANK_LIMIT);
      var hidden = Math.max(0, visible.length - RANK_LIMIT);

      if (visible.length === 0) {
        return jsxs('section', {
          className: 'dswb_card dswb_rankCard',
          children: [
            jsxs('div', {
              className: 'dswb_rankHead',
              children: jsx('span', { className: 'dswb_rankTitle', children: props.title }, 'title')
            }, 'head'),
            jsx('div', { className: 'dswb_statsEmpty', children: '这个窗口还没有调用记录' }, 'empty')
          ]
        }, 'empty');
      }

      var body = shown.map(function (row, index) {
        var share = total > 0 ? (Number(row[field]) / total) * 100 : 0;
        return jsxs('tr', {
          children: [
            jsx('td', { className: 'dswb_rankName', title: row.name, children: row.name }, 'name'),
            jsx('td', { className: 'dswb_num', children: formatNumber(row[field]) }, 'count'),
            jsx('td', {
              className: 'dswb_barCell',
              children: jsx('div', {
                className: 'dswb_bar',
                children: jsx('i', { style: { width: share.toFixed(1) + '%' } }, 'fill')
              }, 'bar')
            }, 'bar'),
            jsx('td', { className: 'dswb_num', children: share.toFixed(1) + '%' }, 'share')
          ]
        }, index);
      });

      return jsxs('section', {
        className: 'dswb_card dswb_rankCard',
        children: [
          jsxs('div', {
            className: 'dswb_rankHead',
            children: [
              jsx('span', { className: 'dswb_rankTitle', children: props.title }, 'title'),
              jsxs('span', {
                className: 'dswb_cardBadge',
                children: [statsWindowLabel(props.windowValue), ' · ', formatNumber(total), ' 次']
              }, 'badge')
            ]
          }, 'head'),
          jsxs('table', {
            className: 'dswb_rankTable',
            children: [
              jsx('thead', {
                children: jsxs('tr', {
                  children: [
                    jsx('th', { children: '名称' }, 'name'),
                    jsx('th', { className: 'dswb_num', children: '次数' }, 'count'),
                    jsx('th', { children: '占比' }, 'bar'),
                    jsx('th', { className: 'dswb_num', children: '%' }, 'pct')
                  ]
                }, 'row')
              }, 'thead'),
              jsx('tbody', { children: body }, 'tbody')
            ]
          }, 'table'),
          hidden > 0
            ? jsx('button', {
              className: 'dswb_rankToggle',
              type: 'button',
              onClick: function () { setExpanded(!expanded); },
              children: expanded ? '收起' : '展开剩余 ' + hidden + ' 项'
            }, 'toggle')
            : null
        ]
      }, 'card');
    }

    function StatsView(props) {
      var state = props.state;
      var windowValue = props.windowValue;
      var data = state.data;

      if (data === null && state.loading) {
        return jsxs('div', {
          className: 'dswb_wrap',
          children: [
            jsx('div', { className: 'dswb_stateTitle', children: '正在统计调用记录…' }, 'title'),
            jsx('div', {
              className: 'dswb_stateText',
              children: '首次统计要解析最近 14 天的会话日志，需要几秒到十几秒；之后按增量读取。'
            }, 'text')
          ]
        }, 'loading');
      }

      if (data === null) {
        return jsxs('div', {
          className: 'dswb_wrap',
          children: [
            jsx('div', { className: 'dswb_stateTitle', children: '统计暂时不可用' }, 'title'),
            jsx('div', { className: 'dswb_stateText', children: state.error || '宿主没有返回统计数据' }, 'text'),
            jsx('button', { className: 'dswb_retry', type: 'button', onClick: props.onRetry, children: '重试' }, 'retry')
          ]
        }, 'error');
      }

      var field = statsField(windowValue);
      var noteLayers = Array.isArray(props.noteLayers) ? props.noteLayers : [];
      var skills = Array.isArray(data.skills) ? data.skills : [];
      var notes = (Array.isArray(data.notes) ? data.notes : []).map(function (row) {
        return { name: noteDisplayName(row.name, noteLayers), total: row.total, day: row.day, week: row.week };
      });
      var totals = data.totals !== undefined && data.totals !== null ? data.totals : { skill: {}, note: {} };
      var skillTotals = totals.skill !== undefined && totals.skill !== null ? totals.skill : {};
      var noteTotals = totals.note !== undefined && totals.note !== null ? totals.note : {};

      return jsxs('div', {
        className: 'dswb_wrap',
        children: [
          jsxs('div', {
            className: 'dswb_crumb',
            children: ['Usage Pipeline', jsx('i', { children: '/' }, 'slash'), 'Statistics', jsx('span', { className: 'dswb_ver', children: BUILD_TAG }, 'ver')]
          }, 'crumb'),
          jsx('h1', { className: 'dswb_title', children: '调用统计' }, 'title'),
          jsxs('div', {
            className: 'dswb_hero',
            children: [
              jsxs('div', {
                className: 'dswb_heroMain',
                children: [
                  jsx('div', { className: 'dswb_heroLabel', children: '近 7 天' }, 'label'),
                  jsxs('div', {
                    className: 'dswb_heroValueRow',
                    children: [
                      jsx('span', {
                        className: 'dswb_heroValue',
                        children: formatNumber((skillTotals.week || 0) + (noteTotals.week || 0))
                      }, 'value'),
                      jsx('span', { className: 'dswb_heroUnit', children: '次' }, 'unit')
                    ]
                  }, 'valueRow')
                ]
              }, 'main'),
              jsxs('div', {
                className: 'dswb_heroSide',
                children: [
                  jsxs('div', {
                    className: 'dswb_heroRow',
                    children: [
                      jsx('span', { children: '今天' }, 'label'),
                      jsx('b', { children: formatNumber((skillTotals.day || 0) + (noteTotals.day || 0)) }, 'value')
                    ]
                  }, 'day'),
                  jsxs('div', {
                    className: 'dswb_heroRow',
                    children: [
                      jsx('span', { children: '全部' }, 'label'),
                      jsx('b', { children: formatNumber((skillTotals.total || 0) + (noteTotals.total || 0)) }, 'value')
                    ]
                  }, 'total')
                ]
              }, 'side')
            ]
          }, 'hero'),
          state.error !== ''
            ? jsx('div', { className: 'dswb_errorBlock', role: 'status', children: '刷新失败，仍显示上一次的数据：' + state.error }, 'stale')
            : null,
          jsxs('div', {
            className: 'dswb_ovGrid',
            children: [
              jsx(StatsOverview, { kind: 'skill', title: '技能调用', rows: skills, field: field }, 'skill'),
              jsx(StatsOverview, { kind: 'note', title: '笔记读取', rows: notes, field: field }, 'note')
            ]
          }, 'overview'),
          jsxs('div', {
            className: 'dswb_rankGrid',
            children: [
              jsx(StatsRank, { title: '技能排行', rows: skills, field: field, windowValue: windowValue }, 'skillRank'),
              jsx(StatsRank, { title: '笔记排行', rows: notes, field: field, windowValue: windowValue }, 'noteRank')
            ]
          }, 'ranks')
        ]
      }, 'stats');
    }

    function StatsNav(props) {
      return jsx('div', {
        className: 'dswb_statsNav',
        role: 'radiogroup',
        'aria-label': '统计窗口',
        children: STATS_WINDOWS.map(function (item) {
          return jsx('button', {
            className: 'dswb_navItem',
            type: 'button',
            role: 'radio',
            'aria-checked': item.value === props.value ? 'true' : 'false',
            'data-on': item.value === props.value ? '1' : undefined,
            onClick: function () { props.onChange(item.value); },
            children: [
              jsx('span', { className: 'dswb_navDot' }, 'dot'),
              item.label
            ]
          }, item.value);
        })
      }, 'nav');
    }

    // ── 详情 ──
    function callBadgeOf(skill) {
      if (skill.errors && skill.errors.length > 0) return { text: '配置异常', tone: 'bad' };
      var modelAuto = skill.disableModelInvocation !== true;
      var userCan = skill.userInvocable !== false;
      if (modelAuto && userCan) return { text: '自动调用', tone: 'good' };
      if (!modelAuto && userCan) return { text: '仅主动调用', tone: 'warn' };
      if (modelAuto && !userCan) return { text: '仅模型调用', tone: 'warn' };
      return { text: '不可调用', tone: 'bad' };
    }

    function DetailView(props) {
      var skill = props.skill;
      var html = useMemo(function () {
        return renderMarkdown(skill.body);
      }, [skill.path, skill.body]);
      var badge = callBadgeOf(skill);

      return jsxs('div', {
        className: 'dswb_wrap',
        children: [
          jsxs('div', {
            className: 'dswb_crumb',
            children: [
              'Skill Pipeline',
              jsx('i', { children: '/' }, 'slash'),
              skill.name,
              jsx('span', { className: 'dswb_ver', children: BUILD_TAG }, 'ver')
            ]
          }, 'crumb'),
          jsxs('div', {
            style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' },
            children: [
              jsx('h1', { className: 'dswb_title', children: skill.name }, 'title'),
              jsx('span', {
                className: 'dswb_callTag',
                'data-tone': badge.tone,
                children: badge.text
              }, 'call')
            ]
          }, 'titleRow'),
          jsxs('div', {
            className: 'dswb_info',
            children: jsxs('dl', {
              className: 'dswb_infoBlock dswb_card dswb_lift',
              children: [
                jsx('dt', { children: 'description' }, 'dt'),
                jsx('dd', { children: skill.description || '（空）' }, 'dd')
              ]
            }, 'desc')
          }, 'info'),
          skill.errors && skill.errors.length > 0
            ? jsx('div', {
              className: 'dswb_errorBlock',
              role: 'status',
              children: skill.errors.join('；')
            }, 'errors')
            : null,
          jsxs('section', {
            className: 'dswb_paper dswb_card',
            children: [
              jsxs('div', {
                className: 'dswb_paperHead',
                children: [
                  jsx('span', { className: 'dswb_paperTitle', children: 'SKILL.md' }, 'title'),
                  jsx('span', { className: 'dswb_paperPath', children: skill.path, title: skill.path }, 'path')
                ]
              }, 'head'),
              jsx(MarkdownBody, { html: html }, 'md')
            ]
          }, 'paper')
        ]
      }, 'detail');
    }

    // ── 笔记详情 ──
    function NoteDetailView(props) {
      var note = props.note;
      var categories = props.categories;
      var noteBody = props.noteBody;

      var label = note.category;
      for (var index = 0; index < categories.length; index += 1) {
        if (categories[index].id === note.category) {
          label = categories[index].name;
          break;
        }
      }

      var loading = noteBody !== null && noteBody.rel === textOf(note.rel) && noteBody.loading === true;
      var failed = noteBody !== null && noteBody.rel === textOf(note.rel) && noteBody.error !== '';
      var body = noteBody !== null && noteBody.rel === textOf(note.rel) ? textOf(noteBody.body) : '';
      var html = useMemo(function () {
        return renderMarkdown(body);
      }, [note.rel, body]);

      return jsxs('div', {
        className: 'dswb_wrap',
        children: [
          jsxs('div', {
            className: 'dswb_crumb',
            children: [
              'Note Pipeline',
              jsx('i', { children: '/' }, 'slash'),
              note.name,
              jsx('span', { className: 'dswb_ver', children: BUILD_TAG }, 'ver')
            ]
          }, 'crumb'),
          jsxs('div', {
            style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' },
            children: [
              jsx('h1', { className: 'dswb_title', children: note.name }, 'title'),
              jsx('span', { className: 'dswb_callTag', 'data-tone': 'good', children: label }, 'category'),
              note.updated === ''
                ? null
                : jsx('span', { className: 'dswb_ver', children: note.updated }, 'updated')
            ]
          }, 'titleRow'),
          jsxs('div', {
            className: 'dswb_info',
            children: jsxs('dl', {
              className: 'dswb_infoBlock dswb_card dswb_lift',
              children: [
                jsx('dt', { children: 'description' }, 'dt'),
                jsx('dd', { children: note.description || '（空）' }, 'dd')
              ]
            }, 'desc')
          }, 'info'),
          note.errors && note.errors.length > 0
            ? jsx('div', { className: 'dswb_errorBlock', role: 'status', children: note.errors.join('；') }, 'errors')
            : null,
          failed
            ? jsx('div', { className: 'dswb_errorBlock', role: 'status', children: '读取正文失败：' + noteBody.error }, 'bodyError')
            : null,
          jsxs('section', {
            className: 'dswb_paper dswb_card',
            children: [
              jsxs('div', {
                className: 'dswb_paperHead',
                children: [
                  jsx('span', { className: 'dswb_paperTitle', children: '笔记' }, 'title'),
                  jsx('span', { className: 'dswb_paperPath', children: note.path, title: note.path }, 'path')
                ]
              }, 'head'),
              loading
                ? jsx('div', { className: 'dswb_stateText', children: '正在读取正文…' }, 'loading')
                : jsx(MarkdownBody, { html: html }, 'md')
            ]
          }, 'paper')
        ]
      }, 'note');
    }

    // ── 全局 AGENTS 详情 ──
    function AgentsDetailView(props) {
      var agent = props.agent;
      var agentsBody = props.agentsBody;
      var path = textOf(agent.path);
      var loading = agentsBody !== null && agentsBody.path === path && agentsBody.loading === true;
      var failed = agentsBody !== null && agentsBody.path === path && agentsBody.error !== '';
      var body = agentsBody !== null && agentsBody.path === path ? textOf(agentsBody.body) : '';
      var html = useMemo(function () {
        return renderMarkdown(body);
      }, [path, body]);
      var size = formatBytes(agent.bytes);
      var updated = formatTime(agent.mtime);

      var facts = [
        jsx('span', { className: 'dswb_tag', 'data-tone': 'accent', children: agent.scopeLabel }, 'scope')
      ];
      if (size !== '') facts.push(jsx('span', { className: 'dswb_tag', children: size }, 'size'));
      if (updated !== '') facts.push(jsx('span', { className: 'dswb_tag', children: updated }, 'updated'));

      return jsxs('div', {
        className: 'dswb_wrap',
        children: [
          jsxs('div', {
            className: 'dswb_crumb',
            children: [
              'Agent Pipeline',
              jsx('i', { children: '/' }, 'slash'),
              agent.name,
              jsx('span', { className: 'dswb_ver', children: BUILD_TAG }, 'ver')
            ]
          }, 'crumb'),
          jsx('div', {
            style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' },
            children: jsx('h1', { className: 'dswb_title', children: agent.name }, 'title')
          }, 'titleRow'),
          jsxs('div', {
            className: 'dswb_info',
            children: jsxs('dl', {
              className: 'dswb_infoBlock dswb_card dswb_lift',
              children: [
                jsx('dt', { children: '文件' }, 'dt'),
                jsx('dd', {
                  children: [
                    jsx('div', {
                      style: { fontFamily: T.mono, fontSize: '12px', wordBreak: 'break-all', color: T.muted },
                      children: path
                    }, 'path'),
                    jsx('div', { className: 'dswb_flagLine', style: { marginTop: '10px' }, children: facts }, 'facts')
                  ]
                }, 'dd')
              ]
            }, 'file')
          }, 'info'),
          agent.errors && agent.errors.length > 0
            ? jsx('div', { className: 'dswb_errorBlock', role: 'status', children: agent.errors.join('；') }, 'errors')
            : null,
          failed
            ? jsx('div', { className: 'dswb_errorBlock', role: 'status', children: '读取正文失败：' + agentsBody.error }, 'bodyError')
            : null,
          jsxs('section', {
            className: 'dswb_paper dswb_card',
            children: [
              jsxs('div', {
                className: 'dswb_paperHead',
                children: [
                  jsx('span', { className: 'dswb_paperTitle', children: agent.name }, 'title'),
                  jsx('span', { className: 'dswb_paperPath', children: path, title: path }, 'path')
                ]
              }, 'head'),
              loading
                ? jsx('div', { className: 'dswb_stateText', children: '正在读取正文…' }, 'loading')
                : jsx(MarkdownBody, { html: html }, 'md')
            ]
          }, 'paper')
        ]
      }, 'agents');
    }

    // ── 侧栏图标：16px 描边方框 + 三行文字 ──
    function SkillWorkbenchIcon(props) {
      var size = props && typeof props.size === 'number' && props.size > 0 ? props.size : 16;
      return jsx('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        children: [
          jsx('rect', {
            x: 2.25,
            y: 2.25,
            width: 11.5,
            height: 11.5,
            rx: 2.25,
            stroke: 'currentColor',
            strokeWidth: 1.2
          }, 'frame'),
          jsx('path', {
            d: 'M5.15 5.1h5.7M5.15 7.85h5.7M5.15 10.6h3.4',
            stroke: 'currentColor',
            strokeWidth: 1.2,
            strokeLinecap: 'round'
          }, 'lines')
        ]
      });
    }

    // ── 装配 ──
    function apply(ctx) {
      ctx.effect(function () {
        var style = document.createElement('style');
        style.dataset.plugin = 'dsh-skill-workbench';
        style.textContent = CSS;
        document.head.appendChild(style);
        return function () {
          if (style.parentNode) style.parentNode.removeChild(style);
        };
      }, 'dsh-skill-workbench: 样式');

      // 面板未挂载时收到外部跳转（笔记浮窗的「查看笔记」）：先记目标，挂载时取一次。
      ctx.effect(function () {
        var onOpen = function (event) {
          var detail = event !== null && event !== undefined ? event.detail : null;
          var next = detail !== null && detail !== undefined && typeof detail.tab === 'string' ? detail.tab : '';
          var note = detail !== null && detail !== undefined && typeof detail.note === 'string' ? detail.note : '';
          if (next === 'skill' || next === 'note' || next === 'agents' || next === 'stats') pendingTab = next;
          if (note !== '') pendingNote = note;
        };
        window.addEventListener('dsh-workbench:open', onOpen);
        return function () { window.removeEventListener('dsh-workbench:open', onOpen); };
      }, 'dsh-skill-workbench: 外部跳转');

      ctx.slots.inject('sidebar.panellist', function () {
        return ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: -10,
          label: function () { return PANEL_LABEL; }
        }, SkillWorkbenchIcon);
      });

      ctx.slots.inject('main', function () {
        return ctx.slots.register({
          name: 'main',
          key: PANEL_ID
        }, SkillWorkbenchPanel);
      });
    }
    return { apply: apply };
    })(ui);
