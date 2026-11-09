/**
 * الغرض: فيديو «كيف تبدأ» مع ترحيبِ `/start` في البوتَين — متى يُرسَلُ، ولمن، وكيفَ
 *   يتراجعُ إلى نصٍّ إن رفضَه تيليجرامُ، وأنَّ غيابَ الضبطِ لا يُغيِّرُ الردَّ.
 * الحالة: اختبار فعلي — الدوالُّ الحقيقيّةُ مع ناقلٍ مزدوجٍ يلتقطُ النداءات.
 * ينتمي إلى: tests/unit
 * يُتوقع أن يستخدمه لاحقاً: CI
 */
import { describe, expect, it } from "bun:test";
import { deliverReplies } from "../../apps/gateway/src/bots/shared/reply-delivery.ts";
import {
  entryReplies,
  type MiniAppSurfaceConfig,
} from "../../packages/application/bots/miniapp-surface.ts";
import {
  createMemoryDeadLetterSink,
  withOutboundResilience,
} from "../../packages/infrastructure/notification/rate-aware-telegram-sender.ts";
import type { TelegramSender } from "../../packages/infrastructure/notification/telegram-api-sender.ts";
import { tryLoadConfig } from "../../packages/shared/config/index.ts";

const RIDER = "https://app.example.com/start/media/rider.mp4";
const DRIVER = "https://app.example.com/start/media/driver.mp4";
const withVideos: MiniAppSurfaceConfig = {
  mode: "miniapp",
  miniAppUrl: "https://app.example.com/",
  tutorialVideos: { rider: RIDER, driver: DRIVER },
};
const plain: MiniAppSurfaceConfig = { mode: "miniapp", miniAppUrl: "https://app.example.com/" };
const ctx = (audience: "rider" | "driver") => ({
  audience,
  chatId: "42",
  language: "ar",
  registered: true,
});

describe("entryReplies — فيديو /start", () => {
  it("الفيديو يحملُ زرَّ الفتحِ لكلِّ جمهورٍ ولا يزيدُ عددَ الرسائل", () => {
    const rider = entryReplies(withVideos, ctx("rider"), "/start");
    const driver = entryReplies(withVideos, ctx("driver"), "/start");
    expect(rider.map((r) => r.videoUrl)).toEqual([undefined, RIDER]);
    expect(driver.map((r) => r.videoUrl)).toEqual([undefined, DRIVER]);
    expect(rider.at(-1)?.keyboard?.kind).toBe("inline");
    expect(rider.at(-1)?.text).toContain("اضغط الزر لفتح تطبيق وَصْلة.");
    // راكبٌ جديدٌ معَ رسالةِ الخصوصيّةِ: ٣ رسائلَ لا ٤ (ECO-003).
    const fresh = entryReplies(
      withVideos,
      { ...ctx("rider"), registered: false, privacyNotice: true },
      "/start",
    );
    expect(fresh).toHaveLength(3);
    expect(fresh.at(-1)?.videoUrl).toBe(RIDER);
  });
  it("غيابُ الضبطِ = الردُّ كما كان، و/help بلا فيديو", () => {
    expect(entryReplies(plain, ctx("rider"), "/start").some((r) => r.videoUrl)).toBe(false);
    expect(entryReplies(withVideos, ctx("rider"), "/help").some((r) => r.videoUrl)).toBe(false);
    expect(entryReplies(plain, ctx("rider"), "/start")).toHaveLength(2);
  });
});

function capture(videoFails: boolean | "none") {
  const calls: { op: string; text: string; url?: string }[] = [];
  const sender: TelegramSender = {
    sendMessage: async (_c, text) => {
      calls.push({ op: "message", text });
      return "1";
    },
    sendPhoto: async () => "2",
    sendLocation: async () => "3",
    ...(videoFails === "none"
      ? {}
      : {
          sendVideo: async (_c: string, url: string, caption: string) => {
            if (videoFails)
              throw new Error("Bad Request: wrong file identifier/HTTP URL specified");
            calls.push({ op: "video", text: caption, url });
            return "4";
          },
        }),
  };
  return { sender, calls };
}

