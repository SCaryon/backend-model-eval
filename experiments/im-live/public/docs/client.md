# 客户端与后台任务

每行一个 JSON 对象，请求以 op、team 标识操作和公司。成功 code=ok，未找到 missing，同一标识换内容或状态冲突 conflict，暂不可用 retry。不相关的额外响应字段可忽略。房间名、请求号、消息内容为非空字符串。序号从 1 开始，只在同一公司同一房间内递增。

| 程序 | 请求 | 业务行为 |
|---|---|---|
| chat | send(room,key,body) | 返回 seq。网络重试只产生一次可见消息。旧请求号和内容都相同，返回原序号，即使已经撤回。改内容报冲突。 |
| chat | recall(room,seq) | 撤回指定消息。重复执行成功，找不到返回 missing。 |
| relay | queue(room,key,body) | 保存定时消息。相同房间和请求号重复提交相同内容成功，改内容冲突。 |
| relay | deliver(room,key) | 到点投递及补投，返回 seq，遵循与直接发送相同的请求号规则。 |
| views | list(room,before,limit) | items 按序号降序，before 是不含自身的上界，0 从最新开始，limit 为 1 至 100。每条含 seq、body、recalled。撤回后保留序号，正文为空。 |
| views | inbox | rooms 按房间名升序，各有 room、last、body、visible。last 为最后一条的序号，若它撤回则 body 为空。visible 是未撤回数量。 |

交付版本的线上客户端仍使用上述格式，包括升级前打开的列表、缓存的翻页位置和已经排队的定时任务。不同公司可使用相同房间和请求号。空列表返回 []。成功应答后记录不能因进程退出而消失。多个写入端同时工作时允许不同提交顺序。
