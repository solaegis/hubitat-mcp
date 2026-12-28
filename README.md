# Hubitat MCP Server

MCP server for [Hubitat](https://hubitat.com/) Elevation hubs (**C-5 and up**). Control devices through the documented **Maker API**, with optional gated access to undocumented local admin routes. Runs on your computer (or a LAN host)—not on the hub—so it stays light on older hardware.

## Design claims

These constraints drive the architecture:

| # | Claim | Implication |
|---|-------|-------------|
| 1 | **Two API surfaces; only Maker API is supported** | First-class tools use Maker API (`/apps/api/{appId}/…`). Hub management (firmware, Z-Wave mesh, backups, reboot) lives on undocumented admin routes that break across firmware updates — gated behind `HUBITAT_ENABLE_ADMIN=true`. Run `task recon` against *your* hub before relying on admin tools. |
| 2 | **Cache + eventsocket is the scale solution** | Hitting `/devices/all` on every call is fine under ~50 devices (default). Set `HUBITAT_DEVICE_STORE=cached` to hydrate once and apply `ws://[hub]/eventsocket` deltas (with dedupe). Prefer **polling** on C-5. |
| 3 | **Rule Machine has no API** | You cannot list, read, or trigger rules programmatically from Maker API. Levers are **virtual switches** and **hub variables** only. Optional: bridge to an on-hub MCP app for rule CRUD. |

## Supported hubs (C-5+)

| Hub model | This server | On-hub MCP rule engines |
|-----------|-------------|-------------------------|
| **C-5** | Supported (prefer `polling`, `limit≤15`) | Not recommended (RAM/CPU) |
| **C-7** | Supported | Optional bridge |
| **C-8 / C-8 Pro** | Supported | Optional bridge |

**Firmware:** Maker API (practically 2.2.x+). Recommend **2.3.8+** for `get_attribute` and POST commands.

**Adaptive defaults (from recon / hub_info):**

| Setting | C-5 | C-7+ |
|---------|-----|------|
| `HUBITAT_DEVICE_STORE` | `polling` | `cached` if EventSocket OK |
| `list_devices` page size | 15 | 25 |
| `HUBITAT_POLL_CACHE_TTL_MS` | 5000 | 0 |
| On-hub MCP bridge | disabled / discouraged | optional |

## vs on-hub MCP (e.g. kingpanther)

| | **solaegis/hubitat-mcp** (this repo) | **On-hub MCP** (Groovy app) |
|--|--------------------------------------|------------------------------|
| Where it runs | Your PC / LAN host | On the hub |
| C-5 | First-class | Often unsupported |
| Device control | Maker API | App device selection |
| Rule create/list/update | Virtual switch / hub variable levers; optional bridge | Built-in rule engine |
| Admin / diagnostics | Gated undocumented routes + recon | Hub Admin Read/Write gates |
| Transport | **stdio** (default) or local Streamable HTTP | Hub Streamable HTTP URL |

Use this server when you want a lightweight external MCP that works on **C-5+**. Install an on-hub MCP only if you need native rule CRUD and your hub can spare the load; then set `HUBITAT_ONHUB_MCP_URL` to bridge rule tools.

## Quick start

1. Install the **Maker API** app on your hub, authorize the devices you want exposed, copy the app ID and access token.
2. Clone this repo and configure:

```bash
task env:create
# edit .env — HUBITAT_HOST, HUBITAT_APP_ID, HUBITAT_ACCESS_TOKEN
task setup          # build + hub-check + MCP client registration (when credentials are set)
```

3. Restart **Claude Desktop** and/or reload MCP in **Cursor**.
4. Optional: `task inspect` for the MCP Inspector UI.
5. Optional: `task recon` to write `docs/recon-{firmware}.yaml` (model, EventSocket, admin routes).

### Maker API setup

1. Hubitat UI → **Apps** → **Add Built-In App** → **Maker API**
2. Select devices (or allow all)
3. Copy local URLs; note `apps/api/<APP_ID>/…?access_token=<TOKEN>`

## MCP clients

| Task | Target |
|------|--------|
| `task setup-cursor` | `~/.cursor/mcp.json` |
| `task setup-claude-code` | `claude mcp add hubitat --scope user` |
| `task setup-claude-desktop` | Claude Desktop `claude_desktop_config.json` |
| `task setup-mcp` | All of the above |

To refresh Claude Code after `.env` changes: `claude mcp remove hubitat` then `task setup-claude-code`.

## Tools

### Devices (Maker API)

| Tool | Purpose |
|------|---------|
| `hubitat_list_devices` | Paginated/filterable list (`detailed`, `limit`/`offset`; Cloud ~128KB limit) |
| `hubitat_get_device` | Device detail + attributes |
| `hubitat_get_device_commands` | Commands for a device |
| `hubitat_get_attribute` | Single attribute (firmware 2.3.8+) |
| `hubitat_get_device_events` | Recent device events |
| `hubitat_send_command` | Generic command + optional value |
| `hubitat_set_color` | Hex → URL-encoded `setColor` JSON map |

### Rule Machine levers

| Tool | Purpose |
|------|---------|
| `hubitat_list_virtual_devices` | Virtual switch/button candidates |
| `hubitat_list_hub_variables` | List hub variables |
| `hubitat_get_hub_variable` / `hubitat_set_hub_variable` | Hub variables (admin routes; firmware-sensitive) |

### System / diagnostics

| Tool | Purpose |
|------|---------|
| `hubitat_get_modes` / `hubitat_set_mode` | Location modes via **Maker API** `/modes` (`confirm` for writes) |
| `hubitat_get_hsm` / `hubitat_set_hsm` | Safety Monitor via **Maker API** `/hsm` |
| `hubitat_list_rooms` | Rooms via admin `/hub2/roomsList` (works on C-5) |
| `hubitat_device_health_check` | Stale / offline heuristics |
| `hubitat_generate_diagnostics` | Bug-report bundle |

> **C-5 note:** Undocumented admin JSON for modes/rooms/variables often 404s. This server prefers Maker API for modes/HSM and `/hub2/roomsList` for rooms. Hub variables have **no HTTP API** on many firmwares — use a [Variable Connector](https://docs2.hubitat.com/en/apps/hub-variables) device in Maker API instead. Hub version/model come from `/hub2/hubData` (not `/hub/version`).

### Gateways

| Tool | Purpose |
|------|---------|
| `hubitat_manage_system` | Proxy: hub info, modes, HSM, rooms |
| `hubitat_manage_diagnostics` | Proxy: health, diagnostics, backup status |
| `hubitat_manage_rules` | Proxy to on-hub MCP (only if `HUBITAT_ONHUB_MCP_URL` set) |

### Admin plane (`HUBITAT_ENABLE_ADMIN=true`)

Undocumented and firmware-sensitive. Read tools first; `hubitat_hub_reboot` requires `confirm=true` **and** a hub backup within 24 hours.

| Tool | Risk |
|------|------|
| `hubitat_hub_info` | read (model, firmware, compatibility) |
| `hubitat_backup_status` | read |
| `hubitat_list_apps` | read |
| `hubitat_zwave_status` | read |
| `hubitat_hub_reboot` | **destructive** |

### Resources

- `hubitat://capabilities` — static capability → common commands index
- `hubitat://tool-guide` — core tools, gateways, C-5+ notes

## Automating Rule Machine

Rule Machine has **no API**. To drive rules from this server:

1. Create a **virtual switch** (or button) and subscribe a rule to it, then `hubitat_send_command` with `on`/`off`/`push`, or
2. Create a **hub variable** subscription and use `hubitat_set_hub_variable`, or
3. (Optional, C-7+) Install an [on-hub MCP server](https://github.com/kingpanther13/Hubitat-local-MCP-server), set `HUBITAT_ONHUB_MCP_URL`, and use `hubitat_manage_rules`.

## Remote access

This MCP client must reach your hub:

| Path | How |
|------|-----|
| **LAN** | `HUBITAT_HOST` = hub IP (default) |
| **Hubitat Cloud** | Use cloud Maker API URLs in a custom client; EventSocket is LAN-only |
| **Tunnel** | Cloudflare Tunnel (or similar) to the hub or to this server’s Streamable HTTP port |

For Streamable HTTP (optional local proxy):

```bash
npm install express
npm run build
node dist/index.js --http :3000
# POST http://localhost:3000/mcp
```

Default transport remains **stdio** for Cursor / Claude Desktop.

## Configuration

See [`.env.example`](.env.example).

| Variable | Default | Purpose |
|----------|---------|---------|
| `HUBITAT_HOST` | required | Hub IP/hostname, or an origin such as `https://hub.example.com` (a bare host uses `http`) |
| `HUBITAT_APP_ID` | required | Maker API app ID |
| `HUBITAT_ACCESS_TOKEN` | required | Maker API token |
| `HUBITAT_ENABLE_ADMIN` | `false` | Register admin tools |
| `HUBITAT_POLL_CACHE_TTL_MS` | `0` | Soft TTL for polling store (`0` = always fresh; C-5: try `5000`) |
| `HUBITAT_DEVICE_STORE` | `polling` | `polling` or `cached` (eventsocket) |
| `HUBITAT_ONHUB_MCP_URL` | unset | Optional on-hub MCP Streamable HTTP URL for rule bridge |

## Task reference

```bash
task --list
```

| Task | Purpose |
|------|---------|
| `build` / `dev` / `start` / `inspect` | Build and run |
| `env:create` / `hub-check` / `recon` | Credentials + hub probe |
| `bosch-check` / `bosch-prune-tiles` | Bosch provisioning + dashboard tile pruning |
| `test` / `typecheck` / `check` / `clean` | Quality |
| `commit` / `changelog` / `bump` | Commitizen releases |
| `pre-commit` / `pre-commit:install` | Hooks |
| `setup-cursor` / `setup-claude-*` / `setup` | MCP clients |

Prefer `task commit` for conventional commits. `task bump` updates `package.json`, changelog, and tags `v*`.

## Recon (Phase 0)

```bash
task recon   # writes docs/recon-{firmware}.yaml
```

Documents hub model (C-5/C-7/C-8), Maker API size, EventSocket samples, and which admin routes return JSON vs HTML/404 on your firmware.

## Bosch fridge dashboards

Dashboard apps have no Maker API — tile layouts live in [`docs/dashboard-configs.yaml`](docs/dashboard-configs.yaml). Provisioning steps: [`docs/bosch-provisioning.yaml`](docs/bosch-provisioning.yaml). Hub app: [`hubitat-apps/Bolton-Bosch.groovy`](hubitat-apps/Bolton-Bosch.groovy) (virtual switches, alerts). Sonos/solar comfort rules live in classic Rule Machine — see [`docs/bolton-rule-machine-migration.yaml`](docs/bolton-rule-machine-migration.yaml). Driver: [solaegis/hubitat-bosch](https://github.com/solaegis/hubitat-bosch).

```bash
task bosch-check          # confirm Bosch device ID after Maker API authorize
task bosch-prune-tiles    # after discovery — tiles to remove when attributes are blank
```

## License

MIT
