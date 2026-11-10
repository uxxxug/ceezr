/**
 * الغرض: شاشةُ «إحالاتي وتسويقي» للسائقِ — رمزُ الإحالةِ وروابطُهُ الجاهزةُ للنسخِ
 *   والمشاركةِ، وأرقامُهُ (زوّارٌ، تسجيلاتٌ، مؤهَّلونَ، دفترُ المكافآتِ)، وقائمةُ
 *   إحالاتِهِ بتبويبَي السائقينَ والعملاءِ.
 * الحالة: منفَّذٌ فعليّاً.
 * ينتمي إلى: apps/miniapp/src/surfaces/driver/referrals
 * يُستخدم من: `DriverRoot.tsx`
 * الحاكم: docs/adr/0094-project-independence.md
 *
 * ## لِمَ الأرقامُ من الجوابِ لا من ثابتٍ
 *
 * لأنَّ النصابَ والمكافأةَ وأجلَ الصرفِ إعداداتٌ في القاعدةِ، ونسخُها ثابتةً
 * ههنا يُنشِئُ مصدرَ حقيقةٍ ثانياً يتخلَّفُ عن التغييرِ. والخادمُ يُرسِلُ
 * المحسوبَ، فالشاشةُ تُعرِضُه كما وصل.
 *
 * ## وما لا تفعلهُ هذه الشاشةُ عن قصدٍ — (`ح-5`)
 *
 *   ــ **لا تكتبُ شيئاً**: قراءةٌ فقط — التسجيلُ والصرفُ والقرارُ للإدارةِ.
 *   ــ **لا تُخزِّنُ رمزَ الإحالةِ محلّيّاً**: يُقرأُ بطلبٍ في كلِّ زيارةٍ.
 *   ــ **لا هويّةَ مُحالٍّ مفصّلةً**: اسمٌ معروضٌ وعددٌ لا هاتفَ ولا معرِّفَ.
 *   ــ **لا مؤقّتَ ولا تحديثَ تلقائيَّ**: لوحٌ يُقرأُ بطلبٍ.
 */

import { useCallback, useEffect, useId, useState } from "react";
import {
  MINIAPP_DEFAULT_LANGUAGE,
  type MiniAppLanguage,
  miniAppTranslator,
} from "../../../../../../packages/shared/i18n/miniapp/core.ts";
import { EmptyState } from "../../../system/EmptyState.tsx";
import {
  type ApiReferralPanelResponse,
  type ApiReferralReferralsResponse,
  readReferralPanel,
  readReferralReferrals,
} from "./referrals-api.ts";
import {
  isRetryableReferralError,
  type ReferralItemModel,
  type ReferralPanelModel,
  referralErrorKey,
  toReferralItems,
  toReferralPanel,
} from "./referrals-view.ts";

/** سقفُ القائمةِ المطلوبُ — والمُنفَذُ يُقرأُ من الجوابِ. */
const REFERRALS_LIMIT = 20;

export interface ReferralsScreenProps {
  readonly language?: MiniAppLanguage;
  readonly onBack?: () => void;
  /** `UI-4`: حينَ يرسمُ `ScreenFrame` العنوانَ (H1) لا يُكرَّرُ ههنا. الافتراضُ `true`. */
  readonly showTitle?: boolean;
  readonly readPanel?: () => Promise<ApiReferralPanelResponse>;
  readonly readReferrals?: (
    kind: "driver" | "customer",
    limit: number,
  ) => Promise<ApiReferralReferralsResponse>;
}

type PanelState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly panel: ReferralPanelModel }
  | { readonly kind: "failed"; readonly code: string };

type ListState =
  | { readonly kind: "closed" }
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly items: readonly ReferralItemModel[] }
  | { readonly kind: "failed" };

type CopiedKey = string | null;

