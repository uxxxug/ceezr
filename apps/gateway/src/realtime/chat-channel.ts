/**
 * الغرض: `WR-04` — قناةُ Socket.IO لغرفةِ محادثةِ الطلب: إشارةُ «جديدٌ» تصلُ
 *   الطرفَ الآخرَ فورَ الحفظ، والعميلُ يسترجعُ الرسائلَ من الخادمِ بعدَها.
 * الحالة: منفّذ فعلياً.
 * ينتمي إلى: apps/gateway/src/realtime
 * الحاكم: `docs/adr/0263-order-chat-in-miniapp.md`.
 *
 * ## لِمَ إشارةٌ لا رسالة
 *
 * لأنَّ الحفظَ في القاعدةِ هوَ الحقيقةُ، والقناةُ تسريعٌ لا مصدر: مقبسٌ انقطعَ
 * لحظةَ البثِّ لا يفقدُ شيئاً، فهوَ يسترجعُ «ما بعدَ آخرِ تسلسلٍ رآه» عندَ
 * عودتِه. ولا يمرُّ في القناةِ نصٌّ ولا مرسلٌ ولا معرّفُ عميل.
 *
 * ## ولِمَ لا تخضعُ لحكمِ `live-tracking-policy.ts`
 *
 * لأنَّ قرارَ المالكِ (2026-09-19) يمنعُ **بثَّ موقعِ السائقِ** في الإنتاج،
 * والقناةُ هذه لا تحملُ موقعاً ألبتّةَ — وذاكَ ما يسمحُ به نصُّ الحكمِ نفسُه
 * («أحداثُ حالةٍ لا تحملُ موقعاً»).
 *
 * ## الانضمام
 *
 * `chat:join {orderId}` ⇐ الجلسةُ من `handshake.auth.sessionToken` ⇐ الحكمُ
 * نفسُه الذي يقرأُ به مسارُ HTTP (`canJoinOrderChat`) ⇐ الغرفةُ `order-chat:<id>`.
 * ومن ليسَ طرفاً يُجابُ `chat:error {code: CHAT_NOT_FOUND}` ولا يُضَمّ.
 *
 * ## `WR-52` (ADR 0314) — إشاراتُ المكالمة
 *
 * `call:signal {orderId, callId, data}` من مقبسٍ **منضمٍّ** إلى الغرفةِ وحدَه يُرحَّلُ إلى
 * الطرفِ الآخرِ مختوماً بـ`from_role` (الدورُ من الطلبِ عندَ الانضمام، لا من العميل).
 * `data` وصفُ جلسةِ WebRTC (offer/answer) أو مرشَّحُ ICE — لا صوتَ يمرُّ ههنا.
 * و`call:state {orderId, callId, state}` يُبثُّ بعدَ كلِّ تغيّرٍ في القاعدة.
 * والنسخُ الأخرى تتلقّى الاثنين عبرَ `/internal/realtime/chat-signal` (`onCallRelayed`).
 */

import type { Server as IoServer, Socket as IoSocket } from "socket.io";
import {
  type OrderChatRole,
  type OrderChatSignal,
  type OrderChatStore,
  orderChatMembership,
} from "../../../../packages/application/messaging/order-chat.ts";
import type { OffersSessionVerifier } from "./offers-channel.ts";

export interface ChatChannelDeps {
  readonly io: IoServer;
  readonly sessions: OffersSessionVerifier;
  readonly store: OrderChatStore;
  readonly log?: (event: string, meta: Record<string, unknown>) => void;
  /** `WR-52` — حدثُ مكالمةٍ نشأَ ههنا: يُرسَلُ إلى النسخِ الأخرى. */
  readonly onCallRelayed?: (event: OrderCallEvent) => void;
}

/** `WR-52` — حدثُ مكالمةٍ في الغرفة: حالةٌ من القاعدة، أو إشارةُ WebRTC من طرفٍ إلى الآخر. */
export type OrderCallEvent =
  | {
      readonly type: "state";
      readonly orderId: string;
      readonly callId: string;
      readonly state: string;
    }
  | {
      readonly type: "signal";
      readonly orderId: string;
      readonly callId: string;
      readonly fromRole: OrderChatRole;
      readonly data: Readonly<Record<string, unknown>>;
    };

export interface ChatChannel {
  readonly start: () => void;
  readonly stop: () => void;
  readonly publish: (signal: OrderChatSignal) => void;
  /** يبثُّ حدثَ المكالمةِ في الغرفةِ على هذه النسخة (ولا يُرسلُه إلى النسخِ الأخرى). */
  readonly publishCall: (event: OrderCallEvent) => void;
}

