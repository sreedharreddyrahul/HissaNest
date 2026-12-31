import { splitInput } from "./split.ts";
import { z } from "zod";
export const providers = {
  ELECTRICITY: [
    "bescom",
    "mescom",
    "hescom",
    "gescom",
    "cesc-mysuru",
    "electricity",
  ],
  PIPED_GAS: ["piped-gas"],
  SOCIETY_MAINTENANCE: ["society-maintenance"],
  RENT: ["rent"],
  WIFI: ["airtel-wi-fi", "jiofiber", "act-fibernet", "wifi"],
  WATER: ["water"],
  CUSTOM_BILL: ["custom-bill"],
} as const;
export type BillKind = keyof typeof providers;
const id = z.uuid(),
  date = z.iso.date().regex(/^20/),
  month = date.regex(/-01$/),
  amount = z.int().positive().max(100000000),
  version = z.int().positive();
const profile = z
  .strictObject({
    kind: z.enum(Object.keys(providers) as BillKind[]),
    merchant: z.string(),
    name: z.string().trim().min(1).max(60),
    account: z.string().trim().max(64),
    notes: z.string().trim().max(300),
    first: date,
    interval: z.literal([1, 2, 3, 6, 12]),
    amount: amount.nullable(),
  })
  .refine((p) => (providers[p.kind] as readonly string[]).includes(p.merchant));
// Previously saved schedules and invoice snapshots may predate account IDs.
const scheduleInput = profile.refine(
  (p) => p.kind !== "ELECTRICITY" || p.account.length > 0,
  { path: ["account"], message: "Enter an electricity account ID." },
);
const target = { stay: id, bill: id, version },
  cycle = { ...target, period: month, scheduleVersion: version.optional() };
const invoice = {
  number: z.string().trim().max(64),
  issued: date.nullable(),
  due: date,
  amount: amount.nullable(),
};
const payment = z.strictObject({
  expense: id,
  date,
  payer: id,
  name: z.string(),
});
const row = z.strictObject({
  bill: id,
  period: month,
  profile,
  scheduleVersion: version,
  version,
  ...invoice,
  payment: payment.nullable(),
});
const schedule = z.strictObject({ bill: id, version, profile });
export const billActions = [
  z.strictObject({ action: z.literal("billList"), stay: id }),
  z.strictObject({
    action: z.literal("billAdd"),
    stay: id,
    profile: scheduleInput,
  }),
  z.strictObject({
    action: z.literal("billEdit"),
    ...target,
    profile: scheduleInput,
  }),
  z.strictObject({ action: z.literal("billArchive"), ...target }),
  z.strictObject({ action: z.literal("billInvoice"), ...cycle, ...invoice }),
  z.strictObject({
    action: z.literal("billPay"),
    ...cycle,
    month,
    date,
    amount,
    revision: z.int().nonnegative(),
    split: splitInput,
    participants: z.array(id).min(1).max(100),
  }),
  z.strictObject({
    action: z.literal("billLink"),
    ...cycle,
    month,
    expense: id,
    revision: z.int().nonnegative(),
  }),
  z.strictObject({
    action: z.literal("billUnlink"),
    ...cycle,
    month,
    expense: id,
  }),
] as const;
const empty = z.strictObject({});
export const billResponses = {
  billList: z.strictObject({
    schedules: z.array(schedule),
    rows: z.array(row),
  }),
  billAdd: empty,
  billEdit: empty,
  billArchive: empty,
  billInvoice: empty,
  billPay: empty,
  billLink: empty,
  billUnlink: empty,
};
export const billAlert = z.strictObject({
  kind: z.literal("bill"),
  bill: id,
  period: month,
  due: date,
  name: z.string(),
  amount: amount.nullable(),
  resolved: z.boolean(),
});
export type BillAlert = z.infer<typeof billAlert>;
export type BillRequest = z.infer<(typeof billActions)[number]>;
export type Bill = z.infer<typeof row>;
export type Schedule = z.infer<typeof schedule>;
