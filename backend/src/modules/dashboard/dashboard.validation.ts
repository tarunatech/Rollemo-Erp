import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const optionalIsoDateSchema = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z
    .string()
    .trim()
    .regex(isoDateRegex, 'Date must be in YYYY-MM-DD format')
    .refine((val) => {
      const [y, m, d] = val.split('-').map(Number);
      const dt = new Date(Date.UTC(y!, m! - 1, d!));
      return (
        !Number.isNaN(dt.getTime()) &&
        dt.getUTCFullYear() === y &&
        dt.getUTCMonth() + 1 === m &&
        dt.getUTCDate() === d
      );
    }, 'Invalid calendar date')
    .optional(),
);

const booleanQueryFlag = z.preprocess((val) => {
  if (val === undefined || val === '' || val === false || val === 'false' || val === '0') {
    return false;
  }
  if (val === true || val === 'true' || val === '1') {
    return true;
  }
  return val;
}, z.boolean());

export const dashboardCockpitValidation = {
  query: z
    .object({
      dateFrom: optionalIsoDateSchema,
      dateTo: optionalIsoDateSchema,
      comparePreviousPeriod: booleanQueryFlag.default(false),
    })
    .refine(
      (q) => !q.dateFrom || !q.dateTo || q.dateFrom <= q.dateTo,
      { message: 'dateFrom must not be later than dateTo' },
    )
    .refine(
      (q) => !q.comparePreviousPeriod || (Boolean(q.dateFrom) && Boolean(q.dateTo)),
      { message: 'comparePreviousPeriod requires both dateFrom and dateTo' },
    ),
};
