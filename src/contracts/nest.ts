import { splitInput } from "./split.ts";
import { billActions, billResponses } from "./bills.ts";
import { staffActions, staffResponses } from "./staff.ts";
import { validContactPhone } from "../shared/contact-phone.ts";
import { z } from "zod";
import { categories } from "../domain/ledger.ts";
const base = {
  stay: z.uuid(),
  month: z.iso.date().regex(/^20\d\d-\d\d-01$/),
  revision: z.int().nonnegative(),
};
const slug = z
  .string()
  .regex(/^[a-z0-9-]+$/)
  .max(64);
const merchantName = z.string().trim().min(1).max(60);
const selection = z.strictObject({ id: slug });
export const merchantResult = z
  .strictObject({
    id: slug.nullable(),
    name: merchantName,
    iconKey: slug.nullable(),
  })
  .nullable();
const mutations = [
  z.object({
    ...base,
    action: z.literal("setExpenseMerchant"),
    expense: z.uuid(),
    merchant: selection,
  }),
  z.object({
    ...base,
    action: z.literal("expense"),
    editId: z.uuid().optional(),
    merchant: selection,
    title: z.string().trim().min(1).max(80),
    kind: z.enum(categoriesAsKeys()),
    date: z.iso.date(),
    amount: z.int().positive().max(100000000),
    split: splitInput,
    participants: z.array(z.uuid()).min(1).max(100),
  }),
  z.object({ ...base, action: z.literal("removeExpense"), expense: z.uuid() }),
  z.strictObject({ ...base, action: z.literal("openSettlements") }),
  z.strictObject({ ...base, action: z.literal("settle") }),
  z.strictObject({
    ...base,
    action: z.literal("recordPayment"),
    to: z.uuid(),
    amount: z.int().positive().max(1_000_000_000_000),
    expenses: z.array(z.uuid()).max(1000),
  }),
] as const;
function categoriesAsKeys() {
  return Object.keys(categories) as [
    keyof typeof categories,
    ...(keyof typeof categories)[],
  ];
}
export type Mutation = z.infer<(typeof mutations)[number]>;
const name = z.string().trim().min(1).max(60),
  date = z.iso.date().regex(/^20/),
  stay = z.uuid(),
  month = date.refine((v) => v.endsWith("-01"));
