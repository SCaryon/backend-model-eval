# 本地运维

运行 `go run ./cmd/courier help` 查看全部命令。命令使用 JSON 格式输出，交接包是 ZIP，每页使用独立 CSV 文件，工作区和屏幕各自保存在一个本地文件里。

| 操作 | 说明 |
| --- | --- |
| new · post · status | 创建工作区，读取单份 JSON 批次并提交，查看版本和条目数 |
| preview · trim | 查看指定选区和版本，整理历史 |
| attach · state · display | 建立终端文件，检查当前进度，查看展板 |
| request · send · inspect | 生成 JSON 查询，经标准输入交给策展电脑打包，核对各页范围和条数 |
| take · discard | 接收一整包或放弃未完成的交接 |
| audit · sync · compare | 在同一电脑上预演、执行交接或比对两个完整展板 |

两端都在本地时，一趟 sync 等价于 request、send、take。audit 在读出的副本上试走一趟，若已经收齐再与对应版本核对。compare 对比指定版本，默认对比最新，单独报告版本号和卡片差异。两端相差数个版本但内容一致是可能的。
