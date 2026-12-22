# Atelier · 离线交付台

策展电脑管理多个工作区。编辑设备提交一批操作，工作区生成有序交付清单。场地终端不连网，工作人员分趟拷贝文件。终端按选区接收，集齐才替换屏幕上的整张展板。

- [编辑与工作区](docs/curation.md)　[交付协议](docs/exchange.md)　[展板与续传](docs/viewer.md)　[运维工具](docs/operator.md)
- 根包供多个客户端链接。运维工具也直接调用这些接口。测试用 `go test ./...`，本地示例可以用 `go run ./cmd/courier help`。

以下操作使用独立的市集样例，演示临时文件的操作。在本工程根目录执行，目录名用尚未存在的名字。audit 只读取文件。

```sh
mkdir trial
cp incidents/market.json trial/db
go run ./cmd/courier attach -room market -label print -dock trial/screen
go run ./cmd/courier sync -room market -db trial/db -dock trial/screen -limit 2 -pages 1
go run ./cmd/courier audit -room market -db trial/db -dock trial/screen -limit 2 -pages 1
```

`new`、`attach` 和 `send` 只写新文件。`post`、`trim`、`take`、`sync` 和 `discard` 会替换指定的本地工作文件。多次运行请分开使用副本。各工作文件只有一个操作员，同一进程内的 Go API 支持并发。

本次工单见 [设备交付约定](docs/export.md)。
