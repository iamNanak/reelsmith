import { z } from 'zod';
import { slotText, titleSlot } from '../../domain/slots.js';
import { actionsSlot } from '../../domain/steps-slot.js';

/** A cell's value, e.g. "₹18 L"; "" draws an empty cell. */
const CellText = z.union([z.literal(''), slotText(10)]);

const Row = z.strictObject({
  /** The row's name in the unnamed first column, e.g. "Rent". */
  label: slotText(16),
  /** One value per column, in column order. */
  cells: z.array(CellText),
});

export const BuildUpTableSlots = z
  .strictObject({
    title: titleSlot,
    /** Headers of the 2–3 value columns; the row labels form an unnamed first column. */
    columns: z
      .array(slotText(14))
      .min(2, { error: 'needs 2 or 3 columns to compare' })
      .max(3, { error: 'at most 3 value columns stay readable on a phone' }),
    rows: z
      .array(Row)
      .min(2, { error: 'needs at least 2 rows' })
      .max(5, { error: 'at most 5 rows stay readable on a phone' }),
    /** Beats on spoken words; targets are cells "<row>.<col>", 1-based ("2.1"). */
    actions: actionsSlot,
  })
  .superRefine((data, issues) => {
    data.rows.forEach((row, index) => {
      if (row.cells.length === data.columns.length) return;
      issues.addIssue({
        code: 'custom',
        path: ['rows', index, 'cells'],
        message: `needs exactly ${String(data.columns.length)} cells, one per column (${data.columns.join(', ')}); use "" for an empty cell`,
      });
    });
  });

export type BuildUpTableData = z.output<typeof BuildUpTableSlots>;
