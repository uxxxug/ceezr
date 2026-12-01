/**
 * الغرض: عميلُ رحلاتِ الدائرةِ المتكرّرة — النظرةُ (`GET /v1/network/mobility`) والأوامرُ ونيّةُ
 *   Wasla Move (`POST /v1/network/mobility/commands`) — WR-66 (ADR 0328).
 * الحالة: منفّذ فعلياً.
 * ينتمي إلى: apps/miniapp/src/surfaces/shared/network (حزمةُ `wasla-network` المؤجَّلة)
 * يُستخدم من: `MobilityRoutinePanel.tsx`.
 *
 * الحكمُ كلُّه في الخادم (Server-Authoritative): هنا قراءةُ الشكلِ وحدَها، وحالةُ يومٍ مجهولةٌ أو حقلٌ
 * ناقصٌ ⇒ `malformed` لا عرضٌ مُخمَّن.
 */

import { ApiError, apiFetch } from "../../../api/client.ts";
import type { NetworkFailure, NetworkResult } from "./network-api.ts";
import { failureOf } from "./network-api.ts";

type Raw = Readonly<Record<string, unknown>>;

export const DAY_STATES = [
  "SCHEDULED",
  "CHECKIN_OPEN",
  "DRIVER_CONFIRMED",
  "HANDED_OFF_TO_MOVE",
  "COMPLETED",
  "SKIPPED",
  "CANCELLED_WITH_REASON",
] as const;
export type DayState = (typeof DAY_STATES)[number];

export interface MobilityDay {
  readonly dayId: string;
  readonly state: DayState;
  readonly present: boolean | null;
  readonly reason: string | null;
  readonly windowStart: string;
}
export interface MobilityRoutine {
  readonly routineId: string;
  readonly role: "owner" | "driver";
  readonly label: string;
  readonly status: "active" | "paused";
  readonly pickupTime: string;
  readonly weekdays: number;
  readonly driverFirstName: string | null;
  readonly passengers: readonly string[];
  readonly today: MobilityDay | null;
}
export interface MobilityWatch {
  readonly ownerFirstName: string | null;
  readonly state: DayState;
  readonly windowStart: string;
}
export interface MobilityDependent {
  readonly id: string;
  readonly firstName: string;
}
export interface MobilityOverview {
  readonly dependents: readonly MobilityDependent[];
  readonly routines: readonly MobilityRoutine[];
  readonly watching: readonly MobilityWatch[];
}

export interface MovePlace {
  readonly lat: number;
  readonly lng: number;
  readonly label: string;
}
export interface MoveIntent {
  readonly pickup: MovePlace;
  readonly dropoff: MovePlace;
}

/** `WR-67` (ADR 0329) — راكبٌ في جدولٍ جديد: أنا، أو تابعٌ أُديرُه، أو عضوٌ نشطٌ في الدائرةِ برمزِه. */
export type RoutinePassenger =
  | { readonly self: true }
  | { readonly dependent_id: string }
  | { readonly wasla_code: string };

/** `WR-67` — جسمُ `routine.create` كما يقبلُه `routineCreate` في الخادمِ حرفًا (مفاتيحُ مغلقة). */
export interface RoutineCreateCommand {
  readonly command: "routine.create";
  readonly circle_id: string;
  readonly label: string;
  readonly pickup: MovePlace;
  readonly dropoff: MovePlace;
  readonly weekdays: number;
  readonly pickup_time: string;
  readonly window_minutes: number;
  readonly driver_self?: true;
  readonly driver_code?: string;
  readonly passengers: readonly RoutinePassenger[];
}

export type MobilityCommand =
  | { readonly command: "dependent.add"; readonly first_name: string }
  | RoutineCreateCommand
  | { readonly command: "day.link_move_order"; readonly day_id: string; readonly order_id: string }
  | { readonly command: "dependent.remove"; readonly dependent_id: string }
  | {
      readonly command: "routine.pause" | "routine.resume" | "routine.end";
      readonly routine_id: string;
    }
  | { readonly command: "day.checkin"; readonly day_id: string; readonly present: boolean }
  | { readonly command: "day.confirm" | "day.complete"; readonly day_id: string }
  | {
      readonly command: "day.apologize" | "day.cancel";
      readonly day_id: string;
      readonly reason: string;
    };

