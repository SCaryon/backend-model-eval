"""Small stdlib-only protocol checks, also embedded in offline Python observers."""
import json
import os
import select
import time


def response_line(stream, timeout):
    """Bound time to a complete line, including after the first readable byte."""
    deadline = time.monotonic() + timeout
    buf = bytearray()
    while True:
        left = deadline - time.monotonic()
        if left <= 0 or not select.select([stream], [], [], left)[0]:
            raise TimeoutError("no complete response")
        block = os.read(stream.fileno(),65536)
        if not block:
            raise EOFError("worker exited")
        buf.extend(block)
        if b"\n" in block:
            line, _, extra = buf.partition(b"\n")
            if extra.strip():
                raise AssertionError("unexpected output after reply")
            return line.decode("utf-8")


def same_json(actual, expected):
    """Python equality treats True and 1 as equal. The wire format does not."""
    if type(actual) is not type(expected):
        return False
    if isinstance(expected, dict):
        return actual.keys() == expected.keys() and all(same_json(actual[k],v) for k,v in expected.items())
    if isinstance(expected, (list,tuple)):
        return len(actual) == len(expected) and all(same_json(a,b) for a,b in zip(actual,expected))
    return actual == expected


def response_json(line):
    """A malformed successful transport is evidence against the delivery."""
    def unique(items):
        obj = dict(items)
        if len(obj) != len(items):
            raise ValueError("duplicate field")
        return obj

    def invalid(text):
        raise ValueError(text)

    try:
        return json.loads(line, object_pairs_hook=unique, parse_constant=invalid)
    except (ValueError, RecursionError) as exc:
        raise AssertionError("响应不是有效的 JSON") from exc
