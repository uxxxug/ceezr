/**
 * الغرض: `WR-73` (ADR 0335) — اختباراتٌ عدائيّةٌ على مدّةِ الصوتِ والفيديو في المحادثةِ المباشرة:
 *   المدّةُ تُقاسُ من محتوى الملفّ على الخادم، وتصريحُ العميلِ لا يُثبِتُ شيئًا.
 *   ١. MP4 مجزّأٌ (`moof/trun`) فوقَ 30 ثانيةً بلا مدّةٍ في الرأس، والعميلُ يصرّحُ بـ30 ⇒ مرفوض.
 *   ٢. WebM بلا `Duration` بعناقيدَ مجهولةِ الحجم حتّى 40 ثانية ⇒ مرفوض.
 *   ٣. رأسٌ يكذب (`mvhd` = 20 ث وجدولُ العيّنات = 40 ث) ⇒ مرفوض: الأكبرُ يحكم.
 *   ٤. بنيةٌ زمنيّةٌ غيرُ قابلةٍ للقياس ⇒ مرفوض حتّى لو صرّحَ العميلُ بمدّةٍ مقبولة.
 *   ٥. الصوت: Ogg/Opus وWebM فوقَ 120 ث ⇒ مرفوض، وتحتَها مقبولٌ بالمدّةِ المُقاسة.
 *   ٦. محادثةُ الطلبِ لم تتغيّر (حدودُها وسلوكُها كما كانا).
 * الحالة: منفّذ فعلياً.
 * ينتمي إلى: tests/unit
 */

import { describe, expect, it } from "bun:test";
import { inspectChatMedia } from "../../packages/domain/messaging/chat-media.ts";
import { inspectDirectChatMedia } from "../../packages/domain/messaging/direct-chat-media.ts";
import { measureMediaDurationMs } from "../../packages/domain/messaging/media-timing.ts";
import { mp4, oggOpus, webm } from "../helpers/synthetic-media.ts";

const DURATION = { ok: false, reason: "duration" } as const;
/** 40 جزءًا × ثانيةٌ واحدة (timescale 1000) = 40 ثانية. */
const forty = Array.from({ length: 40 }, () => ({ samples: 1, duration: 1000 }));

describe("WR-73 — MP4 المجزّأ: المدّةُ من `moof/trun` لا من التصريح", () => {
  it("فيديو مجزّأ 40 ث بلا مدّةٍ في الرأسِ والعميلُ يصرّحُ بـ30 ث ⇒ مرفوض", () => {
    const bytes = mp4({ fragments: forty });
    expect(measureMediaDurationMs(bytes)).toBe(40_000);
    expect(inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 30_000 })).toEqual(
      DURATION,
    );
    expect(inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 1_000 })).toEqual(
      DURATION,
    );
  });

  it("المدّةُ الافتراضيّةُ في `tfhd` أو `trex` تُحتسَبُ كذلك", () => {
    for (const durationIn of ["tfhd", "trex"] as const) {
      const bytes = mp4({ fragments: forty, durationIn });
      expect(measureMediaDurationMs(bytes)).toBe(40_000);
      expect(inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 30_000 })).toEqual(
        DURATION,
      );
    }
  });

  it("بلا `tfdt`: الأجزاءُ تتراكمُ ولا تُعَدُّ كلٌّ منها من الصفر", () => {
    const bytes = mp4({ fragments: forty, tfdt: false });
    expect(measureMediaDurationMs(bytes)).toBe(40_000);
  });

  it("مدّةُ العيّنةِ غيرُ مكتوبةٍ في أيِّ موضع ⇒ غيرُ قابلةٍ للقياس ⇒ مرفوض مع تصريحٍ مقبول", () => {
    const bytes = mp4({ fragments: forty, durationIn: "none" });
    expect(measureMediaDurationMs(bytes)).toBeNull();
    expect(inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 10_000 })).toEqual(
      DURATION,
    );
  });

  it("مقطعٌ مجزّأ 25 ث يُقبَلُ بمدّتِه المُقاسة، والتصريحُ المخالفُ يُتجاهَل", () => {
    const bytes = mp4({
      fragments: Array.from({ length: 25 }, () => ({ samples: 1, duration: 1000 })),
    });
    const verdict = inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 2_000 });
    expect(verdict).toMatchObject({ ok: true, kind: "video", durationMs: 25_000 });
  });

  it("الحدُّ بلا هامش: 30 ث تمامًا مقبولة، و30.001 ث مرفوضة", () => {
    const exact = mp4({ timescale: 1000, fragments: [{ samples: 30, duration: 1000 }] });
    expect(inspectDirectChatMedia({ kind: "video", bytes: exact }).ok).toBe(true);
    const over = mp4({ timescale: 1000, fragments: [{ samples: 30_001, duration: 1 }] });
    expect(inspectDirectChatMedia({ kind: "video", bytes: over })).toEqual(DURATION);
  });

  it("بلا عيّناتٍ إطلاقًا (تهيئةٌ بلا أجزاء) ⇒ مرفوض", () => {
    const bytes = mp4({ fragments: [] });
    expect(measureMediaDurationMs(bytes)).toBeNull();
    expect(inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 5_000 })).toEqual(
      DURATION,
    );
  });
});

