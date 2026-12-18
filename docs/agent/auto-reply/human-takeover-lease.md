# 人工接管租约

## 目标

卖家一旦在会话中手动回复，AI 不得继续自动回复该会话。卖家空闲一段时间后，AI 才恢复接管。

## 行为

- 仅 `outbound + sender_role=agent + source=human` 的消息会建立人工接管。
- AI 自己发送的 `source=ai` 消息不会建立人工接管。
- 手动文本或图片消息会把 `messages.conversations.handling_mode` 持久化为 `human`。
- `handling_mode=human` 期间的新买家消息记录为 `handoff`，不生成 AI 回复，也不等待发送窗口。
- 已排队或崩溃后待恢复的 AI 外发任务在发送前再次检查会话；人工接管后这些任务会终止，不再补发。
- 当最近一条人工回复距今超过 `AUTO_REPLY_HUMAN_TAKEOVER_IDLE_SECONDS`，下一条新买家消息会把会话恢复为 `ai`，然后正常进入自动回复。
- 默认空闲窗口为 600 秒；设为 0 时恢复旧的“仅取消当前等待窗口”行为。
- 空闲窗口从最后一条人工回复重新计时。

## 边界

- 该机制只根据人工外发消息判断卖家已经接手，不把“打开页面”或“读取消息”当作人工接管。
- 系统用户池中的账号仍不触发 AI。
- 订单发货策略不变；人工接管不会自动执行发货，也不会绕过任何商品自动化门禁。
- 采购方消息、通知内容和人工回复正文不会写入通知日志。

## 配置

```dotenv
AUTO_REPLY_HUMAN_TAKEOVER_IDLE_SECONDS=600
```

## 验证

```powershell
node --import tsx --test apps/api/scripts/auto-reply-takeover.test.ts
```

必须覆盖：人工文本接管、AI 出站不触发接管、接管期间 handoff、空闲到期后恢复 AI。

真实 PostgreSQL 验证：

```powershell
node --import tsx --test apps/api/scripts/human-takeover-postgres.test.ts
```
