## Learned User Preferences

- Use Taskfile tasks (`task build`, `task setup`, `task recon`, etc.) for repo and MCP client management instead of ad hoc npm/git commands when a task exists.
- Prefer `task commit` (Commitizen) over raw `git commit` for conventional commit messages and version bumps.
- Phase 1 MCP scope is Cursor stdio transport only; defer streamable HTTP unless explicitly requested.
- Project assumptions: fewer than ~50 Maker API devices and hub login security disabled (affects admin route probing).

## Learned Workspace Facts

- `@solaegis/hubitat-mcp-server` v0.1.0 is a TypeScript MCP server; Maker API is the supported surface and admin routes require `HUBITAT_ENABLE_ADMIN=true`.
- Architecture follows three README design claims: Maker API first-class, optional cache + EventSocket for scale, Rule Machine has no API (virtual switches and hub variables only).
- Default device store polls on demand; set `HUBITAT_DEVICE_STORE=cached` to hydrate once and apply `ws://[hub]/eventsocket` deltas.
- Hub recon is not complete: `docs/recon-pending.yaml` stays `pending_credentials` until `task recon` runs with a configured `.env`.
- User's Maker API authorizes 7 devices (weather, email, Ecobee thermostat "Home" in Dining Room, AirPlay, iPhone, SolarEdge, Sonos); no virtual switches are currently authorized.
- Rule Machine rules cannot be listed or read via Maker API or this MCP; admin JSON routes may return 404 when hub login security is enabled.
