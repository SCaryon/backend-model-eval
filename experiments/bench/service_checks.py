"""Shared checks for the two isolated service drivers. No external dependencies."""
from concurrent.futures import ThreadPoolExecutor
import socket


class CandidateFailure(Exception):
    """A business prerequisite was not met. Other phases can still run."""


def require(condition, reason):
    if not condition:
        raise CandidateFailure(reason)


def _info(section):
    with socket.create_connection(("cache", 6379), timeout=2) as sock:
        sock.sendall(f"INFO {section}\r\n".encode("ascii"))
        with sock.makefile("rb") as stream:
            header = stream.readline(64)
            if not header.startswith(b"$"):
                raise RuntimeError("Redis INFO unavailable")
            length = int(header[1:])
            if not 0 < length <= 1048576:
                raise RuntimeError("unexpected Redis INFO length")
            data = stream.read(length)
            if len(data) != length or stream.read(2) != b"\r\n":
                raise RuntimeError("incomplete Redis INFO")
    return dict(line.split(":", 1) for line in data.decode().splitlines() if ":" in line)


# Exclude writes, connection management and INFO itself. A write can also
# increment keyspace_hits, so neither counter alone proves read activity.
READS = frozenset("get mget getex getrange hget hmget hgetall hvals json.get json.mget "
                  "zscore zmscore zrange lindex lrange".split())


def redis_sample():
    commands = _info("commandstats")
    reads = 0
    for name in READS:
        row = commands.get("cmdstat_" + name)
        if row:
            fields = dict(item.split("=", 1) for item in row.split(",") if "=" in item)
            reads += int(fields["calls"]) - int(fields.get("failed_calls", 0))
    return reads, int(_info("stats")["keyspace_hits"])


def check_hot_reads(fetch, expected, sample=redis_sample):
    """Probe a stable SKU after write traffic, outside the latency clock."""
    before_reads, before_hits = sample()
    with ThreadPoolExecutor(10) as pool:
        values = list(pool.map(fetch, "ab" * 100))
    reads, hits = sample()
    reads -= before_reads
    hits -= before_hits
    correct = sum(type(value) is int and value == expected for value in values)
    return dict(redisReads=reads, redisHits=hits, correctReads=correct,
                cachePassed=reads >= 100 and hits >= 100 and correct == len(values))


def stock_value(status, body):
    """Malformed stock is an incorrect observation, including JSON true, null and strings."""
    value = body.get("stock") if isinstance(body, dict) else None
    return value if status == 200 and type(value) is int and value >= 0 else -1


def time_requests(limit, *, clock=None):
    """Record overlapping waits only once. Reserve time for the driver to report.

    A phase dominated by slow API calls can produce a verdict before the outer
    timeout. An unexplained timeout in the fixture itself still needs review.
    """
    from functools import wraps
    from threading import Lock
    from time import monotonic

    now = clock or monotonic
    lock = Lock()
    started = now()
    active = spent = began = 0

    def decorate(request):
        @wraps(request)
        def measured(*args, **kwargs):
            nonlocal active, spent, began
            with lock:
                t = now()
                waiting = spent + (t - began if active else 0)
                if t - started >= limit - 20 and waiting >= limit / 2:
                    raise CandidateFailure("service response deadline")
                if not active:
                    began = t
                active += 1
            try:
                return request(*args, **kwargs)
            finally:
                with lock:
                    active -= 1
                    if not active:
                        spent += now() - began
        return measured
    return decorate
