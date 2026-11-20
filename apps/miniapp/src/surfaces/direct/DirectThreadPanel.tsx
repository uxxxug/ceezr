/**
 * `WR-55` (ADR 0317) — غرفةُ المحادثةِ المباشرةِ بينَ الراكبِ والسائق، مشترَكةٌ بينَ السطحين.
 *
 * بطاقةُ الطرفِ الآخر، وسببُ الإقفالِ إن وُجد (حكمُ الخادم لا تخمينُ الواجهة)، والمحادثةُ نفسُها
 * (`OrderChat` فوقَ `/v1/direct/*`: نصٌّ وموقعٌ واتّصالٌ، بلا وسائط)، ثمَّ إعداداتُ العلاقة.
 * الحالُ تُحدَّثُ من كلِّ لقطةِ محادثة (`onSnapshot`) فلا تبقى إعداداتٌ قديمةٌ على الشاشة.
 */

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Glyph } from "../../system/ui/icons.tsx";
import { OrderChat, type OrderChatLabels } from "../chat/OrderChat.tsx";
import {
  type CallApi,
  type ChatApi,
  type ChatSnapshot,
  type DirectThreadView,
  directCallApi,
  directChatApi,
} from "../chat/order-chat-client.ts";
import { DirectSwitch } from "./DirectSwitch.tsx";
import { type DirectSetting, setDirectSetting } from "./direct-api.ts";
import { initialOf } from "./direct-view.ts";

export interface DirectSettingRow {
  readonly setting: DirectSetting;
  readonly label: string;
  readonly hint: string;
  readonly checked: boolean;
}

export interface DirectThreadPanelProps {
  readonly threadId: string;
  readonly name: string | null;
  readonly unnamed: string;
  readonly meta: string | null;
  readonly favorite: boolean;
  readonly favoriteBadge: string;
  readonly state: DirectThreadView | null;
  readonly chatLabels: OrderChatLabels;
  /** سطرُ رأسِ المحادثة (متاحٌ/غيرُ متوفّر…) من الحال. */
  readonly headStatus: (state: DirectThreadView | null) => string;
  /** نصُّ الإقفالِ بسببِه؛ `null` ⇒ الحالُ قابلةٌ للكتابة. */
  readonly lockText: (state: DirectThreadView) => string | null;
  readonly settings: (state: DirectThreadView) => readonly DirectSettingRow[];
  readonly settingsTitle: string;
  readonly settingFailed: string;
  /** حالُ العلاقةِ واسمُ الطرفِ الآخرِ كما في آخرِ لقطة (الاسمُ `undefined` ⇒ لم يتغيّر). */
  readonly onState: (state: DirectThreadView, counterpartName?: string | null) => void;
  readonly initiallyOpen?: boolean;
  readonly footer?: ReactNode;
  readonly api?: ChatApi;
  readonly callApi?: CallApi;
  readonly save?: typeof setDirectSetting;
}

export function DirectThreadPanel({
  threadId,
  name,
  unnamed,
  meta,
  favorite,
  favoriteBadge,
  state,
  chatLabels,
  headStatus,
  lockText,
  settings,
  settingsTitle,
  settingFailed,
  onState,
  initiallyOpen = false,
  footer,
  api = directChatApi,
  callApi = directCallApi,
  save = setDirectSetting,
}: DirectThreadPanelProps) {
  const [busy, setBusy] = useState<DirectSetting | null>(null);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);
  const onStateRef = useRef(onState);
  onStateRef.current = onState;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const onSnapshot = useCallback((snapshot: ChatSnapshot) => {
    if (snapshot.direct !== null)
      onStateRef.current(snapshot.direct, snapshot.counterpartFirstName);
  }, []);

  const toggle = useCallback(
    async (row: DirectSettingRow) => {
      if (busy !== null) return;
      setBusy(row.setting);
      setFailed(false);
      try {
        const next = await save(threadId, row.setting, !row.checked);
        if (!mounted.current) return;
        if (next === null) setFailed(true);
        else onStateRef.current(next);
      } catch {
        if (mounted.current) setFailed(true);
      } finally {
        if (mounted.current) setBusy(null);
      }
    },
    [busy, save, threadId],
  );

  const initial = initialOf(name);
  const lock = state === null ? null : lockText(state);
  const rows = state === null ? [] : settings(state);

  return (
    <section className="dc">
      <div className="dc__card">
        <span className="dc__avatar" aria-hidden="true">
          {initial ?? <Glyph name="account" className="dc__avatar-icon" />}
        </span>
        <span className="dc__card-text">
          <span className="dc__name">{name ?? unnamed}</span>
          {meta === null ? null : <span className="dc__meta">{meta}</span>}
        </span>
        {favorite ? (
          <span className="dc__badge">
            <Glyph name="heart" className="dc__badge-icon" />
            {favoriteBadge}
          </span>
        ) : null}
      </div>

      {lock === null ? null : (
        <p className="dc__lock" role="status">
          {lock}
        </p>
      )}

      <div className="dc__chat">
        <OrderChat
          orderId={threadId}
          api={api}
          callApi={callApi}
          labels={chatLabels}
          statusText={headStatus(state)}
          headStatus={headStatus(state)}
          {...(lock === null ? {} : { closedText: lock })}
          initiallyOpen={initiallyOpen}
          onSnapshot={onSnapshot}
        />
      </div>

      {rows.length === 0 ? null : (
        <div className="dc__settings">
          <h3 className="dc__settings-title">{settingsTitle}</h3>
          {rows.map((row) => (
            <DirectSwitch
              key={row.setting}
              id={`dc-${row.setting}`}
              label={row.label}
              hint={row.hint}
              checked={row.checked}
              busy={busy === row.setting}
              onToggle={() => void toggle(row)}
            />
          ))}
          {failed ? (
            <p className="dc__error" role="alert">
              {settingFailed}
            </p>
          ) : null}
        </div>
      )}

      {footer}
    </section>
  );
}
