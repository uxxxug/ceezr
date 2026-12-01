/**
 * `WR-55` (ADR 0317) — مساراتُ السائقينَ المفضّلينَ والمحادثةِ المباشرة.
 *
 * - `POST /v1/direct/open` — فتحُ المحادثةِ أو تغييرُ المفضّلة (من طلبٍ أو من سائق).
 * - `GET  /v1/direct/threads` — «سائقوني المفضّلون» للراكب.
 * - `GET  /v1/direct/clients` — «عملائي» للسائق.
 * - `GET  /v1/direct/ride-drivers?orders=…` — سائقو رحلاتِ «رحلاتي».
 * - `POST /v1/direct/:orderId/settings` — إعدادُ العلاقة (لكلِّ طرفٍ إعداداتُه).
 * - الرسائلُ والمكالمةُ على `/v1/direct/:orderId/…` بمعالجاتِ محادثةِ الطلبِ نفسِها
 *   (`orderChatHandlers`) ومخزنٍ آخر. المعرِّفُ معرِّفُ العلاقةِ واسمُه في المسارِ كأخيه.
 * لا وسائطَ في المحادثةِ المباشرة: لا مسارَ رفعٍ ولا مرفقات.
 *
 * `WR-72` (ADR 0334): كلُّ `/v1/direct/*` يمرُّ أوّلًا بفحصِ الحسابِ المحجوبِ على المنصّة (`authorizeViewer`) —
 * `403 ACCOUNT_BLOCKED` بجلسةٍ صالحة، و`503 PROFILE_NOT_AVAILABLE` إن تعذّرت قراءةُ الحساب (`fail-closed`).
 * وبلا رمزٍ أو برمزٍ مرفوضٍ يُتركُ الجوابُ للمعالجِ كما كان (`401` قبلَ أيِّ نداءٍ للمخزن). ومحادثةُ الطلبِ لا تُمَسّ.
 */

import { type Context, Hono } from "hono";
import {
  authorizeViewer,
  type ResolveViewerDeps,
} from "../../../../packages/application/identity/resolve-viewer.ts";
import {
  type DirectChatDeps,
  type DirectChatPublicErrorCode,
  listDriverDirectClients,
  listRiderDirectThreads,
  listRiderRideDrivers,
  openDirectThread,
  setDirectThreadSetting,
} from "../../../../packages/application/messaging/direct-chat.ts";
import {
  bearerTokenFrom,
  ORDER_CHAT_MAX_BYTES,
  type OrderChatRouteDependencies,
  orderChatHandlers,
} from "./order-chat.ts";
import { readBounded } from "./telegram-webhook.ts";

export interface DirectChatRouteDependencies extends OrderChatRouteDependencies {
  readonly direct?: DirectChatDeps;
  /** `WR-72` — قارئُ الحسابِ لفحصِ الحجبِ على المنصّةِ قبلَ أيِّ مسارٍ مباشر. */
  readonly directViewer?: ResolveViewerDeps;
}

const STATUS_BY_ERROR: Readonly<Record<DirectChatPublicErrorCode, 401 | 404 | 422 | 503>> = {
  SESSION_REQUIRED: 401,
  SESSION_EXPIRED: 401,
  SESSION_INVALID: 401,
  SESSION_NOT_AVAILABLE: 503,
  MALFORMED: 422,
  NOT_FOUND: 404,
  CHAT_NOT_FOUND: 404,
  ACTION_INVALID: 422,
  SETTING_INVALID: 422,
  DIRECT_STORE_NOT_AVAILABLE: 503,
};

function rejected(c: Context, code: DirectChatPublicErrorCode) {
  return c.json({ ok: false, error: code }, STATUS_BY_ERROR[code]);
}

