# Architecture

## Purpose

This project bridges three worlds:

1. Bitburner Remote API (JSON-RPC over WebSocket)
2. Local HTTP API for automation
3. MCP tool server for LLM/agent access

## Data Flow

1. Bitburner connects to this server at `ws://<host>:<port>` (default `ws://localhost:12525` from user perspective).
2. `src/bitburner-rpc.ts` accepts that connection and sends JSON-RPC requests to Bitburner.
3. `src/api-server.ts` exposes REST endpoints that call `BitburnerRpc`.
4. `src/mcp-server.ts` exposes MCP tools and forwards requests to the HTTP API.

## Core Components

- `src/bitburner-rpc.ts`
  - Hosts WebSocket server for Bitburner.
  - Correlates JSON-RPC responses by `id`.
  - Enforces one active Bitburner socket.

- `src/api-server.ts`
  - REST endpoints for direct automation.
  - Dashboard event stream for visibility.
  - Token auth via `BB_API_TOKEN` (optional).

- `src/mcp-server.ts`
  - MCP stdio server.
  - Tool wrappers over HTTP endpoints.
  - Exposes one MCP tool per Remote API method.

## Remote API Method Mapping

Remote API methods are exposed directly as MCP tools.

## Operations Notes

- API server health endpoint: `GET /health`
- Dashboard endpoint: `GET /dashboard`
- MCP server depends on API server via `BB_API_BASE_URL`
- If `bitburnerConnected` is `false`, Bitburner has not connected to the WebSocket listener yet.
