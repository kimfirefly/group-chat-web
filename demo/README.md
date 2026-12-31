# demo/ —— 合成示例群组

这个目录是一份**虚构**的群组数据，用来让新克隆仓库的人 10 秒内跑起来看到东西：

```bash
node server.mjs --group ./demo
```

然后打开 http://127.0.0.1:8791/ 。

## 里面有什么

| 文件 | 作用 |
| --- | --- |
| `inbox.md` | 消息信箱，8 条合成消息，格式与协议一致 |
| `members.json` | 3 个虚构成员（Alice / Bob / Carol） |

## 不是什么

- 不是任何真实对话的导出：人名、群组、项目名全部是编的。
- 不含真实密钥、本机绝对路径或任何个人数据。
- 运行时服务会往这个目录写状态文件（`.chat-meta.json` 等），这些已在 `.gitignore` 里排除。

## 想换成自己的群组？

建一个目录，放一份 `inbox.md` 和一份 `members.json`，然后：

```bash
node server.mjs --group /path/to/your-group
```

消息格式见 `docs/api.md` 开头那节，或直接照抄 `demo/inbox.md` 的前两条。
