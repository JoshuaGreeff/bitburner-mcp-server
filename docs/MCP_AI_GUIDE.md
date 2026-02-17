# MCP AI Guide

## Goal

This guide is for an AI agent connecting through MCP to manage Bitburner files and invoke Remote API methods safely.

## Required Runtime State

1. API server is running (`npm run start:api`).
2. MCP server is running (`npm run start:mcp`).
3. Bitburner Remote API is enabled and connected to this server (`localhost:12525`, no WSS).

## Tool Usage Patterns

## Preferred

- `getFile` before modifying an existing script.
- `pushFile` for full replacement.
- `getFileNames` to discover existing namespace/prefixes.

## Remote API Coverage

Remote API methods are exposed directly as MCP tools:

- `pushFile`
- `getFile`
- `deleteFile`
- `getFileNames`
- `getAllFiles`
- `calculateRam`
- `getDefinitionFile`
- `getSaveFile`
- `getAllServers`

## Safety Rules For Agents

1. Do not delete files without explicit user instruction.
2. Read before overwrite unless user requested blind replacement.
3. Keep server target explicit (`server: "home"` unless instructed otherwise).
4. On failure, report exact error text returned by tool.

## Known Constraints

- Remote API file listing is flat. Path filtering is prefix-based, not directory-aware.
- Append is emulated (`getFile` + `pushFile`), so concurrent writers can race.
- MCP tools currently return text payloads; parse JSON before reasoning.

## Recommended Workflow For Code Changes

1. `getFileNames` with expected prefix.
2. `getFile` target.
3. Produce patched content.
4. `pushFile` updated content.
5. `getFile` again to verify write.
6. Optionally call one of the explicit Remote API method tools for runtime checks.
