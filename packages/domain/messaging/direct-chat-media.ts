/**
 * الغرض: `WR-73` (ADR 0335) — حدودُ وسائطِ المحادثةِ المباشرةِ وفحصُها. الفحصُ والتنظيفُ نفسُهما
 *   في محادثةِ الطلب (`inspectChatMedia`: النوعُ من البايتاتِ لا من `Content-Type`، وإسقاطُ
 *   EXIF/GPS/XMP من الصورة، وتعطيلُ صناديقِ الوصفِ في الفيديو)، والحدودُ أضيقُ: الفيديو مقطعٌ
 *   قصيرٌ (30 ثانيةً حدّاً أقصى، 20 MiB). لا مستنداتٍ ولا ملفّاتٍ عامّة.
 * الحالة: منفّذ فعلياً — دوالُّ نقيّةٌ بلا شبكةٍ ولا قاعدة.
 * ينتمي إلى: packages/domain/messaging
 * يُستخدم من: `packages/application/messaging/direct-chat-media.ts`.
 */

import {
  CHAT_MEDIA_LIMITS,
  type ChatMediaKind,
  type ChatMediaVerdict,
  inspectChatMedia,
} from "./chat-media.ts";

/** مصدرٌ واحدٌ للحدود — يُطابقُ قيودَ `direct_chat_attachments` و`reserve_direct_chat_attachment`. */
export const DIRECT_CHAT_MEDIA_LIMITS = Object.freeze({
  imageMaxBytes: CHAT_MEDIA_LIMITS.imageMaxBytes,
  voiceMaxBytes: CHAT_MEDIA_LIMITS.voiceMaxBytes,
  voiceMinMs: CHAT_MEDIA_LIMITS.voiceMinMs,
  voiceMaxMs: CHAT_MEDIA_LIMITS.voiceMaxMs,
  /** مقطعٌ قصير: 20 MiB وثلاثونَ ثانيةً بلا هامش (المدّةُ من الحاويةِ إن أعلنَتها). */
  videoMaxBytes: 20 * 1024 * 1024,
  videoMinMs: CHAT_MEDIA_LIMITS.videoMinMs,
  videoMaxMs: 30_000,
  /** عمرُ رابطِ القراءة — والبوّابةُ تُعيدُ التفويضَ عندَ كلِّ فتحٍ له. */
  readTtlSeconds: 120,
  /** حصّةُ المُرسِلِ في الغرفةِ في كلِّ 24 ساعة (تُطابقُ `direct_chat_media_quota()`). */
  perSenderDailyQuota: 30,
  /** الاستبقاء: 30 يوماً من وقتِ الرفع، لا يُمدَّدُ بفتحٍ ولا عرض. */
  retentionDays: 30,
});

export const DIRECT_CHAT_MEDIA_MAX_BYTES: Readonly<Record<ChatMediaKind, number>> = Object.freeze({
  image: DIRECT_CHAT_MEDIA_LIMITS.imageMaxBytes,
  voice: DIRECT_CHAT_MEDIA_LIMITS.voiceMaxBytes,
  video: DIRECT_CHAT_MEDIA_LIMITS.videoMaxBytes,
});

/**
 * الحكمُ الواحدُ للمحادثةِ المباشرة: `inspectChatMedia` ثمّ الحدودُ الأضيق. ما يتجاوزُ 20 MiB
 * يُرفَضُ قبلَ الفحص، والفيديو فوقَ 30 ثانيةً (من الحاويةِ أو من التصريح) يُرفَضُ `duration`.
 */
export function inspectDirectChatMedia(input: {
  readonly kind: ChatMediaKind;
  readonly bytes: Uint8Array;
  readonly declaredDurationMs?: number | null;
}): ChatMediaVerdict {
  if (input.bytes.length > DIRECT_CHAT_MEDIA_MAX_BYTES[input.kind]) {
    return { ok: false, reason: "too_large" };
  }
  const verdict = inspectChatMedia(input);
  if (!verdict.ok) return verdict;
  if (verdict.kind === "video" && verdict.durationMs > DIRECT_CHAT_MEDIA_LIMITS.videoMaxMs) {
    return { ok: false, reason: "duration" };
  }
  return verdict;
}

/** موعدُ انتهاءِ مرفقٍ رُفِعَ في `uploadedAt` — للعرضِ والاختبار؛ القاعدةُ تكتبُه وتُثبِتُه. */
export function directChatMediaExpiry(uploadedAt: Date): Date {
  return new Date(uploadedAt.getTime() + DIRECT_CHAT_MEDIA_LIMITS.retentionDays * 86_400_000);
}
