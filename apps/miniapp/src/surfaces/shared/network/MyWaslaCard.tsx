/**
 * الغرض: «بطاقة وصلة» (Screen 01) — مشتركةٌ للراكبِ والسائق: رمزُ QR الموقَّعُ، ورمزُ وصلة النصّيُّ
 *   بنسخِه، وتدويرُ QR بتأكيدٍ صريح — WR-62 (ADR 0325).
 * الحالة: منفّذ فعلياً.
 * ينتمي إلى: apps/miniapp/src/surfaces/shared/network (حزمةُ `wasla-network` المؤجَّلة)
 * يُستخدم من: `rider/network/NetworkRootScreen.tsx` و`driver/network/DriverNetworkScreen.tsx`.
 *
 * - **QR يُرسَمُ عنصرَ `<svg><path>` في React** من `qrPathData` — لا `innerHTML` ولا صورةٌ بعيدة.
 * - `503 WASLA_QR_UNAVAILABLE` ⇒ لوحُ QR **مخفيٌّ** ورسالةٌ صريحة؛ لا QR فارغٌ ولا وهميّ. والرمزُ
 *   النصّيُّ لا يُعرَضُ حينئذٍ لأنَّ الخادمَ لا يُرسِله في هذا الردّ (الحكمُ قبلَ أيِّ قراءة).
 * - `429` على التدوير ⇒ رسالةٌ مهذّبةٌ والبطاقةُ القائمةُ باقيةٌ كما هي.
 */

import "../../../../../../packages/shared/i18n/miniapp/ar-parts/wasla-network.ts";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { MiniAppLanguage } from "../../../../../../packages/shared/i18n/miniapp/core.ts";
import {
  MINIAPP_DEFAULT_LANGUAGE,
  miniAppTranslator,
} from "../../../../../../packages/shared/i18n/miniapp/core.ts";
import { encodeQrText } from "../../../../../../packages/shared/qr/encoder.ts";
import {
  QR_MODULE_COLOR,
  QR_PLATE_COLOR,
  qrPathData,
  qrViewBoxSize,
} from "../../../../../../packages/shared/qr/svg.ts";
import {
  NETWORK_API,
  type NetworkApi,
  type NetworkFailure,
  type WaslaCard,
} from "./network-api.ts";

export interface MyWaslaCardProps {
  readonly language?: MiniAppLanguage;
  /** للاختبار — الافتراضُ العقودُ القائمة. */
  readonly api?: Pick<NetworkApi, "read" | "rotate">;
}

type CardState =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly failure: NetworkFailure }
  | { readonly kind: "ready"; readonly card: WaslaCard };

type RotateState = "idle" | "confirming" | "rotating" | "rotated" | "rate_limited" | "failed";

/** QR من الرمزِ الموقَّع؛ `null` إن تعذّرَ ترميزُه (رمزٌ أطولُ من الإصدار 10) فلا يُرسَمُ شيءٌ وهميّ. */
export function waslaQrPicture(
  token: string,
): { readonly size: number; readonly d: string } | null {
  const encoded = encodeQrText(token);
  if (!encoded.ok) return null;
  return { size: qrViewBoxSize(encoded.matrix), d: qrPathData(encoded.matrix) };
}

function formatDate(iso: string, language: MiniAppLanguage): string | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

