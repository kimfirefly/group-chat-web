// 调度设置路由：读取/写入自动巡群、留档、值班表、日报等参数
import { json } from "../http.js";
import { relayActiveKeys, dutyStatus, schedulePatrol, aiChainLength } from "../runtime.js";
import { memberKey } from "../store.js";

export function register(router, app) {
  const store = app.store;

  router.get("/api/settings", ({ res }) => {
    const { settings } = store.state;
    return json(res, 200, {
      ...settings,
      onDuty: relayActiveKeys(app),
      duty: dutyStatus(app),
      patrolPaused: store.patrolPaused,
      aiChain: aiChainLength(app),
      editWindowMin: app.config.editWindowMin,
    });
  });

  router.post("/api/settings", ({ req, res }) => {
    return app.readBody(req, body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const { settings } = store.state;
      const relayKeys = store.members.filter(m => m.relay).map(m => memberKey(m));
      if (typeof body.autoPatrol === "boolean") settings.autoPatrol = body.autoPatrol;
      if (Number.isFinite(+body.patrolIntervalSec)) {
        settings.patrolIntervalSec = Math.min(3600, Math.max(15, +body.patrolIntervalSec));
      }
      if (Number.isFinite(+body.maxAiChain)) {
        settings.maxAiChain = Math.min(50, Math.max(2, Math.round(+body.maxAiChain)));
      }
      if (Number.isFinite(+body.autoArchiveKeep)) {
        settings.autoArchiveKeep = Math.min(200, Math.max(10, Math.round(+body.autoArchiveKeep)));
      }
      if (Number.isFinite(+body.autoArchiveAt)) {
        settings.autoArchiveAt = Math.min(2000, Math.max(30, Math.round(+body.autoArchiveAt)));
      }
      // 值班名单（只接受合法中继 key，去重；空数组=全员休息）
      if (Array.isArray(body.activeRelays)) {
        settings.activeRelays = [...new Set(body.activeRelays.filter(k => relayKeys.includes(k)))];
      }
      // 定时值班表排班（dutyPlan 键 0-6，值=中继 key 数组，空数组=该天休息）
      if (body.dutyPlan !== undefined) {
        if (body.dutyPlan === null) {
          settings.dutyPlan = null;
          settings.dutyAppliedDate = "";
        } else if (typeof body.dutyPlan === "object") {
          const dp = {};
          for (const k of Object.keys(body.dutyPlan)) {
            if (!/^[0-6]$/.test(k)) continue;
            const arr = Array.isArray(body.dutyPlan[k])
              ? [...new Set(body.dutyPlan[k].filter(x => relayKeys.includes(x)))]
              : [];
            dp[k] = arr;
          }
          settings.dutyPlan = dp;
          settings.dutyAppliedDate = "";
        }
      }
      if (Number.isFinite(+body.dutyApplyHour)) {
        settings.dutyApplyHour = Math.min(23, Math.max(0, Math.round(+body.dutyApplyHour)));
        settings.dutyAppliedDate = "";
      }
      if (typeof body.dailyReport === "boolean") settings.dailyReport = body.dailyReport;
      if (Number.isFinite(+body.dailyReportHour)) {
        settings.dailyReportHour = Math.min(23, Math.max(0, Math.round(+body.dailyReportHour)));
        settings.dailyReportLastDate = "";
      }
      if (typeof body.dailyReportLastDate === "string") settings.dailyReportLastDate = body.dailyReportLastDate;
      if (typeof body.browserCdp === "string" || body.browserCdp === null) {
        settings.browserCdp = body.browserCdp || null;
      }
      store.saveSettings();
      schedulePatrol(app);
      json(res, 200, { ok: true, ...settings, onDuty: relayActiveKeys(app), duty: dutyStatus(app) });
    });
  });
}
