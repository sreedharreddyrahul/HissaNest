import { splitInput } from "./split.ts";
import { billAlert } from "./bills.ts";
import { z } from "zod";
import { validContactPhone } from "../shared/contact-phone.ts";
import { methods, marks } from "../domain/staff.ts";

const id = z.uuid(),
  date = z.iso.date().regex(/^20/),
  month = date.refine((s) => s.endsWith("-01")),
  amount = z.int().positive().max(100000000);
const method = z.enum(methods),
  mark = z.enum(marks);
const unique = <T>(xs: T[]) => new Set(xs).size === xs.length;
const profile = z.strictObject({
  name: z.string().trim().min(1).max(60),
  phone: z.string().refine((s) => !s || validContactPhone(s)),
  roles: z
    .array(z.string().trim().min(1).max(32))
    .min(1)
    .max(12)
    .refine(unique),
  days: z.array(z.int().min(0).max(6)).max(7).refine(unique),
  hours: z.string().trim().max(64),
  notes: z.string().trim().max(300),
  due: z.int().min(1).max(31),
  method,
});
const salary = z.strictObject({ month, amount, adjustment: z.boolean() });
const payment = z.strictObject({
  period: month,
  date,
  amount,
  method,
  payer: z.string(),
  expense: id,
});
const row = z.strictObject({
  id,
  profile,
  start: date,
  end: date.nullable(),
  version: z.int(),
  photo: z.string().nullable(),
  salaries: z.array(salary),
  payments: z.array(payment),
  attendance: z.record(z.string(), mark),
});
const stay = { stay: id },
  target = { ...stay, staff: id },
  edit = { ...target, version: z.int().positive() };
const photo = z.base64().max(30720).nullable().optional();
const association = z.strictObject({ staff: id, period: month, method });
const link = association.extend({
  expense: id,
  name: z.string(),
  roles: profile.shape.roles,
});
export type StaffLink = z.infer<typeof link>;
const alert = z.strictObject({
  kind: z.literal("salary"),
  staff: id,
  name: z.string(),
  roles: z.array(z.string()),
  period: month,
  due: date,
  pending: z.int(),
  paid: z.int(),
  resolved: z.boolean(),
  daysLate: z.int().nonnegative(),
});
export type SalaryAlert = z.infer<typeof alert>;
export const staffActions = [
  z.strictObject({ action: z.literal("listAlerts"), ...stay }),
  z.strictObject({ action: z.literal("getAlertCount"), ...stay }),
  z.strictObject({ action: z.literal("staffLinks"), ...stay, month }),
  z.strictObject({
    action: z.literal("staffLink"),
    ...stay,
    month,
    expense: id,
    revision: z.int().nonnegative(),
    previous: association.nullable(),
    next: association.extend({ version: z.int().positive() }).nullable(),
  }),
  z.strictObject({ action: z.literal("staffList"), ...stay, month }),
  z.strictObject({ action: z.literal("staffDue"), ...stay, month }),
  z.strictObject({
    action: z.literal("staffAdd"),
    ...stay,
    profile,
    photo,
    start: date,
    amount,
    first: amount.optional(),
  }),
  z.strictObject({ action: z.literal("staffEdit"), ...edit, profile, photo }),
  z.strictObject({ action: z.literal("staffRevise"), ...edit, month, amount }),
  z.strictObject({
    action: z.literal("staffArchive"),
    ...edit,
    end: date,
    final: amount.optional(),
  }),
  z.strictObject({
    action: z.literal("staffMark"),
    ...target,
    date,
    status: mark.nullable(),
  }),
  z.strictObject({
    action: z.literal("staffPay"),
    ...edit,
    month,
    date,
    amount,
    method,
    revision: z.int().nonnegative(),
    split: splitInput,
    participants: z.array(id).min(1).max(100).refine(unique),
    outstanding: amount,
  }),
] as const;
export type StaffRequest = z.infer<(typeof staffActions)[number]>;
export type Staff = z.infer<typeof row>;
export type Profile = z.infer<typeof profile>;
const empty = z.strictObject({});
export const staffResponses = {
  listAlerts: z.array(z.union([alert, billAlert])),
  getAlertCount: z.strictObject({ count: z.int().nonnegative() }),
  staffLink: empty,
  staffLinks: z.array(link),
  staffList: z.array(row),
  staffDue: z.strictObject({ count: z.int(), pending: z.int() }),
  staffAdd: empty,
  staffEdit: empty,
  staffRevise: empty,
  staffArchive: empty,
  staffMark: empty,
  staffPay: empty,
};
