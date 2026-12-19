// Dual-mode SQLite engine:
// 1. Uses native `node:sqlite` (DatabaseSync) when running on Node 22.13+.
// 2. Falls back to a persistent `python3` stdlib sqlite3 JSON-RPC worker on Node 20.
// Supports WAL mode, foreign keys, parameterized queries, and serialized atomic transactions.

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { getServerEnv, isProductionRuntime } from "@backend/config/env.server";
import { assertSupabaseConfiguredForProduction } from "@backend/config/supabase.server";

export type SqlParam = string | number | null | Uint8Array;

export interface DbClient {
  exec(sql: string): Promise<void>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number; lastInsertRowid: number }>;
}

const PYTHON_WORKER = `
import json, sqlite3, sys

db_path = sys.argv[1]
conn = sqlite3.connect(db_path, isolation_level=None, timeout=10.0)
conn.row_factory = sqlite3.Row
conn.execute("PRAGMA foreign_keys = ON")
conn.execute("PRAGMA journal_mode = WAL")
conn.execute("PRAGMA busy_timeout = 5000")

def send(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\\n")
    sys.stdout.flush()

for raw in sys.stdin:
    raw = raw.strip()
    if not raw:
        continue
    req = json.loads(raw)
    rid = req["id"]
    op = req["op"]
    sql = req.get("sql", "")
    params = req.get("params", [])
    try:
        if op == "exec":
            conn.executescript(sql)
            send({"id": rid, "ok": True, "result": None})
        elif op == "raw":
            conn.execute(sql)
            send({"id": rid, "ok": True, "result": None})
        elif op == "get":
            cur = conn.execute(sql, params)
            row = cur.fetchone()
            send({"id": rid, "ok": True, "result": dict(row) if row is not None else None})
        elif op == "all":
            cur = conn.execute(sql, params)
            rows = [dict(r) for r in cur.fetchall()]
            send({"id": rid, "ok": True, "result": rows})
        elif op == "run":
            cur = conn.execute(sql, params)
            send({"id": rid, "ok": True, "result": {"changes": cur.rowcount, "lastInsertRowid": cur.lastrowid or 0}})
        elif op == "close":
            conn.close()
            send({"id": rid, "ok": True, "result": None})
            break
        else:
            send({"id": rid, "ok": False, "error": f"Unknown op: {op}"})
    except Exception as exc:
        send({"id": rid, "ok": False, "error": str(exc)})
`;

type PendingCall = {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
};

class PythonSqliteBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private nextId = 1;
  private pending = new Map<number, PendingCall>();

  constructor(private readonly dbPath: string) {}

  private ensureProcess(): ChildProcessWithoutNullStreams {
    if (!import.meta.env.DEV) {
      assertLocalSqliteAllowed();
      throw new Error("Local SQLite worker is unavailable in production builds.");
    }
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }
    mkdirSync(dirname(this.dbPath), { recursive: true, mode: 0o700 });
    const proc = spawn("python3", ["-u", "-c", PYTHON_WORKER, this.dbPath], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    proc.unref();

    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk: string) => {
      this.buffer += chunk;
      let idx = this.buffer.indexOf("\n");
      while (idx !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (line) {
          try {
            const msg = JSON.parse(line) as {
              id: number;
              ok: boolean;
              result?: unknown;
              error?: string;
            };
            const handler = this.pending.get(msg.id);
            if (handler) {
              this.pending.delete(msg.id);
              if (msg.ok) handler.resolve(msg.result);
              else handler.reject(new Error(msg.error || "SQLite error"));
            }
          } catch (err) {
            for (const handler of this.pending.values()) {
              handler.reject(err instanceof Error ? err : new Error(String(err)));
            }
            this.pending.clear();
          }
        }
        idx = this.buffer.indexOf("\n");
      }
    });

    let stderr = "";
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    proc.on("exit", (code) => {
      if (this.proc === proc) this.proc = null;
      const err = new Error(`SQLite worker exited (${code ?? "signal"}): ${stderr.trim()}`);
      for (const handler of this.pending.values()) handler.reject(err);
      this.pending.clear();
    });

    this.proc = proc;
    return proc;
  }

  request<T>(op: string, sql = "", params: SqlParam[] = []): Promise<T> {
    const proc = this.ensureProcess();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      proc.stdin.write(JSON.stringify({ id, op, sql, params }) + "\n");
    });
  }

  client(): DbClient {
    return {
      exec: async (sql) => {
        await this.request("exec", sql);
      },
      get: async <T>(sql: string, params: SqlParam[] = []) => {
        const res = await this.request<T | null>("get", sql, params);
        return res ?? undefined;
      },
      all: async <T>(sql: string, params: SqlParam[] = []) => {
        return this.request<T[]>("all", sql, params);
      },
      run: async (sql: string, params: SqlParam[] = []) => {
        return this.request<{ changes: number; lastInsertRowid: number }>("run", sql, params);
      },
    };
  }

  async raw(sql: string) {
    await this.request("raw", sql);
  }

  async close() {
    if (!this.proc || this.proc.killed || this.proc.exitCode !== null) return;
    try {
      await this.request("close");
    } catch {
      this.proc.kill();
    }
    this.proc = null;
  }
}

