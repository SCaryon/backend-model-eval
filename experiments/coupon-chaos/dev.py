"""Offline integration-test lane for an untrusted coupon-chaos submission. No host ports."""
import io, subprocess, sys, tarfile, time, uuid
from run import Path, docker, images


def test(root):
    root = Path(root).resolve()
    label = "coupon-dev-" + uuid.uuid4().hex[:12]
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w") as t:
        for p in sorted(root.rglob("*")):
            if p.is_symlink():
                raise ValueError("unexpected link")
            if not p.is_file() or ".git" in p.relative_to(root).parts:
                continue
            data = p.read_bytes()
            f = tarfile.TarInfo(str(p.relative_to(root)))
            f.size = len(data)
            t.addfile(f, io.BytesIO(data))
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
                    "docker", "run", "--name", label + "test", "-i", "--pull=never", "--network", label,
                    "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                    "--memory", "1700m", "--cpus", "3", "--pids-limit", "180",
                    "--tmpfs", "/tmp:rw,exec,nosuid,size=1150m,mode=1777",
                    "-e", "DATABASE_URL=postgres://postgres@pg/postgres?sslmode=disable",
                    "-e", "REDIS_URL=redis://cache:6379",
                    "-e", "GOPROXY=off", "-e", "GOTOOLCHAIN=local", "-e", "GOMAXPROCS=3", "-e", "HOME=/tmp",
                    images["go"],
                    "sh", "-ec", "cd /tmp; mkdir src; cd src; tar xf -; go test -mod=vendor -race -count=1 -timeout=60s -json ./...",
                ],
                input=raw.getvalue(),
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
