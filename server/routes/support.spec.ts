import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import nacl from "tweetnacl";
import bs58 from "bs58";

// In-memory stand-in for the Supabase JS client, implementing just the
// query-builder surface server/routes/support.ts actually calls
// (.from().select().eq().is().in().lt().or().order().limit().insert()
// .update().maybeSingle()/.single(), plus the thenable-without-single()
// shape used for plain list/update queries) and the Realtime broadcast
// calls (.channel().httpSend(), .removeChannel()). Does not implement
// .storage (attachment upload endpoints aren't covered by these tests —
// verified live against a real Supabase project instead; see chat history).
// This lets the real Express app + real auth middleware run against real
// HTTP requests, with only the database swapped out — the most realistic
// test double available without hitting a live Supabase project.
vi.mock("../supabase", () => {
  type Row = Record<string, any>;

  const parseOrExpr = (expr: string) =>
    expr.split(",").map((clause) => {
      const [col, op, ...rest] = clause.split(".");
      const val = rest.join(".").replace(/^%|%$/g, "").toLowerCase();
      return (row: Row) => {
        if (op !== "ilike") return false;
        const cell = row[col];
        return typeof cell === "string" && cell.toLowerCase().includes(val);
      };
    });

  // Real Postgres inserts always get distinct created_at values in practice —
  // each Supabase REST call is its own transaction, separated by real network
  // round-trip time. This mock has no such delay (e.g. the customer message
  // and the auto-reply, inserted back-to-back within one request handler),
  // so plain `new Date().toISOString()` (ms precision) risks identical
  // timestamps and ambiguous ordering in "order by created_at" queries.
  // Force strictly increasing values instead.
  let lastTimestampMs = 0;
  const nextTimestamp = () => {
    let ms = Date.now();
    if (ms <= lastTimestampMs) ms = lastTimestampMs + 1;
    lastTimestampMs = ms;
    return new Date(ms).toISOString();
  };

  class Builder {
    private filters: Array<(r: Row) => boolean> = [];
    private orMatchers: Array<(r: Row) => boolean> | null = null;
    private orderCol: string | null = null;
    private orderAsc = true;
    private limitN: number | null = null;
    private mode: "select" | "insert" | "update" = "select";
    private insertRows: Row[] = [];
    private updateData: Row | null = null;
    private wantSingle = false;
    private wantMaybe = false;

    constructor(
      private table: string,
      private store: Map<string, Row[]>,
    ) {}

    private rows() {
      if (!this.store.has(this.table)) this.store.set(this.table, []);
      return this.store.get(this.table)!;
    }

    select(_cols?: string) {
      return this;
    }
    eq(col: string, val: unknown) {
      this.filters.push((r) => r[col] === val);
      return this;
    }
    is(col: string, val: unknown) {
      this.filters.push((r) => (val === null ? r[col] == null : r[col] === val));
      return this;
    }
    in(col: string, values: unknown[]) {
      const set = new Set(values);
      this.filters.push((r) => set.has(r[col]));
      return this;
    }
    lt(col: string, val: unknown) {
      this.filters.push((r) => r[col] < val);
      return this;
    }
    or(expr: string) {
      this.orMatchers = parseOrExpr(expr);
      return this;
    }
    order(col: string, opts?: { ascending?: boolean }) {
      this.orderCol = col;
      this.orderAsc = opts?.ascending !== false;
      return this;
    }
    limit(n: number) {
      this.limitN = n;
      return this;
    }
    insert(data: Row | Row[]) {
      this.mode = "insert";
      this.insertRows = Array.isArray(data) ? data : [data];
      return this;
    }
    update(data: Row) {
      this.mode = "update";
      this.updateData = data;
      return this;
    }
    maybeSingle() {
      this.wantMaybe = true;
      return this.exec();
    }
    single() {
      this.wantSingle = true;
      return this.exec();
    }
    // Makes plain (non-.single()) queries awaitable, matching how
    // support.ts uses `const { data, error } = await supabaseServer.from(...)`.
    then(onFulfilled: any, onRejected?: any) {
      return this.exec().then(onFulfilled, onRejected);
    }

    private async exec(): Promise<{ data: any; error: any }> {
      const rows = this.rows();

      if (this.mode === "insert") {
        const inserted = this.insertRows.map((r) => ({
          id: crypto.randomUUID(),
          created_at: nextTimestamp(),
          updated_at: nextTimestamp(),
          read_at: null,
          ...r,
        }));
        rows.push(...inserted);
        if (this.wantSingle || this.wantMaybe) return { data: inserted[0], error: null };
        return { data: inserted, error: null };
      }

      if (this.mode === "update") {
        const matched = rows.filter((r) => this.filters.every((f) => f(r)));
        matched.forEach((r) => Object.assign(r, this.updateData));
        return { data: matched, error: null };
      }

      let result = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.orMatchers) {
        const matchers = this.orMatchers;
        result = result.filter((r) => matchers.some((m) => m(r)));
      }
      if (this.orderCol) {
        const col = this.orderCol;
        result = [...result].sort((a, b) => {
          const cmp = a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0;
          return this.orderAsc ? cmp : -cmp;
        });
      }
      if (this.limitN != null) result = result.slice(0, this.limitN);

      if (this.wantSingle) {
        return result.length ? { data: result[0], error: null } : { data: null, error: { message: "not found" } };
      }
      if (this.wantMaybe) {
        return { data: result[0] ?? null, error: null };
      }
      return { data: result, error: null };
    }
  }

  const store = new Map<string, Row[]>();

  const supabaseServer = {
    from(table: string) {
      return new Builder(table, store);
    },
    channel(_name: string) {
      return { httpSend: async () => ({ success: true }) };
    },
    removeChannel: async () => {},
    // Test-only escape hatch to seed rows (e.g. an order) without going
    // through unrelated endpoints.
    __seed(table: string, row: Row) {
      if (!store.has(table)) store.set(table, []);
      store.get(table)!.push(row);
    },
  };

  return { supabaseServer };
});

