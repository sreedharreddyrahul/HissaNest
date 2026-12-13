import { z } from "zod";
import { categories } from "../domain/ledger.ts";
const base = {
  stay: z.uuid(),
  month: z.iso.date().regex(/^20\d\d-\d\d-01$/),
  revision: z.int().nonnegative(),
};
const mutations = [
  z.object({
    ...base,
    action: z.literal("expense"),
    title: z.string().trim().min(1).max(80),
    kind: z.enum(categoriesAsKeys()),
    date: z.iso.date(),
    amount: z.int().positive().max(100000000),
    participants: z.array(z.uuid()).min(1).max(100),
  }),
  z.object({ ...base, action: z.literal("removeExpense"), expense: z.uuid() }),
  z.object({ ...base, action: z.literal("finalize") }),
  z.object({ ...base, action: z.literal("settle") }),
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
export const stayRequest = z.discriminatedUnion("action", [
  ...mutations,
  z.object({
    action: z.literal("begin"),
    signup: z.boolean(),
  }),
  z.object({ action: z.literal("authOptions") }),
  z.object({ action: z.literal("preview"), code: inviteCode }),
  z.object({ action: z.literal("beginBackup") }),
  z.object({
    action: z.literal("googleStart"),
    intent: z.enum(["login", "signup", "link"]),
  }),
  z.object({
    action: z.literal("googleFinish"),
    state: inviteCode,
    code: z.string().min(1).max(4096),
  }),
  z.object({
    action: z.literal("finish"),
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
    role: z.enum(["OWNER", "MEMBER"]),
  }),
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

export type StayRequest = z.input<typeof stayRequest>;
const member = {
  id: stay,
  name: z.string(),
  start: z.iso.date(),
  end: z.iso.date().nullable(),
  role: z.enum(["OWNER", "MEMBER"]),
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
  id: stay,
  title: z.string(),
  kind: z.enum(categoriesAsKeys()),
  date: z.iso.date(),
  amount: z.int().positive(),
  payer: stay,
  shares: z.record(stay, z.int().nonnegative()),
});
const transfer = z.strictObject({
  from: stay,
  to: stay,
  amount: z.int().positive(),
  paid: z.boolean(),
});

export const failure = z.strictObject({ error: z.int().min(400).max(599) });
export const responses = {
  // SimpleWebAuthn owns the remaining credential options.
  begin: z.looseObject({ challenge: z.string().min(1) }),
  authOptions: z.strictObject({ google: z.boolean() }),
  preview: z.strictObject({
    stay: z.string(),
    inviter: z.string(),
    person: z.string(),
  }),
  beginBackup: z.looseObject({ challenge: z.string().min(1) }),
  googleStart: z.strictObject({ url: z.url() }),
  googleFinish: z.strictObject({ linked: z.boolean() }),
  finish: empty,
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
  invite: invitation,
  read: z.strictObject({
    members: z.array(resident),
    revision: z.int().nonnegative(),
    locked: z.boolean(),
    expenses: z.array(expense),
    transfers: z.array(transfer),
  }),
  save: z.strictObject({ revision: z.int().nonnegative() }),
  expense: empty,
  removeExpense: empty,
  finalize: empty,
  settle: empty,
} satisfies Record<StayRequest["action"], z.ZodType>;

export type Result<A extends StayRequest["action"]> = z.output<
  (typeof responses)[A]
>;
export type Stay = Result<"list">[number];
export type View = Result<"read">;
export type Resident = View["members"][number];
