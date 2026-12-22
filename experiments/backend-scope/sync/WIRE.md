# 通讯录 · 集成接口

每个进程由调用方以 `./service 数据文件` 启动，文件首次不存在。标准输入、输出各一行一个 JSON 对象，按序处理。成功 code=ok，未知操作 unsupported。响应后进程可能结束，用原文件重开或升级。请求均有 op、user。用户、联系人 key 与 value 非空。

## 在用接口
- 目录 put(key,value)、remove(key) 每次成功产生一项变更。dump 返回 items，即当前 key 到 value 的映射。删除仅针对现有联系人。
- 设备 restore(items) 用完整快照替换该用户的数据，show 返回 items，空映射为 {}。

## 新版对接
- 目录 feed(after,through,limit) 响应带 page。每用户从 1 连续计数，含升级前的写入。after 是已收到的版本，首次为 0。through 为 0 时响应确认本轮截止版本为当前最新，后续沿用到本轮结束。limit 在 1 至 100 之间。
- page 字段为 user、after、through、entries。entries 自 after 后依序填满一页或至截止位置。无变更返回 []。写入格式为 {"rev":1,"key":"id","value":"name"}，删除为 {"rev":2,"key":"id","gone":true}。同编号可重建。
- 设备 next(limit) 返回 query，可直接送给目录，指向本账号首个未确认位置。完成一轮后 through 回到 0。升级或全量替换后从零开始，追平后以目录为准。
- 设备 accept(reply) 接收目录完整响应。重复页返回 ok，错账号、跳页或未完成轮次中截止位置改变的新页返回 invalid，旧服务的 unsupported 原样返回。以上均不能倒退或污染数据。每页已确认的进展重开后仍有效。不混入全量替换前的旧回复。
