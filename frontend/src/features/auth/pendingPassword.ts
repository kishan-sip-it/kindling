// The one-time password typed on /login, kept in memory only (never stored)
// so the forced change asks just for New + Confirm (spec §7.3). A reload
// forgets it; then the change page asks for it again.
let pending: string | null = null;

export function rememberOneTimePassword(password: string): void {
  pending = password;
}

export function takeOneTimePassword(): string | null {
  return pending;
}

export function forgetOneTimePassword(): void {
  pending = null;
}
