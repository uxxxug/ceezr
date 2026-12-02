/**
 * الغرض: `WR-73` (ADR 0335) — وسائطُ المحادثةِ المباشرة في طبقةِ التطبيق:
 *   ١. `DIRECT_CHAT_MEDIA_POLICY`: سياسةُ الغرفةِ المباشرة لمسارِ الرفعِ المشترك
 *      (`postOrderChatMedia`): الحدودُ الأضيقُ (فيديو ≤30 ث و20 MiB) وفحصُها وعمرُ الرابط.
 *   ٢. `openDirectChatMediaLink`: فتحُ رابطِ القراءة — يتحقّقُ من توقيعِه وعمرِه، ثمّ **يُعيدُ
 *      التفويضَ في القاعدة** للطرفِ المكتوبِ في الرابط (العضويّةُ والحظرُ والانتهاءُ وحذفُ الرسالة)
 *      قبلَ أن يقرأَ بايتاً من المخزن. كلُّ رفضٍ ردٌّ واحدٌ `ATTACHMENT_NOT_FOUND`.
 *      **ليسَ تحقّقًا من هويّةِ الفاتح**: الرابطُ قدرةُ وصولٍ لحاملِه في صلاحيّتِه (≤ 120 ث) —
 *      انظر ADR 0335 «حدٌّ معلَن».
 * الحالة: منفّذ فعلياً.
 * ينتمي إلى: packages/application/messaging
 * يُستخدم من: `apps/gateway/src/index.ts` · `apps/gateway/src/routes/direct-chat.ts`.
 *
 * ## السجلّات
 *   حدثٌ بالسببِ وحدَه — لا مسارَ ولا رمزَ ولا معرّفَ قارئ.
 */

import {
  DIRECT_CHAT_MEDIA_LIMITS,
  DIRECT_CHAT_MEDIA_MAX_BYTES,
  inspectDirectChatMedia,
} from "../../domain/messaging/direct-chat-media.ts";
import { err, ok, type Result } from "../../shared/result/index.ts";
import type { OrderChatMediaPolicy, OrderChatMediaStore } from "./order-chat.ts";

export const DIRECT_CHAT_MEDIA_POLICY: OrderChatMediaPolicy = Object.freeze({
  maxBytes: DIRECT_CHAT_MEDIA_MAX_BYTES,
  inspect: inspectDirectChatMedia,
  readTtlSeconds: DIRECT_CHAT_MEDIA_LIMITS.readTtlSeconds,
  capability: Object.freeze({
    imageMaxBytes: DIRECT_CHAT_MEDIA_LIMITS.imageMaxBytes,
    voiceMaxBytes: DIRECT_CHAT_MEDIA_LIMITS.voiceMaxBytes,
    voiceMaxMs: DIRECT_CHAT_MEDIA_LIMITS.voiceMaxMs,
    videoMaxBytes: DIRECT_CHAT_MEDIA_LIMITS.videoMaxBytes,
    videoMaxMs: DIRECT_CHAT_MEDIA_LIMITS.videoMaxMs,
  }),
});

export interface DirectChatMediaLinkVerifier {
  verify(token: string): {
    readonly objectPath: string;
    readonly threadId: string;
    readonly attachmentId: string;
    readonly readerTelegramUserId: string;
  } | null;
}

export interface DirectChatMediaReader {
  read(input: { readonly objectPath: string; readonly range: string | null }): Promise<
    Result<
      {
        readonly status: 200 | 206;
        readonly body: ReadableStream<Uint8Array> | null;
        readonly contentLength: string | null;
        readonly contentRange: string | null;
      },
      string
    >
  >;
}

export interface DirectChatMediaOpenDeps {
  readonly links: DirectChatMediaLinkVerifier;
  readonly store: Pick<OrderChatMediaStore, "authorizeRead">;
  readonly objects: DirectChatMediaReader;
  readonly log?: (event: string, meta: Record<string, unknown>) => void;
}

export interface DirectChatMediaStream {
  readonly status: 200 | 206;
  readonly body: ReadableStream<Uint8Array> | null;
  readonly mimeType: string;
  readonly contentLength: string | null;
  readonly contentRange: string | null;
}

export type DirectChatMediaOpenError = "ATTACHMENT_NOT_FOUND" | "MEDIA_STORE_UNAVAILABLE";

export async function openDirectChatMediaLink(
  deps: DirectChatMediaOpenDeps,
  input: { readonly token: string; readonly range: string | null },
): Promise<Result<DirectChatMediaStream, DirectChatMediaOpenError>> {
  const claims = deps.links.verify(input.token);
  if (claims === null) {
    deps.log?.("direct_chat.media_link_refused", { why: "token" });
    return err("ATTACHMENT_NOT_FOUND");
  }
  // الرابطُ ليسَ إذناً بذاته: يُعادُ الحكمُ الآنَ للطرفِ المكتوبِ فيه كما لو طُلِبَ رابطٌ جديد.
  // (هويّةُ الفاتحِ نفسِه غيرُ معروفة — قدرةٌ لحاملِها في صلاحيّتِها.)
  const authorized = await deps.store.authorizeRead({
    telegramUserId: claims.readerTelegramUserId,
    orderId: claims.threadId,
    attachmentId: claims.attachmentId,
  });
  if (!authorized.ok) {
    if ("reason" in authorized.error) {
      deps.log?.("direct_chat.store_failed", { op: "authorize_open" });
      return err("MEDIA_STORE_UNAVAILABLE");
    }
    deps.log?.("direct_chat.media_link_refused", { why: "authorization" });
    return err("ATTACHMENT_NOT_FOUND");
  }
  if (authorized.value.objectPath !== claims.objectPath) return err("ATTACHMENT_NOT_FOUND");

  const read = await deps.objects.read({ objectPath: claims.objectPath, range: input.range });
  if (!read.ok) {
    if (read.error === "STORE_NOT_FOUND") return err("ATTACHMENT_NOT_FOUND");
    deps.log?.("direct_chat.media_read_failed", { why: read.error });
    return err("MEDIA_STORE_UNAVAILABLE");
  }
  return ok({
    status: read.value.status,
    body: read.value.body,
    mimeType: authorized.value.mimeType,
    contentLength: read.value.contentLength,
    contentRange: read.value.contentRange,
  });
}
