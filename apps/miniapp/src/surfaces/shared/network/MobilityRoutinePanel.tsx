/**
 * الغرض: «رحلاتُ دائرتي المتكرّرة» في «شبكتي» — تأكيدُ الصباحِ للمالك، وتأكيدُ السائقِ واعتذارُه الطارئ،
 *   وبديلُ Wasla Move ليومٍ سُلِّم، وإيقافُ الجدولِ واستئنافُه وإنهاؤه، والتوابعُ المُدارون، وما أُشاهدُه
 *   اليومَ في نافذتِه — WR-66 (ADR 0328).
 * الحالة: منفّذ فعلياً (إنشاءُ الجدولِ من الواجهةِ باختيارِ الالتقاطِ والوجهةِ على الخريطةِ بندٌ مفتوح
 *   في `docs/trust-network/HANDOFF_STATE.md`؛ الأمرُ نفسُه جاهزٌ في الخادم).
 * ينتمي إلى: apps/miniapp/src/surfaces/shared/network (حزمةُ `wasla-network` المؤجَّلة)
 * يُستخدم من: شاشتَي «شبكتي» للراكبِ والسائق، بعدَ «شبكة الثقة».
 *
 * الأزرارُ تُعرَضُ بحسبِ الدورِ والحالةِ كما يقولُها الخادم، والحكمُ الأخيرُ له: رفضٌ يصلُ رمزًا من
 * القائمةِ المغلقةِ فيُعرَضُ ثمَّ تُعادُ القراءة.
 */

import "../../../../../../packages/shared/i18n/miniapp/ar-parts/wasla-network.ts";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { MiniAppLanguage } from "../../../../../../packages/shared/i18n/miniapp/core.ts";
import {
  MINIAPP_DEFAULT_LANGUAGE,
  miniAppTranslator,
} from "../../../../../../packages/shared/i18n/miniapp/core.ts";
import {
  MOBILITY_API,
  type MobilityApi,
  type MobilityCommand,
  type MobilityOutcome,
  type MobilityOverview,
  type MobilityRoutine,
  type MoveIntent,
} from "./mobility-api.ts";
import type { NetworkFailure } from "./network-api.ts";

type Translate = ReturnType<typeof miniAppTranslator>;
type Act = (command: MobilityCommand) => void;

export const MOBILITY_REASON_MAX = 140;
export const DEPENDENT_NAME_MAX = 40;

function timeOf(iso: string, language: MiniAppLanguage): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(language, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Riyadh",
  }).format(date);
}

export function mobilityMessageKey(outcome: MobilityOutcome): string | null {
  if (outcome.kind === "done") return null;
  if (outcome.kind === "rejected") return `network.mobility.rejected.${outcome.reason}`;
  return outcome.failure === "rate_limited"
    ? "network.mobility.failed.rate"
    : "network.mobility.failed.generic";
}

function ReasonForm({
  label,
  submit,
  busy,
  t,
}: {
  readonly label: string;
  readonly submit: (reason: string) => void;
  readonly busy: boolean;
  readonly t: Translate;
}) {
  const [reason, setReason] = useState("");
  const trimmed = reason.trim();
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (trimmed.length > 0) submit(trimmed);
  };
  return (
    <form className="wn__field" onSubmit={onSubmit}>
      <label className="wn__label">
        {t("network.mobility.reason.label")}
        <input
          className="wn__input"
          value={reason}
          maxLength={MOBILITY_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <button
        type="submit"
        className="wn__btn wn__btn--danger"
        disabled={busy || trimmed.length === 0}
      >
        {label}
      </button>
    </form>
  );
}

function MoveFallback({
  dayId,
  api,
  t,
}: {
  readonly dayId: string;
  readonly api: Pick<MobilityApi, "moveIntent">;
  readonly t: Translate;
}) {
  const [intent, setIntent] = useState<MoveIntent | "loading" | "failed" | null>(null);
  const open = () => {
    setIntent("loading");
    void api.moveIntent(dayId).then((result) => setIntent(result.ok ? result.value : "failed"));
  };
  if (intent === null || intent === "loading")
    return (
      <button
        type="button"
        className="wn__btn wn__btn--primary"
        disabled={intent === "loading"}
        onClick={open}
      >
        {t("network.mobility.move.open")}
      </button>
    );
  if (intent === "failed")
    return <p className="wn__notice wn__notice--warn">{t("network.mobility.failed.generic")}</p>;
  return (
    <div className="wn__notice" data-mobility-move="">
      <p className="wn__hint">
        {t("network.mobility.move.route")} <bdi>{intent.pickup.label}</bdi> ←{" "}
        <bdi>{intent.dropoff.label}</bdi>
      </p>
      <p className="wn__meta">{t("network.mobility.move.next")}</p>
    </div>
  );
}

