#!/usr/bin/env python3
"""Atomically update allowed UniAPI keys in deployment/.env from stdin JSON.

Reads a JSON object from stdin containing a subset of ALLOWED_KEYS, replaces
matching KEY=... lines in-place (or appends missing keys), writes via a 0600
temporary file in the target directory, and atomically replaces the target file.
Never prints secret values to stdout or stderr.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

ALLOWED_KEYS = frozenset({"UNI_API_KEY", "PUBLIC_AGENT_MODEL", "VIOLA_AGENT_MODEL"})


def _parse_updates(raw: str) -> dict[str, str]:
    data = json.loads(raw)
    if not isinstance(data, dict) or not data:
        raise ValueError("Expected non-empty JSON object of env updates")
    updates: dict[str, str] = {}
    for key, value in data.items():
        if key not in ALLOWED_KEYS:
            raise ValueError(f"Disallowed env key: {key}")
        if not isinstance(value, str):
            raise ValueError(f"Value for {key} must be a string")
        cleaned = value.strip()
        if not cleaned or any(ch in cleaned for ch in ("\n", "\r", "\x00")):
            raise ValueError(f"Invalid value for {key}")
        updates[key] = cleaned
    return updates


def update_env_file(env_path: Path, updates: dict[str, str]) -> list[str]:
    if not env_path.exists():
        raise FileNotFoundError(f"Target env file does not exist: {env_path}")

    existing_lines = env_path.read_text(encoding="utf-8").splitlines(keepends=True)
    seen: set[str] = set()
    new_lines: list[str] = []

    for line in existing_lines:
        stripped = line.lstrip()
        matched_key: str | None = None
        if not stripped.startswith("#") and "=" in line:
            candidate = line.split("=", 1)[0].strip()
            if candidate in updates:
                matched_key = candidate
        if matched_key is not None:
            if matched_key not in seen:
                new_lines.append(f"{matched_key}={updates[matched_key]}\n")
                seen.add(matched_key)
        else:
            new_lines.append(line)

    if new_lines and not new_lines[-1].endswith("\n"):
        new_lines[-1] += "\n"

    for key, value in updates.items():
        if key not in seen:
            new_lines.append(f"{key}={value}\n")
            seen.add(key)

    fd, tmp_name = tempfile.mkstemp(prefix=".env.tmp.", dir=str(env_path.parent))
    tmp_path = Path(tmp_name)
    try:
        os.chmod(tmp_path, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.writelines(new_lines)
        os.replace(tmp_path, env_path)
        os.chmod(env_path, 0o600)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise

    return sorted(seen)


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("Usage: update_uniapi_env.py <path-to-env-file>", file=sys.stderr)
        return 2
    env_path = Path(argv[1])
    try:
        updates = _parse_updates(sys.stdin.read())
        updated_keys = update_env_file(env_path, updates)
    except Exception as exc:
        print(f"update_uniapi_env error: {exc}", file=sys.stderr)
        return 1
    print("Updated env keys:", ", ".join(updated_keys))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