const inviteCode = z.string().regex(/^[\w-]{43}$/);
const limitPaise = z.int().min(1).max(1_000_000_000_000).nullable();
const budget = z.strictObject({
  limitPaise,
  recurring: z.boolean(),
  suggestedPaise: limitPaise,
});
const budgets = z.strictObject({ Nest: budget.optional(), Personal: budget });
const contact = z.strictObject({
  name: z.string().trim().min(1).max(80),
  relationship: z.string().trim().min(1).max(40),
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
});
const targetContact = { stay, member: z.uuid() };
export const nestRequest = z.discriminatedUnion("action", [
  ...mutations,
  ...billActions,
  ...staffActions,
  z.strictObject({ action: z.literal("contactStatus"), stay }),
  z.strictObject({ action: z.literal("getContact"), ...targetContact }),
  z.strictObject({
    action: z.literal("saveContact"),
    ...targetContact,
    contact: contact.refine((value) => validContactPhone(value.phone)),
  }),
  z.strictObject({ action: z.literal("deleteContact"), ...targetContact }),
  z.strictObject({ action: z.literal("getBudgets"), stay, month }),
  z.strictObject({
    action: z.literal("setBudget"),
    stay,
    month,
    scope: z.enum(["Nest", "Personal"]),
    recurring: z.boolean(),
    limitPaise,
  }),
  z.strictObject({ action: z.literal("removeMember"), stay, member: stay }),
  z.strictObject({
    action: z.literal("history"),
    stay,
    before: z
      .string()
      .regex(/^\d{1,19}$/)
      .optional(),
  }),
  z.strictObject({
    action: z.literal("changeRole"),
    stay,
    member: stay,
    role: z.enum(["MEMBER", "GUEST"]),
  }),
  z.strictObject({
    action: z.literal("undoPayment"),
    stay,
    month,
    revision: z.int().nonnegative(),
    payment: stay,
  }),
  z.strictObject({ action: z.literal("getProfilePhoto") }),
  z.strictObject({
    action: z.literal("setProfilePhoto"),
    photo: z.base64().min(4).max(30720).nullable(),
  }),
  z.object({ action: z.literal("listMerchants") }),
  z.object({ action: z.literal("authOptions") }),
  z.object({ action: z.literal("preview"), code: inviteCode }),
  z.object({ action: z.literal("restoreStart") }),
  z.object({
    action: z.literal("googleStart"),
    intent: z.enum(["continue", "login", "signup"]),
  }),
  z.object({
    action: z.literal("googleFinish"),
    state: inviteCode,
    code: z.string().min(1).max(4096),
  }),
  z.object({
    action: z.literal("restoreFinish"),
    response: z.object({ id: z.string().min(1).max(1500) }).passthrough(),
  }),
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("list") }),
  z.object({
    action: z.literal("create"),
    name,
    locality: name,
    person: name,
    date,
  }),
  z.object({
    action: z.literal("add"),
    stay,
    person: name,
    date,
    role: z.enum(["MEMBER", "GUEST"]),
  }),
  z.strictObject({
    action: z.literal("setSettlementView"),
    stay,
    showDirectBalances: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("setSettlementDay"),
    stay,
    day: z.int().min(1).max(31).nullable(),
  }),
  z.strictObject({ action: z.literal("transferAdmin"), stay, member: stay }),
  z.object({ action: z.literal("invite"), stay, member: stay }),
  z.object({
    action: z.literal("join"),
    code: inviteCode,
  }),
  z.object({ action: z.literal("read"), stay, month }),
  z.object({
    action: z.literal("save"),
    stay,
    month,
    revision: z.int().nonnegative(),
    days: z.string().regex(/^[HA?-]{28,31}$/),
  }),
]);

export type NestRequest = z.input<typeof nestRequest>;
const member = {
  id: stay,
  name: z.string(),
  start: z.iso.date(),
  end: z.iso.date().nullable(),
  role: z.enum(["ADMIN", "MEMBER", "GUEST"]),
  linked: z.boolean(),
};
// Only the caller gets individual dates. Other members expose totals.
const resident = z.union([
  z.strictObject({
    ...member,
    dates: z.string().nullable(),
    home: z.never().optional(),
    away: z.never().optional(),
  }),
  z.strictObject({
    ...member,
    dates: z.never().optional(),
    home: z.int().nonnegative(),
    away: z.int().nonnegative(),
  }),
]);
const empty = z.strictObject({});
const identifier = z.strictObject({ id: stay });
const invitation = z.strictObject({ code: inviteCode });
const expense = z.strictObject({
  merchant: merchantResult.optional(),
  id: stay,
  title: z.string(),
  kind: z.enum(categoriesAsKeys()),
  date: z.iso.date(),
  amount: z.int().positive(),
  payer: stay,
  shares: z.record(stay, z.int().nonnegative()),
});
const transfer = z.strictObject({
  recipientReady: z.boolean(),
  from: stay,
  to: stay,
  amount: z.int().positive(),
  paid: z.boolean(),
  receipts: z.array(
    z.strictObject({
      amount: z.int().positive(),
      reversibleId: stay.optional(),
      surplus: z.int().nonnegative(),
      origin: z.iso.date().nullable(),
      expenses: z.array(stay),
      at: z.iso.datetime(),
    }),
  ),
  settledAt: z.iso.datetime().nullable(),
});

