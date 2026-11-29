/**
 * الغرض: حاجزُ عزلِ رموزِ «شبكة وصلة» (WR-60 · ADR 0323) — شرطُ الحزمةِ الإلزاميُّ
 *   (`Specs/Implementation-Notes.md` §1): لا تُحقَنُ أنماطُ الشبكةِ في `global.css` القديم.
 * الحالة: اختبار فعلي.
 * ينتمي إلى: apps/miniapp/src/styles/wasla-network
 */

import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import tokens from "./tokens.json";

const DIR = "apps/miniapp/src/styles/wasla-network";
const CSS = readFileSync(join(DIR, "tokens.css"), "utf8");
const GLOBAL = readFileSync("apps/miniapp/src/styles/global.css", "utf8");

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function kebab(s: string): string {
  return s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function leaves(node: Record<string, unknown>, path: string[] = []): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith("$") || (path.length === 0 && k === "meta")) continue;
    const next = [...path, kebab(k)];
    if (typeof v === "object" && v !== null)
      out.push(...leaves(v as Record<string, unknown>, next));
    else out.push([`--wn-${next.join("-")}`, String(v)]);
  }
  return out;
}

function declared(css: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of withoutComments(css).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(m[1] as string, (m[2] as string).trim());
  }
  return map;
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

describe("رموزُ شبكةِ وصلة: التطابقُ مع tokens.json", () => {
  it("كلُّ ورقةٍ في tokens.json متغيّرٌ بالقيمةِ نفسِها، ولا متغيّرَ زائد", () => {
    const expected = leaves(tokens as Record<string, unknown>);
    const actual = declared(CSS);
    expect(expected.length).toBeGreaterThan(30);
    expect([...actual.keys()].sort()).toEqual(expected.map(([k]) => k).sort());
    for (const [name, value] of expected) expect(actual.get(name)).toBe(value);
  });

  it("الحزمةُ 2.1.0 والقرارُ الخيارُ A", () => {
    expect(tokens.meta.version).toBe("2.1.0");
    expect(tokens.meta.navigationDecision).toContain("Option A");
  });
});

describe("رموزُ شبكةِ وصلة: العزل", () => {
  const body = withoutComments(CSS);

  it("كلُّ متغيّرٍ بالبادئةِ `--wn-`", () => {
    for (const name of declared(CSS).keys()) expect(name.startsWith("--wn-")).toBe(true);
  });

  it("محصورٌ في `[data-wasla-network]`: لا `:root` ولا `*` ولا `body` ولا `html`", () => {
    const selectors = [...body.matchAll(/([^{}]+)\{/g)].map((m) => (m[1] as string).trim());
    expect(selectors).toEqual([":where([data-wasla-network])"]);
    expect(body).not.toMatch(/:root|(^|[\s,}])\*|\bbody\b|\bhtml\b/);
  });

  it("لا `@import` ولا خطَّ بعيدًا ولا `url(` (أصلٌ واحدٌ للأصول)", () => {
    expect(body).not.toMatch(/@import|url\(|fonts\.googleapis|@font-face/);
  });

  it("`global.css` لا يذكرُ رموزَ الشبكةِ ولا حاويتَها ولا يستوردُها", () => {
    expect(GLOBAL).not.toMatch(/--wn-|data-wasla-network|wasla-network/);
  });

  it("لا يُستورَدُ في المرحلة 0 من أيِّ ملفِّ شِفرةٍ في التطبيق", () => {
    const importers = filesUnder("apps/miniapp/src")
      .filter((p) => /\.(ts|tsx|css)$/.test(p) && !p.startsWith(DIR))
      .filter((p) => readFileSync(p, "utf8").includes("wasla-network/tokens"));
    expect(importers).toEqual([]);
  });
});
