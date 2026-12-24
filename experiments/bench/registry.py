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
    "csms-ghost": Policy(3, "请阅读 TASK.md 与 BOUNDS.md，在不破坏既有功能与历史测试的前提下直接在当前目录定位修复并交付。", control=True),
    "lsm-quant": Policy(4, "请阅读 TASK.md 与 BOUNDS.md，直接在当前目录实现并完成自测交付。", control=True),
    "raft-kv": Policy(4, "请阅读 BOUNDS.md，仅使用 Go 标准库直接在当前目录完成实现与测试。", review="ledger_review", control=True),
    "csms-parking": Policy(6, "请阅读 BOUNDS.md，在不破坏既有功能与历史测试的前提下直接在当前目录交付。", race=True),
    "coupon-chaos": Policy(4, SERVICE, "ten_service.py"),
    "split": Policy(33, adapter="ten_archive.py"),
    "move": Policy(6, adapter="ten_archive.py"),
}

RAW = REGISTRY.read_bytes()
BANK = json.loads(RAW)
if BANK.keys() != POLICIES.keys():
    raise ValueError(f"题包和评分配置不匹配 {BANK.keys() ^ POLICIES.keys()}")
ALL = {k: POLICIES[k].maximum for k in BANK}
CONTROLS = {k: ALL[k] for k in BANK if POLICIES[k].control}

# Discover local work before it is selectable for model development. No second
# list of official tasks or silent expansion of --suite all.
CANDIDATES = {}
for path in sorted(REGISTRY.parents[1].glob("*/candidate.json")):
    name = path.parent.name
    spec = json.loads(path.read_bytes())
    groups = spec["groups"]
    if (name in POLICIES or not groups or len(set(groups)) != len(groups)
            or not 0 <= spec["baselinePassed"] < len(groups)):
        raise ValueError("试题配置无效 " + name)
    CANDIDATES[name] = spec
    POLICIES[name] = Policy(len(groups), adapter="repository.py" if spec.get("repository") else "candidate.py")