const generateWallet = () => {
  const keypair = nacl.sign.keyPair();
  return { keypair, address: bs58.encode(keypair.publicKey) };
};

const customerA = generateWallet();
const customerB = generateWallet();
const admin = generateWallet();

let baseUrl: string;
let httpServer: Server;

const authenticate = async (wallet: { keypair: nacl.SignKeyPair; address: string }) => {
  const challengeRes = await fetch(`${baseUrl}/api/auth/challenge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ walletAddress: wallet.address }),
  });
  const challenge = (await challengeRes.json()) as { nonce: string; message: string };

  const signature = nacl.sign.detached(new TextEncoder().encode(challenge.message), wallet.keypair.secretKey);
  const verifyRes = await fetch(`${baseUrl}/api/auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      walletAddress: wallet.address,
      nonce: challenge.nonce,
      signature: Buffer.from(signature).toString("base64"),
    }),
  });
  const setCookie = verifyRes.headers.get("set-cookie") || "";
  return setCookie.split(";")[0];
};

const api = async (path: string, cookie: string | undefined, init: RequestInit = {}) => {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...init.headers,
    },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  return { status: res.status, body };
};

let cookieA: string;
let cookieB: string;
let cookieAdmin: string;

beforeAll(async () => {
  process.env.ADMIN_WALLET_ADDRESS = admin.address;
  process.env.AUTH_SESSION_SECRET = "test-secret";

  // Dynamic import so the env vars above are set before auth.ts (imported
  // transitively via server/index.ts) reads ADMIN_WALLET_ADDRESS at module
  // load time — a plain top-level import would be hoisted above this.
  const { createServer } = await import("../index");
  const app = createServer();
  httpServer = app.listen(0);
  await new Promise<void>((resolve) => httpServer.once("listening", resolve));
  const { port } = httpServer.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;

  cookieA = await authenticate(customerA);
  cookieB = await authenticate(customerB);
  cookieAdmin = await authenticate(admin);
});

afterAll(() => {
  httpServer?.close();
});

