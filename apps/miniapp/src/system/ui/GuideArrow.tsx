/**
 * الغرض: سهمُ «الخطوةِ التالية» — البند `WR-44`. بعدَ أن يُنجِزَ الراكبُ خطوةً يظهرُ سهمٌ
 *   متحرّكٌ فوقَ الزرِّ أو الحقلِ المطلوبِ التالي معَ سطرٍ يقولُ ماذا يفعل، وحلقةٌ نابضةٌ حولَه.
 *   ويبقى ظاهراً حتّى يصلَ إليه الراكبُ ويضغطَه (أي حتّى تتغيّرَ الخطوةُ). وإن كانَ الهدفُ
 *   خارجَ الشاشةِ ظهرَ شريطٌ عائمٌ أسفلَها «الخطوة التالية: …» يأخذُه إليه بلمسةٍ.
 * الحالة: منفّذ فعلياً — البند `WR-44`.
 * ينتمي إلى: apps/miniapp/src/system/ui
 * يُستخدم من: `HomeScreen` و`DestinationScreen` و`QuoteScreen` (`RequestForm`) و`MapPinPicker`.
 *
 * قراراتٌ:
 *   ١) الغلافُ يُرسَمُ **دائماً** ويتغيّرُ صنفُه وحدَه: لو أُضيفَ الغلافُ وأُزيلَ لَأُعيدَ تركيبُ
 *      الحقلِ المُغلَّفِ وضاعَ تركيزُ الكتابةِ فيه.
 *   ٢) التمريرُ إلى الهدفِ عندَ **ظهورِ** السهمِ وحدَه (`scrollOnShow`)، لا عندَ كلِّ رسمٍ —
 *      ولا يُمرَّرُ إلى حقلٍ يكتبُ فيه الراكبُ أصلاً.
 *   ٣) `prefers-reduced-motion`: السهمُ ثابتٌ بلا قفزٍ والتمريرُ فوريٌّ (القاعدةُ في `global.css`).
 *   ٤) لا نصَّ ثابتاً ههنا: السطرُ يأتي مُترجَماً من الشاشةِ (القسم 9.11).
 */

import { type ReactNode, useEffect, useRef, useState } from "react";

export interface GuideArrowProps {
  /** هل هذا الهدفُ هوَ الخطوةُ التاليةُ الآن؟ */
  readonly active: boolean;
  /** ما يُقالُ للراكبِ فوقَ السهمِ — مُترجَمٌ سلفاً. */
  readonly label: string;
  /** نصُّ الشريطِ العائمِ حينَ يكونُ الهدفُ خارجَ الشاشةِ — مُترجَمٌ سلفاً. */
  readonly jumpLabel?: string;
  /** يُمرَّرُ الهدفُ إلى وسطِ الشاشةِ حينَ يصيرُ خطوةً تاليةً. */
  readonly scrollOnShow?: boolean;
  readonly children: ReactNode;
}

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function scrollToTarget(element: HTMLElement | null): void {
  if (element === null || typeof element.scrollIntoView !== "function") return;
  element.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
}

export function GuideArrow({
  active,
  label,
  jumpLabel,
  scrollOnShow = true,
  children,
}: GuideArrowProps) {
  const wrapper = useRef<HTMLDivElement | null>(null);
  const [offscreen, setOffscreen] = useState(false);
  const wasActive = useRef(false);

  useEffect(() => {
    if (active && !wasActive.current && scrollOnShow) scrollToTarget(wrapper.current);
    wasActive.current = active;
  }, [active, scrollOnShow]);

  useEffect(() => {
    if (!active) {
      setOffscreen(false);
      return;
    }
    const element = wrapper.current;
    if (element === null || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry !== undefined) setOffscreen(!entry.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [active]);

  return (
    <div ref={wrapper} className={`guide${active ? " guide--on" : ""}`} data-guide={active}>
      {active ? (
        <p className="guide__cue" role="status">
          <span className="guide__label">{label}</span>
          <svg
            className="guide__arrow"
            viewBox="0 0 24 24"
            width="28"
            height="28"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M12 3v15M5 12l7 7 7-7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </p>
      ) : null}
      {children}
      {active && offscreen ? (
        <button
          type="button"
          className="guide__jump"
          onClick={() => scrollToTarget(wrapper.current)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path
              d="M12 4v14M6 12l6 6 6-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{jumpLabel ?? label}</span>
        </button>
      ) : null}
    </div>
  );
}