export const failure = z.strictObject({ error: z.int().min(400).max(599) });
const profilePhoto = z.strictObject({
  photo: z.base64().min(4).max(32768).nullable(),
});
export const responses = {
  ...billResponses,
  ...staffResponses,
  contactStatus: z.array(
    z.strictObject({ member: z.uuid(), saved: z.boolean() }),
  ),
  getContact: contact.nullable(),
  saveContact: empty,
  deleteContact: empty,
  getBudgets: budgets,
  setBudget: budgets,
  getProfilePhoto: profilePhoto,
  setProfilePhoto: profilePhoto,
  listMerchants: z.strictObject({
    version: z.literal(1),
    merchants: z.array(
      z.strictObject({
        id: slug,
        name: merchantName,
        aliases: z.array(z.string()),
        iconKey: slug,
        suggestedKind: z.enum(categoriesAsKeys()),
      }),
    ),
  }),
  setExpenseMerchant: empty,
  // SimpleWebAuthn owns the remaining credential options.
  authOptions: z.strictObject({ google: z.boolean(), legacy: z.boolean() }),
  preview: z.strictObject({
    stay: z.string(),
    inviter: z.string(),
    person: z.string(),
  }),
  restoreStart: z.looseObject({ challenge: z.string().min(1) }),
  googleStart: z.strictObject({ url: z.url() }),
  googleFinish: z.strictObject({ linked: z.boolean() }),
  restoreFinish: empty,
  logout: empty,
  list: z.array(
    z.strictObject({
      id: stay,
      name: z.string(),
      locality: z.string(),
      isAdmin: z.boolean(),
      me: stay,
    }),
  ),
  create: identifier,
  join: identifier,
  add: invitation,
  removeMember: empty,
  setSettlementView: empty,
  transferAdmin: empty,
  changeRole: empty,
  undoPayment: empty,
  history: z.array(
    z.strictObject({
      id: z.string(),
      at: z.string(),
      actor: z.string(),
      source: z.string(),
      operation: z.string(),
      entity: z.string(),
      before: z.record(z.string(), z.unknown()).nullable(),
      after: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
  invite: invitation,
  read: z.strictObject({
    settlementDay: z.int().nullable(),
    opensOn: z.iso.date(),
    settlementOpen: z.boolean(),
    direct: z.boolean(),
    methodFixed: z.boolean(),
    adjustments: z.array(
      z.strictObject({
        at: z.iso.datetime(),
        kind: z.enum(["Added", "Updated", "Removed", "Reversed"]),
        amount: z.int(),
        title: z.string(),
      }),
    ),

    showDirectBalances: z.boolean(),
    members: z.array(resident),
    splitParticipants: z
      .array(
        z.strictObject({
          id: member.id,
          name: member.name,
          role: member.role,
          start: member.start,
          end: member.end,
        }),
      )
      .optional(),
    relatedNames: z.record(stay, z.string()).optional(),
    personalEstimate: z
      .array(
        z.strictObject({
          from: stay,
          to: stay,
          amount: z.int().positive(),
          paid: z.boolean(),
          estimatedCredit: z.int().nonnegative(),
        }),
      )
      .optional(),
    revision: z.int().nonnegative(),
    locked: z.boolean(),
    expenses: z.array(expense),
    transfers: z.array(transfer),
    outstandingMonths: z.array(month).optional(),
    credits: z
      .array(
        z.strictObject({
          from: stay,
          to: stay,
          amount: z.int().positive(),
          origin: month,
        }),
      )
      .optional(),
  }),
  save: z.strictObject({ revision: z.int().nonnegative() }),
  expense: empty,
  removeExpense: empty,
  openSettlements: empty,
  setSettlementDay: empty,
  settle: empty,
  recordPayment: empty,
} satisfies Record<NestRequest["action"], z.ZodType>;

export type Result<A extends NestRequest["action"]> = z.output<
  (typeof responses)[A]
>;
export type Nest = Result<"list">[number];
export type View = Result<"read">;
export type Resident = View["members"][number];