describe("support chat: customer isolation", () => {
  it("a customer cannot read, post to, or change the status of another customer's conversation", async () => {
    const created = await api("/api/support/conversations", cookieA, {
      method: "POST",
      body: JSON.stringify({ subject: "Isolation test", message: "Hello" }),
    });
    expect(created.status).toBe(201);
    const conversationId = created.body.conversation.id;

    const readAttempt = await api(`/api/support/conversations/${conversationId}/messages`, cookieB);
    expect(readAttempt.status).toBe(403);

    const postAttempt = await api(`/api/support/conversations/${conversationId}/messages`, cookieB, {
      method: "POST",
      body: JSON.stringify({ message: "I shouldn't be able to send this" }),
    });
    expect(postAttempt.status).toBe(403);

    const statusAttempt = await api(`/api/support/conversations/${conversationId}/status`, cookieB, {
      method: "PATCH",
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(statusAttempt.status).toBe(403);
  });

  it("rejects linking an order that belongs to a different wallet", async () => {
    const supabase = await import("../supabase");
    (supabase.supabaseServer as any).__seed("orders", {
      id: "order-owned-by-b",
      wallet_address: customerB.address.toLowerCase(),
    });

    const attempt = await api("/api/support/conversations", cookieA, {
      method: "POST",
      body: JSON.stringify({ message: "trying to link someone else's order", orderId: "order-owned-by-b" }),
    });
    expect(attempt.status).toBe(403);
  });
});

describe("support chat: admin authorization", () => {
  it("blocks a non-admin (and an unauthenticated caller) from every admin route", async () => {
    const list = await api("/api/admin/support/conversations", cookieA);
    expect(list.status).toBe(403);

    const status = await api(`/api/admin/support/conversations/anything/status`, cookieA, {
      method: "PATCH",
      body: JSON.stringify({ status: "pending" }),
    });
    expect(status.status).toBe(403);

    const reply = await api(`/api/admin/support/conversations/anything/messages`, cookieA, {
      method: "POST",
      body: JSON.stringify({ message: "hi" }),
    });
    expect(reply.status).toBe(403);

    const unauthenticated = await api("/api/admin/support/conversations", undefined);
    expect(unauthenticated.status).toBe(401);
  });
});

describe("support chat: messages and status", () => {
  it("stores and returns messages correctly, visible to both the customer and admin", async () => {
    const created = await api("/api/support/conversations", cookieA, {
      method: "POST",
      body: JSON.stringify({ subject: "Order question", message: "Where is my package?" }),
    });
    const conversationId = created.body.conversation.id;

    const customerView = await api(`/api/support/conversations/${conversationId}/messages`, cookieA);
    expect(customerView.status).toBe(200);
    // The customer's own message, plus the automated "someone will be with
    // you shortly" reply sent right after conversation creation.
    expect(customerView.body.messages).toHaveLength(2);
    expect(customerView.body.messages[0]).toMatchObject({
      senderType: "customer",
      message: "Where is my package?",
    });
    expect(customerView.body.messages[1].senderType).toBe("system");

    const reply = await api(`/api/admin/support/conversations/${conversationId}/messages`, cookieAdmin, {
      method: "POST",
      body: JSON.stringify({ message: "It shipped yesterday!" }),
    });
    expect(reply.status).toBe(201);
    expect(reply.body.message).toMatchObject({ senderType: "admin", message: "It shipped yesterday!" });

    const afterReply = await api(`/api/support/conversations/${conversationId}/messages`, cookieA);
    expect(afterReply.body.messages).toHaveLength(3);
    expect(afterReply.body.messages[2].senderType).toBe("admin");
  });

  it("rejects messages over the length limit", async () => {
    const created = await api("/api/support/conversations", cookieA, {
      method: "POST",
      body: JSON.stringify({ message: "start" }),
    });
    const conversationId = created.body.conversation.id;

    const tooLong = await api(`/api/support/conversations/${conversationId}/messages`, cookieA, {
      method: "POST",
      body: JSON.stringify({ message: "x".repeat(4001) }),
    });
    expect(tooLong.status).toBe(400);
  });

  it("lets a customer open/resolve their own conversation but not set it to 'pending'", async () => {
    const created = await api("/api/support/conversations", cookieA, {
      method: "POST",
      body: JSON.stringify({ message: "status test" }),
    });
    const conversationId = created.body.conversation.id;

    const resolve = await api(`/api/support/conversations/${conversationId}/status`, cookieA, {
      method: "PATCH",
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(resolve.status).toBe(200);

    const pending = await api(`/api/support/conversations/${conversationId}/status`, cookieA, {
      method: "PATCH",
      body: JSON.stringify({ status: "pending" }),
    });
    expect(pending.status).toBe(400);
  });

  it("lets an admin set any status, including 'pending', on any conversation", async () => {
    const created = await api("/api/support/conversations", cookieB, {
      method: "POST",
      body: JSON.stringify({ message: "admin status test" }),
    });
    const conversationId = created.body.conversation.id;

    const toPending = await api(`/api/admin/support/conversations/${conversationId}/status`, cookieAdmin, {
      method: "PATCH",
      body: JSON.stringify({ status: "pending" }),
    });
    expect(toPending.status).toBe(200);

    const list = await api("/api/admin/support/conversations?status=pending", cookieAdmin);
    expect(list.status).toBe(200);
    expect(list.body.conversations.some((c: any) => c.id === conversationId)).toBe(true);
    expect(list.body.conversations.every((c: any) => c.status === "pending")).toBe(true);
  });

  it("requires authentication to change a conversation's status at all", async () => {
    const result = await api("/api/support/conversations/anything/status", undefined, {
      method: "PATCH",
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(result.status).toBe(401);
  });
});