/** حدُّ الإشارةِ الواحدة: وصفُ SDP لصوتٍ وحدَه أقلُّ من 8 كيلوبايت عادةً. */
export const CALL_SIGNAL_MAX_BYTES = 16_384;
const CALL_SIGNAL_TYPES: ReadonlySet<string> = new Set(["offer", "answer", "candidate", "bye"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** مرشَّحاتُ ICE تتدفّقُ دفعاتٍ؛ والحدُّ فوقَها بكثيرٍ وتحتَ ما يُغرِقُ القناة. */
const CALL_SIGNAL_BURST = 120;
const CALL_SIGNAL_WINDOW_MS = 10_000;

/** يُصدَّرُ للاختبار — يقبلُ إشارةً صالحةً أو `null`. */
export function readCallSignal(payload: unknown): {
  readonly orderId: string;
  readonly callId: string;
  readonly data: Record<string, unknown>;
} | null {
  if (typeof payload !== "object" || payload === null) return null;
  const raw = payload as Record<string, unknown>;
  const { orderId, callId, data } = raw;
  if (typeof orderId !== "string" || !UUID_RE.test(orderId)) return null;
  if (typeof callId !== "string" || !UUID_RE.test(callId)) return null;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const type = (data as Record<string, unknown>).type;
  if (typeof type !== "string" || !CALL_SIGNAL_TYPES.has(type)) return null;
  let size: number;
  try {
    size = JSON.stringify(data).length;
  } catch {
    return null;
  }
  if (size > CALL_SIGNAL_MAX_BYTES) return null;
  return {
    orderId: orderId.toLowerCase(),
    callId: callId.toLowerCase(),
    data: data as Record<string, unknown>,
  };
}

export function chatRoomOf(orderId: string): string {
  return `order-chat:${orderId}`;
}

export function createChatChannel(deps: ChatChannelDeps): ChatChannel {
  let handler: ((socket: IoSocket) => void) | null = null;

  function start(): void {
    handler = (socket: IoSocket) => {
      socket.on("chat:join", async (payload: { orderId?: unknown } | undefined) => {
        const token = socket.handshake.auth?.sessionToken as string | undefined;
        if (typeof token !== "string" || token.length === 0) {
          socket.emit("chat:error", { code: "NO_SESSION" });
          return;
        }
        const session = await deps.sessions.verify(token);
        if (session === null) {
          socket.emit("chat:error", { code: "INVALID_SESSION" });
          return;
        }
        let membership: { readonly orderId: string; readonly role: OrderChatRole } | null = null;
        try {
          membership = await orderChatMembership(deps, {
            telegramUserId: session.telegramUserId,
            orderId: payload?.orderId,
          });
        } catch {
          membership = null;
        }
        if (membership === null) {
          socket.emit("chat:error", { code: "CHAT_NOT_FOUND" });
          return;
        }
        const orderId = membership.orderId;
        rolesOf(socket).set(orderId, membership.role);
        await socket.join(chatRoomOf(orderId));
        deps.log?.("order_chat.socket_joined", { order_id: orderId });
        socket.emit("chat:joined", { orderId });
      });

      socket.on("chat:leave", async (payload: { orderId?: unknown } | undefined) => {
        if (typeof payload?.orderId === "string") {
          rolesOf(socket).delete(payload.orderId.toLowerCase());
          await socket.leave(chatRoomOf(payload.orderId));
        }
      });

      // `WR-52` — ترحيلُ إشارةِ WebRTC إلى الطرفِ الآخرِ في الغرفة.
      let windowStart = 0;
      let windowCount = 0;
      socket.on("call:signal", (payload: unknown) => {
        const signal = readCallSignal(payload);
        if (signal === null) {
          socket.emit("call:error", { code: "SIGNAL_INVALID" });
          return;
        }
        const role = rolesOf(socket).get(signal.orderId);
        if (role === undefined) {
          socket.emit("call:error", { code: "CHAT_NOT_JOINED" });
          return;
        }
        const now = Date.now();
        if (now - windowStart > CALL_SIGNAL_WINDOW_MS) {
          windowStart = now;
          windowCount = 0;
        }
        windowCount += 1;
        if (windowCount > CALL_SIGNAL_BURST) {
          socket.emit("call:error", { code: "SIGNAL_RATE" });
          return;
        }
        const event: OrderCallEvent = {
          type: "signal",
          orderId: signal.orderId,
          callId: signal.callId,
          fromRole: role,
          data: signal.data,
        };
        // إلى الغرفةِ عدا المرسِل، ثمَّ إلى النسخِ الأخرى.
        socket.to(chatRoomOf(signal.orderId)).emit("call:signal", wireCallSignal(event));
        deps.onCallRelayed?.(event);
      });
    };
    deps.io.on("connection", handler);
  }

  function stop(): void {
    if (handler !== null) {
      deps.io.off("connection", handler);
      handler = null;
    }
  }

  function publish(signal: OrderChatSignal): void {
    deps.io
      .to(chatRoomOf(signal.orderId))
      .emit("chat:update", { orderId: signal.orderId, lastSeq: signal.lastSeq });
  }

  function publishCall(event: OrderCallEvent): void {
    const room = deps.io.to(chatRoomOf(event.orderId));
    if (event.type === "state") {
      room.emit("call:state", { orderId: event.orderId, callId: event.callId, state: event.state });
    } else {
      room.emit("call:signal", wireCallSignal(event));
    }
  }

  return { start, stop, publish, publishCall };
}

function wireCallSignal(event: Extract<OrderCallEvent, { type: "signal" }>) {
  return {
    orderId: event.orderId,
    callId: event.callId,
    from_role: event.fromRole,
    data: event.data,
  };
}

const SOCKET_ROLES = Symbol("orderChatRoles");

/** أدوارُ هذا المقبسِ في الغرفِ التي انضمَّ إليها — تُحفَظُ عندَ الانضمامِ من حكمِ القاعدة. */
function rolesOf(socket: IoSocket): Map<string, OrderChatRole> {
  const data = socket.data as Record<symbol, Map<string, OrderChatRole> | undefined>;
  let roles = data[SOCKET_ROLES];
  if (roles === undefined) {
    roles = new Map();
    data[SOCKET_ROLES] = roles;
  }
  return roles;
}
