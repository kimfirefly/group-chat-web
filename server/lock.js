// 跨进程写锁：原子 mkdir 语义。
// mkdir 在 Windows 与 POSIX 上都是「只成功一次」的原子操作，用它当锁原语最省事且跨平台一致。
// 锁目录放在群目录下的 .inbox.lock/（服务端、留档脚本、中继脚本可共用同一把锁）。
import { mkdirSync, rmSync, statSync } from "node:fs";

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function withInboxLock(lockDir, fn, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs || 15000);
  const staleMs = Number(opts.staleMs || 60000);
  const retryMs = Number(opts.retryMs || 40);
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    try {
      mkdirSync(lockDir); // 原子：成功即拿到锁
      break;
    } catch (e) {
      if (!e || e.code !== "EEXIST") throw e;
      // 陈旧锁：目录还在但超过保活时长，判定为异常残留，强制清掉再抢
      try {
        const st = statSync(lockDir);
        if (Date.now() - st.mtimeMs > staleMs) {
          rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch { /* 刚被别人释放 */ }
      if (Date.now() > deadline) throw new Error("获取 inbox 写锁超时");
      await sleep(retryMs);
    }
  }

  try {
    return await fn();
  } finally {
    try { rmSync(lockDir, { recursive: true, force: true }); } catch { /* 已释放 */ }
  }
}
