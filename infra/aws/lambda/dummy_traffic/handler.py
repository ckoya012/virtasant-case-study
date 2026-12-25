"""Make a few tiny requests with every Helias API key, across many models, for billing data.

Runs on an EventBridge schedule (see aws/components/dummy_traffic.py). For each
key in keys.json, packaged next to this file, it reads the key from Secrets Manager and sends one
short prompt, capped at MAX_OUTPUT_TOKENS, to each of MODELS_PER_KEY_PER_RUN
models from its provider's list. The models rotate with the run and the key, so
over a day every key calls every model and the bill shows cost per model.
A secret with no value yet (a key that hasn't been created) is skipped.

Standard library plus the boto3 that the Lambda runtime ships, so there is
nothing to package.
"""

import json
import logging
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any, Final, NotRequired, TypedDict

import boto3


class KeySpec(TypedDict):
    provider: str
    secret: str
    key_name: str
    app_id: str
    env: str
    models: NotRequired[list[str]]  # Bedrock: inference profile ARNs; Azure: deployment names
    endpoint: NotRequired[str]  # Azure: the Foundry resource endpoint
    project: NotRequired[str]  # Vertex: the team env project
    labels: NotRequired[dict[str, str]]  # Vertex: request labels (cost-center, app-id, env)


class Usage(TypedDict):
    input_tokens: int | None
    output_tokens: int | None


class Result(KeySpec):
    status: str
    model: NotRequired[str]
    input_tokens: NotRequired[int | None]
    output_tokens: NotRequired[int | None]
    error: NotRequired[str]


class Summary(TypedDict):
    requests_ok: int
    results: int


type Json = dict[str, Any]
type Caller = Callable[[KeySpec, str, str, str], Usage]

log: Final = logging.getLogger()
log.setLevel(logging.INFO)

KEYS: Final[list[KeySpec]] = json.loads((Path(__file__).parent / "keys.json").read_text())
MODELS: Final[dict[str, list[str]]] = json.loads(os.environ["MODELS"])
MODELS_PER_KEY_PER_RUN: Final = int(os.environ.get("MODELS_PER_KEY_PER_RUN", "3"))
RUN_INTERVAL_HOURS: Final = float(os.environ.get("RUN_INTERVAL_HOURS", "4"))
MAX_OUTPUT_TOKENS: Final = int(os.environ.get("MAX_OUTPUT_TOKENS", "1"))
OPENAI_MIN_OUTPUT_TOKENS: Final = 16  # the Responses API rejects anything lower
PROMPT: Final = "OK"  # attribution comes from the key and tags, not the prompt
TIMEOUT: Final = 30

secrets: Final = boto3.client("secretsmanager")


def _post(url: str, headers: Mapping[str, str], body: Json) -> Json:
    req = urllib.request.Request(
        url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", **headers}
    )
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        return json.load(resp)


def call_openai(spec: KeySpec, key: str, model: str, prompt: str) -> Usage:
    url, auth = "https://api.openai.com/v1/responses", {"Authorization": f"Bearer {key}"}
    body: Json = {
        "model": model,
        "input": prompt,
        "max_output_tokens": max(MAX_OUTPUT_TOKENS, OPENAI_MIN_OUTPUT_TOKENS),
    }
    try:
        # Reasoning models spend the token budget thinking unless told not to.
        out = _post(url, auth, body | {"reasoning": {"effort": "none"}})
    except urllib.error.HTTPError as err:
        if err.code != 400 or "reasoning" not in err.read().decode():
            raise
        # Older models reject `reasoning`; some newer ones reject effort "none".
        out = _post(url, auth, body)
    u = out.get("usage", {})
    return {"input_tokens": u.get("input_tokens"), "output_tokens": u.get("output_tokens")}


def call_anthropic(spec: KeySpec, key: str, model: str, prompt: str) -> Usage:
    out = _post(
        "https://api.anthropic.com/v1/messages",
        {"x-api-key": key, "anthropic-version": "2023-06-01"},
        {"model": model, "max_tokens": MAX_OUTPUT_TOKENS, "messages": [{"role": "user", "content": prompt}]},
    )
    u = out.get("usage", {})
    return {"input_tokens": u.get("input_tokens"), "output_tokens": u.get("output_tokens")}


def call_gemini(spec: KeySpec, key: str, model: str, prompt: str) -> Usage:
    out = _post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        {"x-goog-api-key": key},
        {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"maxOutputTokens": MAX_OUTPUT_TOKENS}},
    )
    u = out.get("usageMetadata", {})
    return {"input_tokens": u.get("promptTokenCount"), "output_tokens": u.get("candidatesTokenCount")}


