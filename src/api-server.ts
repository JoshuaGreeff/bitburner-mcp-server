#!/usr/bin/env node

import express, { Request, Response } from "express";
import cors from "cors";
import { BitburnerRpc, RpcParams } from "./bitburner-rpc.js";
import { REMOTE_API_METHODS } from "./remote-api-spec.js";
import WebSocket, { WebSocketServer } from "ws";
import path from "path";
import { fileURLToPath } from "url";

const HTTP_PORT = Number(process.env.BB_API_PORT || 3001);
const BITBURNER_WS_HOST = process.env.BB_WS_HOST || "0.0.0.0";
const BITBURNER_WS_PORT = Number(process.env.BB_WS_PORT || 12525);
const DASHBOARD_HOST = process.env.BB_DASHBOARD_HOST || "127.0.0.1";
const DASHBOARD_PORT = Number(process.env.BB_DASHBOARD_PORT || 3002);
const API_TOKEN = process.env.BB_API_TOKEN || "";
const ROLLING_WINDOW_MS = 5 * 60 * 1000;

interface DashboardEvent {
  id: string;
  timestamp: string;
  type:
    | "system"
    | "request"
    | "auth"
    | "api_call"
    | "file_read"
    | "file_write"
    | "file_append"
    | "file_upload"
    | "file_delete"
    | "list_files";
  data: Record<string, unknown>;
}

interface DashboardStatus {
  startedAt: string;
  bitburnerConnected: boolean;
  remoteApi: {
    host: string;
    port: number;
    protocol: "ws";
    wssSupported: false;
    recommendedHostname: string;
  };
  dashboard: {
    host: string;
    port: number;
  };
  http: {
    port: number;
  };
  requestCounts: {
    total: number;
    mcp: number;
    nonMcp: number;
  };
  lastRequestAt: string | null;
}

const recentEvents: DashboardEvent[] = [];
const dashboardStatus: DashboardStatus = {
  startedAt: new Date().toISOString(),
  bitburnerConnected: false,
  remoteApi: {
    host: BITBURNER_WS_HOST,
    port: BITBURNER_WS_PORT,
    protocol: "ws",
    wssSupported: false,
    recommendedHostname: "localhost",
  },
  dashboard: {
    host: DASHBOARD_HOST,
    port: DASHBOARD_PORT,
  },
  http: {
    port: HTTP_PORT,
  },
  requestCounts: {
    total: 0,
    mcp: 0,
    nonMcp: 0,
  },
  lastRequestAt: null,
};

const rpc = new BitburnerRpc({
  host: BITBURNER_WS_HOST,
  port: BITBURNER_WS_PORT,
  requestTimeoutMs: 15000,
  onConnectionChange: (connected) => {
    dashboardStatus.bitburnerConnected = connected;
    const message = connected
      ? "Bitburner connected to Remote API listener"
      : "Bitburner disconnected from Remote API listener";
    console.log(`[bitburner] ${message}`);
    logDashboardEvent("system", {
      component: "bitburner-rpc",
      connected,
      message,
    });
  },
  onServerListening: (host, port) => {
    console.log(`[bitburner] Remote API listener started on ws://${host}:${port}`);
    console.log("[bitburner] Configure Bitburner Remote API with hostname=localhost, port=12525, wss=off");
  },
  onServerError: (message) => {
    console.error(`[bitburner] ${message}`);
    logDashboardEvent("system", {
      component: "bitburner-rpc",
      level: "error",
      message,
    });
  },
});

rpc.connect();

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dashboardWss = new WebSocketServer({ host: DASHBOARD_HOST, port: DASHBOARD_PORT });

const INTERNAL_REQUEST_PATHS = new Set<string>([
  "/health",
  "/api/dashboard/status",
  "/api/dashboard/events",
]);

