/**
 * الغرض: رحلاتُ الدائرةِ المتكرّرة (`WR-66` · ADR 0328) على خادمِ البوّابةِ الحقيقيّ:
 *   الترتيبُ مصادقة ← حدّ ← جسم ← قاعدة، والقائمةُ المغلقةُ للأوامرِ ومفاتيحُها، و`No Block Oracle`
 *   (`NOT_FOUND` ⇒ `{found:false}`)، و`Fail-Closed` لكلِّ شكلٍ أو سببٍ غيرِ معروف، والحدّانِ بأرقامِ
 *   السِجلِّ نفسِها حتى `429`، ونيّةُ Wasla Move تُقرأُ ولا تُنشئُ طلبًا.
 * الحالة: اختبار فعلي — Hono في العمليةِ نفسِها، والمخزنُ بديلٌ بالذاكرة. سلوكُ SQL في
 *   `tests/integration/wr-66-mobility-routines.test.ts`.
 * ينتمي إلى: tests/unit
 */

import { describe, expect, it } from "bun:test";
import {
  createMemoryRateLimiter,
  type RateLimiter,
} from "../../apps/gateway/src/rate-limit/fixed-window.ts";
import { ROUTE_POLICIES } from "../../apps/gateway/src/rate-limit/policy.ts";
import { createServer } from "../../apps/gateway/src/server.ts";
import type {
  ViewerAccount,
  ViewerAccountReader,
} from "../../packages/application/identity/ports.ts";
import {
  type MobilityStore,
  parseMobilityCommand,
} from "../../packages/application/network/mobility-routine.ts";
import {
  NETWORK_LIMITS,
  type TrustNetworkStore,
} from "../../packages/application/network/trust-network.ts";
import { waslaCodeFromBytes } from "../../packages/domain/identity/wasla-code.ts";
import {
  createMiniAppSessionIssuer,
  createMiniAppSessionReader,
} from "../../packages/infrastructure/identity/miniapp-session.ts";
import { createWaslaQrSignerProvider } from "../../packages/infrastructure/identity/wasla-card-adapters.ts";
import { err, ok } from "../../packages/shared/result/index.ts";

const SESSION_SECRET = "test-only-session-signing-secret-0123456789";
const WEBHOOK_SECRET = "test-webhook-secret-value";
const QR_SECRET = "q7Vd2LkP9xRw4ZtN8bHs3MfJ6cYg1QaE5uWn0iKoXrTzBvGh";
const NOW = new Date("2027-03-01T09:00:00.000Z");
const USER_ID = "11111111-1111-4111-8111-111111111111";
const DAY_ID = "44444444-4444-4444-8444-444444444444";
const CIRCLE_ID = "55555555-5555-4555-8555-555555555555";
const OTHER_CODE = waslaCodeFromBytes(new Uint8Array([9, 8, 7, 6, 5]));
const MY_CODE = waslaCodeFromBytes(new Uint8Array([1, 2, 3, 4, 5]));

const FULL_ENV: Record<string, string> = {
  SUPABASE_URL: "https://example.supabase.co",
  DATABASE_URL: "postgres://user:pass@localhost:5432/postgres",
  SUPABASE_SERVICE_ROLE_KEY: "x",
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "x",
  DRIVER_BOT_TOKEN: "x",
  RIDER_BOT_TOKEN: "x",
  TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
  BOOTSTRAP_ADMIN_TELEGRAM_ID: "900000",
};

function limitOf(method: string, path: string, dimension: string) {
  const policy = ROUTE_POLICIES.find((p) => p.method === method && p.path === path);
  const entry = policy?.limits.find((l) => l.keyDimension === dimension);
  if (entry === undefined) throw new Error(`لا حدَّ في السِجلِّ: ${method} ${path} ${dimension}`);
  return { limit: entry.limit, windowSeconds: entry.windowSeconds };
}

interface Call {
  readonly kind: string;
  readonly command?: string;
  readonly args?: unknown;
}

