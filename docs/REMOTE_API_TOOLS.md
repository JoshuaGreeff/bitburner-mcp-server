# Remote API Tool Catalog

This is the canonical tool map for AI clients.

## MCP tool -> HTTP endpoint

- `pushFile` -> `POST /api/remote/pushFile`
- `getFile` -> `POST /api/remote/getFile`
- `deleteFile` -> `POST /api/remote/deleteFile`
- `getFileNames` -> `POST /api/remote/getFileNames`
- `getAllFiles` -> `POST /api/remote/getAllFiles`
- `calculateRam` -> `POST /api/remote/calculateRam`
- `getDefinitionFile` -> `POST /api/remote/getDefinitionFile`
- `getSaveFile` -> `POST /api/remote/getSaveFile`
- `getAllServers` -> `POST /api/remote/getAllServers`

## Notes

MCP tools exposed:

- `health_check` -> `GET /health`
- Bitburner Remote API methods -> `POST /api/remote/<method>`
