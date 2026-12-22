# 复算说明

[文字结论](README.md) · [交互审阅页](index.html) · [控制输入](freeze.json) · [逐次结果](evidence.json)

本次使用本机原有的 OpenIM 客户端 SDK 第 677 号合并记录与其第一父版本。只用已缓存的输入，没有联网、调用模型、恢复队列或读取历史模型答卷。提供的是包级与原生 SDK 两种实验工程，并非服务端部署环境。

## 先看工程

将 `starters/A.zip`、`B.zip`、`C.zip`、`D.zip` 分别解压到独立目录。A、B 是裁剪版，C、D 是原生 SDK。每份只包含起始工程、题面、合成记录和约束。给开发者看题时只使用单个解压后的工程，避免把本报告、隐藏验收器和补丁交给开发者。

开发者侧四组都有相同的数据库实现、协议类型和离线依赖。裁剪版提取原业务函数、通知分支、查询方法和它们的依赖，保留本题执行路径。原生 SDK 保留合并前的内部业务、公共调用入口、数据库与回调代码，剔除命令行演示、联网测试、原项目的外部应用及打包脚本。两组原始回执方法的字节内容相同。声明的 45 分钟为以后发题时的相同上限，本次没有开发会话和耗时排名。

## 单独检查样例

在 C 或 D 解压目录执行。示例命令假定已安装 Go 1.24.3、CGO 所需的本机编译器和 Git，并已把 `full-delivery.diff` 放置在工程的上一级目录中。对 A 或 B 请改用 `compact-delivery.diff`。本次正式验证是在已缓存的断网 Linux arm64 容器内完成。

```sh
git apply --check ../full-delivery.diff
git apply ../full-delivery.diff
GOPROXY=off GOSUMDB=off GOWORK=off GOTOOLCHAIN=local CGO_ENABLED=1 go test -mod=vendor -run '^TestDesktopBadgeAfterMobileRead$' -v ./internal/conversation_msg
```

补丁只涉及业务包中的一个已有文件和一个新增测试。四组分别有两种题面，补丁验证不依赖题面文字。题面中给出的 82、85 来自可复现示例。独立验收另用三批普通编号与一批竞态编号，不把同一断言的重复执行计入独立题目。

## 完整重建

完整审阅压缩包解压后，从包根目录运行。需要 Python 3.11+、Go 1.24.3、gofmt、Git、Docker，以及支持本机挂载的空白临时目录。使用与原机器相同的 Linux arm64 环境及已缓存的 Go 镜像，内容标识为 `sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21`。该标识必须在本地可用。脚本使用 `--pull=never`、`--network=none` 与只读根文件系统，运行期只读挂载测试二进制，不依赖编译目录或主机服务。每个测试进程最多 3 CPU、768 MiB，超时 40 秒。重新生成会写入解压目录下相同的报告路径，建议先保留一份原包。临时构建约需 4 GiB。

```sh
export IM_LAB="$(mktemp -d)"
export PYTHONDONTWRITEBYTECODE=1
python3 experiments/im-unread/stage.py
python3 experiments/im-unread/isolate.py
python3 experiments/im-unread/audit.py prep
python3 experiments/im-unread/experiment.py
python3 experiments/im-unread/audit.py
python3 experiments/im-unread/report.py
python3 experiments/im-unread/bundle.py
```

- `stage.py` 从本地输入提取 SDK 业务代码与离线依赖。复核包中的 tar 是当次实际使用的原生源码子集，文件内容保留，非整仓下载存档。来源提交与文件列表在 `inputs/im3/pin.json`，许可和依赖归属保留在各工程中。仅供私有复核。
- `audit.py prep` 校验实际发题目录。A/B、C/D 的非题面文件一致，A/C、B/D 题面相同。`audit.py` 再对样例回归和覆盖统计单独运行。覆盖报告以一个回归测试中被执行过语句的本仓文件计数，包含 SQLite 初始化与查询，不含标准库、依赖库和测试源码。
- `experiment.py` 校验原版、合并版、独立修复、两种移植和六个故意错解。在原生 SDK 中将原 PR 七个文件逐个替换和逐个撤去，分别观察编译与行为。仅有编译错误不能说明相应业务逻辑是必要的。
- `report.py` 保留被测代码差异，校验四组判定一致性、示例交付补丁可应用性与文件数。再由 `bundle.py` 生成离线网页。用时、日志及压缩文件摘要可能随环境改变，核对时以场景和行为为准。

### 范围

原生 SDK 中的 `pkg/ccontext` 额外用原有回归测试做冒烟检查。这个包不在裁剪版的实际依赖中，因此不计入四组共同的 10 项业务验收。模拟设备在本机通过真实通知解码和会话处理入口工作。数据库关闭再打开时重建内存记录，不能据此宣称测试了网络断线、分布式并发、历史结构迁移或独立服务端协议升级。