export function MyWaslaCard({
  language = MINIAPP_DEFAULT_LANGUAGE,
  api = NETWORK_API,
}: MyWaslaCardProps) {
  const t = miniAppTranslator(language);
  const titleId = useId();
  const [state, setState] = useState<CardState>({ kind: "loading" });
  const [rotate, setRotate] = useState<RotateState>("idle");
  const [copied, setCopied] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(() => {
    setState({ kind: "loading" });
    void api.read().then((result) => {
      if (!mounted.current) return;
      setState(
        result.ok
          ? { kind: "ready", card: result.value }
          : { kind: "failed", failure: result.failure },
      );
    });
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const card = state.kind === "ready" ? state.card : null;
  const picture = useMemo(() => (card === null ? null : waslaQrPicture(card.qrToken)), [card]);

  const copy = useCallback(() => {
    if (card === null) return;
    const done = () => {
      if (!mounted.current) return;
      setCopied(true);
      window.setTimeout(() => {
        if (mounted.current) setCopied(false);
      }, 1600);
    };
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText !== undefined) {
      navigator.clipboard.writeText(card.waslaCode).then(done, done);
      return;
    }
    done();
  }, [card]);

  const confirmRotate = useCallback(() => {
    setRotate("rotating");
    void api.rotate().then((result) => {
      if (!mounted.current) return;
      if (result.ok) {
        setState({ kind: "ready", card: result.value });
        setRotate("rotated");
        return;
      }
      if (result.failure === "qr_unavailable") {
        setState({ kind: "failed", failure: "qr_unavailable" });
        setRotate("idle");
        return;
      }
      setRotate(result.failure === "rate_limited" ? "rate_limited" : "failed");
    });
  }, [api]);

  return (
    <section className="wn__section wn__section--card" aria-labelledby={titleId}>
      <h2 className="wn__title" id={titleId}>
        {t("network.card.title")}
      </h2>
      {state.kind === "loading" ? (
        <p className="wn__hint" aria-busy="true">
          {t("network.card.loading")}
        </p>
      ) : null}
      {state.kind === "failed" ? (
        state.failure === "qr_unavailable" ? (
          <p className="wn__notice wn__notice--warn" role="status">
            {t("network.card.qrUnavailable")}
          </p>
        ) : (
          <div className="wn__notice wn__notice--warn" role="alert">
            <p className="wn__hint">{t("network.card.failed")}</p>
            <button type="button" className="wn__btn" onClick={load}>
              {t("network.retry")}
            </button>
          </div>
        )
      ) : null}
      {card !== null ? (
        <>
          <p className="wn__hint">{t("network.card.hint")}</p>
          {picture === null ? (
            <p className="wn__notice wn__notice--warn" role="status">
              {t("network.card.qrUnavailable")}
            </p>
          ) : (
            <div className="wn__qr">
              <svg
                className="wn__qr-svg"
                viewBox={`0 0 ${picture.size} ${picture.size}`}
                role="img"
                aria-label={t("network.card.qrLabel")}
                shapeRendering="crispEdges"
              >
                <rect width={picture.size} height={picture.size} fill={QR_PLATE_COLOR} />
                <path d={picture.d} fill={QR_MODULE_COLOR} />
              </svg>
            </div>
          )}
          <p className="wn__meta">
            {t("network.card.version").replace("{version}", String(card.qrTokenVersion))}
            {card.qrRotatedAt === null
              ? null
              : (() => {
                  const date = formatDate(card.qrRotatedAt, language);
                  return date === null
                    ? null
                    : ` · ${t("network.card.rotatedAt").replace("{date}", date)}`;
                })()}
          </p>
          <div className="wn__code">
            <span className="wn__code-label">{t("network.card.codeLabel")}</span>
            <bdi className="wn__code-value" dir="ltr">
              {card.waslaCode}
            </bdi>
          </div>
          <div className="wn__actions">
            <button type="button" className="wn__btn wn__btn--primary" onClick={copy}>
              {copied ? t("network.card.copied") : t("network.card.copy")}
            </button>
            <button
              type="button"
              className="wn__btn"
              onClick={() => setRotate("confirming")}
              disabled={rotate === "confirming" || rotate === "rotating"}
            >
              {t("network.card.rotate")}
            </button>
          </div>
          <p className="wn__live" aria-live="polite">
            {copied ? t("network.card.copied") : ""}
          </p>
          {rotate === "confirming" || rotate === "rotating" ? (
            <div className="wn__confirm" role="alertdialog" aria-label={t("network.card.rotate")}>
              <p className="wn__hint">{t("network.card.rotateConfirm")}</p>
              <div className="wn__actions">
                <button
                  type="button"
                  className="wn__btn wn__btn--primary"
                  onClick={confirmRotate}
                  disabled={rotate === "rotating"}
                >
                  {t("network.card.rotateYes")}
                </button>
                <button
                  type="button"
                  className="wn__btn"
                  onClick={() => setRotate("idle")}
                  disabled={rotate === "rotating"}
                >
                  {t("network.card.rotateNo")}
                </button>
              </div>
            </div>
          ) : null}
          {rotate === "rotated" ? (
            <p className="wn__notice wn__notice--ok" role="status">
              {t("network.card.rotated")}
            </p>
          ) : null}
          {rotate === "rate_limited" ? (
            <p className="wn__notice wn__notice--warn" role="status">
              {t("network.card.rateLimited")}
            </p>
          ) : null}
          {rotate === "failed" ? (
            <p className="wn__notice wn__notice--warn" role="alert">
              {t("network.card.failed")}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
