/**
 * الغرض: روابطُ الإحالةِ وحمولاتُها — الصيغةُ الواحدةُ التي تعبرُ الدومينَ والبوتَينِ
 *   والميني‌آبَ بلا فقدانِ الكودِ (`ref_[A-Z0-9]{5,10}`): الرابطُ الموحَّدُ للصفحةِ،
 *   والرابطانِ المباشرانِ للبوتَينِ، ورابطُ `startapp` للميني‌آب. لا تخزينَ في
 *   المتصفحِ ولا كوكيزَ: الكودُ يبقى في الرابطِ حتى يُثبَّتَ إسنادُهُ في القاعدةِ
 *   لحظةَ التسجيلِ.
 * الحالة: منفّذ فعلياً.
 * ينتمي إلى: packages/application/referral
 * يُتوقع أن يستخدمه لاحقاً: صفحةُ الهبوطِ (`deploy/casaos/start-media/start.html`) ·
 *   `apps/gateway/src/routes/referral.ts` · لوحاتُ المسوّقِ في الميني‌آبِ والشركاءِ
 */

/** محارفُ الكودِ بلا التباسٍ (لا 0/O ولا 1/I) — نفسُ أبجديةِ `referral_generate_code`. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** بادئةُ الحمولةِ في `/start` و`startapp`: `ref_ABC123`. */
export const REFERRAL_PAYLOAD_PREFIX = "ref_";

/** حدُّ طولِ الكودِ — نفسُ قيدِ القاعدةِ على توليدِه. */
export const REFERRAL_CODE_PATTERN = /^[A-Z][A-Z0-9]{4,9}$/;

/** هل النصُّ كودُ إحالةٍ صالحٌ؟ يُنظَّفُ ويُكبَّرُ قبلَ الفحصِ. */
export function isValidReferralCode(code: string): boolean {
  const cleaned = code.trim().toUpperCase();
  if (cleaned.length < 5 || cleaned.length > 10) return false;
  for (const ch of cleaned) {
    if (!CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}

/**
 * استخراجُ كودِ الإحالةِ من حمولةِ `/start` أو `start_param`:
 * `ref_ABC123` ⇒ `ABC123`، وكلُّ ما عدا الصيغةِ هذه ⇒ `null` (لا يُفسَّرَ الكودُ
 * الخاطئُ إسناداً ولا يُخزَّن).
 */
export function referralCodeFromPayload(payload: string | null | undefined): string | null {
  if (typeof payload !== "string") return null;
  const trimmed = payload.trim();
  if (!trimmed.toLowerCase().startsWith(REFERRAL_PAYLOAD_PREFIX)) return null;
  const code = trimmed.slice(REFERRAL_PAYLOAD_PREFIX.length).trim().toUpperCase();
  return isValidReferralCode(code) ? code : null;
}

/** استخراجُ الكودِ من نصِّ رسالةِ `/start` الكاملِ: `/start ref_ABC123`. */
export function referralCodeFromStartText(text: string): string | null {
  const parts = text.trim().split(/\s+/);
  return parts.length >= 2 ? referralCodeFromPayload(parts[1]) : null;
}

export type ReferralLandingTarget = "driver" | "customer" | null;

export interface ReferralLinkBuilderDeps {
  /** الدومينُ الموحَّدُ للصفحةِ — `https://app.waslareev.dpdns.org`. */
  readonly landingBaseUrl: string;
  /** معرّفا البوتَينِ بلا @ — `ODD_R_BOT` و`ODD_D_BOT`. */
  readonly riderBotUsername: string;
  readonly driverBotUsername: string;
}

export interface ReferralLinks {
  /** الرابطُ الموحَّدُ — يحملُ الكودَ والهدفَ ويقودُ إلى اختيارِ «أنا كابتن / أنا راكب». */
  readonly unified: string;
  /** الرابطُ المباشرُ لزبائنِ المسوّقِ (بوتُ الراكب). */
  readonly customerDirect: string;
  /** الرابطُ المباشرُ لسائقي المسوّقِ (بوتُ السائقين). */
  readonly driverDirect: string;
  /** رابطُ الميني‌آبِ المباشرِ للعملاءِ (`startapp` يحملُ الكودَ داخلَ initData الموقَّع). */
  readonly miniappCustomer: string;
}

export function referralLinksFor(code: string, deps: ReferralLinkBuilderDeps): ReferralLinks {
  const c = code.trim().toUpperCase();
  const base = deps.landingBaseUrl.replace(/\/+$/, "");
  return {
    unified: `${base}/start?ref=${c}`,
    customerDirect: `https://t.me/${deps.riderBotUsername}?start=${REFERRAL_PAYLOAD_PREFIX}${c}`,
    driverDirect: `https://t.me/${deps.driverBotUsername}?start=${REFERRAL_PAYLOAD_PREFIX}${c}`,
    miniappCustomer: `https://t.me/${deps.riderBotUsername}?startapp=${REFERRAL_PAYLOAD_PREFIX}${c}`,
  };
}

/** رابطُ الهبوطِ معَ هدفٍ صريحٍ: `?ref=CODE&target=driver|customer`. */
export function targetedLandingLink(
  code: string,
  target: ReferralLandingTarget,
  deps: ReferralLinkBuilderDeps,
): string {
  const base = referralLinksFor(code, deps).unified;
  return target === null ? base : `${base}&target=${target}`;
}
