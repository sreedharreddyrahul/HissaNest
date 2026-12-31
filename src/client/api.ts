import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import type { Result, NestRequest, Mutation } from "../contracts/nest.ts";
import { RequestFailure } from "./availability.ts";

type WithoutSelection<T> = T extends Mutation
  ? T extends { action: "recordPayment" }
    ? Omit<T, "stay">
    : Omit<T, "stay" | "month" | "revision">
  : never;
export type LedgerCommand = WithoutSelection<Mutation>;

export function api(
  data: Extract<NestRequest, { action: "restoreStart" }>,
): Promise<PublicKeyCredentialRequestOptionsJSON>;
export function api<T extends NestRequest>(
  data: T,
  signal?: AbortSignal,
): Promise<Result<T["action"]>>;
export async function api(data: NestRequest, signal?: AbortSignal) {
  // Writes run to completion even if the initiating view unmounts.
  if (
    !("revision" in data && "stay" in data && "month" in data) ||
    ![
      "expense",
      "removeExpense",
      "billPay",
      "staffPay",
      "setExpenseMerchant",
      "openSettlements",
      "settle",
      "recordPayment",
      "undoPayment",
    ].includes(data.action)
  )
    return request(data, signal);
  const month =
    data.action === "staffPay" ? data.date.slice(0, 7) + "-01" : data.month;
  const key = data.stay + ":" + month;
  if (writing.has(key))
    throw new RequestFailure(409, "Another update is in progress.");
  writing.add(key);
  try {
    // If an earlier response was lost, check the ledger before a manual retry.
    // Never replay a write in the background. The server checks revision again.
    if (uncertain.has(key)) {
      const current = await request({ action: "read", stay: data.stay, month });
      if (current.revision !== data.revision)
        throw new RequestFailure(
          409,
          "Balances changed. Refresh and check the latest entries first.",
        );
      uncertain.delete(key);
    }
    return await request(data);
  } catch (error) {
    if (error instanceof RequestFailure && error.status >= 500) {
      uncertain.add(key);
      throw new RequestFailure(
        error.status,
        "Couldn’t confirm the update. Refresh and check the latest entries before retrying.",
      );
    }
    throw error;
  } finally {
    writing.delete(key);
  }
}
const writing = new Set<string>();
const uncertain = new Set<string>();

async function request(data: NestRequest, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(20000);
  const r = await fetch("/api/stay", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-HissaNest": "1" },
    body: JSON.stringify(data),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch(() => {
    throw new RequestFailure(
      503,
      timeout.aborted
        ? "Request timed out. Check your connection and try again."
        : "Could not reach the server. Please try again.",
    );
  });
  if (!r.ok)
    throw new RequestFailure(
      r.status,
      (
        {
          401: "Sign in again.",
          403: "Access denied. Check your invitation or sign in again.",
          409: "Details changed. Reload to see the latest version.",
          429: "Too many attempts. Try again in five minutes.",
          400: "Check your dates and details.",
        } as Record<number, string>
      )[r.status] || "Service unavailable. Try again later.",
    );
  if (
    [
      "billAdd",
      "billEdit",
      "billArchive",
      "billInvoice",
      "billLink",
      "billUnlink",
      "staffAdd",
      "staffEdit",
      "staffRevise",
      "staffArchive",
      "billPay",
      "staffPay",
      "staffLink",
      "removeExpense",
    ].includes(data.action) ||
    (data.action === "expense" && data.editId)
  )
    window.dispatchEvent(new Event("nest-alerts-changed"));
  return r.json().catch(() => {
    throw new RequestFailure(
      502,
      "Incomplete server response. Please try again.",
    );
  });
}