async function readJson(c: Context): Promise<unknown | "TOO_LARGE" | "INVALID"> {
  const declared = Number(c.req.header("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > ORDER_CHAT_MAX_BYTES) return "TOO_LARGE";
  const raw = await readBounded(c.req.raw.body, ORDER_CHAT_MAX_BYTES);
  if (raw === null) return "TOO_LARGE";
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return "INVALID";
  }
}

export function createDirectChatRoutes(deps: DirectChatRouteDependencies): Hono {
  const app = new Hono();
  const h = orderChatHandlers(deps);

  // `WR-72` — الحجبُ على المنصّةِ قبلَ كلِّ مسارٍ مباشر؛ الجلسةُ الغائبةُ أو المرفوضةُ للمعالجِ نفسِه.
  app.use("/v1/direct/*", async (c, next) => {
    const viewer = deps.directViewer;
    const accessToken = bearerTokenFrom(c.req.header("authorization"));
    if (viewer === undefined || accessToken === undefined) return next();
    const authorized = await authorizeViewer({ accessToken }, viewer);
    if (authorized.ok) return next();
    const code = authorized.error.publicCode;
    if (code === "ACCOUNT_BLOCKED" || code === "PROFILE_NOT_AVAILABLE") {
      c.header("Cache-Control", "no-store");
      return c.json({ ok: false, error: code }, code === "ACCOUNT_BLOCKED" ? 403 : 503);
    }
    return next();
  });

  app.post("/v1/direct/open", async (c) => {
    c.header("Cache-Control", "no-store");
    if (deps.direct === undefined) return rejected(c, "DIRECT_STORE_NOT_AVAILABLE");
    const body = await readJson(c);
    if (body === "TOO_LARGE") return c.json({ ok: false, error: "PAYLOAD_TOO_LARGE" }, 413);
    if (body === "INVALID") return rejected(c, "MALFORMED");
    const result = await openDirectThread(deps.direct, {
      accessToken: bearerTokenFrom(c.req.header("authorization")),
      body,
    });
    if (!result.ok) return rejected(c, result.error);
    return c.json({ ok: true, thread_id: result.value.threadId, state: result.value.state });
  });

  app.get("/v1/direct/threads", async (c) => {
    c.header("Cache-Control", "no-store");
    if (deps.direct === undefined) return rejected(c, "DIRECT_STORE_NOT_AVAILABLE");
    const result = await listRiderDirectThreads(deps.direct, {
      accessToken: bearerTokenFrom(c.req.header("authorization")),
    });
    if (!result.ok) return rejected(c, result.error);
    return c.json({
      ok: true,
      items: result.value,
      calls: { enabled: deps.calls?.enabled === true },
    });
  });

  app.get("/v1/direct/clients", async (c) => {
    c.header("Cache-Control", "no-store");
    if (deps.direct === undefined) return rejected(c, "DIRECT_STORE_NOT_AVAILABLE");
    const result = await listDriverDirectClients(deps.direct, {
      accessToken: bearerTokenFrom(c.req.header("authorization")),
    });
    if (!result.ok) return rejected(c, result.error);
    return c.json({
      ok: true,
      items: result.value,
      calls: { enabled: deps.calls?.enabled === true },
    });
  });

  app.get("/v1/direct/ride-drivers", async (c) => {
    c.header("Cache-Control", "no-store");
    if (deps.direct === undefined) return rejected(c, "DIRECT_STORE_NOT_AVAILABLE");
    const result = await listRiderRideDrivers(deps.direct, {
      accessToken: bearerTokenFrom(c.req.header("authorization")),
      orders: c.req.query("orders"),
    });
    if (!result.ok) return rejected(c, result.error);
    return c.json({ ok: true, items: result.value });
  });

  app.post("/v1/direct/:orderId/settings", async (c) => {
    c.header("Cache-Control", "no-store");
    if (deps.direct === undefined) return rejected(c, "DIRECT_STORE_NOT_AVAILABLE");
    const body = await readJson(c);
    if (body === "TOO_LARGE") return c.json({ ok: false, error: "PAYLOAD_TOO_LARGE" }, 413);
    if (body === "INVALID") return rejected(c, "MALFORMED");
    const result = await setDirectThreadSetting(deps.direct, {
      accessToken: bearerTokenFrom(c.req.header("authorization")),
      threadId: c.req.param("orderId"),
      body,
    });
    if (!result.ok) return rejected(c, result.error);
    return c.json({ ok: true, state: result.value.state });
  });

  app.get("/v1/direct/:orderId/chat", (c) =>
    h.readChat(c, bearerTokenFrom(c.req.header("authorization"))),
  );
  app.post("/v1/direct/:orderId/chat/messages", (c) =>
    h.postMessage(c, bearerTokenFrom(c.req.header("authorization"))),
  );
  app.delete("/v1/direct/:orderId/chat/messages/:messageId", (c) =>
    h.deleteMessage(c, bearerTokenFrom(c.req.header("authorization"))),
  );
  app.post("/v1/direct/:orderId/chat/read", (c) =>
    h.markRead(c, bearerTokenFrom(c.req.header("authorization"))),
  );
  app.get("/v1/direct/:orderId/call", (c) =>
    h.readCall(c, bearerTokenFrom(c.req.header("authorization"))),
  );
  app.post("/v1/direct/:orderId/call", (c) =>
    h.startCall(c, bearerTokenFrom(c.req.header("authorization"))),
  );
  app.post("/v1/direct/:orderId/call/:callId/answer", (c) =>
    h.answerCall(c, bearerTokenFrom(c.req.header("authorization"))),
  );
  app.post("/v1/direct/:orderId/call/:callId/end", (c) =>
    h.endCall(c, bearerTokenFrom(c.req.header("authorization"))),
  );

  return app;
}
