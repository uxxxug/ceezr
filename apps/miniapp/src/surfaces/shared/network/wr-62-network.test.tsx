/**
 * الغرض: إثباتُ «شبكتي» في الواجهة — قراءةُ ردودِ البطاقةِ والتحقّقِ بلا تخمين، وتصنيفُ الفشل
 *   (`503`/`429`)، ورسمُ QR من الرمزِ الموقَّع، وأوّلُ رسمٍ للمكوّنَين، والعزلُ تحتَ `[data-wasla-network]` — WR-62 (ADR 0325).
 * الحالة: اختبار فعلي.
 * ينتمي إلى: apps/miniapp/src/surfaces/shared/network
 *
 * حدٌّ معلَن: لا بيئةَ DOM في المستودع؛ يُقاسُ القرارُ (القراءةُ والتصنيفُ) وأوّلُ رسمٍ من الخادم.
 * والتحقّقُ اليدويُّ بكاميرا حقيقيّةٍ داخلَ تيليجرام خارجَ هذا الاختبار.
 */

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MINIAPP_LANGUAGES,
  miniAppDictionary,
  miniAppTranslator,
} from "../../../../../../packages/shared/i18n/miniapp/index.ts";
import { ApiError, ApiNetworkError } from "../../../api/client.ts";
import { MyWaslaCard, waslaQrPicture } from "./MyWaslaCard.tsx";
import { ContactPreview, NetworkResolve } from "./NetworkResolve.tsx";
import { failureOf, parseResolveOutcome, parseWaslaCard } from "./network-api.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const ar = miniAppTranslator("ar");
/** رمزُ QR بطولِ الرمزِ الحقيقيِّ (`WQ1.` + ٦١ حرفًا = ٦٥ بايتًا). */
const TOKEN = `WQ1.${"A".repeat(61)}`;
const CARD = {
  wasla_code: "WSL-7K3M-9QXP-4",
  qr_token: TOKEN,
  qr_token_version: 2,
  qr_rotated_at: "2026-11-30T09:00:00.000Z",
};
const never = () => new Promise<never>(() => {});

describe("WR-62 — قراءةُ ردِّ البطاقة", () => {
  it("الشكلُ الكاملُ يُقرأُ بأسمائه", () => {
    expect(parseWaslaCard(CARD)).toEqual({
      waslaCode: "WSL-7K3M-9QXP-4",
      qrToken: TOKEN,
      qrTokenVersion: 2,
      qrRotatedAt: "2026-11-30T09:00:00.000Z",
    });
    expect(parseWaslaCard({ ...CARD, qr_rotated_at: null })?.qrRotatedAt).toBeNull();
  });

  it("حقلٌ غائبٌ أو بنوعٍ آخرَ ⇒ لا بطاقة (لا نصفَ بطاقة)", () => {
    for (const bad of [
      null,
      [],
      "x",
      { ...CARD, wasla_code: "" },
      { ...CARD, qr_token: 1 },
      { ...CARD, qr_token_version: 1.5 },
      { ...CARD, qr_token_version: "2" },
      { ...CARD, qr_rotated_at: 5 },
    ]) {
      expect(parseWaslaCard(bad)).toBeNull();
    }
  });
});

