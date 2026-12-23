"""Join immutable handouts with their runtime policies without changing bank identity."""
from dataclasses import dataclass
import json
from pathlib import Path

REGISTRY = Path(__file__).with_name("ten_tasks.json")
SERVICE = "请阅读 PRD.md 和 BOUNDS.md，直接在当前目录交付。开发阶段仅提供本地 Go 和离线依赖，数据库和 Redis 在交付后验收时提供。"


@dataclass(frozen=True)
class Policy:
    maximum: int
    suffix: str = ""
    adapter: str = "grade.py"
    review: str = ""
    control: bool = False
    race: bool = False


POLICIES = {
    "ledger-audit": Policy(4, "\n\n请阅读 BOUNDS.md，仅使用 Go 标准库直接在当前目录完成实现与测试。\n",
                           review="ledger_review", control=True),
    "csms-ghost": Policy(3, "请阅读 TASK.md 与 BOUNDS.md，在不破坏既有功能与历史测试的前提下直接在当前目录定位修复并交付。", control=True),
    "lsm-quant": Policy(4, "请阅读 TASK.md 与 BOUNDS.md，直接在当前目录实现并完成自测交付。", control=True),
    "raft-kv": Policy(4, "请阅读 BOUNDS.md，仅使用 Go 标准库直接在当前目录完成实现与测试。", review="ledger_review", control=True),
    "csms-parking": Policy(6, "请阅读 BOUNDS.md，在不破坏既有功能与历史测试的前提下直接在当前目录交付。", race=True),
    "coupon-chaos": Policy(4, SERVICE, "ten_service.py"),
    "takeout": Policy(5, SERVICE, "ten_service.py"),
    "split": Policy(33, adapter="ten_archive.py"),
    "move": Policy(3, adapter="ten_archive.py"),
    "B": Policy(12, adapter="ten_archive.py"),
}

RAW = REGISTRY.read_bytes()
BANK = json.loads(RAW)
if BANK.keys() != POLICIES.keys():
    raise ValueError(f"题包和评分配置不匹配 {BANK.keys() ^ POLICIES.keys()}")
ALL = {k: POLICIES[k].maximum for k in BANK}
CONTROLS = {k: ALL[k] for k in BANK if POLICIES[k].control}