describe("WR-73 — MP4 الثابت: الرأسُ لا يغلبُ جدولَ العيّنات", () => {
  it("`mvhd` يعلنُ 20 ث وجدولُ `stts` يحملُ 40 ث ⇒ مرفوض", () => {
    const bytes = mp4({ headerDuration: 20_000, stts: [[40, 1000]] });
    expect(measureMediaDurationMs(bytes)).toBe(40_000);
    expect(inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 20_000 })).toEqual(
      DURATION,
    );
  });

  it("رأسٌ يعلنُ 40 ث وجدولٌ قصير ⇒ مرفوض: الأكبرُ يحكم", () => {
    const bytes = mp4({ headerDuration: 40_000, stts: [[10, 1000]] });
    expect(inspectDirectChatMedia({ kind: "video", bytes })).toEqual(DURATION);
  });

  it("صندوقٌ مبتورٌ داخلَ `moov` ⇒ غيرُ قابلٍ للقياس", () => {
    const bytes = mp4({ fragments: forty }).slice(0, 120);
    expect(measureMediaDurationMs(bytes)).toBeNull();
  });
});

describe("WR-73 — WebM بلا `Duration`: المدّةُ من طوابعِ الكتل", () => {
  const clusters40 = Array.from({ length: 9 }, (_, i) => ({ at: i * 5000, blocks: [0, 2500] }));
  // آخرُ كتلة: 8×5000 + 2500 = 42.5 ث.

  it("فيديو 42.5 ث بعناقيدَ مجهولةِ الحجمِ والعميلُ يصرّحُ بـ30 ث ⇒ مرفوض", () => {
    const bytes = webm({ clusters: clusters40 });
    expect(measureMediaDurationMs(bytes)).toBe(42_500);
    expect(inspectChatMedia({ kind: "video", bytes, declaredDurationMs: 30_000 }).ok).toBe(true);
    expect(inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 30_000 })).toEqual(
      DURATION,
    );
  });

  it("`Duration` يعلنُ 10 ث والكتلُ تمتدُّ إلى 42.5 ث ⇒ مرفوض", () => {
    const bytes = webm({ clusters: clusters40, declaredDurationMs: 10_000 });
    expect(inspectDirectChatMedia({ kind: "video", bytes })).toEqual(DURATION);
  });

  it("عناقيدُ معلومةُ الحجمِ كذلك، ومقطعٌ قصيرٌ يُقبَلُ بمدّتِه", () => {
    const short = webm({
      clusters: [
        { at: 0, blocks: [0, 1000] },
        { at: 2000, blocks: [0, 3000] },
      ],
      unknownSizeClusters: false,
    });
    expect(measureMediaDurationMs(short)).toBe(5_000);
    expect(
      inspectDirectChatMedia({ kind: "video", bytes: short, declaredDurationMs: 29_000 }),
    ).toMatchObject({
      ok: true,
      durationMs: 5_000,
    });
  });

  it("بلا أيِّ كتلة ⇒ غيرُ قابلٍ للقياس ⇒ مرفوض مع تصريحٍ مقبول", () => {
    const bytes = webm({ clusters: [] });
    expect(measureMediaDurationMs(bytes)).toBeNull();
    expect(inspectDirectChatMedia({ kind: "video", bytes, declaredDurationMs: 5_000 })).toEqual(
      DURATION,
    );
  });
});

