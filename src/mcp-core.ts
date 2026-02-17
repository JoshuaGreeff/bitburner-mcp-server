import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { REMOTE_API_METHODS, REMOTE_API_METHODS_BY_NAME } from "./remote-api-spec.js";

const API_BASE_URL = process.env.BB_API_BASE_URL || "http://localhost:3001";
const API_TOKEN = process.env.BB_API_TOKEN || "";

async function apiCall(endpoint: string, method: string = "GET", body?: unknown): Promise<unknown> {
  const url = `${API_BASE_URL}${endpoint}`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-BB-Client": "mcp-server",
  };
  if (API_TOKEN) {
    headers["Authorization"] = `Bearer ${API_TOKEN}`;
  }

  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = (await response.json()) as { success: boolean; result?: unknown; error?: string };
  if (!data.success) {
    throw new Error(data.error || "API call failed");
  }

  return data.result;
}

export function createBitburnerMcpServerInstance(): Server {
  const server = new Server(
    { name: "bitburner-mcp", version: "0.1.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: [
        {
          name: "health_check",
          description: "Check API and Bitburner connection status",
          inputSchema: { type: "object", properties: {} },
        },
        ...REMOTE_API_METHODS.map((method) => ({
          name: method.name,
          description: `Invoke Bitburner Remote API method ${method.name}`,
          inputSchema: {
            type: "object",
            properties: Object.fromEntries(
              method.params.map((param) => [
                param.name,
                { type: param.type, description: `${param.name} (${param.type})` },
              ])
            ),
            required: method.params.filter((param) => param.required).map((param) => param.name),
          },
        })),
      ],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      const remoteMethod = REMOTE_API_METHODS_BY_NAME.get(name);
      if (remoteMethod) {
        const result = await apiCall(`/api/remote/${encodeURIComponent(name)}`, "POST", args || {});
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }
      if (name === "health_check") {
        const result = await apiCall("/health");
        const connected = (result as { bitburnerConnected?: boolean })?.bitburnerConnected;
        if (connected === false) {
          const port =
            (result as { connectionGuide?: { port?: number } })?.connectionGuide?.port ?? 12525;
          throw new Error(
            `Bitburner is not connected. Configure Remote API to connect to localhost:${port} (wss=off).`
          );
        }
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }
      throw new Error(`Unknown tool: ${name}`);
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
      };
    }
  });

  return server;
}