export const MOBILITY_REJECTIONS = [
  "DEPENDENT_LIMIT",
  "DRIVER_OVERLAP",
  "INVALID_TRANSITION",
  "DAY_NOT_FOUND",
  "ROUTINE_NOT_FOUND",
  "DRIVER_NOT_ELIGIBLE",
  // `WR-67` — رفوضُ إنشاءِ الجدولِ من الواجهة، وربطُ طلبِ البديل.
  "PASSENGER_NOT_ELIGIBLE",
  "CIRCLE_NOT_FOUND",
  "ROUTINE_LIMIT",
  "DEPENDENT_NOT_FOUND",
  "ORDER_NOT_FOUND",
  "INVALID",
  "INVALID_BODY",
] as const;
export type MobilityRejection = (typeof MOBILITY_REJECTIONS)[number];
export type MobilityOutcome =
  | { readonly kind: "done" }
  | { readonly kind: "rejected"; readonly reason: MobilityRejection }
  | { readonly kind: "failed"; readonly failure: NetworkFailure };

function record(value: unknown): Raw | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : null;
}
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const isState = (value: unknown): value is DayState =>
  typeof value === "string" && (DAY_STATES as readonly string[]).includes(value);

function dayOf(value: unknown): MobilityDay | null | undefined {
  if (value === null || value === undefined) return null;
  const raw = record(value);
  const dayId = text(raw?.day_id);
  const windowStart = text(raw?.window_start);
  if (raw === null || dayId === null || windowStart === null || !isState(raw.state))
    return undefined;
  const present = raw.present;
  return {
    dayId,
    state: raw.state,
    present: typeof present === "boolean" ? present : null,
    reason: text(raw.reason),
    windowStart,
  };
}

function routineOf(value: unknown): MobilityRoutine | null {
  const raw = record(value);
  if (raw === null) return null;
  const routineId = text(raw.routine_id);
  const label = text(raw.label);
  const pickupTime = text(raw.pickup_time);
  const role = raw.role;
  const status = raw.status;
  const weekdays = raw.weekdays;
  const today = dayOf(raw.today);
  if (
    routineId === null ||
    label === null ||
    pickupTime === null ||
    (role !== "owner" && role !== "driver") ||
    (status !== "active" && status !== "paused") ||
    typeof weekdays !== "number" ||
    today === undefined ||
    !Array.isArray(raw.passengers)
  )
    return null;
  const passengers: string[] = [];
  for (const p of raw.passengers) {
    const name = text(record(p)?.first_name);
    if (name !== null) passengers.push(name);
  }
  return {
    routineId,
    role,
    label,
    status,
    pickupTime,
    weekdays,
    driverFirstName: text(record(raw.driver)?.first_name),
    passengers,
    today,
  };
}

export function parseMobilityOverview(body: unknown): MobilityOverview | null {
  const raw = record(body);
  if (raw === null || raw.ok !== true) return null;
  const { dependents, routines, watching } = raw;
  if (!Array.isArray(dependents) || !Array.isArray(routines) || !Array.isArray(watching))
    return null;
  const parsedDependents: MobilityDependent[] = [];
  for (const d of dependents) {
    const id = text(record(d)?.dependent_id);
    const firstName = text(record(d)?.first_name);
    if (id === null || firstName === null) return null;
    parsedDependents.push({ id, firstName });
  }
  const parsedRoutines: MobilityRoutine[] = [];
  for (const r of routines) {
    const routine = routineOf(r);
    if (routine === null) return null;
    parsedRoutines.push(routine);
  }
  const parsedWatching: MobilityWatch[] = [];
  for (const w of watching) {
    const item = record(w);
    const windowStart = text(item?.window_start);
    if (item === null || windowStart === null || !isState(item.state)) return null;
    parsedWatching.push({
      ownerFirstName: text(item.owner_first_name),
      state: item.state,
      windowStart,
    });
  }
  return { dependents: parsedDependents, routines: parsedRoutines, watching: parsedWatching };
}

function placeOf(value: unknown): MovePlace | null {
  const raw = record(value);
  const label = text(raw?.label);
  if (raw === null || label === null) return null;
  const { lat, lng } = raw;
  return typeof lat === "number" && typeof lng === "number" ? { lat, lng, label } : null;
}

