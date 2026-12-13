import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import type { Result, StayRequest, Mutation } from "../contracts/stay.ts";
import { RequestFailure } from "./availability.ts";

type WithoutSelection<T> = T extends Mutation
  ? Omit<T, "stay" | "month" | "revision">
  : never;
export type LedgerCommand = WithoutSelection<Mutation>;

type Begin = Extract<StayRequest, { action: "begin" }>;
export function api(
  data:
    | (Begin & { signup: true })
    | Extract<StayRequest, { action: "beginBackup" }>,
): Promise<PublicKeyCredentialCreationOptionsJSON>;
export function api(
  data: Begin & { signup: false },
): Promise<PublicKeyCredentialRequestOptionsJSON>;
export function api<T extends Exclude<StayRequest, Begin>>(
  data: T,
): Promise<Result<T["action"]>>;
export async function api(data: StayRequest) {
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
          404: "This Google account isn’t linked yet. Sign in with your passkey to link it in Settings, or create an account.",
          409: "Details changed. Reload to see the latest version.",
          429: "Too many attempts. Try again in five minutes.",
          400: "Check your dates and details.",
        } as Record<number, string>
      )[r.status] || "Service unavailable. Try again later.",
    );
  return r.json().catch(() => {
    throw new RequestFailure(
      502,
      "Incomplete server response. Please try again.",
    );
  });
}
