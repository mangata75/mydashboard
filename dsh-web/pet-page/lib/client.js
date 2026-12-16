window.__ModuleLoader__.load({
  id: "dsh-pet-page",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    const React = require("react");

    /** 宠物面板：把主区导航到 dsh 真实会话 */
    const PET_PANEL_ID = "pet-page";
    const SESSION_KEY = "dsh-pet-page:sessionId";
    // 宠物固定会话：写死在这里，任何浏览器/清缓存后打开都是同一条（用户要求「一直是这一个」）。
    // 2026-11-03：固定为鲸鱼娘（whale-soul）会话，点击只打开，不再动态新建。
    const PET_SESSION_FIXED = "session-448e5a53-313a-4932-b65d-35fbe7f72808";
    // 宠物页新建会话时要用的 Agent 模式（preset id）。留空 = 跟随当前默认模式。
    const PET_AGENT_PRESET = "whale-soul";
    // 找到的鲸鱼娘会话记住位置，下次直接复用（按会话日志里记录的 agentPreset 判断）。
    const PRESET_SESSION_KEY = "dsh-pet-page:presetSessionId:whale-soul";
    const DSH_CURRENT_KEY = "dsh.sessions.current";
    /** dashboard 里点「插件」时发来的消息：切到 dsh 原生插件页 */
    const PLUGINS_MESSAGE = "dsh:open-plugins";

    /**
     * 父页侧栏 = dashboard 的能力 + dsh 的插件页 + 宠物。
     * order 决定顺序；dsh 原生 Plugins 的 order 是 0，所以它天然落在第 2 位。
     */
    const ITEMS = [
      { key: "wb-newtask", label: "工作台", icon: "plus", scene: "new-task", embed: true, order: -10 },
      // key 与 dsh 原生插件面板同名：用更低 priority 压过它的侧栏项，面板仍用 dsh 原生的
      { key: "plugins", label: "插件", icon: "puzzle", native: true, order: 0, priority: -1 },
      // 创造空间：等价于 dsh「更多」菜单里的「创建你的插件」（agentPreset=cordis + 同款提示词），
      // 用户要求把这条能力单独提到「插件」下面，不再依赖 More 菜单。
      { key: "creator", label: "创造空间", icon: "wand", order: 5 },
      { key: "wb-dev", label: "项目", icon: "folder", scene: "dev", embed: true, order: 10 },
      { key: "wb-experts", label: "专家技能", icon: "spark", scene: "experts", embed: true, order: 20 },
      { key: "wb-library", label: "资料库", icon: "book", scene: "library", embed: true, order: 30 },
    ];

    const inject = ["slots", "layout", "uiWorkspace", "sessions"];

    function mainSessionId(ctx) {
      const snap = ctx.sessions.list.getSnapshot();
      const byId = snap && snap.byId ? snap.byId : {};
      const row = Object.values(byId).find(
        (r) => r && r.retainedBy && (r.retainedBy.mainView || 0) > 0,
      );
      return row ? row.id : null;
    }

    function hasSession(ctx, id) {
      const snap = ctx.sessions.list.getSnapshot();
      return Boolean(snap && snap.byId && snap.byId[id]);
    }

    function currentSessionIdFromStorage() {
      try {
        const raw = window.localStorage.getItem(DSH_CURRENT_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.sessionId ? parsed.sessionId : null;
      } catch (e) {
        return null;
      }
    }

    function svg(children, size) {
      return React.createElement(
        "svg",
        {
          width: size || 18,
          height: size || 18,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.7,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
        },
        children,
      );
    }

    function icon(kind) {
      return function SlotIcon(props) {
        const size = (props && props.size) || 18;
        switch (kind) {
          case "plus":
            return svg(
              [
                React.createElement("path", { key: "a", d: "M12 5v14" }),
                React.createElement("path", { key: "b", d: "M5 12h14" }),
              ],
              size,
            );
          case "folder":
            return svg(
              React.createElement("path", {
                d: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
              }),
              size,
            );
          case "spark":
            return svg(
              React.createElement("path", {
                d: "M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.4l-1.8-4.9L5 9.7l5.2-1.8L12 3Z",
              }),
              size,
            );
          case "book":
            return svg(
              [
                React.createElement("path", { key: "a", d: "M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2V5Z" }),
                React.createElement("path", { key: "b", d: "M8 3v18" }),
              ],
              size,
            );
          case "layers":
            return svg(
              [
                React.createElement("path", { key: "a", d: "M12 3l9 5-9 5-9-5 9-5Z" }),
                React.createElement("path", { key: "b", d: "M3 13l9 5 9-5" }),
              ],
              size,
            );
          case "puzzle":
            return svg(
              React.createElement("path", {
                d: "M9 4h6v3a2 2 0 1 0 4 0h1v6h-3a2 2 0 1 0 0 4h3v3H9v-3a2 2 0 1 0-4 0H4V9h3a2 2 0 1 0 0-4H9V4Z",
              }),
              size,
            );
          case "wand":
            return svg(
              [
                React.createElement("path", { key: "a", d: "M4 20l9-9" }),
                React.createElement("path", { key: "b", d: "M14 4l1.2 3.3L18.5 8.5l-3.3 1.2L14 13l-1.2-3.3L9.5 8.5l3.3-1.2L14 4Z" }),
              ],
              size,
            );
          case "pet":
            return svg(
              [
                React.createElement("path", {
                  key: "a",
                  d: "M20.5 12c-2.6 3.2-5.6 4.8-9 4.8S5.1 15.2 2.5 12c2.6-3.2 5.6-4.8 9-4.8s6.4 1.6 9 4.8Z",
                }),
                React.createElement("circle", { key: "b", cx: 8.2, cy: 11.2, r: 0.9, fill: "currentColor", stroke: "none" }),
              ],
              size,
            );
          default:
            return svg(React.createElement("circle", { cx: 12, cy: 12, r: 6 }), size);
        }
      };
    }

    /** dashboard 面板：embed=true 时隐藏 dashboard 自带外壳，只留该场景内容 */
    function makeDashPanel(item) {
      const qs = new URLSearchParams();
      if (item.embed) qs.set("embed", "1");
      if (item.scene) qs.set("scene", item.scene);
      // 指定要打开的会话（宠物用它固定到自己那条会话）
      if (item.session) qs.set("session", item.session);
      const src = `/wb/workspace${qs.toString() ? "?" + qs.toString() : ""}`;
      return function DashboardPanel() {
        return React.createElement("iframe", {
          src,
          title: `Harness Dashboard - ${item.label}`,
          style: { width: "100%", height: "100%", border: "0", display: "block", background: "#fff" },
        });
      };
    }

    /**
     * 创造空间：照搬 dsh 官方「创建你的插件」的动作
     * （@deepseek-ai/dsh-client-ui-entry-customization 的 createPlugin：
     *   ctx.uiWorkspace.startSession(undefined, { agentPreset:'cordis', prompt: createPrompt.sidebar, whenDraftExists:'append' })）。
     * 面板本身不可见，挂载即开会话，随后由 layout 回落到原生 conversation。
     */
    function makeCreatorPanel(ctx) {
      return function CreatorPanel() {
        React.useEffect(() => {
          try {
            ctx.uiWorkspace.startSession(undefined, {
              agentPreset: "cordis",
              prompt: "创建一个带左侧栏入口的 DSH 插件。",
              whenDraftExists: "append",
            });
          } catch (e) {
            console.error("[pet-page] 创造空间启动失败", e);
          }
        }, []);
        return React.createElement("div", { style: { display: "none" } });
      };
    }

    /** 最近有过活动的会话（updatedAt 最大）：宠物入口用它直接进对话，而不是落在新建页 */
    function recentSessionId(ctx) {
      try {
        const snap = ctx.sessions.list.getSnapshot();
        const byId = (snap && snap.byId) || {};
        let best = null;
        let bestAt = -1;
        for (const row of Object.values(byId)) {
          if (!row || !row.id) continue;
          const at = row.updatedAt || row.updated_at || 0;
          if (at > bestAt) {
            bestAt = at;
            best = row.id;
          }
        }
        return best;
      } catch (e) {
        return null;
      }
    }

    /** 会话快照里记录的 Agent 模式（preset id）；老会话可能没有该投影 */
    function sessionPreset(ctx, id) {
      try {
        const snap = ctx.sessions.list.getSnapshot();
        const row = snap && snap.byId ? snap.byId[id] : null;
        const value = row && row.projectionValues ? row.projectionValues.agentPreset : undefined;
        return typeof value === "string" ? value : undefined;
      } catch (e) {
        return undefined;
      }
    }

    /** 找一条仍是「鲸鱼娘」模式的会话：先看上回记住的，再扫全部会话取最近更新的一条 */
    function findPresetSession(ctx) {
      const read = () => {
        try {
          return window.localStorage.getItem(PRESET_SESSION_KEY);
        } catch (e) {
          return null;
        }
      };
      const remember = (id) => {
        try {
          window.localStorage.setItem(PRESET_SESSION_KEY, id);
        } catch (e) {
          /* 隐私模式下写不进去也无所谓 */
        }
      };
      const remembered = read();
      if (remembered && hasSession(ctx, remembered) && sessionPreset(ctx, remembered) === PET_AGENT_PRESET) {
        return remembered;
      }
      const snap = ctx.sessions.list.getSnapshot();
      const byId = (snap && snap.byId) || {};
      let best = null;
      let bestAt = -1;
      for (const row of Object.values(byId)) {
        if (!row || !row.id || sessionPreset(ctx, row.id) !== PET_AGENT_PRESET) continue;
        const at = typeof row.updatedAt === "number" ? row.updatedAt : 0;
        if (at >= bestAt) {
          best = row.id;
          bestAt = at;
        }
      }
      if (best) remember(best);
      return best;
    }

    /** 宠物面板：导航到宠物会话后由 layout 回落到原生 conversation */
    function makePetPanel(ctx) {
      return function PetPanel() {
        React.useEffect(() => {
          // 1) 固定会话：宠物始终打开同一条鲸鱼娘会话，只打开、不新建。
          //    固定 ID 非空时不再走动态发现/startSession，避免每点一次多一条 blank。
          if (PET_SESSION_FIXED) {
            window.localStorage.setItem(SESSION_KEY, PET_SESSION_FIXED);
            ctx.uiWorkspace.openSession(PET_SESSION_FIXED);
            return;
          }
          // 2) 兜底：只有固定 ID 为空时才动态查找/新建。
          const presetId = findPresetSession(ctx);
          if (presetId) {
            window.localStorage.setItem(SESSION_KEY, presetId);
            ctx.uiWorkspace.openSession(presetId);
            return;
          }
          // 没有就以「鲸鱼娘」模式新建一条，等它出现在会话列表里再写回。
          // agentPreset 只认未开始过的会话，所以这一步等于开一条干净的新会话。
          ctx.uiWorkspace.startSession(undefined, { agentPreset: PET_AGENT_PRESET });
          let ticks = 0;
          const iv = window.setInterval(() => {
            ticks += 1;
            const id = findPresetSession(ctx);
            if (id) {
              window.localStorage.setItem(SESSION_KEY, id);
              window.clearInterval(iv);
              return;
            }
            if (ticks > 20) window.clearInterval(iv);
          }, 300);
        }, []);
        return React.createElement("div", { style: { display: "none" } });
      };
    }

    /**
     * 宠物面板 = 桌宠的对话本身（与桌宠共用 dsh-pet 的 memory.json）。
     * 数据源就是 dsh-pet 自带的两个接口：
     *   GET  /dsh-pet-7340/chat?pet=&surface=web&rounds=N  读历史
     *   POST /dsh-pet-7340/chat?pet=&surface=web  {text}   发消息（写入同一份 memory，桌宠会冒泡说出回复）
     * 因此「桌宠气泡里说的话」和「这里看到的对话」是同一份记录，不是两套。
     */
    function makePetChatPanel() {
      const PET = "main";
      const BASE = "/dsh-pet-7340/chat?pet=" + PET + "&surface=web";

      const bubble = (m, i) => {
        const mine = m.role === "user";
        return React.createElement(
          "div",
          {
            key: i,
            style: {
              display: "flex",
              justifyContent: mine ? "flex-end" : "flex-start",
              margin: "6px 0",
            },
          },
          React.createElement(
            "div",
            {
              style: {
                maxWidth: "70%",
                padding: "9px 13px",
                borderRadius: 12,
                fontSize: 14,
                lineHeight: 1.55,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                background: mine ? "#1f6feb" : "#f0f1f3",
                color: mine ? "#fff" : "#1a1a1a",
              },
            },
            m.content,
          ),
        );
      };

      return function PetChatPanel() {
        const [msgs, setMsgs] = React.useState([]);
        const [text, setText] = React.useState("");
        const [sending, setSending] = React.useState(false);
        const [err, setErr] = React.useState(null);
        const listRef = React.useRef(null);

        const load = React.useCallback(async () => {
          try {
            const r = await fetch(BASE + "&rounds=200", { credentials: "include" });
            const j = await r.json();
            if (j && j.ok) setMsgs(j.messages || []);
            else setErr((j && (j.message || j.reason)) || "读取对话失败");
          } catch (e) {
            setErr("读取对话失败：" + String(e));
          }
        }, []);

        React.useEffect(() => {
          load();
        }, [load]);

        React.useEffect(() => {
          const el = listRef.current;
          if (el) el.scrollTop = el.scrollHeight;
        }, [msgs, sending]);

        const send = async () => {
          const t = text.trim();
          if (!t || sending) return;
          setSending(true);
          setErr(null);
          setText("");
          setMsgs((prev) => prev.concat([{ role: "user", content: t, ts: Date.now() }]));
          try {
            const r = await fetch(BASE, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ text: t }),
              credentials: "include",
            });
            const j = await r.json();
            if (!j || !j.ok) setErr((j && (j.message || j.reason)) || "发送失败");
            await load();
          } catch (e) {
            setErr("发送失败：" + String(e));
            await load();
          } finally {
            setSending(false);
          }
        };

        const onKeyDown = (e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        };

        return React.createElement(
          "div",
          {
            style: {
              display: "flex",
              flexDirection: "column",
              height: "100%",
              minHeight: 0,
              background: "#fff",
            },
          },
          React.createElement(
            "div",
            {
              ref: listRef,
              style: { flex: 1, minHeight: 0, overflowY: "auto", padding: "18px 22px" },
            },
            msgs.length
              ? msgs.map(bubble)
              : React.createElement(
                  "div",
                  { style: { color: "#999", fontSize: 14, padding: "24px 0" } },
                  "还没有对话，说点什么吧。",
                ),
            sending
              ? React.createElement(
                  "div",
                  { style: { color: "#999", fontSize: 13, margin: "6px 0" } },
                  "对方正在输入…",
                )
              : null,
          ),
          err
            ? React.createElement(
                "div",
                {
                  style: {
                    padding: "8px 22px",
                    color: "#b42318",
                    background: "#fef3f2",
                    fontSize: 13,
                    whiteSpace: "pre-wrap",
                  },
                },
                err,
              )
            : null,
          React.createElement(
            "div",
            {
              style: {
                borderTop: "1px solid #e6e8eb",
                padding: "12px 16px",
                display: "flex",
                gap: 8,
                alignItems: "flex-end",
              },
            },
            React.createElement("textarea", {
              value: text,
              placeholder: "说点什么…（Enter 发送，Shift+Enter 换行）",
              onChange: (e) => setText(e.target.value),
              onKeyDown: onKeyDown,
              rows: 1,
              style: {
                flex: 1,
                resize: "none",
                border: "1px solid #d6d9dd",
                borderRadius: 10,
                padding: "9px 12px",
                fontSize: 14,
                lineHeight: 1.5,
                fontFamily: "inherit",
                outline: "none",
                maxHeight: 160,
              },
            }),
            React.createElement(
              "button",
              {
                onClick: send,
                disabled: sending || !text.trim(),
                style: {
                  padding: "9px 16px",
                  borderRadius: 10,
                  border: 0,
                  background: sending || !text.trim() ? "#c9ced6" : "#1f6feb",
                  color: "#fff",
                  fontSize: 14,
                  cursor: sending || !text.trim() ? "default" : "pointer",
                },
              },
              sending ? "发送中" : "发送",
            ),
          ),
        );
      };
    }

    /** 父页侧栏的空间列表：数据直接取 dashboard 的 /wb/api/workspaces（同源，反代已鉴权） */
    const DASH_PANEL_ID = "wb-workspace";
    const SELECT_WORKSPACE_MESSAGE = "dsh:select-workspace";
    const WORKSPACES_CHANGED_MESSAGE = "dsh:workspaces-changed";

    function makeSpaceList(ctx) {
      return function SpaceList() {
        const [items, setItems] = React.useState([]);
        const [loading, setLoading] = React.useState(true);
        const [activeId, setActiveId] = React.useState(null);

        const load = React.useCallback(() => {
          // 空间清单以 workbench 目录为准：/wb/api/workbench/spaces 含 e2e、test-loop 等
          // 非 legacy 空间；/wb/api/workspaces 只有 4 条旧记录，仅作兜底。
          const pick = (j) =>
            j && Array.isArray(j.spaces) && j.spaces.length
              ? j.spaces.map((sp) => ({ name: sp.name, kind: sp.kind }))
              : null;
          fetch("/wb/api/workbench/spaces", { credentials: "include" })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
              const list = pick(j);
              if (list) return list;
              return fetch("/wb/api/workspaces", { credentials: "include" })
                .then((r) => (r.ok ? r.json() : null))
                .then((k) =>
                  k && Array.isArray(k.workspaces)
                    ? k.workspaces.map((w) => ({ name: w.name }))
                    : [],
                );
            })
            .then((list) => setItems(Array.isArray(list) ? list : []))
            .catch(() => setItems([]))
            .finally(() => setLoading(false));
        }, []);

        React.useEffect(() => {
          load();
        }, [load]);

        // dashboard 里增删空间后通知父页刷新（父页不轮询）
        React.useEffect(() => {
          const onMessage = (event) => {
            const data = event && event.data;
            if (data && data.type === WORKSPACES_CHANGED_MESSAGE) load();
          };
          window.addEventListener("message", onMessage);
          return () => window.removeEventListener("message", onMessage);
        }, [load]);

        const open = (ws) => {
          setActiveId(ws.name);
          try {
            ctx.layout.selectPanel(DASH_PANEL_ID);
          } catch (e) {
            /* 面板未就绪时忽略 */
          }
          // iframe 可能要等一拍才挂载，补发一次
          const push = () => {
            const frames = document.querySelectorAll("iframe");
            for (const frame of frames) {
              try {
                frame.contentWindow.postMessage(
                  { type: SELECT_WORKSPACE_MESSAGE, name: ws.name, kind: ws.kind, collapse: true },
                  "*",
                );
              } catch (e) {
                /* 跨域/未就绪 */
              }
            }
          };
          window.setTimeout(push, 350);
          window.setTimeout(push, 1400);
        };

        const rowStyle = (active) => ({
          display: "flex",
          alignItems: "center",
          gap: "6px",
          width: "100%",
          height: "28px",
          padding: "0 8px",
          border: "0",
          borderRadius: "6px",
          background: active ? "var(--ui-bg-hover, rgba(0,0,0,.06))" : "transparent",
          color: "var(--ui-text-primary, #1f2329)",
          font: "inherit",
          fontSize: "12px",
          textAlign: "left",
          cursor: "pointer",
          overflow: "hidden",
        });

        return React.createElement(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "2px", padding: "4px 0", minHeight: 0 } },
          React.createElement(
            "div",
            {
              style: {
                fontSize: "11px",
                color: "var(--ui-text-tertiary, #8a919b)",
                padding: "4px 8px",
                letterSpacing: ".02em",
              },
            },
            "空间",
          ),
          loading
            ? React.createElement(
                "div",
                { style: { fontSize: "12px", color: "var(--ui-text-quaternary, #b0b6bd)", padding: "2px 8px" } },
                "加载中…",
              )
            : items.length === 0
              ? React.createElement(
                  "div",
                  { style: { fontSize: "12px", color: "var(--ui-text-quaternary, #b0b6bd)", padding: "2px 8px" } },
                  "暂无空间",
                )
              : items.map((ws) =>
                  React.createElement(
                    "button",
                    {
                      key: ws.name,
                      type: "button",
                      title: ws.name,
                      onClick: () => open(ws),
                      style: rowStyle(activeId === ws.name),
                    },
                    React.createElement("span", {
                      style: {
                        width: "6px",
                        height: "6px",
                        borderRadius: "50%",
                        background:
                          activeId === ws.name
                            ? "var(--ui-accent, #4d6bfe)"
                            : "var(--ui-border-strong, #d0d5dc)",
                        flex: "0 0 auto",
                      },
                    }),
                    React.createElement(
                      "span",
                      { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                      ws.name,
                    ),
                  ),
                ),
        );
      };
    }

    /* ==================== 桌宠对话（只读抽屉） ==================== */

    /**
     * 宠物页 = 真实 dsh 会话（工具/审批/文件全在），而桌宠自己的闲聊走 dsh-pet 的轻量通道、
     * 记录在 memory.json。这里把那份记录以只读抽屉呈现：同页可见，但不写进会话历史
     * （dsh 会话日志是 zstd 流，官方没有追加消息的 API）。
     */
    const PET_MEMORY_BASE = "/dsh-pet-7340/chat?pet=main&surface=web";

    function currentPetSessionId() {
      try {
        return window.localStorage.getItem(SESSION_KEY) || PET_SESSION_FIXED || null;
      } catch (e) {
        return PET_SESSION_FIXED || null;
      }
    }

    function makePetMemoryAction() {
      return function PetMemoryAction(props) {
        // 这个 seat 是 session 作用域，正常会带 sessionId；取不到时退回 localStorage 判定
        const propSession = props && (props.sessionId || (props.session && props.session.id));
        const [isPet, setIsPet] = React.useState(false);
        const [open, setOpen] = React.useState(false);
        const [msgs, setMsgs] = React.useState([]);
        const [err, setErr] = React.useState(null);

        React.useEffect(() => {
          const tick = () => {
            const sid = propSession || currentSessionIdFromStorage();
            setIsPet(sid === currentPetSessionId());
          };
          tick();
          const iv = window.setInterval(tick, 1000);
          return () => window.clearInterval(iv);
        }, [propSession]);

        const load = React.useCallback(async () => {
          try {
            const r = await fetch(PET_MEMORY_BASE + "&rounds=120", { credentials: "include" });
            const j = await r.json();
            if (j && j.ok) {
              setMsgs(j.messages || []);
              setErr(null);
            } else {
              setErr((j && (j.message || j.reason)) || "读取桌宠对话失败");
            }
          } catch (e) {
            setErr("读取桌宠对话失败：" + String(e));
          }
        }, []);

        React.useEffect(() => {
          if (!open) return undefined;
          load();
          const iv = window.setInterval(load, 5000);
          return () => window.clearInterval(iv);
        }, [open, load]);

        if (!isPet) return null;

        const bubble = (m, i) => {
          const mine = m.role === "user";
          return React.createElement(
            "div",
            { key: i, style: { display: "flex", justifyContent: mine ? "flex-end" : "flex-start", margin: "6px 0" } },
            React.createElement(
              "div",
              {
                style: {
                  maxWidth: "78%",
                  padding: "7px 11px",
                  borderRadius: 10,
                  fontSize: 13,
                  lineHeight: 1.55,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  background: mine ? "#1f6feb" : "#f1f2f4",
                  color: mine ? "#fff" : "#1a1a1a",
                },
              },
              m.content,
            ),
          );
        };

        return React.createElement(
          React.Fragment,
          null,
          React.createElement(
            "button",
            {
              type: "button",
              onClick: () => setOpen(!open),
              title: "桌宠对话记录（只读）",
              style: {
                display: "flex",
                alignItems: "center",
                gap: 6,
                height: 28,
                padding: "0 10px",
                borderRadius: 8,
                border: "1px solid var(--ui-border, #e0e3e8)",
                background: open ? "var(--ui-bg-hover, rgba(0,0,0,.06))" : "transparent",
                color: "var(--ui-text-primary, #1f2329)",
                font: "inherit",
                fontSize: 12,
                cursor: "pointer",
              },
            },
            "桌宠对话",
          ),
          open
            ? React.createElement(
                "div",
                {
                  style: {
                    position: "fixed",
                    right: 20,
                    top: 64,
                    bottom: 24,
                    width: 340,
                    zIndex: 60,
                    display: "flex",
                    flexDirection: "column",
                    background: "#fff",
                    border: "1px solid #e0e3e8",
                    borderRadius: 12,
                    boxShadow: "0 12px 32px rgba(0,0,0,.16)",
                    overflow: "hidden",
                  },
                },
                React.createElement(
                  "div",
                  {
                    style: {
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "10px 12px",
                      borderBottom: "1px solid #eef0f2",
                      fontSize: 13,
                      fontWeight: 600,
                    },
                  },
                  "桌宠对话（只读）",
                  React.createElement("span", { style: { flex: 1 } }),
                  React.createElement(
                    "button",
                    {
                      type: "button",
                      onClick: () => setOpen(false),
                      style: {
                        border: 0,
                        background: "transparent",
                        fontSize: 16,
                        lineHeight: 1,
                        cursor: "pointer",
                        color: "#8a919b",
                      },
                    },
                    "✕",
                  ),
                ),
                React.createElement(
                  "div",
                  { style: { flex: 1, minHeight: 0, overflowY: "auto", padding: "10px 12px" } },
                  err
                    ? React.createElement("div", { style: { color: "#b42318", fontSize: 12 } }, err)
                    : msgs.length
                      ? msgs.map(bubble)
                      : React.createElement("div", { style: { color: "#999", fontSize: 12 } }, "还没有桌宠对话。"),
                ),
                React.createElement(
                  "div",
                  { style: { padding: "8px 12px", borderTop: "1px solid #eef0f2", color: "#8a919b", fontSize: 11 } },
                  "来自 dsh-pet 的 memory.json · 与右下角桌宠同一份记录",
                ),
              )
            : null,
        );
      };
    }

    function apply(ctx) {
      // 插件页里这个开关一旦关闭，父页整套导航会消失（导航本身由本插件提供）。
      // 只在「已启用」状态下锁住；若已被关闭，仍允许点开恢复。
      ctx.effect(() => {
        const style = document.createElement("style");
        style.setAttribute("data-dsh-pet-page", "lock-self-switch");
        style.textContent =
          '[role="switch"][aria-label="Enable dsh-pet-page"][aria-checked="true"]' +
          "{pointer-events:none!important;opacity:.45!important;cursor:not-allowed!important}" +
          // dsh 0.2.1-rc.4 起 ui-entry-customization 会在侧栏加一个 More（浏览更多插件 / 创建你的插件）。
          // 「创建你的插件」已由侧栏「创造空间」接管，这里收掉多余入口。
          // 注意：中文界面 aria-label 是「更多」、英文才是「More」——只盖英文会漏（2026-10-30 修复）；
          // 再用更多锚点的 class 兜底，dsh 升级换了 hash 时 aria 那一条仍能命中。
          "nav button[aria-label='More'],nav button[aria-label='更多']{display:none!important}" +
          "nav [class*='moreAnchor']{display:none!important}" +
          // 侧栏底部那个「更多」（展开是 Settings / Feedback / Sign in）也一并收掉
          ".hHd-Xa_settingsArea{display:none!important}" +
          // dsh 新建会话的空状态：标题块（Into the Unknown + Preview 徽标）和 projects 工作区按钮。
          // 只收这两块，Agent mode 选择器和输入框必须留着（要能切「鲸鱼娘」）。
          ".pXSMma_root{display:none!important}" +
          "button.pXSMma_workspace{display:none!important}";
        document.head.appendChild(style);
        return () => style.remove();
      }, "pet-page: 锁定自身插件开关");

      // 桌宠右键菜单里的「显示位置」整项隐藏：display 固定 both（网页+桌面都显示），
      // 不需要再从菜单里切换，避免误改成 desktop 后网页端直接看不到宠物。
      ctx.effect(() => {
        const fix = (menu) => {
          menu.querySelectorAll(".dsh-pet-menu-item").forEach((el) => {
            const t = (el.textContent || "").trim();
            // 「显示位置」父项 + 它的四个子项（仅网页/仅桌面/两者/都不）一起收掉
            if (t.indexOf("显示位置") === 0 || ["仅网页", "仅桌面", "两者", "都不"].indexOf(t) >= 0) {
              el.style.display = "none";
            }
          });
        };
        const mo = new MutationObserver(() => {
          document.querySelectorAll(".dsh-pet-menu").forEach(fix);
        });
        mo.observe(document.body, { childList: true, subtree: true });
        return () => mo.disconnect();
      }, "pet-page: 隐藏桌宠右键“显示位置”");
      // 0：侧栏的「工作区 / 会话浏览」区块（sidebar.workspaces，single slot）
      // 由 dsh-client-ui-workspace 用 priority 0 注册；这里用 priority -1 压过它（lowest renders），
      // 换成 dashboard 的空间列表 —— 这样父页只剩一个「工作区」，且展示的是子页的空间。
      ctx.slots.inject("sidebar.workspaces", () =>
        ctx.slots.register(
          { name: "sidebar.workspaces", priority: -1 },
          makeSpaceList(ctx),
        ),
      );

      // 2–5：dashboard 的四个单场景；native 项只覆盖侧栏（面板用 dsh 原生的）
      // 注：侧栏「工作区」项已删除，但它承载的完整 dashboard 面板要保留——
      // 空间列表点击时 selectPanel("wb-workspace") 依赖它。
      ITEMS.forEach((item) => {
        // creator 的面板在下面单独注册（它执行 dsh 动作，不是 iframe）
        if (!item.native && item.key !== "creator") {
          ctx.slots.inject("main", () =>
            ctx.slots.register({ name: "main", key: item.key }, makeDashPanel(item)),
          );
        }
        ctx.slots.inject("sidebar.panellist", () =>
          ctx.slots.register(
            {
              name: "sidebar.panellist",
              id: item.key,
              order: item.order,
              ...(item.priority !== undefined ? { priority: item.priority } : {}),
              label: () => item.label,
            },
            icon(item.icon),
          ),
        );
      });

      // 创造空间：普通 ITEMS 走 iframe，这一项要执行 dsh 官方动作（起 cordis 会话）
      ctx.slots.inject("main", () =>
        ctx.slots.register({ name: "main", key: "creator" }, makeCreatorPanel(ctx)),
      );

      // 工作区面板（无侧栏入口）：点空间时由 selectPanel("wb-workspace") 打开
      ctx.slots.inject("main", () =>
        ctx.slots.register(
          { name: "main", key: DASH_PANEL_ID },
          makeDashPanel({ label: "工作区", embed: false, scene: null }),
        ),
      );

      // 6：宠物页 = **真实 dsh 会话**（工具/审批/文件等全部能力），不再用自绘气泡窗。
      // 桌宠本体（右下角）保持原状，它的闲聊记录在会话头的「桌宠对话」抽屉里只读可见。
      // 若想回到旧的自绘气泡页，把下面 makePetPanel(ctx) 换成 makePetChatPanel() 即可。
      ctx.slots.inject("main", () =>
        ctx.slots.register({ name: "main", key: PET_PANEL_ID }, makePetPanel(ctx)),
      );
      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          { name: "sidebar.panellist", id: PET_PANEL_ID, order: 40, label: () => "宠物" },
          icon("pet"),
        ),
      );

      // 宠物会话头：只读「桌宠对话」抽屉（只在这个会话的 header 里出现）
      // 用 header.actions（list/session 作用域）而不是 views.actions——后者是 View 页签
      // 「More」菜单里的行，要展开菜单才渲染（2026-10-30 实测）。
      ctx.slots.inject("conversation.session.header.actions", () =>
        ctx.slots.register(
          { name: "conversation.session.header.actions", id: "pet-memory", order: 25 },
          makePetMemoryAction(),
        ),
      );

      // 默认落在「工作台」
      ctx.effect(() => {
        const timer = window.setTimeout(() => {
          try {
            ctx.layout.selectPanel("wb-newtask");
          } catch (e) {
            console.error("[pet-page] 默认面板切换失败", e);
          }
        }, 600);
        return () => window.clearTimeout(timer);
      }, "pet-page: 默认展示工作台");

      // 功能辐射：dashboard 内点「插件」→ 父页切到 dsh 原生插件页
      ctx.effect(() => {
        const onMessage = (event) => {
          const data = event && event.data;
          if (data && data.type === PLUGINS_MESSAGE) {
            ctx.layout.selectPanel("plugins");
          }
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
      }, "pet-page: dashboard → dsh 消息桥");
    }

    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  },
});
