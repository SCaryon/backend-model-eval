### 额外技术提示

先看 `internal/conversation_msg/read_drawing.go` 中的 `doReadDrawing` 和 `doUnreadCount`。对于自己的单聊回执，先检查目标消息的已读状态，避免重复处理。按本会话 `maxSeqRecorder.Get` 返回的最大序号减去 `hasReadSeq`，结果最低为零。不要依赖旧会话的差量扣减。保持最后消息和通知的既有路径，并让调用方收到处理错误。