function buildRemoteApiDocsText(): string {
  const lines = [
    "# Bitburner Remote API Methods (Server-Side Reference)",
    "",
    "These are the explicit methods supported by this MCP bridge:",
    "",
  ];
  for (const method of REMOTE_API_METHODS) {
    lines.push(`- ${method.name}`);
    if (method.params.length === 0) {
      lines.push("  - params: none");
      continue;
    }
    lines.push("  - params:");
    for (const param of method.params) {
      lines.push(`    - ${param.name}: ${param.type}${param.required ? " (required)" : " (optional)"}`);
    }
  }
  return lines.join("\n");
}

async function getGlobalDocsText(): Promise<string> {
  const definition = await rpc.call("getDefinitionFile", {});
  const header = [
    "# Bitburner Global API Reference (Definition File)",
    "",
    "This content is returned by Bitburner `getDefinitionFile`.",
    "Use it to inspect global Netscript methods, objects, and signatures.",
    "",
  ].join("\n");
  return `${header}${typeof definition === "string" ? definition : String(definition)}`;
}

function pruneRecentEvents(nowMs: number = Date.now()): void {
  while (recentEvents.length > 0) {
    const oldest = recentEvents[recentEvents.length - 1];
    const oldestMs = new Date(oldest.timestamp).getTime();
    if (Number.isNaN(oldestMs) || nowMs - oldestMs > ROLLING_WINDOW_MS) {
      recentEvents.pop();
      continue;
    }
    break;
  }
}

function refreshDashboardStatusFromEvents(): void {
  pruneRecentEvents();
  const requestEvents = recentEvents.filter((event) => event.type === "request");
  const mcpRequestCount = requestEvents.filter((event) => event.data.mcp === true).length;

  dashboardStatus.requestCounts.total = requestEvents.length;
  dashboardStatus.requestCounts.mcp = mcpRequestCount;
  dashboardStatus.requestCounts.nonMcp = requestEvents.length - mcpRequestCount;
  dashboardStatus.lastRequestAt = requestEvents.length > 0 ? requestEvents[0].timestamp : null;
}

function logDashboardEvent(type: DashboardEvent["type"], data: Record<string, unknown>): void {
  pruneRecentEvents();
  const event: DashboardEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    timestamp: new Date().toISOString(),
    type,
    data,
  };

  recentEvents.unshift(event);
  refreshDashboardStatusFromEvents();

  dashboardWss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: "event", data: event }));
    }
  });
}

dashboardWss.on("connection", (ws, req) => {
  const clientIp = req.socket.remoteAddress || "unknown";
  console.log(`[dashboard] websocket client connected from ${clientIp}`);
  logDashboardEvent("system", {
    component: "dashboard",
    message: "Dashboard WebSocket client connected",
    clientIp,
  });
  refreshDashboardStatusFromEvents();

  ws.send(
    JSON.stringify({
      type: "initial",
      data: {
        status: dashboardStatus,
        events: recentEvents,
      },
    })
  );

  ws.on("close", () => {
    console.log(`[dashboard] websocket client disconnected from ${clientIp}`);
  });
});

app.use((req, res, next) => {
  const startedAtMs = Date.now();
  const clientName = req.header("x-bb-client") || "unknown";
  const isMcpClient = clientName.toLowerCase() === "mcp-server";
  const isInternalRequest = INTERNAL_REQUEST_PATHS.has(req.path);

  res.on("finish", () => {
    if (isInternalRequest) return;
    const durationMs = Date.now() - startedAtMs;
    console.log(
      `[http] ${req.method} ${req.originalUrl} status=${res.statusCode} client=${clientName} durationMs=${durationMs}`
    );
    logDashboardEvent("request", {
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      client: clientName,
      mcp: isMcpClient,
      durationMs,
    });
  });

  next();
});

function requireAuth(req: Request, res: Response): boolean {
  if (!API_TOKEN) return true;
  const header = req.header("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (token !== API_TOKEN) {
    logDashboardEvent("auth", {
      success: false,
      path: req.originalUrl,
      method: req.method,
    });
    res.status(401).json({ success: false, error: "Unauthorized" });
    return false;
  }
  return true;
}