describe("WR-62 — قراءةُ ردِّ التحقّق (No Block Oracle)", () => {
  it("«لم يُعثر» واحدةٌ بلا سبب، و«عُثر» يحملُ الحقولَ الأربعَ وحدَها", () => {
    expect(parseResolveOutcome({ found: false, reason: "blocked" })).toEqual({ found: false });
    const found = parseResolveOutcome({
      found: true,
      contact: {
        first_name: "سارة",
        role_badge: "driver",
        verification: "verified",
        city: "جدة",
        user_id: "leak",
        telegram_id: 1,
      },
    });
    expect(found).toEqual({
      found: true,
      contact: { firstName: "سارة", role: "driver", verification: "verified", city: "جدة" },
    });
    expect(JSON.stringify(found)).not.toMatch(/leak|telegram/);
  });

  it("شكلٌ غريبٌ ⇒ `null` (يُعرَضُ فشلًا لا تخمينًا)", () => {
    const contact = { first_name: null, role_badge: "rider", verification: null, city: "جدة" };
    expect(parseResolveOutcome({ found: true, contact })?.found).toBe(true);
    for (const bad of [
      {},
      { found: "yes" },
      { found: true },
      { found: true, contact: { ...contact, role_badge: "admin" } },
      { found: true, contact: { ...contact, verification: "maybe" } },
      { found: true, contact: { ...contact, city: null } },
      { found: true, contact: { ...contact, first_name: 3 } },
    ]) {
      expect(parseResolveOutcome(bad)).toBeNull();
    }
  });

  it("تصنيفُ الفشل: `503 WASLA_QR_UNAVAILABLE` · `429` · وما سواهما عامّ", () => {
    expect(failureOf(new ApiError(503, "WASLA_QR_UNAVAILABLE", "x"))).toBe("qr_unavailable");
    expect(failureOf(new ApiError(503, "SOMETHING_ELSE", "x"))).toBe("failed");
    expect(failureOf(new ApiError(429, "RATE_LIMITED", "x", 60))).toBe("rate_limited");
    expect(failureOf(new ApiError(500, "INTERNAL", "x"))).toBe("failed");
    expect(failureOf(new ApiNetworkError("offline"))).toBe("failed");
    expect(failureOf(new Error("boom"))).toBe("failed");
  });
});

describe("WR-62 — رسمُ QR", () => {
  it("الرمزُ الحقيقيُّ الطولِ ⇒ الإصدارُ 5 (37×37) وهامشٌ هادئ، ومسارٌ غيرُ فارغ", () => {
    const picture = waslaQrPicture(TOKEN);
    expect(picture).not.toBeNull();
    expect(picture?.size).toBe(37 + 8);
    expect(picture?.d.length).toBeGreaterThan(100);
    expect(picture?.d.startsWith("M")).toBe(true);
  });

  it("رمزٌ أطولُ من سعةِ الإصدار 10 ⇒ لا صورةَ وهميّة", () => {
    expect(waslaQrPicture("X".repeat(400))).toBeNull();
  });
});

describe("WR-62 — أوّلُ رسمٍ للمكوّنَين", () => {
  for (const language of MINIAPP_LANGUAGES) {
    const t = miniAppTranslator(language);

    it(`بطاقتي: حالةُ التحميلِ مُعلَنةٌ ولا QR قبلَ الرد · ${language}`, () => {
      const html = renderToStaticMarkup(
        <MyWaslaCard language={language} api={{ read: never, rotate: never }} />,
      );
      expect(html).toContain(t("network.card.title"));
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain(t("network.card.loading"));
      expect(html).not.toContain("<svg");
    });

    it(`التحقّق: حقلُ المعرّفِ بوسمٍ مربوط، ولا زرَّ مسحٍ بلا قدرة · ${language}`, () => {
      const html = renderToStaticMarkup(
        <NetworkResolve language={language} api={{ resolve: never }} canScan={() => false} />,
      );
      expect(html).toContain(t("network.resolve.title"));
      expect(html).toContain(t("network.resolve.label"));
      expect(html).toContain(t("network.resolve.submit"));
      expect(html).not.toContain(`>${t("network.resolve.scan")}</button>`);
      const id = /<input[^>]*id="([^"]+)"/.exec(html)?.[1];
      expect(id).toBeTruthy();
      expect(html).toContain(`for="${id}"`);
    });
  }

  it("زرُّ المسحِ يظهرُ حينَ تتوفّرُ القدرة (`scanQr`)", () => {
    const html = renderToStaticMarkup(
      <NetworkResolve language="ar" api={{ resolve: never }} canScan={() => true} />,
    );
    expect(html).toContain(`>${ar("network.resolve.scan")}</button>`);
  });

  it("المعاينة: الاسمُ معزولُ الاتّجاهِ والشارةُ والمدينة، وبلا اسمٍ نصٌّ بديل", () => {
    const html = renderToStaticMarkup(
      <ContactPreview
        language="ar"
        contact={{ firstName: "Sara", role: "driver", verification: "verified", city: "جدة" }}
      />,
    );
    expect(html).toContain("<bdi>Sara</bdi>");
    expect(html).toContain("wn__badge wn__badge--verified");
    expect(html).toContain(ar("network.preview.role.driver"));
    expect(html).toContain("جدة");
    const anonymous = renderToStaticMarkup(
      <ContactPreview
        language="ar"
        contact={{ firstName: null, role: "rider", verification: null, city: "مكة" }}
      />,
    );
    expect(anonymous).toContain(ar("network.preview.noName"));
    expect(anonymous).not.toContain("wn__badge--verified");
  });
});

