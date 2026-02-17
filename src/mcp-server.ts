#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createBitburnerMcpServerInstance } from "./mcp-core.js";

async function run(): Promise<void> {
  const server = createBitburnerMcpServerInstance();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