function codeOf(thrown: unknown): string {
  if (thrown !== null && typeof thrown === "object" && "code" in thrown) {
    const code = (thrown as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "UNKNOWN";
}

export function ReferralsScreen({
  language = MINIAPP_DEFAULT_LANGUAGE,
  onBack,
  showTitle = true,
  readPanel = readReferralPanel,
  readReferrals = readReferralReferrals,
}: ReferralsScreenProps) {
  const t = miniAppTranslator(language);
  const formId = useId();
  const [panel, setPanel] = useState<PanelState>({ kind: "loading" });
  const [tab, setTab] = useState<"driver" | "customer">("driver");
  const [list, setList] = useState<ListState>({ kind: "closed" });
  const [copied, setCopied] = useState<CopiedKey>(null);

  const load = useCallback(async () => {
    setPanel({ kind: "loading" });
    setList({ kind: "closed" });
    try {
      setPanel({ kind: "ready", panel: toReferralPanel(await readPanel()) });
    } catch (thrown) {
      setPanel({ kind: "failed", code: codeOf(thrown) });
    }
  }, [readPanel]);

  const loadList = useCallback(
    async (kind: "driver" | "customer") => {
      setList({ kind: "loading" });
      try {
        setList({
          kind: "ready",
          items: toReferralItems(await readReferrals(kind, REFERRALS_LIMIT)),
        });
      } catch {
        setList({ kind: "failed" });
      }
    },
    [readReferrals],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (panel.kind === "ready") void loadList(tab);
  }, [panel.kind, tab, loadList]);

  const copy = useCallback((key: string, url: string) => {
    const done = () => {
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1600);
    };
    if (navigator.clipboard?.writeText !== undefined) {
      navigator.clipboard.writeText(url).then(done, done);
      return;
    }
    done();
  }, []);

  if (panel.kind === "loading") {
    return (
      <section
        className="dref"
        aria-labelledby={showTitle ? `${formId}-title` : undefined}
        aria-busy="true"
      >
        {showTitle ? (
          <h1 id={`${formId}-title`} className="dref__title">
            {t("driver.referrals.title")}
          </h1>
        ) : null}
        <p className="dref__loading">{t("driver.referrals.loading")}</p>
      </section>
    );
  }

  if (panel.kind === "failed") {
    return (
      <section className="dref" aria-labelledby={showTitle ? `${formId}-title` : undefined}>
        {showTitle ? (
          <h1 id={`${formId}-title`} className="dref__title">
            {t("driver.referrals.title")}
          </h1>
        ) : null}
        <EmptyState title={t("driver.referrals.failed")} body={t(referralErrorKey(panel.code))} />
        {isRetryableReferralError(panel.code) ? (
          <button type="button" className="dref__retry" onClick={() => void load()}>
            {t("driver.referrals.retry")}
          </button>
        ) : null}
        {onBack === undefined ? null : (
          <button type="button" className="dref__back" onClick={onBack}>
            {t("driver.referrals.back")}
          </button>
        )}
      </section>
    );
  }

  const model = panel.panel;

  return (
    <section className="dref" aria-labelledby={showTitle ? `${formId}-title` : undefined}>
      {showTitle ? (
        <h1 id={`${formId}-title`} className="dref__title">
          {t("driver.referrals.title")}
        </h1>
      ) : null}

      <div className="dref__code">
        <span className="dref__code-label">{t("driver.referrals.code.label")}</span>
        <bdi className="dref__code-value" dir="ltr">
          {model.code}
        </bdi>
        <button type="button" className="dref__copy" onClick={() => copy("code", model.code)}>
          {copied === "code" ? t("driver.referrals.copy.done") : t("driver.referrals.copy.label")}
        </button>
      </div>

      <p className="dref__note">{t("driver.referrals.rules.note")}</p>

      <div className="dref__links">
        <p className="dref__section">{t("driver.referrals.links.label")}</p>
        {model.links.map((link) => (
          <div key={link.key} className="dref__link">
            <div className="dref__link-meta">
              <small>{t(`driver.referrals.links.${link.key}`)}</small>
              <span dir="ltr">{link.url}</span>
            </div>
            <button type="button" className="dref__copy" onClick={() => copy(link.key, link.url)}>
              {copied === link.key
                ? t("driver.referrals.copy.done")
                : t("driver.referrals.copy.label")}
            </button>
          </div>
        ))}
      </div>

      <div className="dref__stats">
        <p className="dref__section">{t("driver.referrals.stats.label")}</p>
        <div className="dref__stats-grid">
          <div className="dref__stat">
            <b>{model.uniqueVisitors}</b>
            <span>{t("driver.referrals.stats.uniqueVisitors")}</span>
          </div>
          <div className="dref__stat">
            <b>{model.registrations}</b>
            <span>{t("driver.referrals.stats.registrations")}</span>
          </div>
          <div className="dref__stat">
            <b>{model.qualifiedDrivers}</b>
            <span>{t("driver.referrals.stats.qualifiedDrivers")}</span>
          </div>
          <div className="dref__stat">
            <b>{model.qualifiedCustomers}</b>
            <span>{t("driver.referrals.stats.qualifiedCustomers")}</span>
          </div>
        </div>
      </div>

      <div className="dref__ledger">
        <p className="dref__section">{t("driver.referrals.ledger.label")}</p>
        <p className="dref__ledger-line">
          {t("driver.referrals.ledger.pending").replace(
            "{amount}",
            model.ledgerPending.toLocaleString("ar-SA", { maximumFractionDigits: 2 }),
          )}
        </p>
        <p className="dref__ledger-line">
          {t("driver.referrals.ledger.approved").replace(
            "{amount}",
            (model.ledgerApproved + model.ledgerPaid).toLocaleString("ar-SA", {
              maximumFractionDigits: 2,
            }),
          )}
        </p>
        <p className="dref__note">
          {model.isDriverPartner
            ? t("driver.referrals.ledger.hold.driver")
            : t("driver.referrals.ledger.hold.independent")}
        </p>
      </div>

      <div className="dref__list">
        <p className="dref__section">{t("driver.referrals.list.label")}</p>
        <div className="dref__tabs">
          <button
            type="button"
            aria-pressed={tab === "driver"}
            className="dref__tab"
            onClick={() => setTab("driver")}
          >
            {t("driver.referrals.list.drivers")}
          </button>
          <button
            type="button"
            aria-pressed={tab === "customer"}
            className="dref__tab"
            onClick={() => setTab("customer")}
          >
            {t("driver.referrals.list.customers")}
          </button>
        </div>
        {list.kind === "loading" ? (
          <p className="dref__loading">{t("driver.referrals.list.loading")}</p>
        ) : null}
        {list.kind === "failed" ? (
          <p className="dref__error">{t("driver.referrals.list.failed")}</p>
        ) : null}
        {list.kind === "ready" && list.items.length === 0 ? (
          <p className="dref__empty">{t("driver.referrals.list.empty")}</p>
        ) : null}
        {list.kind === "ready" && list.items.length > 0 ? (
          <ul className="dref__items">
            {list.items.map((item) => (
              <li key={`${item.displayName}-${item.attributedAt}`} className="dref__item">
                <span className="dref__item-name">{item.displayName}</span>
                <span className={item.qualified ? "dref__badge dref__badge--ok" : "dref__badge"}>
                  {item.qualified
                    ? t("driver.referrals.list.qualified")
                    : t("driver.referrals.list.progress")
                        .replace("{done}", String(item.completedOrders))
                        .replace("{need}", String(item.requiredOrders))}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {onBack === undefined ? null : (
        <button type="button" className="dref__back" onClick={onBack}>
          {t("driver.referrals.back")}
        </button>
      )}
    </section>
  );
}
