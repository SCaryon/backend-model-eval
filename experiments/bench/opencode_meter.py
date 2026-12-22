"""Host-only Chat Completions transport. Never pass a provider credential to the container."""
import json
import os
from pathlib import Path
import re
import stat
import urllib.error
import urllib.request

from engine import sha

CHANNELS = {
    "bailian": ("https://dashscope.aliyuncs.com/compatible-mode/v1", "DASHSCOPE_API_KEY", "dashscope.key"),
    "ark": ("https://ark.cn-beijing.volces.com/api/v3", "ARK_API_KEY", "ark.key"),
}
# CNY per million tokens: uncached input, implicit cache hit, output incl. reasoning.
# Beijing, short context, before discounts. See OPENCODE.md for sources and limits.
FRONTIER = {
    # When the cache price is console-only, reserve the full input price.
    "bailian/qwen4-max": ("xhigh", (10, 10, 30)),
    "bailian/deepseek-v4-pro-0813": ("max", (9, 0.9, 27)),
    "bailian/glm-5.4": ("max", (8, 1.6, 28)),
    "bailian/kimi-k3.1-pro": ("max", (13, 1.3, 68)),
    "bailian/MiniMax/MiniMax-M4": ("max", (5, 0.3, 20)),
    "ark/doubao-seed-2-1-pro-260915": ("high", ()),
}
MODEL = r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}(?:/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95})?"
BUDGETED_OUTPUT = 12288


def profile(label, requests, budget, rates=None):
    name = label.partition(":")[2]
    if name not in FRONTIER:
        raise ValueError("仅允许已核验的国产旗舰型号和对应的最高思考强度")
    channel, model = name.split("/", 1)
    variant, prices = FRONTIER[name]
    return dict(channel=channel, requested=model, variant=variant, maxRequests=requests,
                budgetCny=budget, prices=list(rates or prices))


def credential(channel):
    _, var, filename = CHANNELS[channel]
    value = os.environ.get(var)
    if not value:
        file = Path.home()/".config/backend-model-eval"/filename
        if not file.exists():
            raise RuntimeError("未配置 " + var)
        info = file.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise RuntimeError("密钥文件须归当前用户所有且仅本人可读")
        value = file.read_text().strip()
    if not re.fullmatch(r"[a-zA-Z0-9._-]{16,512}", value) or (
            channel == "bailian" and (not value.startswith("sk-") or value.startswith("sk-sp-"))):
        raise RuntimeError(var + " 格式不符，请用按量 API Key")
    return value


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def api(channel, body=None):
    path = "/models" if body is None else "/chat/completions"
    headers = {"Authorization": "Bearer " + credential(channel), "Content-Type": "application/json"}
    request = urllib.request.Request(CHANNELS[channel][0]+path, data=body, headers=headers)
    try:
        return urllib.request.build_opener(NoRedirect()).open(request, timeout=20 if body is None else 180)
    except urllib.error.HTTPError as e:
        e.close()
        raise RuntimeError("provider-http-" + str(e.code)) from None
    except OSError:
        raise RuntimeError("provider-network") from None


def verify_models(profiles):
    for channel in {p["channel"] for p in profiles}:
        if channel == "ark":  # Custom inference endpoints need not be listed.
            credential(channel)
            continue
        with api(channel) as response:
            offered = {row["id"] for row in json.load(response)["data"]}
        missing = [p["requested"] for p in profiles if p["channel"] == channel and p["requested"] not in offered]
        if missing:
            raise RuntimeError("百炼模型列表未返回 " + ", ".join(missing))


def counters(i, o, cache, reasoning, write=0):
    if any(type(n) is not int or n < 0 for n in (i, o, cache, reasoning, write)) or cache+write>i or reasoning>o:
        raise ValueError("invalid-usage")
    return dict(input_tokens=i, cached_input_tokens=cache, cache_write_tokens=write,
                output_tokens=o, reasoning_tokens=reasoning)


def cli_usage(tokens):
    cache = tokens.get("cache") or {}
    hit, write, reasoning = cache.get("read", 0), cache.get("write", 0), tokens.get("reasoning", 0)
    return counters(tokens["input"]+hit+write, tokens["output"]+reasoning, hit, reasoning, write)


def wire_usage(u):
    return counters(u["prompt_tokens"], u["completion_tokens"],
                    (u.get("prompt_tokens_details") or {}).get("cached_tokens", 0),
                    (u.get("completion_tokens_details") or {}).get("reasoning_tokens", 0))


def total(rows):
    if not rows:
        return None
    return {k:sum(row[k] for row in rows) for k in rows[0]}


def cost(u, prices):
    normal, cached, output = prices
    hit = u["cached_input_tokens"]
    return ((u["input_tokens"]-hit)*normal + hit*cached + u["output_tokens"]*output)/1_000_000


