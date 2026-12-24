"""Offline integration-test lane for an untrusted coupon-chaos submission. No host ports."""
import shlex, subprocess, sys, time, uuid
from run import Path, docker, images
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"bench"))
import go_checks as go


def test(root):
    root = Path(root).resolve()
    label = "coupon-dev-" + uuid.uuid4().hex[:12]
    raw = go.source_tar(root)
    docker("network", "create", "--internal", label)
    try:
        for k, args in [("pg", ["-e", "POSTGRES_HOST_AUTH_METHOD=trust", "--tmpfs", "/var/lib/postgresql/data:rw,size=450m"]), ("cache", [])]:
            docker("run", "-d", "--pull=never", "--network", label, "--network-alias", k, "--name", label + k, *args, images[k])
        for _ in range(60):
            if "accepting connections" in docker("exec", label + "pg", "pg_isready", "-h", "127.0.0.1", "-U", "postgres", strict=False):
                break
            time.sleep(0.25)
        else:
            raise RuntimeError("test database unavailable")
        try:
            subprocess.run(
                [
                    "docker", "run", "--name", label + "test", "-i",
                    *go.sandbox(network=label, cgo=True, memory=1700, tmp=1150, pids=180),
                    "-e", "DATABASE_URL=postgres://postgres@pg/postgres?sslmode=disable",
                    "-e", "REDIS_URL=redis://cache:6379",
                    go.IMAGE, "sh", "-ec", "cd /tmp; mkdir src; cd src; tar xf -; "+
                    shlex.join(go.test_command(True, race=True, seconds=60)),
                ],
                input=raw,
                check=True,
                timeout=320,
            )
        except subprocess.TimeoutExpired:
            # Only attribute a deadline after the test container actually started.
            if docker("inspect", "--format", "{{.State.Running}}", label+"test") != "true":
                raise
            raise SystemExit(11)
        except subprocess.CalledProcessError as exc:
            if exc.returncode == 137 and docker("inspect", "--format", "{{.State.OOMKilled}}", label+"test") == "true":
                raise SystemExit(12)
            if exc.returncode not in (1, 2, 3):
                raise
            raise SystemExit(10)
    finally:
        docker("rm", "-f", "-v", label + "test", label + "pg", label + "cache", strict=False)
        docker("network", "rm", label, strict=False)


if __name__ == "__main__":
    test(sys.argv[1])
