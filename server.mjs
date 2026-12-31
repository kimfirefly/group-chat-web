#!/usr/bin/env node
// 群聊网页版 · 后端入口（只做「启动 + 装配」，业务在 server/ 下的模块里）。
//
// 用法：
//   node server.mjs --group ./demo        # 指向仓库内的合成示例群目录
//   GROUP_CHAT_GROUP_DIR=/path/to/group node server.mjs
//   PORT=8899 node server.mjs --group ./demo
// 不传 --group 时默认指向仓库内的 demo/，绝不会指向任何真实群目录。
import { startServer } from "./server/index.js";

startServer();