function RoutineCard({
  routine,
  act,
  busy,
  api,
  language,
  t,
}: {
  readonly routine: MobilityRoutine;
  readonly act: Act;
  readonly busy: boolean;
  readonly api: Pick<MobilityApi, "moveIntent">;
  readonly language: MiniAppLanguage;
  readonly t: Translate;
}) {
  const day = routine.today;
  const owner = routine.role === "owner";
  const state = day?.state ?? null;
  return (
    <li className="wn__circle" data-mobility-routine={routine.routineId}>
      <div className="wn__row">
        <bdi className="wn__name">{routine.label}</bdi>
        <span className="wn__badge">{t(`network.mobility.role.${routine.role}`)}</span>
      </div>
      <p className="wn__meta">
        {t("network.mobility.time")} <bdi>{routine.pickupTime}</bdi>
        {" · "}
        {owner
          ? `${t("network.mobility.driver")} ${routine.driverFirstName ?? t("network.preview.noName")}`
          : `${t("network.mobility.passengers")} ${routine.passengers.join("، ")}`}
      </p>
      {routine.status === "paused" ? (
        <p className="wn__hint">{t("network.mobility.paused")}</p>
      ) : day === null ? (
        <p className="wn__hint">{t("network.mobility.noDayToday")}</p>
      ) : (
        <>
          <p className="wn__hint" data-mobility-state={day.state}>
            {t(`network.mobility.state.${day.state}`)} ·{" "}
            <bdi>{timeOf(day.windowStart, language)}</bdi>
          </p>
          {day.reason === null ? null : (
            <p className="wn__meta">
              {t("network.mobility.reason.shown")} <bdi>{day.reason}</bdi>
            </p>
          )}
          <div className="wn__actions">
            {owner && state === "CHECKIN_OPEN" && day.present === null ? (
              <>
                <button
                  type="button"
                  className="wn__btn wn__btn--primary"
                  disabled={busy}
                  onClick={() => act({ command: "day.checkin", day_id: day.dayId, present: true })}
                >
                  {t("network.mobility.checkin.present")}
                </button>
                <button
                  type="button"
                  className="wn__btn"
                  disabled={busy}
                  onClick={() => act({ command: "day.checkin", day_id: day.dayId, present: false })}
                >
                  {t("network.mobility.checkin.absent")}
                </button>
              </>
            ) : null}
            {!owner && state === "CHECKIN_OPEN" && day.present === true ? (
              <button
                type="button"
                className="wn__btn wn__btn--primary"
                disabled={busy}
                onClick={() => act({ command: "day.confirm", day_id: day.dayId })}
              >
                {t("network.mobility.driver.confirm")}
              </button>
            ) : null}
            {(!owner && state === "DRIVER_CONFIRMED") ||
            (owner && state === "HANDED_OFF_TO_MOVE") ? (
              <button
                type="button"
                className="wn__btn"
                disabled={busy}
                onClick={() => act({ command: "day.complete", day_id: day.dayId })}
              >
                {t("network.mobility.complete")}
              </button>
            ) : null}
          </div>
          {owner && state === "HANDED_OFF_TO_MOVE" ? (
            <MoveFallback dayId={day.dayId} api={api} t={t} />
          ) : null}
          {!owner && (state === "CHECKIN_OPEN" || state === "DRIVER_CONFIRMED") ? (
            <ReasonForm
              label={t("network.mobility.driver.apologize")}
              busy={busy}
              t={t}
              submit={(reason) => act({ command: "day.apologize", day_id: day.dayId, reason })}
            />
          ) : null}
          {owner &&
          state !== null &&
          ["SCHEDULED", "CHECKIN_OPEN", "DRIVER_CONFIRMED"].includes(state) ? (
            <ReasonForm
              label={t("network.mobility.cancel")}
              busy={busy}
              t={t}
              submit={(reason) => act({ command: "day.cancel", day_id: day.dayId, reason })}
            />
          ) : null}
        </>
      )}
      {owner ? (
        <div className="wn__actions">
          <button
            type="button"
            className="wn__btn"
            disabled={busy}
            onClick={() =>
              act({
                command: routine.status === "paused" ? "routine.resume" : "routine.pause",
                routine_id: routine.routineId,
              })
            }
          >
            {t(routine.status === "paused" ? "network.mobility.resume" : "network.mobility.pause")}
          </button>
          <button
            type="button"
            className="wn__btn wn__btn--danger"
            disabled={busy}
            onClick={() => act({ command: "routine.end", routine_id: routine.routineId })}
          >
            {t("network.mobility.end")}
          </button>
        </div>
      ) : null}
    </li>
  );
}

export type MobilityState =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly failure: NetworkFailure }
  | { readonly kind: "ready"; readonly overview: MobilityOverview };

export interface MobilityRoutinePanelProps {
  readonly language?: MiniAppLanguage;
  /** للاختبار — الافتراضُ العقدُ القائم. */
  readonly api?: MobilityApi;
}