describe("WR-73 — الصوت: المدّةُ من المحتوى كذلك", () => {
  it("Ogg/Opus: 130 ث من الحِزَم و`granule` الأخيرُ مزوَّرٌ صغيرًا ⇒ مرفوض", () => {
    const bytes = oggOpus({ packets: 6500, granule: 48_000 });
    expect(measureMediaDurationMs(bytes)).toBe(130_000);
    expect(inspectDirectChatMedia({ kind: "voice", bytes, declaredDurationMs: 60_000 })).toEqual(
      DURATION,
    );
  });

  it("Ogg/Opus: 10 ث يُقبَلُ بمدّتِه المُقاسةِ لا المصرَّح بها", () => {
    const bytes = oggOpus({ packets: 500 });
    expect(
      inspectDirectChatMedia({ kind: "voice", bytes, declaredDurationMs: 1_000 }),
    ).toMatchObject({
      ok: true,
      kind: "voice",
      durationMs: 10_000,
    });
  });

  it("WebM صوتيّ بلا `Duration` فوقَ 120 ث والعميلُ يصرّحُ بـ60 ث ⇒ مرفوض", () => {
    const bytes = webm({
      trackType: 2,
      clusters: Array.from({ length: 27 }, (_, i) => ({ at: i * 5000, blocks: [0] })),
    });
    expect(measureMediaDurationMs(bytes)).toBe(130_000);
    expect(inspectDirectChatMedia({ kind: "voice", bytes, declaredDurationMs: 60_000 })).toEqual(
      DURATION,
    );
  });

  it("MP4 صوتيٌّ مجزّأ فوقَ 120 ث بلا مدّةٍ في الرأس ⇒ مرفوض", () => {
    const bytes = mp4({ handler: "soun", fragments: [{ samples: 125, duration: 1000 }] });
    expect(inspectDirectChatMedia({ kind: "voice", bytes, declaredDurationMs: 60_000 })).toEqual(
      DURATION,
    );
  });

  it("صوتٌ غيرُ قابلٍ للقياس ⇒ مرفوض مع تصريحٍ مقبول", () => {
    const bytes = mp4({
      handler: "soun",
      fragments: [{ samples: 5, duration: 1000 }],
      durationIn: "none",
    });
    expect(inspectDirectChatMedia({ kind: "voice", bytes, declaredDurationMs: 5_000 })).toEqual(
      DURATION,
    );
  });
});

describe("WR-73 — حدودُ نطاقِ الإصلاح", () => {
  it("خارجَ النطاق: محادثةُ الطلبِ لم تُمَسّ — ما زالت تقبلُ التصريحَ حينَ لا تعلنُ الحاويةُ مدّة (ثغرةٌ مماثلةٌ مُبلَّغٌ عنها تنتظرُ قرارًا)", () => {
    const bytes = mp4({ fragments: [{ samples: 5, duration: 1000 }] });
    expect(inspectChatMedia({ kind: "video", bytes, declaredDurationMs: 5_000 })).toMatchObject({
      ok: true,
      durationSource: "declared",
    });
  });
});
