"""Compare the pre-issue repository and approved ticket with a model's inputs."""
import argparse
import json
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bench"))
from engine import file_tree, files_digest, sha
from intake import archive_files
from opencode_runner import prompt


def baseline(repository, ticket):
    """Record this before building the handout, never from a finished starter."""
    files = file_tree(repository)
    if not files or "TASK.md" in files:
        raise ValueError("需要加题前的独立仓库快照，工单应在仓库外")
    if not ticket.read_text(encoding="utf-8").strip() or ticket.resolve().is_relative_to(repository.resolve()):
        raise ValueError("短工单须单独存放且内容不能为空")
    return dict(repositorySha256=files_digest(files), ticketSha256=sha(ticket.read_bytes()))


def verify(files, expected, suffix):
    """No path allowlist for documentation. Source, tests and docs are all inputs."""
    if suffix:
        raise ValueError("新题禁止在工单后追加提示")
    if not expected:
        raise ValueError("缺少出题前的仓库与工单摘要，请先独立核对原始材料")
    if not files.get("TASK.md", b"").strip() or sha(files["TASK.md"]) != expected.get("ticketSha256"):
        raise ValueError("发题包中的工单与已核对的短工单不一致")
    actual = {n: sha(body) for n, body in files.items() if n != "TASK.md"}
    if not actual or files_digest(actual) != expected.get("repositorySha256"):
        raise ValueError("除工单外的发题文件与原仓库不一致，核对文档、源码、注释和测试")


def full_prompt(key, ticket, expected_hash):
    # The shared prompt generator includes the sandbox declaration and policy
    # suffix. Match the frozen client hash whenever one has been registered.
    with tempfile.TemporaryDirectory() as work:
        (Path(work) / "TASK.md").write_bytes(ticket)
        text = prompt(key, Path(work)).encode()
    if expected_hash is not None and sha(text) != expected_hash:
        raise ValueError("送审提示与冻结的发题提示不一致")
    return text


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="从独立的原仓库及短工单核对发题包，不调用模型")
    parser.add_argument("repository", type=Path)
    parser.add_argument("ticket", type=Path)
    parser.add_argument("--archive", type=Path)
    args = parser.parse_args()
    record = baseline(args.repository, args.ticket)
    if args.archive:
        verify(archive_files(args.archive, sha(args.archive.read_bytes())), record, "")
    print(json.dumps(record, ensure_ascii=False, indent=2))
