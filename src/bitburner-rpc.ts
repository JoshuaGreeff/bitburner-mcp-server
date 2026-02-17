import WebSocket, { WebSocketServer } from "ws";

export type RpcParams = Record<string, unknown> | unknown[];

export interface BitburnerRpcOptions {
  host: string;
  port: number;
  requestTimeoutMs: number;
  onConnectionChange?: (connected: boolean) => void;
  onServerListening?: (host: string, port: number) => void;
  onServerError?: (message: string) => void;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timeoutId: NodeJS.Timeout;
}

/**
 * Bridge for Bitburner's Remote API JSON-RPC channel.
 *
 * Bitburner acts as the WebSocket client and connects into this server.
 * The class tracks one active client session and correlates request/response
 * messages by JSON-RPC id.
 */
export class BitburnerRpc {
  private wss: WebSocketServer | null = null;
  private client: WebSocket | null = null;
  private connected = false;
  private nextId = 0;
  private pending = new Map<number, PendingRequest>();

  constructor(private options: BitburnerRpcOptions) {}

  public isConnected(): boolean {
    return this.connected;
  }

  public connect(): void {
    if (this.wss) return;
    this.openServer();
  }

  public disconnect(): void {
    if (this.client) {
      this.client.close();
      this.client = null;
    }
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
    this.connected = false;
    this.options.onConnectionChange?.(false);
    this.failAllPending(new Error("Disconnected"));
  }

  public getServerInfo(): { host: string; port: number } {
    return { host: this.options.host, port: this.options.port };
  }

  private openServer(): void {
    this.wss = new WebSocketServer({
      host: this.options.host,
      port: this.options.port,
    });
    this.wss.on("listening", () => {
      this.options.onServerListening?.(this.options.host, this.options.port);
    });

    this.wss.on("connection", (socket) => {
      // Keep a single current session so responses route to one known socket.
      if (this.client && this.client.readyState === WebSocket.OPEN) {
        this.client.close();
      }
      this.client = socket;
      this.connected = true;
      this.options.onConnectionChange?.(true);

      socket.on("message", (data) => {
        try {
          const response = JSON.parse(data.toString());
          const id = response?.id as number | undefined;
          if (typeof id !== "number") return;

          const pending = this.pending.get(id);
          if (!pending) return;

          clearTimeout(pending.timeoutId);
          this.pending.delete(id);

          if (response.error) {
            const message = response.error?.message || "Bitburner API error";
            pending.reject(new Error(message));
          } else {
            pending.resolve(response.result);
          }
        } catch {
          // Ignore malformed responses to avoid crashing the process.
        }
      });

      socket.on("close", () => {
        if (this.client === socket) {
          this.client = null;
          this.connected = false;
          this.options.onConnectionChange?.(false);
          this.failAllPending(new Error("Bitburner connection closed"));
        }
      });

      socket.on("error", () => {
        // Errors are handled by close events and pending request timeouts.
      });
    });

    this.wss.on("error", () => {
      // Listener-level failure means outstanding calls can never complete.
      this.connected = false;
      this.options.onConnectionChange?.(false);
      this.options.onServerError?.("Remote API server error");
      this.failAllPending(new Error("Remote API server error"));
    });
  }

  private failAllPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timeoutId);
      pending.reject(error);
    }
    this.pending.clear();
  }

  public async call(method: string, params: RpcParams = {}): Promise<unknown> {
    if (!this.client || this.client.readyState !== WebSocket.OPEN || !this.connected) {
      throw new Error("Bitburner is not connected");
    }

    const id = ++this.nextId;
    const message = {
      jsonrpc: "2.0",
      method,
      params,
      id,
    };

    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Request timeout"));
      }, this.options.requestTimeoutMs);

      // Store resolver before send so near-immediate responses are handled safely.
      this.pending.set(id, { resolve, reject, timeoutId });
      this.client!.send(JSON.stringify(message));
    });
  }
}