describe("WR-62 — مفاتيحُ «شبكتي» في اللغاتِ الثلاث", () => {
  it("كلُّ مفتاحِ `network.*` في العربيّةِ موجودٌ غيرُ فارغٍ في الإنجليزيّةِ والأرديّة، بالعناصرِ نفسِها", () => {
    const base = miniAppDictionary("ar");
    const keys = Object.keys(base).filter((k) => k.startsWith("network."));
    expect(keys.length).toBeGreaterThan(30);
    for (const language of MINIAPP_LANGUAGES) {
      const dictionary = miniAppDictionary(language);
      for (const key of keys) {
        const value = dictionary[key];
        expect(value?.trim(), `${key} @ ${language}`).toBeTruthy();
        const holes = (s: string) => [...s.matchAll(/\{[a-z]+\}/g)].map((m) => m[0]).sort();
        expect(holes(value ?? ""), `${key} @ ${language}`).toEqual(holes(base[key] ?? ""));
      }
    }
    for (const key of ["rider.tabs.network", "driver.tabs.network", "driver.network.title"]) {
      for (const language of MINIAPP_LANGUAGES) {
        expect(miniAppDictionary(language)[key]?.trim(), `${key} @ ${language}`).toBeTruthy();
      }
    }
  });
});

describe("WR-62 — العزلُ والتأجيل", () => {
  it("شاشتا التبويبِ حاويتانِ بـ`[data-wasla-network]` وتستوردانِ الأوراقَ المعزولة", () => {
    for (const path of [
      "../../rider/network/NetworkRootScreen.tsx",
      "../../driver/network/DriverNetworkScreen.tsx",
    ]) {
      const src = read(path);
      expect(src).toContain('data-wasla-network=""');
      // يُبنى المسارُ هنا ولا يُكتَبُ حرفًا: حارسُ العزلِ يعدُّ كلَّ ملفٍّ يحملُ النصَّ مستورِدًا.
      for (const sheet of ["tokens", "network"]) {
        expect(src).toContain(`import "../../../styles/wasla-network/${sheet}.css";`);
      }
    }
  });

  it("الجذرانِ يحمِّلانِ «شبكتي» كسولًا — لا استيرادَ ثابتًا لشاشتَيها", () => {
    const rider = read("../../rider/RiderRoot.tsx");
    const driver = read("../../driver/DriverRoot.tsx");
    expect(rider).toContain('network: () => import("./network/NetworkRootScreen.tsx")');
    expect(rider).not.toMatch(/^import[^;]*network\/NetworkRootScreen/m);
    expect(driver).toContain('import("./network/DriverNetworkScreen.tsx")');
    expect(driver).not.toMatch(/^import[^;]*network\/DriverNetworkScreen/m);
  });

  it("المفضّلون والعملاءُ والإحالاتُ أقسامٌ بشاشاتِها نفسِها — لا نسخةَ ثانية", () => {
    expect(read("../../rider/network/NetworkRootScreen.tsx")).toContain(
      'import("../favorites/FavoritesScreen.tsx")',
    );
    const driver = read("../../driver/network/DriverNetworkScreen.tsx");
    expect(driver).toContain('import("../referrals/ReferralsScreen.tsx")');
    expect(driver).toContain('import("../clients/ClientsScreen.tsx")');
  });
});
