/**
 * الغرض: `WR-39` — منفذُ القاعدةِ لدالتَي المحوِ الفوريِّ لملفّاتِ المحادثةِ
 *   (`claim_order_chat_media_purge` · `complete_order_chat_media_purge` من هجرةِ
 *   `20261104100000`). يُبنى منهُ — معَ حذفِ المخزنِ — منفذُ `mediaPurge`
 *   الذي تناديَهُ طبقةُ التطبيقِ بعدَ إتمامِ محوِ الحسابِ.
 * الحالة: منفَّذٌ فعليًّا — `WR-39`.
 * ينتمي إلى: packages/infrastructure/privacy
 * يُستخدم من: `apps/gateway/src/index.ts`
 */

import type {
  ErasureChatMediaPurgeDeps,
  ErasureChatMediaPurgeItem,
} from "../../application/privacy/erasure-media-purge.ts";
import { err } from "../../shared/result/index.ts";
import type { Sql } from "../db/client.ts";

/** منفذُ القاعدةِ: الالتقاطُ والإتمامُ — العزلُ شرطٌ في الدالتَينِ أنفسِهما. */
export function createErasureChatMediaPurgeSqlStore(sql: Sql): {
  claim: (userId: string, limit: number) => Promise<readonly ErasureChatMediaPurgeItem[]>;
  complete: (userId: string, ids: readonly string[]) => Promise<void>;
} {
  return {
    claim: async (userId, limit) => {
      const rows = await sql.unsafe<{ result: unknown }[]>(
        "select claim_order_chat_media_purge($1::uuid, $2::integer) as result",
        [userId, limit],
      );
      const raw = rows[0]?.result;
      if (!Array.isArray(raw)) return [];
      const items: ErasureChatMediaPurgeItem[] = [];
      for (const entry of raw) {
        if (typeof entry !== "object" || entry === null) continue;
        const { id, object_path: objectPath } = entry as Record<string, unknown>;
        if (typeof id !== "string" || typeof objectPath !== "string") continue;
        items.push({ id, objectPath });
      }
      return items;
    },
    complete: async (userId, ids) => {
      await sql.unsafe("select complete_order_chat_media_purge($1::uuid[], $2::uuid) as result", [
        ids as never,
        userId,
      ]);
    },
  };
}

/**
 * `WR-73` (ADR 0335) — منفذُ القاعدةِ لمحوِ ملفّاتِ المحادثةِ المباشرة (`claim_direct_chat_media_purge`
 * · `complete_direct_chat_media_purge` من `20261209120000`). العزلُ في الدالّتَين: رافعُ الملفِّ، أو
 * طرفٌ في غرفةٍ زالت بمحوِه — لا غير.
 */
export function createErasureDirectChatMediaPurgeSqlStore(sql: Sql): {
  claim: (userId: string, limit: number) => Promise<readonly ErasureChatMediaPurgeItem[]>;
  complete: (userId: string, ids: readonly string[]) => Promise<void>;
} {
  return {
    claim: async (userId, limit) => {
      const rows = await sql.unsafe<{ result: unknown }[]>(
        "select claim_direct_chat_media_purge($1::uuid, $2::integer) as result",
        [userId, limit],
      );
      const raw = rows[0]?.result;
      if (!Array.isArray(raw)) return [];
      const items: ErasureChatMediaPurgeItem[] = [];
      for (const entry of raw) {
        if (typeof entry !== "object" || entry === null) continue;
        const { id, object_path: objectPath } = entry as Record<string, unknown>;
        if (typeof id !== "string" || typeof objectPath !== "string") continue;
        items.push({ id, objectPath });
      }
      return items;
    },
    complete: async (userId, ids) => {
      await sql.unsafe("select complete_direct_chat_media_purge($1::uuid[], $2::uuid) as result", [
        ids as never,
        userId,
      ]);
    },
  };
}

/**
 * `WR-73` — محوٌ واحدٌ فوقَ مخازنَ عدّة (وسائطُ الطلبِ ثمّ المباشرة): كلُّ مخزنٍ يلتقطُ ويحذفُ
 * ويُتِمُّ صفوفَه وحدَه، والدفعةُ لا تخلطُ مساراتِ دلوَين. الترتيبُ «الملفُّ ثمّ السجلّ» محفوظٌ
 * لكلِّ دفعة؛ وفشلُ مخزنٍ لا يُتِمُّ سجلَّه فيُلتقَطُ ثانيةً.
 */
export function combineErasureChatMediaPurge(
  parts: readonly ErasureChatMediaPurgeDeps[],
): ErasureChatMediaPurgeDeps {
  // المعرّفُ ← المخزنُ الذي التقطَه في آخرِ دفعة؛ `remove` و`complete` يُوجَّهانِ به.
  let lastBatch: { part: ErasureChatMediaPurgeDeps; ids: Set<string>; paths: Set<string> } | null =
    null;
  return {
    claim: async (userId, limit) => {
      for (const part of parts) {
        const items = await part.claim(userId, limit);
        if (items.length > 0) {
          lastBatch = {
            part,
            ids: new Set(items.map((item) => item.id)),
            paths: new Set(items.map((item) => item.objectPath)),
          };
          return items;
        }
      }
      lastBatch = null;
      return [];
    },
    remove: async (paths) => {
      const batch = lastBatch;
      if (batch === null || !paths.every((path) => batch.paths.has(path))) {
        return err("BATCH_MISMATCH");
      }
      return batch.part.remove(paths);
    },
    complete: async (userId, ids) => {
      const batch = lastBatch;
      if (batch === null || !ids.every((id) => batch.ids.has(id))) return;
      await batch.part.complete(userId, ids);
    },
  };
}
