// Sign-in and demo copy shared by the public screens (spec §7.3, §6.3).
import { isApiError } from "../../lib/api";

export const COPY = {
  invalidCredentials: "That email and password don't match. Try again, or ask your admin to reset your password.",
  deactivated: "This account is turned off. Ask your admin to turn it back on.",
  passwordLoginDisabled: "This account can't sign in with a password. Ask your admin for help.",
  demoBusy: "The demo is busy. Try again in a minute.",
  network: "Couldn't reach Kindling. Check your connection and try again.",
  generic: "Something went wrong on our side. Try again in a moment.",
} as const;

/** "Too many tries. Wait {n} minutes and try again." from the Retry-After seconds. */
export function waitCopy(retryAfterSeconds: number | null | undefined): string {
  const minutes = Math.max(1, Math.ceil((retryAfterSeconds ?? 60) / 60));
  return `Too many tries. Wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again.`;
}

/** Fallback copy for an error from any public request. */
export function commonErrorCopy(error: unknown): string {
  if (!isApiError(error)) return COPY.generic;
  if (error.status === 0) return COPY.network;
  if (error.code === "rate_limited") return waitCopy(error.retryAfter);
  return COPY.generic;
}