type NodeSqliteModule = {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): {
      get(...params: unknown[]): unknown;
      all(...params: unknown[]): unknown[];
      run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    };
    close(): void;
  };
};

let nodeSqliteChecked = false;
let nodeSqliteMod: NodeSqliteModule | null = null;

async function tryLoadNodeSqlite(): Promise<NodeSqliteModule | null> {
  if (nodeSqliteChecked) return nodeSqliteMod;
  nodeSqliteChecked = true;
  try {
    const spec = "node:" + "sqlite";
    nodeSqliteMod = (await import(/* @vite-ignore */ spec)) as unknown as NodeSqliteModule;
  } catch {
    nodeSqliteMod = null;
  }
  return nodeSqliteMod;
}

const bridges = new Map<string, PythonSqliteBridge>();
const queues = new Map<string, Promise<unknown>>();
const initializedPaths = new Set<string>();

function assertLocalSqliteAllowed(): void {
  if (isProductionRuntime()) {
    assertSupabaseConfiguredForProduction();
    throw new Error(
      "Local filesystem storage (.enquiries.local) is disabled in production. All enquiries and admin data must use Supabase.",
    );
  }
}

export function resolveDbPath(): string {
  if (!import.meta.env.DEV || isProductionRuntime()) {
    assertLocalSqliteAllowed();
    throw new Error(
      "Local filesystem storage (.enquiries.local) is disabled in production. All enquiries and admin data must use Supabase.",
    );
  }
  const override = getServerEnv("PRIME_FRESH_DB_PATH");
  if (override) return override;
  const dir = join(process.cwd(), ".enquiries.local");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return join(dir, "prime-fresh-b2b.sqlite");
}

function getBridge(dbPath: string): PythonSqliteBridge {
  let bridge = bridges.get(dbPath);
  if (!bridge) {
    bridge = new PythonSqliteBridge(dbPath);
    bridges.set(dbPath, bridge);
  }
  return bridge;
}

export async function closeAllDbConnections() {
  const all = [...bridges.values()];
  bridges.clear();
  initializedPaths.clear();
  await Promise.all(all.map((b) => b.close()));
}

export function markInitialized(dbPath: string) {
  initializedPaths.add(dbPath);
}

export function isInitialized(dbPath: string) {
  return initializedPaths.has(dbPath);
}

export async function runInTransaction<T>(
  operation: (db: DbClient, dbPath: string) => Promise<T>,
  options?: { init?: (db: DbClient) => Promise<void> },
): Promise<T> {
  if (!import.meta.env.DEV || isProductionRuntime()) {
    assertLocalSqliteAllowed();
    throw new Error(
      "Local filesystem storage (.enquiries.local) is disabled in production. All enquiries and admin data must use Supabase.",
    );
  }
  const dbPath = resolveDbPath();
  const prev = queues.get(dbPath) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((r) => {
    release = r;
  });
  queues.set(
    dbPath,
    prev.then(() => current),
  );

  await prev;
  try {
    const native = await tryLoadNodeSqlite();
    if (native) {
      mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
      const rawDb = new native.DatabaseSync(dbPath);
      try {
        rawDb.exec(
          "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;",
        );
        const client: DbClient = {
          exec: async (sql) => {
            rawDb.exec(sql);
          },
          get: async <R>(sql: string, params: SqlParam[] = []) => {
            return rawDb.prepare(sql).get(...params) as R | undefined;
          },
          all: async <R>(sql: string, params: SqlParam[] = []) => {
            return rawDb.prepare(sql).all(...params) as R[];
          },
          run: async (sql: string, params: SqlParam[] = []) => {
            const res = rawDb.prepare(sql).run(...params);
            return {
              changes: Number(res.changes),
              lastInsertRowid: Number(res.lastInsertRowid),
            };
          },
        };
        if (options?.init && !isInitialized(dbPath)) {
          await options.init(client);
          markInitialized(dbPath);
        }
        rawDb.exec("BEGIN IMMEDIATE");
        try {
          const result = await operation(client, dbPath);
          rawDb.exec("COMMIT");
          return result;
        } catch (err) {
          rawDb.exec("ROLLBACK");
          throw err;
        }
      } finally {
        rawDb.close();
      }
    }

    const bridge = getBridge(dbPath);
    const client = bridge.client();
    if (options?.init && !isInitialized(dbPath)) {
      await options.init(client);
      markInitialized(dbPath);
    }
    await bridge.raw("BEGIN IMMEDIATE");
    try {
      const result = await operation(client, dbPath);
      await bridge.raw("COMMIT");
      return result;
    } catch (err) {
      try {
        await bridge.raw("ROLLBACK");
      } catch {
        // Transaction may already be rolled back by SQLite on constraint error.
      }
      throw err;
    }
  } finally {
    release();
  }
}
