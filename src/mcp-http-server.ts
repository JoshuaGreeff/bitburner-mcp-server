#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createBitburnerMcpServerInstance } from "./mcp-core.js";

const MCP_HTTP_HOST = process.env.BB_MCP_HTTP_HOST || "127.0.0.1";
const MCP_HTTP_PORT = Number(process.env.BB_MCP_HTTP_PORT || 3003);
const MCP_HTTP_PATH = process.env.BB_MCP_HTTP_PATH || "/mcp";

type SessionContext = {
  transport: StreamableHTTPServerTransport;
};

const sessions = new Map<string, SessionContext>();
const app = createMcpExpressApp({ host: MCP_HTTP_HOST });

app.post(MCP_HTTP_PATH, async (req, res) => {
  try {
    const sessionIdHeader = req.headers["mcp-session-id"];
    const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;

    let transport: StreamableHTTPServerTransport | undefined;
    if (sessionId) {
      transport = sessions.get(sessionId)?.transport;
      if (!transport) {
        res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32001, message: "Session not found" },
          id: null,
        });
        return;
      }
      await transport.handleRequest(req, res, req.body);
      return;
    }

    if (!isInitializeRequest(req.body)) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Initialize request required when no session is provided" },
        id: null,
      });
      return;
    }

    const mcpServer = createBitburnerMcpServerInstance();
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (newSessionId) => {
        sessions.set(newSessionId, { transport: transport! });
        console.log(`[mcp-http] session initialized ${newSessionId}`);
      },
    });

    transport.onclose = () => {
      if (transport?.sessionId) {
        sessions.delete(transport.sessionId);
      }
    };

    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("[mcp-http] request error", error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  }
});

app.get(MCP_HTTP_PATH, async (req, res) => {
  const sessionIdHeader = req.headers["mcp-session-id"];
  const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;
  if (!sessionId) {
    res.status(400).send("Missing mcp-session-id header");
    return;
  }
  const transport = sessions.get(sessionId)?.transport;
  if (!transport) {
    res.status(404).send("Session not found");
    return;
  }
  await transport.handleRequest(req, res);
});

app.delete(MCP_HTTP_PATH, async (req, res) => {
  const sessionIdHeader = req.headers["mcp-session-id"];
  const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;
  if (!sessionId) {
    res.status(400).send("Missing mcp-session-id header");
    return;
  }
  const transport = sessions.get(sessionId)?.transport;
  if (!transport) {
    res.status(404).send("Session not found");
    return;
  }
  await transport.handleRequest(req, res);
});

app.listen(MCP_HTTP_PORT, MCP_HTTP_HOST, () => {
  console.log(`[mcp-http] listening on http://${MCP_HTTP_HOST}:${MCP_HTTP_PORT}${MCP_HTTP_PATH}`);
});

process.on("SIGINT", async () => {
  for (const session of sessions.values()) {
    await session.transport.close();
  }
  sessions.clear();
  process.exit(0);
});
