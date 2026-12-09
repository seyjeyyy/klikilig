"use client";
/**
 * Host-only, device-local memory of the invitation link the host created, so a refresh can
 * show the SAME link again instead of silently replacing one that may already have been sent.
 * The database only stores a digest and can never return the link.
 */
const key = (roomId: string) => `kl_invite_${roomId}`;

export function rememberInviteToken(roomId: string, token: string) {
  try { localStorage.setItem(key(roomId), JSON.stringify({ token, at: Date.now() })); } catch { /* storage disabled */ }
}
export function recallInviteToken(roomId: string): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(key(roomId)) ?? "null");
    return typeof v?.token === "string" ? v.token : null;
  } catch { return null; }
}
export function forgetInviteToken(roomId: string) {
  try { localStorage.removeItem(key(roomId)); } catch { /* ignore */ }
}
export function inviteUrl(origin: string, token: string) {
  return `${origin}/invite#${token}`;
}