function harness(
  options: {
    readonly overview?: unknown;
    readonly outcome?: unknown;
    readonly fail?: boolean;
    readonly omitStore?: boolean;
    readonly overviewLimiter?: RateLimiter;
    readonly commandsLimiter?: RateLimiter;
  } = {},
) {
  const calls: Call[] = [];
  const account: ViewerAccount = {
    role: "rider",
    isBlocked: false,
    languageCode: "ar",
    identity: {
      userId: USER_ID,
      waslaCode: MY_CODE,
      hasRiderProfile: true,
      hasVerifiedDriverProfile: false,
    },
  };
  const accounts: ViewerAccountReader = { findByTelegramUserId: async () => ok(account) };
  const viewer = { sessions: createMiniAppSessionReader(SESSION_SECRET), accounts, now: () => NOW };
  const store: TrustNetworkStore = {
    person: async () => ok({ found: false }),
    overview: async () => ok({ contacts: [], circles: [], limits: NETWORK_LIMITS }),
    circle: async () => ok({ found: false }),
    command: async () => ok({ ok: true }),
  };
  const failed = err({ code: "MOBILITY_STORE_FAILED" as const });
  const mobility: MobilityStore = {
    overview: async (userId) => {
      calls.push({ kind: `overview:${userId}` });
      if (options.fail === true) return failed;
      return ok(options.overview ?? { ok: true, dependents: [], routines: [], watching: [] });
    },
    command: async (userId, command, args) => {
      calls.push({ kind: `command:${userId}`, command, args });
      if (options.fail === true) return failed;
      return ok(options.outcome ?? { ok: true });
    },
    moveIntent: async (userId, dayId) => {
      calls.push({ kind: `intent:${userId}:${dayId}` });
      if (options.fail === true) return failed;
      return ok(
        options.outcome ?? {
          ok: true,
          pickup: { lat: 21.5, lng: 39.2, label: "البيت" },
          dropoff: { lat: 21.6, lng: 39.1, label: "المدرسة" },
        },
      );
    },
  };
  const big = () => createMemoryRateLimiter({ limit: 1000, windowSeconds: 60 });
  const app = createServer({
    health: { now: () => NOW, startedAt: NOW, env: FULL_ENV },
    webhook: { webhookSecret: WEBHOOK_SECRET, handler: { handle: async () => true } },
    trustNetwork: {
      network: {
        viewer,
        store,
        signer: createWaslaQrSignerProvider({ WASLA_QR_SIGNING_SECRET: QR_SECRET }),
      },
      limits: {
        overviewPerUser: big(),
        peoplePerAddress: big(),
        peoplePerUser: big(),
        circlePerUser: big(),
        commandsPerUser: big(),
        mobilityPerUser: options.overviewLimiter ?? big(),
        mobilityCommandsPerUser: options.commandsLimiter ?? big(),
      },
      ...(options.omitStore === true ? {} : { mobility }),
    },
  });
  return { app, calls };
}

function token(): string {
  const issued = createMiniAppSessionIssuer({ secret: SESSION_SECRET }).issue(
    { telegramUserId: "5550001", bot: "rider", authDateSeconds: Math.floor(NOW.getTime() / 1000) },
    NOW.getTime(),
  );
  if (!issued.ok) throw new Error("إصدارٌ فاشل");
  return issued.value.accessToken;
}

type App = ReturnType<typeof harness>["app"];

