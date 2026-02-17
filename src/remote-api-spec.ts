export interface RemoteApiParamSpec {
  name: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  required: boolean;
}

export interface RemoteApiMethodSpec {
  name: string;
  params: RemoteApiParamSpec[];
}

// Explicit Bitburner Remote API surface used by both HTTP and MCP layers.
export const REMOTE_API_METHODS: RemoteApiMethodSpec[] = [
  {
    name: "pushFile",
    params: [
      { name: "filename", type: "string", required: true },
      { name: "content", type: "string", required: true },
      { name: "server", type: "string", required: true },
    ],
  },
  {
    name: "getFile",
    params: [
      { name: "filename", type: "string", required: true },
      { name: "server", type: "string", required: true },
    ],
  },
  {
    name: "deleteFile",
    params: [
      { name: "filename", type: "string", required: true },
      { name: "server", type: "string", required: true },
    ],
  },
  {
    name: "getFileNames",
    params: [{ name: "server", type: "string", required: true }],
  },
  {
    name: "getAllFiles",
    params: [{ name: "server", type: "string", required: true }],
  },
  {
    name: "calculateRam",
    params: [
      { name: "filename", type: "string", required: true },
      { name: "server", type: "string", required: true },
    ],
  },
  {
    name: "getDefinitionFile",
    params: [],
  },
  {
    name: "getSaveFile",
    params: [],
  },
  {
    name: "getAllServers",
    params: [],
  },
];

export const REMOTE_API_METHODS_BY_NAME = new Map(
  REMOTE_API_METHODS.map((method) => [method.name, method])
);
