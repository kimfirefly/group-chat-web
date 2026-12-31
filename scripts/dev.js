// 开发模式启动器：同时拉起 API 服务器和 vite，并把命令行参数透传给 vite
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const children = [];

function run(name, cmd, args) {
  // 不用 shell 起子进程：走 cmd.exe 时，安装路径里带空格的 node 可执行文件
  // 会被拆成两段，报「'xxx' 不是内部或外部命令」。
  // 两个子进程都是 node 脚本，直接 exec 就能正确处理带空格的路径。
  const p = spawn(cmd, args, { cwd: ROOT, stdio: "inherit" });
  p.on("close", code => {
    console.log(`[${name}] exited (${code})`);
    shutdown(code ?? 0);
  });
  children.push(p);
  return p;
}

function shutdown(code) {
  for (const c of children) { try { c.kill(); } catch {} }
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

run("api", process.execPath, [join(ROOT, "server.mjs")]);
// npm run dev -- --port 7100 的参数会出现在 process.argv.slice(2)，原样转交 vite
run("web", process.execPath, [join(ROOT, "node_modules", "vite", "bin", "vite.js"),
  ...process.argv.slice(2)]);
