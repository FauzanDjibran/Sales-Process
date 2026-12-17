"use server";

import { revalidatePath } from "next/cache";
import { authorizeAction } from "@/lib/erp/auth";
import { isAccessDenied } from "@/lib/erp/auth-errors";
import { executeClosing } from "@/lib/erp/closing";
import { uncostedPeriodRefusal } from "@/lib/erp/production-close";
import { unclosedMakloonPeriodRefusal } from "@/lib/erp/makloon-close";

/**
 * Closing a fiscal year.
 *
 * The rules live in `closing.ts` rather than here, for the reason every other
 * write path in the application does: an action resolves its caller from a
 * session cookie, which a test process does not have, so a rule written here
 * could only be exercised through the screen. `executeClosing` re-runs every
 * blocking check itself before it writes anything — the checklist the user read
 * is not trusted to still be true.
 *
 * There is deliberately **no** matching "reopen". A close posts a journal, and
 * a posted journal is never reversed (CLAUDE.md §12), so undoing one would mean
 * writing the one kind of entry this application refuses.
 */
export type CloseYearResult =
  | {
      ok: true;
      message: string;
      journalNo: string | null;
      openingNo: string | null;
      yearClosed: boolean;
    }
  | { ok: false; message: string };

export async function closeFiscalYear(
  fiscalYearId: number
): Promise<CloseYearResult> {
  let actorId: number;
  try {
    const actor = await authorizeAction("FISCAL_YEAR_CLOSE");
    actorId = actor.user.id;
  } catch (error) {
    if (isAccessDenied(error)) return { ok: false, message: error.message };
    throw error;
  }

  // A year with production does not close before every period of it is costed (R28).
  const uncosted = await uncostedPeriodRefusal(fiscalYearId);
  if (uncosted) return { ok: false, message: `Tahun buku belum dapat ditutup: ${uncosted}` };
  // Nor before every period of it with Makloon activity is closed HPP Makloon (Makloon-Plan.md step 5).
  const unclosed = await unclosedMakloonPeriodRefusal(fiscalYearId);
  if (unclosed) return { ok: false, message: `Tahun buku belum dapat ditutup: ${unclosed}` };

  const result = await executeClosing(fiscalYearId, actorId);
  if (!result.ok) return { ok: false, message: result.error };

  revalidatePath("/accounting/closing");
  revalidatePath("/accounting/fiscal-year");
  revalidatePath(`/accounting/fiscal-year/${fiscalYearId}`);
  revalidatePath("/accounting/opening-balance");
  revalidatePath("/accounting/journal");
  revalidatePath("/dashboard");

  return {
    ok: true,
    message: "Tahun buku ditutup",
    journalNo: result.journalNo,
    openingNo: result.openingNo,
    yearClosed: result.yearClosed,
  };
}