async function call(app: App, method: "GET" | "POST", path: string, body?: unknown, auth = true) {
  const headers: Record<string, string> = { accept: "application/json" };
  if (auth) headers.authorization = `Bearer ${token()}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  const response = await app.fetch(new Request(`http://localhost${path}`, init));
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

const COMMANDS = "/v1/network/mobility/commands";

const CREATE = {
  command: "routine.create",
  circle_id: CIRCLE_ID,
  label: "مدرسة سارة",
  pickup: { lat: 21.5, lng: 39.2, label: "البيت" },
  dropoff: { lat: 21.6, lng: 39.1, label: "المدرسة" },
  weekdays: 31,
  pickup_time: "06:45",
  driver_code: OTHER_CODE,
  passengers: [{ dependent_id: DAY_ID }, { self: true }],
};

describe("GET /v1/network/mobility — النظرة", () => {
  it("يُعيدُ ما قالته القاعدةُ للسائلِ نفسِه", async () => {
    const h = harness();
    const res = await call(h.app, "GET", "/v1/network/mobility");
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true, dependents: [], routines: [], watching: [] });
    expect(h.calls).toEqual([{ kind: `overview:${USER_ID}` }]);
  });

  it("بلا جلسةٍ ⇒ 401 ولا نداء", async () => {
    const h = harness();
    expect((await call(h.app, "GET", "/v1/network/mobility", undefined, false)).status).toBe(401);
    expect(h.calls).toEqual([]);
  });

  it("Fail-Closed: حالةُ يومٍ مجهولةٌ أو شكلٌ ناقصٌ أو عطلٌ أو مخزنٌ غائب ⇒ 503", async () => {
    for (const overview of [
      { ok: true, dependents: [], routines: [], watching: [{ state: "TELEPORTED" }] },
      { ok: true, dependents: [], routines: [{ today: { state: "LOST" } }], watching: [] },
      { ok: true, dependents: [], routines: [] },
      { nope: 1 },
    ]) {
      expect((await call(harness({ overview }).app, "GET", "/v1/network/mobility")).status).toBe(
        503,
      );
    }
    expect((await call(harness({ fail: true }).app, "GET", "/v1/network/mobility")).status).toBe(
      503,
    );
    expect(
      (await call(harness({ omitStore: true }).app, "GET", "/v1/network/mobility")).status,
    ).toBe(503);
    expect(
      (
        await call(
          harness({ overview: { ok: false, reason: "ACTOR_UNAVAILABLE" } }).app,
          "GET",
          "/v1/network/mobility",
        )
      ).status,
    ).toBe(403);
  });

  it("الحدُّ بأرقامِ السِجلِّ نفسِها: 120 في الساعة، والطلبُ 121 يُرَدُّ 429 بلا قراءة", async () => {
    const policy = limitOf("GET", "/v1/network/mobility", "جلسةٌ موقَّعةٌ منّا");
    expect(policy).toEqual({ limit: 120, windowSeconds: 3600 });
    const h = harness({ overviewLimiter: createMemoryRateLimiter(policy, () => NOW.getTime()) });
    for (let i = 0; i < policy.limit; i++) {
      expect((await call(h.app, "GET", "/v1/network/mobility")).status).toBe(200);
    }
    expect((await call(h.app, "GET", "/v1/network/mobility")).status).toBe(429);
    expect(h.calls.length).toBe(policy.limit);
  });
});

