#!/usr/bin/env python3
"""Write Hubitat MCP config to Cursor and/or Claude Desktop from .env."""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import sys


def load_env(repo: pathlib.Path) -> dict[str, str]:
    env: dict[str, str] = {}
    path = repo / ".env"
    if path.exists():
        for line in path.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            v = v.strip().strip('"').strip("'")
            env[k.strip()] = v
    # process env overrides
    for k in (
        "HUBITAT_HOST",
        "HUBITAT_APP_ID",
        "HUBITAT_ACCESS_TOKEN",
        "HUBITAT_ENABLE_ADMIN",
    ):
        if k in os.environ and os.environ[k]:
            env[k] = os.environ[k]
    return env


def server_block(repo: pathlib.Path, env: dict[str, str]) -> dict:
    missing = [k for k in ("HUBITAT_HOST", "HUBITAT_APP_ID", "HUBITAT_ACCESS_TOKEN") if not env.get(k)]
    if missing:
        raise SystemExit(f"Missing env keys {missing}. Copy .env.example to .env and fill values.")
    dist = str(repo / "dist" / "index.js")
    return {
        "command": "node",
        "args": [dist],
        "env": {
            "HUBITAT_HOST": env["HUBITAT_HOST"],
            "HUBITAT_APP_ID": env["HUBITAT_APP_ID"],
            "HUBITAT_ACCESS_TOKEN": env["HUBITAT_ACCESS_TOKEN"],
            "HUBITAT_ENABLE_ADMIN": env.get("HUBITAT_ENABLE_ADMIN", "false"),
        },
    }


def merge_mcp(path: pathlib.Path, name: str, block: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    cfg: dict = {}
    if path.exists():
        cfg = json.loads(path.read_text() or "{}")
    cfg.setdefault("mcpServers", {})[name] = block
    path.write_text(json.dumps(cfg, indent=2) + "\n")
    print(f"Written: {path}")


def cursor_paths() -> list[pathlib.Path]:
    home = pathlib.Path.home()
    return [
        home / ".cursor" / "mcp.json",
        home / "Library" / "Application Support" / "Cursor" / "User" / "mcp.json",
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo", nargs="?", default=os.getcwd())
    parser.add_argument("--cursor", action="store_true")
    parser.add_argument("--claude-desktop", action="store_true")
    args = parser.parse_args()
    if not args.cursor and not args.claude_desktop:
        args.cursor = True
        args.claude_desktop = True

    repo = pathlib.Path(args.repo).resolve()
    env = load_env(repo)
    block = server_block(repo, env)

    if args.cursor:
        # Prefer ~/.cursor/mcp.json; also update Application Support path if it exists
        primary = pathlib.Path.home() / ".cursor" / "mcp.json"
        merge_mcp(primary, "hubitat", block)
        for p in cursor_paths():
            if p != primary and p.exists():
                merge_mcp(p, "hubitat", block)

    if args.claude_desktop:
        desktop = (
            pathlib.Path.home()
            / "Library"
            / "Application Support"
            / "Claude"
            / "claude_desktop_config.json"
        )
        merge_mcp(desktop, "hubitat", block)
        print("Restart Claude Desktop to pick up changes.")


if __name__ == "__main__":
    main()