def call_bedrock(spec: KeySpec, key: str, model: str, prompt: str) -> Usage:
    """Converse through an application inference profile ARN, with a Bedrock API key."""
    region = model.split(":")[3]
    out = _post(
        f"https://bedrock-runtime.{region}.amazonaws.com/model/{urllib.parse.quote(model, safe='')}/converse",
        {"Authorization": f"Bearer {key}"},
        {
            "messages": [{"role": "user", "content": [{"text": prompt}]}],
            "inferenceConfig": {"maxTokens": MAX_OUTPUT_TOKENS},
        },
    )
    u = out.get("usage", {})
    return {"input_tokens": u.get("inputTokens"), "output_tokens": u.get("outputTokens")}


def call_vertex(spec: KeySpec, key: str, model: str, prompt: str) -> Usage:
    """Gemini on Vertex AI with an API key bound to the app's service account. The labels
    reach the Cloud Billing export, which is how cost is split per app in a shared project."""
    out = _post(
        f"https://aiplatform.googleapis.com/v1/projects/{spec['project']}/locations/global"
        f"/publishers/google/models/{model}:generateContent",
        {"x-goog-api-key": key},
        {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"maxOutputTokens": MAX_OUTPUT_TOKENS},
            "labels": spec.get("labels", {}),
        },
    )
    u = out.get("usageMetadata", {})
    return {"input_tokens": u.get("promptTokenCount"), "output_tokens": u.get("candidatesTokenCount")}


AZURE_API_VERSION: Final = "2024-10-21"


def call_azure_openai(spec: KeySpec, key: str, model: str, prompt: str) -> Usage:
    """A Foundry deployment: embeddings for embedding models, chat completions otherwise."""
    base = f"{spec['endpoint'].rstrip('/')}/openai/deployments/{model}"
    headers = {"api-key": key}
    if "embedding" in model:
        out = _post(f"{base}/embeddings?api-version={AZURE_API_VERSION}", headers, {"input": prompt})
        u = out.get("usage", {})
        return {"input_tokens": u.get("prompt_tokens"), "output_tokens": 0}
    out = _post(
        f"{base}/chat/completions?api-version={AZURE_API_VERSION}",
        headers,
        {"messages": [{"role": "user", "content": prompt}], "max_tokens": MAX_OUTPUT_TOKENS},
    )
    u = out.get("usage", {})
    return {"input_tokens": u.get("prompt_tokens"), "output_tokens": u.get("completion_tokens")}


CALLERS: Final[dict[str, Caller]] = {
    "openai": call_openai,
    "anthropic": call_anthropic,
    "gemini": call_gemini,
    "bedrock": call_bedrock,
    "azure-openai": call_azure_openai,
    "vertex": call_vertex,
}


def _secret(name: str) -> str | None:
    """The key, or None when the secret has no value yet."""
    try:
        return secrets.get_secret_value(SecretId=name)["SecretString"].strip() or None
    except secrets.exceptions.ResourceNotFoundException:
        return None


def models_for(spec: KeySpec, key_index: int) -> list[str]:
    """This run's slice of the key's models, rotating by run and by key. Bedrock keys
    carry their own inference profiles; the rest use their provider's list."""
    models = spec.get("models") or MODELS[spec["provider"]]
    run = int(time.time() // (RUN_INTERVAL_HOURS * 3600))
    start = (run * MODELS_PER_KEY_PER_RUN + key_index) % len(models)
    return [models[(start + i) % len(models)] for i in range(min(MODELS_PER_KEY_PER_RUN, len(models)))]


def _call(spec: KeySpec, key: str, model: str) -> Result:
    prompt = PROMPT
    try:
        usage = CALLERS[spec["provider"]](spec, key, model, prompt)
    except urllib.error.HTTPError as err:
        return {**spec, "model": model, "status": f"http {err.code}", "error": err.read().decode()[:300]}
    except Exception as err:
        return {**spec, "model": model, "status": "error", "error": str(err)[:300]}
    return {**spec, "model": model, "status": "ok", **usage}


def handler(event: Mapping[str, Any], context: object) -> Summary:
    results: list[Result] = []
    for index, spec in enumerate(KEYS):
        if not (key := _secret(spec["secret"])):
            results.append({**spec, "status": "skipped: no key stored"})
            continue
        results.extend(_call(spec, key, model) for model in models_for(spec, index))

    for r in results:
        log.info(json.dumps(r))
    summary: Summary = {"requests_ok": sum(r["status"] == "ok" for r in results), "results": len(results)}
    log.info(json.dumps(summary))
    return summary