describe("POST /v1/network/mobility/commands — الأوامر", () => {
  it("إنشاءُ جدولٍ يمرُّ بمفاتيحِه المُعلَنةِ ونافذتِه الافتراضيّة (30)", async () => {
    const h = harness({ outcome: { ok: true, routine_id: DAY_ID } });
    const res = await call(h.app, "POST", COMMANDS, CREATE);
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true, routine_id: DAY_ID });
    expect(h.calls[0]?.command).toBe("routine.create");
    expect((h.calls[0]?.args as Record<string, unknown> | undefined)?.window_minutes).toBe(30);
    expect((h.calls[0]?.args as Record<string, unknown> | undefined)?.driver_code).toBe(OTHER_CODE);
  });

  it("شكلٌ غيرُ معلَنٍ ⇒ 400 ولا نداء", async () => {
    const h = harness();
    for (const body of [
      { command: "routine.teleport" },
      { ...CREATE, extra: 1 },
      { ...CREATE, weekdays: 0 },
      { ...CREATE, weekdays: 128 },
      { ...CREATE, pickup_time: "25:00" },
      { ...CREATE, pickup_time: "23:50", window_minutes: 30 },
      { ...CREATE, window_minutes: 5 },
      { ...CREATE, passengers: [] },
      { ...CREATE, passengers: Array.from({ length: 7 }, () => ({ self: true })) },
      { ...CREATE, driver_self: true },
      { ...CREATE, pickup: { lat: 91, lng: 0, label: "x" } },
      { command: "day.apologize", day_id: DAY_ID },
      { command: "day.apologize", day_id: DAY_ID, reason: "x".repeat(141) },
      { command: "day.checkin", day_id: DAY_ID, present: "yes" },
      { command: "day.confirm", day_id: "not-a-uuid" },
      { command: "dependent.add", first_name: "ا".repeat(41) },
      { command: "day.link_move_order", day_id: DAY_ID, order_id: "x" },
    ]) {
      expect((await call(h.app, "POST", COMMANDS, body)).status).toBe(400);
    }
    expect((await call(h.app, "POST", COMMANDS, "{not json")).status).toBe(400);
    expect(h.calls).toEqual([]);
  });

  it("No Block Oracle: «غيرُ موجود» من القاعدةِ ⇒ 200 {found:false} حرفًا، ورمزٌ معيبٌ يمرُّ فارغًا", async () => {
    const h = harness({ outcome: { ok: false, reason: "NOT_FOUND" } });
    const res = await call(h.app, "POST", COMMANDS, {
      command: "viewer.grant",
      routine_id: DAY_ID,
      wasla_code: "!!bad!!",
    });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ found: false });
    expect((h.calls[0]?.args as Record<string, unknown> | undefined)?.wasla_code).toBe("");
  });

  it("الأسبابُ المعروفةُ برموزِها، وسببٌ مجهولٌ عطلٌ (503) لا نجاح", async () => {
    const cases: [string, number][] = [
      ["DRIVER_OVERLAP", 409],
      ["INVALID_TRANSITION", 409],
      ["DAY_NOT_FOUND", 404],
      ["PASSENGER_NOT_ELIGIBLE", 409],
      ["SOMETHING_NEW", 503],
    ];
    for (const [reason, status] of cases) {
      const res = await call(harness({ outcome: { ok: false, reason } }).app, "POST", COMMANDS, {
        command: "day.confirm",
        day_id: DAY_ID,
      });
      expect(res.status).toBe(status);
    }
    expect(
      (
        await call(harness({ outcome: { weird: true } }).app, "POST", COMMANDS, {
          command: "day.confirm",
          day_id: DAY_ID,
        })
      ).status,
    ).toBe(503);
  });

  it("نيّةُ Wasla Move تُقرأُ من القاعدةِ ولا تمرُّ بمسارِ الأوامرِ ولا تُنشئُ طلبًا", async () => {
    const h = harness();
    const res = await call(h.app, "POST", COMMANDS, { command: "day.move_intent", day_id: DAY_ID });
    expect(res.status).toBe(200);
    expect(res.json.pickup).toEqual({ lat: 21.5, lng: 39.2, label: "البيت" });
    expect(h.calls).toEqual([{ kind: `intent:${USER_ID}:${DAY_ID}` }]);
  });

  it("الحدُّ بأرقامِ السِجلِّ نفسِها: 60 في الساعة، والطلبُ 61 يُرَدُّ 429 بلا كتابة", async () => {
    const policy = limitOf("POST", COMMANDS, "جلسةٌ موقَّعةٌ منّا");
    expect(policy).toEqual({ limit: 60, windowSeconds: 3600 });
    const h = harness({ commandsLimiter: createMemoryRateLimiter(policy, () => NOW.getTime()) });
    const body = { command: "day.complete", day_id: DAY_ID };
    for (let i = 0; i < policy.limit; i++) {
      expect((await call(h.app, "POST", COMMANDS, body)).status).toBe(200);
    }
    expect((await call(h.app, "POST", COMMANDS, body)).status).toBe(429);
    expect(h.calls.length).toBe(policy.limit);
  });

  it("المحلِّلُ يرفضُ سائقَينِ معًا ويقبلُ السائقَ نفسَه", () => {
    const { driver_code: _code, ...withoutCode } = CREATE;
    expect(parseMobilityCommand({ ...withoutCode, driver_self: true })).not.toBeNull();
    expect(parseMobilityCommand({ ...CREATE, driver_self: true })).toBeNull();
    expect(parseMobilityCommand(withoutCode)).toBeNull();
  });
});
