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
): Promise<Result<T["action"]>>;
export async function api(data: NestRequest) {
  const r = await fetch("/api/stay", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-HissaNest": "1" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(20000),
  }).catch(() => {
    throw new RequestFailure(
      503,
      "Could not reach the server. Please try again.",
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
      "staffAdd",
      "staffEdit",
      "staffRevise",
      "staffArchive",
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
