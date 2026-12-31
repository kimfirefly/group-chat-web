// 消息域：列表 / 发送 / 编辑 / 撤回 / 已读 / 表情 / 置顶 / 收藏纪要
import { json } from "../http.js";
import { mentionNames, canManage, memberKey, nowStamp } from "../store.js";
import { runRelay, patrolTick } from "../runtime.js";

function windowLeftMs(app, msg) {
  const born = app.store.tsOf(msg.id, msg.time);
  return born + app.config.editWindowMin * 60000 - Date.now();
}

export function register(router, app) {
  const store = app.store;

  router.get("/api/messages", ({ res }) => {
    const read = store.readMap();
    const messages = store.parseInbox().map(x => ({
      ...x,
      ts: store.tsOf(x.id, x.time),
      edited: (store.meta.edits && store.meta.edits[x.id]) || null,
      recalled: !!(store.meta.recalled && store.meta.recalled[x.id]),
      mentions: mentionNames(store.members, x.body),
      reactions: (store.meta.reactions && store.meta.reactions[x.id]) || {},
      pin: (store.meta.pins && store.meta.pins[x.id]) || null,
    }));
    return json(res, 200, { messages, members: store.members, read, editWindowMin: app.config.editWindowMin });
  });

  router.post("/api/send", ({ req, res }) => {
    return app.readBody(req, async body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const { text, from } = body;
      const sender = store.members.find(m => m.name === from && (!m.relay || m.humanSide));
      if (!text || !text.trim()) return json(res, 400, { ok: false, error: "空消息" });
      if (!sender) return json(res, 400, { ok: false, error: "未知发言人（只能以名册中的成员身份发送）" });
      try {
        await store.appendMessage(sender.name, "全员", text.trim());
      } catch (e) {
        return json(res, 500, { ok: false, error: "写入失败（写锁超时？）: " + app.redact(String(e && e.message || e)) });
      }
      try { store.addRemindersFromText(text.trim(), sender.name); } catch (e) { console.log("[定时提醒] 登记失败: " + (e && e.message || e)); }
      json(res, 200, { ok: true });
      // @点名唤醒：正文 @到某位 AI 中继成员 → 立刻叫醒回话
      const wakeKeys = new Set(store.members.filter(x => x.relay && text.includes("@" + x.name)).map(x => memberKey(x)));
      for (const k of wakeKeys) {
        setImmediate(() => runRelay(app, k)
          .then(r => console.log(`[@唤醒] 点名 ${k}: ok=${r.ok}${r.error ? " " + r.error : ""}`))
          .catch(() => {}));
      }
      setImmediate(() => { patrolTick(app).catch(() => {}); });
    });
  });

  // —— 编辑（窗口期内本人/群主代管）——
  router.post("/api/edit", ({ req, res }) => {
    return app.readBody(req, async body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const id = Number(body.id), by = String(body.by || ""), text = String(body.text || "");
      const msg = store.parseInbox().find(x => x.id === id);
      if (!msg) return json(res, 404, { ok: false, error: "找不到该消息（可能已留档，请去搜索存档）" });
      if (!canManage(store.members, msg, by)) return json(res, 403, { ok: false, error: "只能编辑自己发的消息" });
      if (store.meta.recalled && store.meta.recalled[id]) return json(res, 403, { ok: false, error: "已撤回的消息不能编辑" });
      const left = windowLeftMs(app, msg);
      if (left <= 0) return json(res, 403, { ok: false, error: `已过 ${app.config.editWindowMin} 分钟编辑窗口，不能再改` });
      if (!text.trim()) return json(res, 400, { ok: false, error: "内容不能为空" });
      if (!(await store.rewriteBlockBody(id, text))) return json(res, 500, { ok: false, error: "改写失败" });
      if (!store.meta.edits) store.meta.edits = {};
      const prev = store.meta.edits[id] || { count: 0 };
      store.meta.edits[id] = { count: prev.count + 1, at: nowStamp(), by };
      store.saveMeta();
      json(res, 200, { ok: true, leftMs: left });
    });
  });

  // —— 撤回（窗口期内本人/群主代管；留痕保编号）——
  router.post("/api/recall", ({ req, res }) => {
    return app.readBody(req, async body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const id = Number(body.id), by = String(body.by || "");
      const msg = store.parseInbox().find(x => x.id === id);
      if (!msg) return json(res, 404, { ok: false, error: "找不到该消息" });
      if (!canManage(store.members, msg, by)) return json(res, 403, { ok: false, error: "只能撤回自己发的消息" });
      if (store.meta.recalled && store.meta.recalled[id]) return json(res, 400, { ok: false, error: "该消息已撤回" });
      const left = windowLeftMs(app, msg);
      if (left <= 0) return json(res, 403, { ok: false, error: `已过 ${app.config.editWindowMin} 分钟撤回窗口` });
      if (!(await store.rewriteBlockBody(id, "（消息已撤回 🫥）"))) return json(res, 500, { ok: false, error: "撤回失败" });
      if (!store.meta.recalled) store.meta.recalled = {};
      store.meta.recalled[id] = { at: nowStamp(), by };
      store.saveMeta();
      json(res, 200, { ok: true });
    });
  });

  // —— 已读：人工/网页端浏览游标 ——
  router.post("/api/markread", ({ req, res }) => {
    return app.readBody(req, body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const name = String(body.reader || ""), id = Number(body.id) || 0;
      const mem = store.members.find(m => m.name === name);
      if (!mem) return json(res, 404, { ok: false, error: "未知成员" });
      if (!store.meta.read) store.meta.read = {};
      const key = memberKey(mem);
      store.meta.read[key] = Math.max(Number(store.meta.read[key]) || 0, id);
      store.saveMeta();
      json(res, 200, { ok: true, read: store.readMap() });
    });
  });

  // —— 表情回应（同一个人同一表情再点=取消）——
  router.post("/api/react", ({ req, res }) => {
    return app.readBody(req, body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const id = Number(body.id), emoji = String(body.emoji || "").trim(), by = String(body.by || "");
      const msg = store.parseInbox().find(x => x.id === id);
      if (!msg) return json(res, 404, { ok: false, error: "找不到该消息" });
      if (!store.members.some(m => m.name === by)) return json(res, 404, { ok: false, error: "未知身份" });
      if (!emoji || emoji.length > 8) return json(res, 400, { ok: false, error: "表情不合法（最多 8 字符）" });
      if (!store.meta.reactions) store.meta.reactions = {};
      if (!store.meta.reactions[id]) store.meta.reactions[id] = {};
      const set = store.meta.reactions[id];
      const list = set[emoji] || (set[emoji] = []);
      const idx = list.indexOf(by);
      if (idx >= 0) list.splice(idx, 1); else list.push(by);
      if (!list.length) delete set[emoji];
      if (!Object.keys(set).length) delete store.meta.reactions[id];
      store.saveMeta();
      json(res, 200, { ok: true, reactions: (store.meta.reactions && store.meta.reactions[id]) || {} });
    });
  });

  // —— 收藏/置顶（同一人再点=取消）——
  router.post("/api/pin", ({ req, res }) => {
    return app.readBody(req, body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const id = Number(body.id), by = String(body.by || "");
      const msg = store.parseInbox().find(x => x.id === id);
      if (!msg) return json(res, 404, { ok: false, error: "找不到该消息" });
      if (!store.members.some(m => m.name === by)) return json(res, 404, { ok: false, error: "未知身份" });
      if (!store.meta.pins) store.meta.pins = {};
      let pin = store.meta.pins[id] || null;
      if (pin && pin.by === by) {
        delete store.meta.pins[id];
        pin = null;
      } else {
        pin = { at: nowStamp(), by };
        store.meta.pins[id] = pin;
      }
      store.saveMeta();
      json(res, 200, { ok: true, pin });
    });
  });

  // —— 收藏纪要（把信箱里所有收藏的消息拼成一份 markdown 纪要）——
  router.get("/api/pindigest", ({ res }) => {
    try {
      const msgs = store.parseInbox().filter(x => store.meta.pins && store.meta.pins[x.id]);
      const lines = ["# 📌 Group Chat 收藏纪要", "",
        `> 生成：${nowStamp()} · 信箱内 ${msgs.length} 条已收藏消息（按编号升序）`, ""];
      for (const x of msgs) {
        const pin = store.meta.pins[x.id];
        lines.push(`## #${x.id} | ${x.time} | ${x.from} → ${x.to}（📌 ${pin.by} @ ${pin.at}）`);
        const body = String(x.body || "");
        lines.push(body.length > 500 ? body.slice(0, 500) + "\n…（过长已截断）" : body);
        lines.push("");
      }
      return json(res, 200, { ok: true, count: msgs.length, digest: lines.join("\n").trim() });
    } catch (e) {
      return json(res, 500, { ok: false, error: app.redact(String(e && e.message || e)) });
    }
  });
}
