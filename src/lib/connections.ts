// Server-only: connected accounts. Token-based services are registered as MCP servers in
// AgentOS (credentials are encrypted there and only decrypted by the worker that calls them).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { slugify, type Connection, type Service } from "./catalog";
import { q } from "./db";
import { revokeGoogle } from "./google";

async function agentosApi<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(`${process.env.AGENTOS_URL ?? "http://localhost:4000"}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${process.env.AGENTOS_API_KEY}`, "content-type": "application/json" },
    body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`AgentOS ${path}: ${res.status} ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : null) as T;
}

export async function listConnections(): Promise<Connection[]> {
  return q<Connection>(
    `SELECT c.name, c.service, c.label, c.status, c.error, c.meta, c.created_at,
            COALESCE((SELECT array_agg(b.name ORDER BY b.name) FROM bothq.bots b WHERE c.name = ANY(b.connections)), '{}') AS bots
       FROM bothq.connections c ORDER BY c.created_at`,
  );
}

async function freeName(base: string): Promise<string> {
  const taken = new Set((await q<{ name: string }>(`SELECT name FROM bothq.connections`)).map((r) => r.name));
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}-${i}`;
  return name;
}

interface McpSpec {
  transport: "http" | "stdio";
  urlOrCommand: string;
  auth?: { headers?: Record<string, string>; env?: Record<string, string> };
  label: string;
  base: string;
}

function mcpSpec(service: Service["id"], f: Record<string, string>): McpSpec {
  const need = (k: string, label: string) => {
    const v = f[k]?.trim();
    if (!v) throw new Error(`${label} is required`);
    return v;
  };
  switch (service) {
    case "github":
      return {
        transport: "http",
        urlOrCommand: "https://api.githubcopilot.com/mcp/",
        auth: { headers: { Authorization: `Bearer ${need("token", "Token")}` } },
        label: "GitHub",
        base: "github",
      };
    case "notion":
      return {
        transport: "stdio",
        urlOrCommand: "npx -y @notionhq/notion-mcp-server",
        auth: { env: { NOTION_TOKEN: need("token", "Integration secret") } },
        label: "Notion",
        base: "notion",
      };
    case "mcp": {
      const url = need("url", "Server URL");
      if (!/^https?:\/\//.test(url)) throw new Error("Server URL must start with http:// or https://");
      const header = f.header?.trim();
      const m = header?.match(/^([A-Za-z0-9-]+)\s*:\s*(.+)$/);
      if (header && !m) throw new Error('Auth header must look like "Authorization: Bearer …"');
      const name = slugify(f.name || new URL(url).hostname.split(".").slice(-2, -1)[0] || "mcp");
      return {
        transport: "http",
        urlOrCommand: url,
        auth: m ? { headers: { [m[1]!]: m[2]! } } : undefined,
        label: f.name?.trim() || new URL(url).hostname,
        base: !name ? "mcp" : name.startsWith("google") ? `mcp-${name}` : name, // google-… is for Google sign-ins
      };
    }
    default:
      throw new Error(`${service} is not a token-based service`);
  }
}

/** Connect the way the worker will (from this machine) and list the server's tools. */
async function listTools(spec: McpSpec): Promise<string[]> {
  const client = new Client({ name: "bot-hq", version: "0.1.0" });
  const transport =
    spec.transport === "stdio"
      ? (() => {
          const [command, ...args] = spec.urlOrCommand.split(/\s+/);
          const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
          return new StdioClientTransport({ command: command!, args, env: { ...env, ...spec.auth?.env }, stderr: "ignore" });
        })()
      : new StreamableHTTPClientTransport(new URL(spec.urlOrCommand), { requestInit: { headers: spec.auth?.headers ?? {} } });
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out after 60s")), 60_000));
  try {
    await Promise.race([client.connect(transport), timeout]);
    const { tools } = await Promise.race([client.listTools(), timeout]);
    return tools.map((t) => t.name);
  } finally {
    await client.close().catch(() => {});
  }
}

/** Check the service answers, register it as an MCP server in AgentOS, and remember it. */
export async function connectMcp(service: Service["id"], fields: Record<string, string>): Promise<Connection> {
  const spec = mcpSpec(service, fields);
  let tools: string[];
  try {
    tools = await listTools(spec);
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).split("\n")[0];
    throw new Error(`Couldn't connect to ${spec.label}: ${msg}`);
  }
  const name = await freeName(spec.base);
  const server = await agentosApi<{ id: string }>("/mcp-servers", {
    method: "POST",
    json: { name, transport: spec.transport, urlOrCommand: spec.urlOrCommand, auth: spec.auth },
  });
  const [row] = await q<Connection>(
    `INSERT INTO bothq.connections (name, service, label, meta) VALUES ($1, $2, $3, $4) RETURNING *`,
    [name, service, spec.label, { tools, mcpServerId: server.id }],
  );
  return row!;
}

export async function removeConnection(name: string): Promise<void> {
  const [row] = await q<{ service: string; secret: string | null }>(
    `DELETE FROM bothq.connections WHERE name = $1 RETURNING service, secret`, [name],
  );
  if (row?.service === "google" && row.secret) await revokeGoogle(row.secret);
  await q(`UPDATE bothq.bots SET connections = array_remove(connections, $1),
                  approval = ARRAY(SELECT a FROM unnest(approval) a WHERE a <> $1 || '.*')`, [name]);
  if (row && row.service !== "google") {
    // AgentOS has no delete endpoint: replace the stored credentials so they can't be used any more.
    await agentosApi("/mcp-servers", {
      method: "POST",
      json: { name, transport: "http", urlOrCommand: "http://disabled.invalid/" },
    }).catch(() => {});
  }
}