app.get("/health", (req, res) => {
  refreshDashboardStatusFromEvents();
  res.json({
    success: true,
    result: {
      status: "running",
      bitburnerConnected: rpc.isConnected(),
      remoteApiServer: rpc.getServerInfo(),
      connectionGuide: {
        protocol: "ws",
        wss: false,
        hostname: "localhost",
        port: BITBURNER_WS_PORT,
      },
      dashboardStatus,
      timestamp: new Date().toISOString(),
    },
  });
});

app.get("/api/docs/remote-api", (req, res) => {
  if (!requireAuth(req, res)) return;
  res.json({ success: true, result: buildRemoteApiDocsText() });
});

app.get("/api/docs/globals", async (req, res) => {
  if (!requireAuth(req, res)) return;
  try {
    const text = await getGlobalDocsText();
    res.json({ success: true, result: text });
  } catch (error) {
    res.status(503).json({
      success: false,
      error: `Unable to fetch global docs from Bitburner. Ensure the game is connected. ${error instanceof Error ? error.message : String(error)}`,
    });
  }
});


for (const method of REMOTE_API_METHODS) {
  app.post(`/api/remote/${method.name}`, async (req, res) => {
    if (!requireAuth(req, res)) return;

    const params = (req.body ?? {}) as RpcParams;
    for (const param of method.params) {
      const value = (params as Record<string, unknown>)[param.name];
      if (param.required && (value === undefined || value === null)) {
        res.status(400).json({
          success: false,
          error: `Missing required parameter: ${param.name}`,
        });
        return;
      }
    }

    try {
      const startedAt = Date.now();
      const result = await rpc.call(method.name, params);
      logDashboardEvent("api_call", {
        method: method.name,
        durationMs: Date.now() - startedAt,
        params,
        success: true,
      });
      res.json({ success: true, result });
    } catch (error) {
      logDashboardEvent("api_call", {
        method: method.name,
        params,
        success: false,
        error: error instanceof Error ? error.message : String(error),
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

app.get("/api/file/:filename", async (req, res) => {
  if (!requireAuth(req, res)) return;

  const { filename } = req.params;
  const server = (req.query.server as string) || "home";

  try {
    const startedAt = Date.now();
    const content = await rpc.call("getFile", { filename, server });
    logDashboardEvent("file_read", {
      filename,
      server,
      durationMs: Date.now() - startedAt,
      size: typeof content === "string" ? content.length : undefined,
      success: true,
    });
    res.json({ success: true, result: { filename, server, content } });
  } catch (error) {
    logDashboardEvent("file_read", {
      filename,
      server,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.post("/api/file/write", async (req, res) => {
  if (!requireAuth(req, res)) return;

  const { filename, content, server = "home", mode = "w" } = req.body || {};
  if (!filename || typeof content !== "string") {
    res.status(400).json({ success: false, error: "filename and content are required" });
    return;
  }

  try {
    const startedAt = Date.now();
    let finalContent = content;
    if (mode === "a") {
      const existing = await rpc.call("getFile", { filename, server });
      finalContent = `${typeof existing === "string" ? existing : ""}${content}`;
    }
    const result = await rpc.call("pushFile", { filename, content: finalContent, server });
    logDashboardEvent("file_write", {
      filename,
      server,
      mode,
      durationMs: Date.now() - startedAt,
      size: content.length,
      success: true,
    });
    res.json({ success: true, result });
  } catch (error) {
    logDashboardEvent("file_write", {
      filename,
      server,
      mode,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.post("/api/file/upload", async (req, res) => {
  if (!requireAuth(req, res)) return;

  const { filename, content, server = "home" } = req.body || {};
  if (!filename || typeof content !== "string") {
    res.status(400).json({ success: false, error: "filename and content are required" });
    return;
  }

  try {
    const startedAt = Date.now();
    const result = await rpc.call("pushFile", { filename, content, server });
    logDashboardEvent("file_upload", {
      filename,
      server,
      durationMs: Date.now() - startedAt,
      size: content.length,
      success: true,
    });
    res.json({ success: true, result });
  } catch (error) {
    logDashboardEvent("file_upload", {
      filename,
      server,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.post("/api/file/append", async (req, res) => {
  if (!requireAuth(req, res)) return;

  const { filename, content, server = "home" } = req.body || {};
  if (!filename || typeof content !== "string") {
    res.status(400).json({ success: false, error: "filename and content are required" });
    return;
  }

  try {
    const startedAt = Date.now();
    const existing = await rpc.call("getFile", { filename, server });
    const result = await rpc.call("pushFile", {
      filename,
      content: `${typeof existing === "string" ? existing : ""}${content}`,
      server,
    });
    logDashboardEvent("file_append", {
      filename,
      server,
      durationMs: Date.now() - startedAt,
      size: content.length,
      success: true,
    });
    res.json({ success: true, result });
  } catch (error) {
    logDashboardEvent("file_append", {
      filename,
      server,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.delete("/api/file/:filename", async (req, res) => {
  if (!requireAuth(req, res)) return;

  const { filename } = req.params;
  const server = (req.query.server as string) || "home";

  try {
    const startedAt = Date.now();
    const result = await rpc.call("deleteFile", { filename, server });
    logDashboardEvent("file_delete", {
      filename,
      server,
      durationMs: Date.now() - startedAt,
      success: true,
    });
    res.json({ success: true, result });
  } catch (error) {
    logDashboardEvent("file_delete", {
      filename,
      server,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.get("/api/files", async (req, res) => {
  if (!requireAuth(req, res)) return;

  const server = (req.query.server as string) || "home";
  const pathFilter = (req.query.path as string) || ".";

  try {
    const startedAt = Date.now();
    const allFiles = await rpc.call("getFileNames", { server });
    const fileNames = Array.isArray(allFiles)
      ? allFiles.filter((value): value is string => typeof value === "string")
      : [];
    const normalizedPath = pathFilter === "." ? "" : pathFilter;
    const result = normalizedPath
      ? fileNames.filter((file) => file.startsWith(normalizedPath))
      : fileNames;
    logDashboardEvent("list_files", {
      server,
      path: pathFilter,
      durationMs: Date.now() - startedAt,
      success: true,
    });
    res.json({ success: true, result });
  } catch (error) {
    logDashboardEvent("list_files", {
      server,
      path: pathFilter,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.get("/api/dashboard/events", (req, res) => {
  pruneRecentEvents();
  res.json({ success: true, result: recentEvents });
});

app.get("/api/dashboard/status", (req, res) => {
  refreshDashboardStatusFromEvents();
  res.json({ success: true, result: dashboardStatus });
});

app.use("/dashboard", express.static(path.join(__dirname, "..", "public")));

app.get("/dashboard", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "dashboard.html"));
});

app.listen(HTTP_PORT, () => {
  console.log(`Bitburner API server listening on http://localhost:${HTTP_PORT}`);
  console.log(`Bitburner must connect to ws://${BITBURNER_WS_HOST}:${BITBURNER_WS_PORT}`);
  console.log("Bitburner Remote API settings: hostname=localhost, port=12525, wss=off");
  console.log(`Dashboard: http://localhost:${HTTP_PORT}/dashboard`);
  console.log(`Dashboard WebSocket: ws://${DASHBOARD_HOST}:${DASHBOARD_PORT}`);
  logDashboardEvent("system", {
    component: "api-server",
    message: "Server started",
    httpPort: HTTP_PORT,
    remoteApiHost: BITBURNER_WS_HOST,
    remoteApiPort: BITBURNER_WS_PORT,
    dashboardHost: DASHBOARD_HOST,
    dashboardPort: DASHBOARD_PORT,
  });
});
