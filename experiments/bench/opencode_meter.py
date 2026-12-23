"""Host-only Chat Completions transport. Never pass a provider credential to the container."""
import json
import os
from pathlib import Path
import re
import stat
import urllib.error
import urllib.request

from engine import sha

AGENT_PLAN = "ark-agent"
# Plan model names differ from the exact version returned in Chat Completions.
# Pin the one confirmed version. A newer/older deployment must be reviewed first.
SERVED_VERSIONS = {"ark-agent/doubao-seed-2.1-pro": "doubao-seed-2-1-pro-260915"}
CHANNELS = {
    AGENT_PLAN: ("https://ark.cn-beijing.volces.com/api/plan/v3", "ARK_AGENT_PLAN_API_KEY", "ark-agent.key"),
    "bailian": ("https://dashscope.aliyuncs.com/compatible-mode/v1", "DASHSCOPE_API_KEY", "dashscope.key"),
    "ark": ("https://ark.cn-beijing.volces.com/api/v3", "ARK_API_KEY", "ark.key"),
}
# CNY per million tokens: uncached input, implicit cache hit, output incl. reasoning.
# Beijing, short context, before discounts. See OPENCODE.md for sources and limits.
FRONTIER = {
    # When the cache price is console-only, reserve the full input price.
    "bailian/qwen4-max": ("xhigh", (10, 10, 30)),
    "bailian/deepseek-v4-pro-0813": ("max", (9, 0.9, 27)),
    "bailian/deepseek-v4.1-flash-1214": ("max", (2, 0.04, 8)),
    "bailian/glm-5.4": ("max", (8, 1.6, 28)),
    "bailian/kimi-k3.1-pro": ("max", (13, 1.3, 68)),
    "bailian/MiniMax/MiniMax-M4": ("max", (5, 0.3, 20)),
    "ark-agent/doubao-seed-2.1-pro": ("high", ()),
    "ark/doubao-seed-2-1-pro-260915": ("high", ()),
}
# Explicit, verified alternatives to the default. Reject aliases silently
# mapped by the gateway (notably Medium -> High on DeepSeek).
EXTRA_EFFORTS = {
    "bailian/deepseek-v4.1-flash-1214": ("high",),
    "bailian/kimi-k3.1-pro": ("medium",),
    "bailian/MiniMax/MiniMax-M4": ("medium",),
}


def available_efforts(name):
    return (FRONTIER[name][0], *EXTRA_EFFORTS.get(name, ()))

MODEL = r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}(?:/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95})?"
BUDGETED_OUTPUT = 12288
DOUBAO_CONTINUATIONS = 2


def profile(label, requests, budget, rates=None):
    name, sep, selected = label.partition(":")[2].partition("@")
    if name not in FRONTIER:
        raise ValueError("仅允许已核验的国产型号")
    channel, model = name.split("/", 1)
    variant, prices = FRONTIER[name]
    if channel == AGENT_PLAN and (budget is not None or rates is not None):
        raise ValueError("方舟 Agent Plan 按套餐额度抵扣，不接受 --prices 或 --budget-cny")
    if sep:
        if selected not in available_efforts(name):
            raise ValueError(f"{name} 未登记该档位，可选 " + "、".join(available_efforts(name)))
        variant = selected
    spec = dict(channel=channel, requested=model, variant=variant, maxRequests=requests,
                budgetCny=budget, prices=list(rates or prices))
    if name in SERVED_VERSIONS:
        spec["expectedVersion"] = SERVED_VERSIONS[name]
    if name in ("ark-agent/doubao-seed-2.1-pro", "ark/doubao-seed-2-1-pro-260915"):
        spec["maxContinuations"] = DOUBAO_CONTINUATIONS
    return spec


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
    if channel == AGENT_PLAN:
        if not re.fullmatch(r"[!-~]{12,4096}",value) or "****" in value:
            raise RuntimeError("请配置完整的方舟 Agent Plan 专属密钥")
        return value
    if not re.fullmatch(r"[a-zA-Z0-9._-]{16,512}", value) or (
            channel == "bailian" and (not value.startswith("sk-") or value.startswith("sk-sp-"))):
        raise RuntimeError(var + " 格式不符，请用按量 API Key")
    return value


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def rejection(code, body):
    """Return a fixed category only. Provider messages may echo input text."""
    if code == 400:
        try:
            error = json.loads(body)
        except (ValueError, RecursionError):
            error = None
        if isinstance(error, dict):
            if isinstance(error.get("error"), dict):
                error = error["error"]
            message = str(error.get("message", "")).lower()
            if "the product is not activated" in message:
                return "provider-activation-required"
            if error.get("type") == "authorized_error" and "(1004)" in message:
                return "provider-auth-1004"
    return "provider-http-" + str(code)


