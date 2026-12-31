# 示例项目 · Group Chat 网页版后端（合成）

- **项目 ID**：DSG-WEB-001（示例）
- **唯一主责**：owner
- **当前状态**：示例状态（合成数据，非真实进度）
- **证据**：demo/inbox.md、demo/members.json、demo/archive/
- **最近核验时间**：2026-12-01
- **下一道门**：跑通 `node server.mjs --group ./demo` 并 curl 四个只读/写接口
- **复核日期**：2026-12-08

## 边界

- 本目录只放**合成**示例数据，不得混入任何真实群消息、真实名册或密钥文件。
- 服务端默认群目录指向本目录；用 `--group` / `GROUP_CHAT_GROUP_DIR` 可指向别处。
