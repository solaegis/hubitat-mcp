## Learned User Preferences

- Use Taskfile tasks (`task build`, `task setup`, `task recon`, etc.) for repo and MCP client management instead of ad hoc npm/git commands when a task exists.
- Prefer `task commit` (Commitizen) over raw `git commit` for conventional commit messages and version bumps.
- Phase 1 MCP scope is Cursor stdio transport only; defer streamable HTTP unless explicitly requested.
- Project assumptions: fewer than ~50 Maker API devices and hub login security disabled (affects admin route probing).
- Prefer **Visual Rules Builder** over Basic Rules or Simple Automation Rules when creating Hubitat UI automations.
- Home automation priorities: day-to-day comfort, energy, presence, and notifications — not MCP virtual-switch levers.
- Prefer Sonos TTS over email for Bolton Hubitat notifications (classic Rule Machine; see `docs/bolton-rule-machine-migration.yaml`).

## Learned Workspace Facts

- `@solaegis/hubitat-mcp-server` v0.1.0 is a TypeScript MCP server; Maker API is the supported surface and admin routes require `HUBITAT_ENABLE_ADMIN=true`.
- Architecture follows three README design claims: Maker API first-class, optional cache + EventSocket for scale, Rule Machine has no API (virtual switches and hub variables only).
- Supports Hubitat **C-5 and up**; C-5 defaults prefer polling store and smaller list pages. Optional `HUBITAT_ONHUB_MCP_URL` bridges rule tools to an on-hub MCP (not recommended on C-5).
- Default device store polls on demand; set `HUBITAT_DEVICE_STORE=cached` to hydrate once and apply `ws://[hub]/eventsocket` deltas.
- User's hub is a **C-5** (Bolton) on firmware 2.5.1.142; Maker API authorizes 8 devices (Open Weather, Email, Ecobee "Home" in Dining Room, AirPlay, iPhone, SolarEdge, Kitchen Sonos, Rainbird Sprinkler Controller); no virtual switches are currently authorized.
- Recon artifact: `docs/recon-2.5.1.142.yaml` (`hub_model: C-5`). Prefer polling store; many admin JSON routes 404 (`/hub/version`, `/hub2/modes`); MCP falls back to `/hub2/hubData`, `/hub2/roomsList`, and Maker API `/modes` and `/hsm`. Rule Machine rules still cannot be listed via API.
- No HTTP hub-variables API on 2.5.1.142; Variable Connector app is required for hub-variable MCP tools.
- Gateways: `hubitat_manage_system`, `hubitat_manage_diagnostics`, optional `hubitat_manage_rules`; resources include `hubitat://tool-guide`.
- Bosch fridge hub device label is **Kitchen fridge** (not "Bosch Fridge"); on-hub creation still requires separate Maker API authorization for MCP/scripts. Dashboard specs: `docs/dashboard-configs.yaml`, provisioning `docs/bosch-provisioning.yaml`; hub app `Bolton-Bosch.groovy`; Sonos/solar SoT is Rule Machine (`docs/bolton-rule-machine-migration.yaml`); `task bosch-check` / `task bosch-prune-tiles` resolve by label (`HUBITAT_BOSCH_DEVICE_LABEL` override).
- Rain Bird irrigation: native controller schedule stays primary (no Hubitat rain-delay automation; Rain Bird logic was dropped in the RM migration).