class Meter:
    """One attempt. Count one final usage per HTTP request, never add CLI usage twice."""
    def __init__(self, profile):
        self.p = profile
        self.records = []
        self.observed = []
        self.steps = []
        self.session = None
        self.completed = False
        self.tools = {}
        self.prefix = b""
        self.history = {}  # Required for multi-turn tool calling, never written to receipts.

    def event(self, event):
        kind = event["type"]
        part = event.get("part") or {}
        session = event.get("sessionID") or part.get("sessionID")
        if session:
            sid = sha(session.encode())
            if self.session and sid != self.session:
                raise RuntimeError("session-changed")
            self.session = sid
        if kind == "error":
            raise RuntimeError("client-error")
        row = {"type":kind if kind in ("step_start","step_finish","tool_use","text","reasoning") else "other"}
        if kind == "step_start":
            self.completed = False
        if kind == "step_finish":
            self.completed = part.get("reason") == "stop"
            if part.get("tokens"):
                row["usage"] = cli_usage(part["tokens"])
                self.steps.append(row["usage"])
        if kind == "tool_use":
            name = part["tool"]
            if name not in ("read","glob","grep","list","edit","write","apply_patch","bash"):
                raise RuntimeError("unexpected-tool")
            self.tools[name] = self.tools.get(name, 0)+1
            row["tool"] = name
            state = part.get("state") or {}
            row["success"] = state.get("status") == "completed"
            command = (state.get("input") or {}).get("command")
            if command:
                row["commandHash"] = sha(command.encode())
        return row

    def reserve(self, body, payload):
        p = self.p
        # Fail closed before sending. Reserve an intentionally high input estimate plus full output.
        bound = len(body)+4096
        if bound > 245760:
            raise RuntimeError("context-limit")
        # The serving API reports the token count of the previous input. For an
        # identical message prefix reserve that amount plus the new bytes and margin.
        messages = json.dumps(payload["messages"],ensure_ascii=False,separators=(",",":")).encode()
        if self.prefix and messages.startswith(self.prefix):
            bound = min(bound, self.records[-1]["usage"]["input_tokens"] + len(messages)-len(self.prefix)+4096)
        self.prefix = messages[:-1]
        used = sum(cost(r["usage"],p["prices"]) for r in self.records)
        if used + cost(counters(bound,BUDGETED_OUTPUT,0,0),p["prices"]) > p["budgetCny"]:
            raise RuntimeError("budget-limit")

    def forward(self, request, sink):
        p = self.p
        if p["maxRequests"] is not None and len(self.records) >= p["maxRequests"]:
            raise RuntimeError("request-limit")
        if request.get("model") != p["requested"] or request.get("stream") is not True:
            raise RuntimeError("request-model-or-mode")
        # Rebuild the request. Never relay arbitrary URLs, headers, search or extra paid features.
        payload = {k:request[k] for k in ("model","messages","tools","tool_choice") if k in request}
        effort, _ = FRONTIER[p["channel"]+"/"+p["requested"]]
        if p["variant"] != effort:
            raise RuntimeError("unexpected-effort")
        payload.update(stream=True, stream_options={"include_usage": True}, reasoning_effort=effort)
        if p["channel"]=="ark":
            payload.update(thinking={"type":"enabled"})
        else:
            if p["requested"] in ("qwen4-max","deepseek-v4-pro-0813","kimi-k3.1-pro"):
                payload["enable_thinking"] = True
        for msg in payload["messages"]:
            if msg.get("role")=="assistant" and msg.get("tool_calls"):
                previous = self.history.get(msg["tool_calls"][0]["id"])
                if previous:
                    msg["reasoning_content"] = previous
        if p["budgetCny"] is not None:
            payload["max_tokens" if p["channel"]=="ark" else "max_completion_tokens"] = BUDGETED_OUTPUT
        body = json.dumps(payload, ensure_ascii=False, separators=(",",":")).encode()
        if p["budgetCny"] is not None:
            self.reserve(body,payload)
        row = dict(type="provider", index=len(self.records)+1, requested=payload["model"], reasoningEffort=effort, observedModels=[])
        self.records.append(row)
        done = False
        reasoning, ids = [], []
        with api(p["channel"], body) as response:
            for line in response:
                if not line.startswith(b"data:"):
                    continue
                raw = line[5:].strip()
                if raw == b"[DONE]":
                    done = True
                    break
                chunk = json.loads(raw)
                if "error" in chunk:
                    raise RuntimeError("provider-error")
                model = chunk.get("model")
                if model:
                    if not re.fullmatch(MODEL, model) or "sk-" in model:
                        raise RuntimeError("invalid-model-report")
                    if model not in row["observedModels"]:
                        row["observedModels"].append(model)
                    if model not in self.observed:
                        self.observed.append(model)
                for choice in chunk.get("choices",[]):
                    finish = choice.get("finish_reason")
                    if finish:
                        row["finish"] = finish if finish in ("length","tool_calls","stop","content_filter") else "other"
                    delta = choice.get("delta") or {}
                    if delta.get("reasoning_content"):
                        reasoning.append(delta["reasoning_content"])
                    ids.extend(t["id"] for t in delta.get("tool_calls") or [] if t.get("id"))
                if chunk.get("usage"):
                    row["usage"] = wire_usage(chunk["usage"])
                sink.write(b"data: "+raw+b"\n\n")
                sink.flush()
        if ids and reasoning:
            self.history[ids[0]] = "".join(reasoning)
        if row.get("finish")=="length":
            raise RuntimeError("output-limit")
        if self.observed and self.observed != [p["requested"]]:
            raise RuntimeError("model-mismatch")
        if not done or not row.get("usage"):
            raise RuntimeError("incomplete-metering")
        row["estimatedCny"] = round(cost(row["usage"],p["prices"]), 9)
        sink.write(b"data: [DONE]\n\nEND\n")
        sink.flush()
        return row

    def summary(self):
        usage = total([r["usage"] for r in self.records if "usage" in r])
        measured = bool(self.records) and all("usage" in r for r in self.records)
        cli = total(self.steps)
        identity = "unreported"
        if self.observed and self.observed != [self.p["requested"]]:
            identity = "mismatch"
        elif self.records and all(r["observedModels"] for r in self.records):
            identity = "matched"
        return dict(observedModels=self.observed, identity=identity, sessionHash=self.session,
                    completed=self.completed, tools=self.tools, requests=len(self.records),
                    usage=usage or cli, cliUsage=cli, meteringComplete=measured,
                    estimatedCny=round(cost(usage,self.p["prices"]),9) if measured else None)
