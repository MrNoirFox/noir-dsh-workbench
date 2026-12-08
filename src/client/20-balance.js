// ── 余额浮窗（原 dsh-balance-plugin 浏览器半）──
var balancePanel = (function (ui) {
    var react = require("react");
    var jsxRuntime = require("react/jsx-runtime");
    var jsx = jsxRuntime.jsx;
    var jsxs = jsxRuntime.jsxs;
    var useState = react.useState;
    var useEffect = react.useEffect;
    var useRef = react.useRef;
    var useCallback = react.useCallback;
    var FloatingPanel = ui.FloatingPanel;

    // ────────────────────────────────────────────────────────────────────
    // 样式：只留内容区。外壳样式与 --dsui-* 令牌在同包的 10-ui 段里；
    // 颜色取 DSH 浅色主题的静态色板，不用品牌色。
    // ────────────────────────────────────────────────────────────────────
    var CSS = [
      ".dbp_pill_amount{font-weight:600;font-variant-numeric:tabular-nums}",
      ".dbp_pill_today{color:var(--dsui-text-muted);font-variant-numeric:tabular-nums}",
      ".dbp_dot{width:6px;height:6px;border-radius:50%;flex:none;background:var(--dsw-static-green-500,#22c55e)}",
      ".dbp_dot_idle{background:var(--dsw-static-neutral-300,#d4d4d4)}",
      ".dbp_dot_warn{background:var(--dsw-static-amber-500,#f59e0b)}",
      ".dbp_dot_err{background:var(--dsw-static-red-600,#ec1313)}",
      ".dbp_title{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:600;line-height:1.35;color:var(--dsui-text);margin-bottom:10px}",
      ".dbp_row{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding:4px 0}",
      ".dbp_key{font-size:13px;color:var(--dsui-text-muted);white-space:nowrap}",
      ".dbp_val{font-size:13px;font-weight:500;font-variant-numeric:tabular-nums;text-align:right;color:var(--dsui-text)}",
      ".dbp_val_brand{font-size:15px;font-weight:600}",
      ".dbp_sub{margin-top:0;font-size:12px;line-height:1.5;text-align:right;color:var(--dsui-text-weak);font-variant-numeric:tabular-nums}",
      ".dbp_foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;padding-top:8px;border-top:1px solid var(--dsui-hairline);font-size:12px;color:var(--dsui-text-weak)}",
      ".dbp_action{border:none;background:none;padding:0;font:inherit;font-size:12px;cursor:pointer;color:var(--dsui-text)}",
      ".dbp_action:hover{color:var(--dsui-text-muted)}",
      ".dbp_action:disabled{cursor:default;color:var(--dsui-text-weak)}",
      ".dbp_err{margin-top:6px;font-size:12px;color:var(--dsw-static-red-600,#ec1313)}"
    ].join("\n");

    var CSS_ID = "dsh-balance-plugin/style";
    if (typeof document !== "undefined"
      && document.querySelector('style[data-plugin-css="' + CSS_ID + '"]') === null) {
      var styleTag = document.createElement("style");
      styleTag.dataset.plugin = "dsh-balance-plugin";
      styleTag.dataset.pluginCss = CSS_ID;
      styleTag.textContent = CSS;
      document.head.appendChild(styleTag);
    }

    // ────────────────────────────────────────────────────────────────────
    // 工具
    // ────────────────────────────────────────────────────────────────────
    var POSITION_KEY = "noir-dsh-workbench:position:balance";

    function num(value) {
      var n = Number(value);
      return isFinite(n) ? n : 0;
    }

    function fmtMoney(value, currency) {
      if (value === null || value === undefined || !isFinite(Number(value))) return "—";
      var cur = String(currency || "CNY").toUpperCase();
      var n = Number(value);
      if (cur === "CNY") return "¥" + n.toFixed(2);
      if (cur === "USD") return "$" + n.toFixed(2);
      return n.toFixed(2) + " " + cur;
    }

    function fmtClock(ts) {
      if (!ts) return "—";
      var d = new Date(Number(ts));
      var pad = function (x) { return String(x).padStart(2, "0"); };
      return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
    }

    // ────────────────────────────────────────────────────────────────────
    // 数据
    // ────────────────────────────────────────────────────────────────────
    function useSnapshot(defaultPollMs) {
      var [state, setState] = useState({ data: null, error: null, refreshing: false });
      var aliveRef = useRef(true);
      var timerRef = useRef(0);
      var pollMs = (state.data && state.data.client && state.data.client.pollMs) || defaultPollMs;

      var request = useCallback(function (force) {
        var url = force ? "/noir-dsh-workbench/balance/refresh" : "/noir-dsh-workbench/balance";
        return fetch(url, { headers: { accept: "application/json" }, credentials: "same-origin" })
          .then(function (response) {
            if (!response.ok) throw new Error("HTTP " + response.status);
            return response.json();
          })
          .then(function (data) {
            if (!aliveRef.current) return;
            setState({
              data: data,
              error: data && data.ok === false ? String(data.error || "请求失败") : null,
              refreshing: false
            });
          })
          .catch(function (error) {
            if (!aliveRef.current) return;
            setState(function (previous) {
              return {
                data: previous.data,
                error: String((error && error.message) || error),
                refreshing: false
              };
            });
          });
      }, []);

      useEffect(function () {
        aliveRef.current = true;
        request(false);
        var schedule = function () {
          timerRef.current = window.setTimeout(function () {
            if (!aliveRef.current) return;
            request(false);
            schedule();
          }, pollMs);
        };
        schedule();
        var onVisibility = function () {
          if (!document.hidden) request(false);
        };
        document.addEventListener("visibilitychange", onVisibility);
        return function () {
          aliveRef.current = false;
          window.clearTimeout(timerRef.current);
          document.removeEventListener("visibilitychange", onVisibility);
        };
      }, [request, pollMs]);

      return [state, request, setState];
    }

    // ────────────────────────────────────────────────────────────────────
    // 卡片内容
    // ────────────────────────────────────────────────────────────────────
    function detailRows(key, label, value, options) {
      var opts = options || {};
      var valueClass = "dbp_val" + (opts.brand ? " dbp_val_brand" : "");
      var nodes = [jsxs("div", {
        className: "dbp_row",
        children: [
          jsx("span", { className: "dbp_key", children: label }),
          jsx("span", { className: valueClass, children: value })
        ]
      }, key)];
      if (opts.sub) nodes.push(jsx("div", { className: "dbp_sub", children: opts.sub }, key + "-sub"));
      return nodes;
    }

    function balanceBody(data, error) {
      var balance = data.balance || null;
      var today = data.today || null;
      var currency = (balance && balance.currency) || "CNY";
      var total = balance ? balance.total : null;
      var todayUsed = today ? num(today.used) : 0;
      var rows = [];

      rows.push.apply(rows, detailRows("balance", "余额", fmtMoney(total, currency), {
        brand: true,
        sub: balance && num(balance.toppedUp) > 0 && num(balance.granted) > 0
          ? "充值 " + fmtMoney(balance.toppedUp, currency) + " · 赠金 " + fmtMoney(balance.granted, currency)
          : null
      }));
      rows.push.apply(rows, detailRows("today", "今日已用", fmtMoney(todayUsed, currency)));

      if (error) rows.push(jsx("div", { className: "dbp_err", children: String(error) }, "error"));

      return { rows: rows, balance: balance, currency: currency, total: total, todayUsed: todayUsed };
    }

    function Widget() {
      var visible = ui.useUiSetting('balance');
      var defaultPollMs = 5000;
      var openPair = useState(false);
      var open = openPair[0];
      var setOpen = openPair[1];
      var snapshot = useSnapshot(defaultPollMs);
      var state = snapshot[0];
      var request = snapshot[1];
      var setState = snapshot[2];

      if (!visible) return null;

      var data = state.data || {};
      var balance = data.balance || null;
      var error = state.error || (balance && balance.error) || null;
      var body = balanceBody(data, error);
      var total = body.total;
      var currency = body.currency;
      var todayUsed = body.todayUsed;

      var dotClass = "dbp_dot";
      if (error && !balance) dotClass += " dbp_dot_err";
      else if (error || (balance && balance.stale)) dotClass += " dbp_dot_warn";
      else if (!balance || total === null) dotClass += " dbp_dot_idle";

      var pill = [
        jsx("span", { className: dotClass, key: "dot" }, "dot"),
        jsx("span", { className: "dbp_pill_amount", children: fmtMoney(total, currency) }, "amount"),
        jsx("span", { className: "dbp_pill_today", children: "今日 " + fmtMoney(todayUsed, currency) }, "today")
      ];

      var rows = body.rows.slice();
      rows.push(jsxs("div", {
        className: "dbp_foot",
        children: [
          jsx("span", {
            children: "更新于 " + fmtClock(balance && balance.at) + (balance && balance.stale ? "（陈旧）" : "")
          }, "time"),
          jsx("button", {
            className: "dbp_action",
            disabled: state.refreshing,
            onClick: function () {
              setState(function (previous) {
                return { data: previous.data, error: previous.error, refreshing: true };
              });
              request(true);
            },
            children: state.refreshing ? "刷新中…" : "刷新"
          }, "refresh")
        ]
      }, "foot"));

      var content = [
        jsxs("div", {
          className: "dbp_title",
          key: "title",
          children: [
            jsx("span", { children: "DeepSeek 余额" }, "label"),
            jsx("span", { className: dotClass }, "dot")
          ]
        }, "title"),
        jsx("div", { key: "body", children: rows }, "body")
      ];

      return jsx(FloatingPanel, {
        open: open,
        onOpenChange: setOpen,
        positionKey: POSITION_KEY,
        initialPosition: { x: window.innerWidth - 200, y: window.innerHeight - 56 },
        pill: pill,
        children: content,
        cardStyle: { minWidth: "236px", padding: "14px 16px 12px" },
        cardMaxHeight: 260,
        pillProps: { title: "DeepSeek 余额 · 拖动可移动" }
      }, "widget");
    }

    // ────────────────────────────────────────────────────────────────────
    // 装配
    // ────────────────────────────────────────────────────────────────────
    var inject = ["slots"];

    function apply(ctx) {
      ctx.slots.inject("shell.overlay", function () {
        return ctx.slots.register({
          name: "shell.overlay",
          id: "balance",
          order: 60
        }, Widget);
      });
    }
    return { apply: apply };
    })(ui);
