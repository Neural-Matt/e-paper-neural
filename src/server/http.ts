import "server-only";
import { ZodError } from "zod";
import { getAuth } from "./auth";
import { Database, databaseConfigured, getDb } from "./db";
import { Actor, AppError, resolveActor } from "./tenancy";

export const TENANT_COOKIE = "titan-tenant";

function readCookie(request: Request, name: string) {
  const part = (request.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : undefined;
}

/** Session cookies are sent automatically by browsers, so writes must come from this site. */
function assertSameOrigin(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) throw new AppError(403, "Request came from another site.", "bad_origin");
}

export async function currentUser(request: Request, db: Database) {
  const session = await getAuth(db).api.getSession({ headers: request.headers });
  if (!session) throw new AppError(401, "Sign in to continue.", "unauthenticated");
  return session.user as { id: string; name: string; email: string; twoFactorEnabled?: boolean | null };
}

export async function currentActor(request: Request, db: Database): Promise<Actor> {
  return resolveActor(db, await currentUser(request, db), readCookie(request, TENANT_COOKIE));
}

export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) return Response.json({ ok: false, error: error.message, code: error.code, problems: (error as { problems?: unknown }).problems }, { status: error.status });
  if (error instanceof ZodError) return Response.json({ ok: false, error: error.issues[0]?.message ?? "Invalid request.", code: "invalid" }, { status: 400 });
  if (error instanceof SyntaxError) return Response.json({ ok: false, error: "Invalid JSON body.", code: "invalid" }, { status: 400 });
  if ((error as { code?: string } | null)?.code === "23505") return Response.json({ ok: false, error: "That already exists.", code: "exists" }, { status: 409 });
  // Details stay in the server log: they can contain SQL or record contents.
  console.error("[titan]", error);
  return Response.json({ ok: false, error: "Something went wrong.", code: "internal" }, { status: 500 });
}

/** Wraps a route: same-origin check, database, error mapping. */
export function route(handler: (request: Request, db: Database) => Promise<unknown>) {
  return async (request: Request): Promise<Response> => {
    try {
      if (!databaseConfigured()) throw new AppError(404, "Shared mode is not configured.", "no_database");
      assertSameOrigin(request);
      const result = await handler(request, await getDb());
      return result instanceof Response ? result : Response.json({ ok: true, ...(result as object) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export const actorRoute = (handler: (request: Request, db: Database, actor: Actor) => Promise<unknown>) =>
  route(async (request, db) => handler(request, db, await currentActor(request, db)));

/** Fixed-window limit shared by every server instance. */
export async function limit(db: Database, key: string, max: number, windowSeconds: number) {
  const now = Date.now();
  const [row] = await db.query<{ count: number }>(
    `insert into auth_rate_limit(id, key, count, last_request) values ($1, $1, 1, $2)
     on conflict (key) do update set
       count = case when auth_rate_limit.last_request < $3 then 1 else auth_rate_limit.count + 1 end,
       last_request = case when auth_rate_limit.last_request < $3 then $2 else auth_rate_limit.last_request end
     returning count`,
    [`app:${key}`, now, now - windowSeconds * 1000],
  );
  if (row.count > max) throw new AppError(403, "Too many requests. Try again shortly.", "rate_limited");
}