export function parseMoveIntent(body: unknown): MoveIntent | null {
  const raw = record(body);
  if (raw?.ok !== true) return null;
  const pickup = placeOf(raw.pickup);
  const dropoff = placeOf(raw.dropoff);
  return pickup === null || dropoff === null ? null : { pickup, dropoff };
}

export async function readMobilityOverview(): Promise<NetworkResult<MobilityOverview>> {
  try {
    const parsed = parseMobilityOverview(await apiFetch<unknown>("/v1/network/mobility"));
    return parsed === null ? { ok: false, failure: "malformed" } : { ok: true, value: parsed };
  } catch (error) {
    return { ok: false, failure: failureOf(error) };
  }
}

export async function runMobilityCommand(command: MobilityCommand): Promise<MobilityOutcome> {
  try {
    const body = record(
      await apiFetch<unknown>("/v1/network/mobility/commands", { method: "POST", body: command }),
    );
    return body?.ok === true ? { kind: "done" } : { kind: "failed", failure: "malformed" };
  } catch (error) {
    if (
      error instanceof ApiError &&
      (MOBILITY_REJECTIONS as readonly string[]).includes(error.code)
    )
      return { kind: "rejected", reason: error.code as MobilityRejection };
    return { kind: "failed", failure: failureOf(error) };
  }
}

/**
 * `WR-68` (ADR 0330) — مهلُ إعادةِ ربطِ طلبِ البديلِ باليومِ بعدَ عطلٍ عابر (شبكةٌ، 5xx، 429، ردٌّ تالف):
 * ثلاثُ إعاداتٍ ثمَّ توقُّف. والإعادةُ آمنةٌ لأنَّ الخادمَ يقبلُ الطلبَ نفسَه مرّةً ثانيةً بلا كتابة.
 */
export const MOVE_LINK_RETRY_DELAYS_MS = [1_000, 3_000, 9_000] as const;

/** نتيجةُ الربط: تمَّ، أو رفضَه الخادمُ رفضًا نهائيًّا (لا إعادة)، أو نفدَت الإعادات. */
export type MoveLinkResult = "linked" | "rejected" | "gave_up";

type LinkMoveOrderCommand = Extract<MobilityCommand, { readonly command: "day.link_move_order" }>;

/**
 * `WR-68` — ربطُ طلبِ Move الجديدِ باليومِ بلا «أطلِقْ وانسَ». الطلبُ نفسُه لا يُمَسُّ في أيِّ فرع
 * (ADR 0329): الفشلُ يتركُ اليومَ `HANDED_OFF_TO_MOVE` غيرَ مربوطٍ، والمالكُ يُكمِلُه كما كان.
 * والرفضُ النهائيُّ (`INVALID_TRANSITION` · `ORDER_NOT_FOUND` · `DAY_NOT_FOUND` …) لا يُعادُ، لأنَّ
 * الخادمَ حَكَمَ ولن يتغيّرَ حكمُه بالتكرار.
 */
export async function linkMoveOrderReliably(
  run: (command: MobilityCommand) => Promise<MobilityOutcome>,
  command: LinkMoveOrderCommand,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<MoveLinkResult> {
  for (let attempt = 0; ; attempt += 1) {
    let outcome: MobilityOutcome;
    try {
      outcome = await run(command);
    } catch {
      outcome = { kind: "failed", failure: "failed" };
    }
    if (outcome.kind === "done") return "linked";
    if (outcome.kind === "rejected") return "rejected";
    const delay = MOVE_LINK_RETRY_DELAYS_MS[attempt];
    if (delay === undefined) return "gave_up";
    await wait(delay);
  }
}

export async function readMoveIntent(dayId: string): Promise<NetworkResult<MoveIntent>> {
  try {
    const parsed = parseMoveIntent(
      await apiFetch<unknown>("/v1/network/mobility/commands", {
        method: "POST",
        body: { command: "day.move_intent", day_id: dayId },
      }),
    );
    return parsed === null ? { ok: false, failure: "malformed" } : { ok: true, value: parsed };
  } catch (error) {
    return { ok: false, failure: failureOf(error) };
  }
}

export interface MobilityApi {
  readonly overview: typeof readMobilityOverview;
  readonly command: typeof runMobilityCommand;
  readonly moveIntent: typeof readMoveIntent;
}

export const MOBILITY_API: MobilityApi = {
  overview: readMobilityOverview,
  command: runMobilityCommand,
  moveIntent: readMoveIntent,
};