export function MobilityRoutinePanel({
  language = MINIAPP_DEFAULT_LANGUAGE,
  api = MOBILITY_API,
}: MobilityRoutinePanelProps) {
  const t = miniAppTranslator(language);
  const [state, setState] = useState<MobilityState>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [name, setName] = useState("");
  const mounted = useRef(true);
  const issued = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(() => {
    const ticket = ++issued.current;
    void api.overview().then((result) => {
      if (!mounted.current || ticket !== issued.current) return;
      setState(
        result.ok
          ? { kind: "ready", overview: result.value }
          : { kind: "failed", failure: result.failure },
      );
    });
  }, [api]);
  useEffect(load, [load]);

  const act: Act = (command) => {
    setBusy(true);
    setMessage(null);
    void api.command(command).then((outcome) => {
      if (!mounted.current) return;
      setBusy(false);
      const key = mobilityMessageKey(outcome);
      setMessage(key === null ? null : t(key));
      if (outcome.kind === "done" && command.command === "dependent.add") setName("");
      load();
    });
  };

  return (
    <MobilityView
      state={state}
      busy={busy}
      message={message}
      name={name}
      setName={setName}
      act={act}
      onRetry={load}
      api={api}
      language={language}
    />
  );
}

export interface MobilityViewProps {
  readonly state: MobilityState;
  readonly busy: boolean;
  readonly message: string | null;
  readonly name: string;
  readonly setName: (value: string) => void;
  readonly act: Act;
  readonly onRetry: () => void;
  readonly api: Pick<MobilityApi, "moveIntent">;
  readonly language: MiniAppLanguage;
}

/** الرسمُ وحدَه — يُختبَرُ بلا DOM (`renderToStaticMarkup`). */
export function MobilityView({
  state,
  busy,
  message,
  name,
  setName,
  act,
  onRetry,
  api,
  language,
}: MobilityViewProps) {
  const t = miniAppTranslator(language);
  const addDependent = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length > 0) act({ command: "dependent.add", first_name: trimmed });
  };

  return (
    <section
      className="wn__section wn__section--card"
      aria-label={t("network.mobility.title")}
      data-network-section="mobility"
    >
      <h2 className="wn__title">{t("network.mobility.title")}</h2>
      <p className="wn__hint">{t("network.mobility.hint")}</p>
      <p className="wn__live" aria-live="polite">
        {message ?? ""}
      </p>
      {message === null ? null : <p className="wn__notice wn__notice--warn">{message}</p>}
      {state.kind === "loading" ? (
        <p className="wn__hint">{t("network.mobility.loading")}</p>
      ) : state.kind === "failed" ? (
        <div className="wn__notice wn__notice--warn">
          <p className="wn__hint">
            {t(
              state.failure === "rate_limited"
                ? "network.mobility.failed.rate"
                : "network.mobility.failed.generic",
            )}
          </p>
          <button type="button" className="wn__btn" onClick={onRetry}>
            {t("network.mobility.retry")}
          </button>
        </div>
      ) : (
        <>
          {state.overview.watching.length === 0 ? null : (
            <section className="wn__group" data-mobility-group="watching">
              <h3 className="wn__layer-title">{t("network.mobility.watching")}</h3>
              <ul className="wn__list">
                {state.overview.watching.map((w) => (
                  <li key={`${w.windowStart}-${w.ownerFirstName ?? ""}`} className="wn__row">
                    <bdi>{w.ownerFirstName ?? t("network.preview.noName")}</bdi>
                    <span className="wn__badge">{t(`network.mobility.state.${w.state}`)}</span>
                    <bdi className="wn__meta">{timeOf(w.windowStart, language)}</bdi>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="wn__group" data-mobility-group="routines">
            <h3 className="wn__layer-title">{t("network.mobility.routines")}</h3>
            {state.overview.routines.length === 0 ? (
              <p className="wn__hint">{t("network.mobility.routines.empty")}</p>
            ) : (
              <ul className="wn__list">
                {state.overview.routines.map((r) => (
                  <RoutineCard
                    key={r.routineId}
                    routine={r}
                    act={act}
                    busy={busy}
                    api={api}
                    language={language}
                    t={t}
                  />
                ))}
              </ul>
            )}
          </section>
          <section className="wn__group" data-mobility-group="dependents">
            <h3 className="wn__layer-title">{t("network.mobility.dependents")}</h3>
            <p className="wn__meta">{t("network.mobility.dependents.hint")}</p>
            {state.overview.dependents.length === 0 ? null : (
              <ul className="wn__list">
                {state.overview.dependents.map((d) => (
                  <li key={d.id} className="wn__row">
                    <bdi>{d.firstName}</bdi>
                    <button
                      type="button"
                      className="wn__btn wn__btn--link"
                      disabled={busy}
                      onClick={() => act({ command: "dependent.remove", dependent_id: d.id })}
                    >
                      {t("network.mobility.dependents.remove")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form className="wn__field" onSubmit={addDependent}>
              <label className="wn__label">
                {t("network.mobility.dependents.name")}
                <input
                  className="wn__input"
                  value={name}
                  maxLength={DEPENDENT_NAME_MAX}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button type="submit" className="wn__btn" disabled={busy || name.trim().length === 0}>
                {t("network.mobility.dependents.add")}
              </button>
            </form>
          </section>
        </>
      )}
    </section>
  );
}