describe("deliverReplies — الفيديو", () => {
  const replies = entryReplies(withVideos, ctx("rider"), "/start");
  it("يُرسَلُ بـsendVideo حينَ يدعمُه الناقل", async () => {
    const { sender, calls } = capture(false);
    const result = await deliverReplies(sender, replies, 0, () => {}, false);
    expect(result).toEqual({ sent: 2, error: null });
    expect(calls.map((c) => c.op)).toEqual(["message", "video"]);
    expect(calls[1]?.url).toBe(RIDER);
  });
  it("رفضُ تيليجرامَ للفيديو لا يُسقِطُ الترحيب: نصٌّ ورابطٌ بدلَه", async () => {
    const { sender, calls } = capture(true);
    const logs: string[] = [];
    const result = await deliverReplies(sender, replies, 0, (m) => logs.push(m), false);
    expect(result.error).toBeNull();
    expect(calls.map((c) => c.op)).toEqual(["message", "message"]);
    expect(calls[1]?.text).toContain(RIDER);
    expect(logs).toContain("bot.telegram_video_failed");
  });
  it("ناقلٌ بلا sendVideo يُرسِلُ النصَّ والرابط", async () => {
    const { sender, calls } = capture("none");
    await deliverReplies(sender, replies, 0, () => {}, false);
    expect(calls[1]?.op).toBe("message");
    expect(calls[1]?.text).toContain(RIDER);
  });
});

describe("tryLoadConfig — TUTORIAL_VIDEO_*_URL", () => {
  const base = {
    NODE_ENV: "development",
    PORT: "3000",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
    DATABASE_URL: "postgres://localhost/test",
    UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "upstash-token",
    DRIVER_BOT_TOKEN: "123456:driver",
    RIDER_BOT_TOKEN: "654321:rider",
    TELEGRAM_WEBHOOK_SECRET: "abcdefghijklmnopqrstuvwxyz0123456789abcd",
    BOOTSTRAP_ADMIN_TELEGRAM_ID: "123456789",
    MINIAPP_URL: "https://app.example.com",
    RUN_WORKER_IN_GATEWAY: "false",
    RUN_ADMIN_IN_GATEWAY: "false",
  };
  it("يقبلُ https ويحفظُه لكلِّ جمهور", () => {
    const r = tryLoadConfig({
      ...base,
      TUTORIAL_VIDEO_RIDER_URL: RIDER,
      TUTORIAL_VIDEO_DRIVER_URL: DRIVER,
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.tutorialVideos).toEqual({ rider: RIDER, driver: DRIVER });
  });
  it("يرفضُ غيرَ https، وغيابُه = لا فيديو", () => {
    expect(tryLoadConfig({ ...base, TUTORIAL_VIDEO_RIDER_URL: "http://x.test/a.mp4" }).ok).toBe(
      false,
    );
    const r = tryLoadConfig(base);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.tutorialVideos).toEqual({});
  });
});

describe("الأغلفةُ تحملُ sendVideo", () => {
  it("غلافُ المعدَّلِ يمرِّرُ الفيديو", async () => {
    const { sender, calls } = capture(false);
    const events: string[] = [];
    const wrapped = withOutboundResilience(sender, {
      bucket: { acquire: async () => ({ granted: true, waitMs: 0 }) },
      deadLetter: createMemoryDeadLetterSink(),
      sleep: async () => {},
      onEvent: (event) => events.push(event.operation),
    });
    expect(typeof wrapped.sendVideo).toBe("function");
    await wrapped.sendVideo?.("42", RIDER, "cap", undefined);
    expect(calls).toEqual([{ op: "video", text: "cap", url: RIDER }]);
    // يمرُّ عبرَ حصّةِ المعدَّلِ نفسِها لا حولَها.
    expect(events.every((op) => op === "sendVideo")).toBe(true);
  });
});