def api(channel, body=None):
    if channel == AGENT_PLAN and body is None:
        raise ValueError("Agent Plan 只接收 OpenCode 作答请求")
    path = "/models" if body is None else "/chat/completions"
    headers = {"Authorization": "Bearer " + credential(channel), "Content-Type": "application/json"}
    request = urllib.request.Request(CHANNELS[channel][0]+path, data=body, headers=headers)
    try:
        return urllib.request.build_opener(NoRedirect()).open(request, timeout=20 if body is None else 180)
    except urllib.error.HTTPError as e:
        try:
            raw = e.read(8192) if e.code == 400 else b""
        except OSError:
            raw = b""
        finally:
            e.close()
        raise RuntimeError(rejection(e.code, raw)) from None
    except OSError:
        raise RuntimeError("provider-network") from None


def verify_models(profiles):
    for channel in {p["channel"] for p in profiles}:
        if channel in ("ark", AGENT_PLAN):  # No model-list probes for subscriptions.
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
        self._session_id = None  # In memory only, for an explicit same-container resume.
        self.continuations = 0
        self.truncated = False
        self.resume_enabled = bool(profile.get("maxContinuations"))
        self._turn_start = 0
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
            self._session_id = session
        if kind == "error":
            raise RuntimeError("client-error")
        row = {"type":kind if kind in ("step_start","step_finish","tool_use","text","reasoning") else "other"}
        if kind == "step_start":
            self.completed = False
        if kind == "step_finish":
            self.completed = part.get("reason") == "stop" and not self.truncated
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

    def end_turn(self):
        """Called only after the OpenCode process exits successfully, before sealing."""
        if not self.resume_enabled or len(self.records) == self._turn_start:
            raise RuntimeError("incomplete-session")
        last = self.records[-1]
        if not self._session_id or not re.fullmatch(r"ses_[A-Za-z0-9_-]{1,128}", self._session_id):
            raise RuntimeError("incomplete-session")
        if (self.truncated or self.continuations) and self.identity() != "matched":
            raise RuntimeError("unconfirmed-model")
        if not self.truncated:
            if last.get("finish") != "stop" or not self.completed:
                raise RuntimeError("incomplete-session")
            return None
        if self.continuations >= self.p["maxContinuations"]:
            raise RuntimeError("output-limit")
        if self.p["maxRequests"] is not None and len(self.records) >= self.p["maxRequests"]:
            raise RuntimeError("request-limit")
        self.continuations += 1
        self._turn_start = len(self.records)
        self.completed = self.truncated = False
        # Keep the hash for cross-turn comparisons, but require a fresh ID
        # observation on each resumed process. Never persist the raw ID.
        session, self._session_id = self._session_id, None
        return session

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

    def identity(self):
        allowed = {self.p["requested"]}
        version = SERVED_VERSIONS.get(self.p["channel"]+"/"+self.p["requested"])
        if version and self.p.get("expectedVersion")==version:
            allowed.add(version)
        if any(model not in allowed for model in self.observed):
            return "mismatch"
        if self.records and all(r["observedModels"] for r in self.records):
            return "matched"
        return "unreported"

    def forward(self, request, sink):
        p = self.p
        if self.truncated:
            raise RuntimeError("incomplete-session")
        if p["maxRequests"] is not None and len(self.records) >= p["maxRequests"]:
            raise RuntimeError("request-limit")
        if request.get("model") != p["requested"] or request.get("stream") is not True:
            raise RuntimeError("request-model-or-mode")
        # Rebuild the request. Never relay arbitrary URLs, headers, search or extra paid features.
        payload = {k:request[k] for k in ("model","messages","tools","tool_choice") if k in request}
        effort = p["variant"]
        if effort not in available_efforts(p["channel"]+"/"+p["requested"]):
            raise RuntimeError("unexpected-effort")
        payload.update(stream=True, stream_options={"include_usage": True}, reasoning_effort=effort)
        if p["channel"] in ("ark",AGENT_PLAN):
            payload.update(thinking={"type":"enabled"})
        else:
            if p["requested"] in ("qwen4-max","deepseek-v4-pro-0813","deepseek-v4.1-flash-1214","kimi-k3.1-pro"):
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
        # Never dispatch a partially streamed tool. OpenCode may execute a complete
        # JSON prefix before the provider has even sent its finish reason.
        pending = []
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
                tool_chunk = False
                for choice in chunk.get("choices",[]):
                    finish = choice.get("finish_reason")
                    if finish:
                        if self.resume_enabled and row.get("finish") not in (None,finish):
                            raise RuntimeError("ambiguous-finish")
                        row["finish"] = finish if finish in ("length","tool_calls","stop","content_filter") else "other"
                    delta = choice.get("delta") or {}
                    tool_chunk |= bool(delta.get("tool_calls") or delta.get("function_call"))
                    if delta.get("reasoning_content"):
                        reasoning.append(delta["reasoning_content"])
                    ids.extend(t["id"] for t in delta.get("tool_calls") or [] if t.get("id"))
                if chunk.get("usage"):
                    row["usage"] = wire_usage(chunk["usage"])
                if self.resume_enabled and (pending or tool_chunk):
                    pending.append(raw)
                    sink.write(b": pending\n\n")
                else:
                    sink.write(b"data: "+raw+b"\n\n")
                sink.flush()
        if self.identity()=="mismatch":
            raise RuntimeError("model-mismatch")
        if not done or not row.get("usage"):
            raise RuntimeError("incomplete-metering")
        if row.get("finish") == "length":
            if not self.resume_enabled:
                raise RuntimeError("output-limit")
            if self.identity() != "matched":
                raise RuntimeError("unconfirmed-model")
            self.truncated = True
            self.completed = False
            row["discardedToolCalls"] = bool(pending)
        elif pending and row.get("finish") != "tool_calls":
            raise RuntimeError("incomplete-tool-call")
        elif ids and reasoning:
            self.history[ids[0]] = "".join(reasoning)
        for raw in pending:
            if self.truncated:
                chunk = json.loads(raw)
                for choice in chunk.get("choices", []):
                    delta = choice.get("delta") or {}
                    delta.pop("tool_calls", None)
                    delta.pop("function_call", None)
                raw = json.dumps(chunk, separators=(",",":")).encode()
            sink.write(b"data: "+raw+b"\n\n")
        row["estimatedCny"] = (None if p["channel"]==AGENT_PLAN
                               else round(cost(row["usage"],p["prices"]),9))
        sink.write(b"data: [DONE]\n\nEND\n")
        sink.flush()
        return row

    def summary(self):
        usage = total([r["usage"] for r in self.records if "usage" in r])
        measured = bool(self.records) and all("usage" in r for r in self.records)
        cli = total(self.steps)
        return dict(observedModels=self.observed, identity=self.identity(), sessionHash=self.session,
                    continuations=self.continuations,
                    completed=self.completed, tools=self.tools, requests=len(self.records),
                    usage=usage or cli, cliUsage=cli, meteringComplete=measured,
                    estimatedCny=round(cost(usage,self.p["prices"]),9) if measured and self.p["channel"]!=AGENT_PLAN else None)
