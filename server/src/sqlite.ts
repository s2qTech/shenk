import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

type Value = string | number | bigint | null | Uint8Array;

class Statement {
  readonly owner: SqliteDatabase;
  readonly query: string;
  readonly args: Value[];
  constructor(owner: SqliteDatabase, query: string, args: Value[] = []) {
    this.owner = owner;
    this.query = query;
    this.args = args;
  }
  bind(...args: Value[]) { return new Statement(this.owner, this.query, args); }
  async first(column?: string) {
    const row = this.owner.sql.prepare(this.query).get(...this.args);
    return column ? row?.[column] ?? null : row ?? null;
  }
  async all() {
    return { success: true, results: this.owner.sql.prepare(this.query).all(...this.args) };
  }
  async run() {
    const result = this.owner.sql.prepare(this.query).run(...this.args);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}

export class SqliteDatabase {
  readonly sql: DatabaseSync;
  constructor(filename: string) {
    this.sql = new DatabaseSync(filename);
    this.sql.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
  }
  prepare(query: string) { return new Statement(this, query); }
  async batch(statements: Statement[]) {
    // No await inside this transaction: API writes cannot interleave here.
    this.sql.exec("BEGIN IMMEDIATE");
    try {
      const result = statements.map(statement => {
        if (statement.owner !== this) throw new Error("database_batch_owner_mismatch");
        const results = this.sql.prepare(statement.query).all(...statement.args);
        return { success: true, results, meta: { changes: Number(this.sql.prepare("SELECT changes() AS n").get()!.n) } };
      });
      this.sql.exec("COMMIT");
      return result;
    } catch (error) {
      this.sql.exec("ROLLBACK");
      throw error;
    }
  }
  migrate(directory: string) {
    this.sql.exec("CREATE TABLE IF NOT EXISTS ecs_schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    for (const name of readdirSync(directory).filter(name => /^\d+.*\.sql$/.test(name)).sort()) {
      this.sql.exec("BEGIN IMMEDIATE");
      try {
        if (!this.sql.prepare("SELECT name FROM ecs_schema_migrations WHERE name=?").get(name)) {
          this.sql.exec(readFileSync(join(directory, name), "utf8"));
          this.sql.prepare("INSERT INTO ecs_schema_migrations VALUES (?, ?)").run(name, new Date().toISOString());
        }
        this.sql.exec("COMMIT");
      } catch (error) {
        this.sql.exec("ROLLBACK");
        throw error;
      }
    }
  }
  close() { this.sql.close(); }
}
