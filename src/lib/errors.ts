/** Maps database error codes raised by our SQL functions to human next steps. */
const MESSAGES: Record<string, string> = {
  not_authenticated: "Please log in to continue.",
  not_a_member: "You're not part of this booth.",
  room_ended: "This booth has ended. Ask your person to create a new room.",
  room_expired: "This booth has expired. Ask your person to create a new room.",
  host_only: "Only the person who created this booth can do that.",
  guest_already_joined: "The booth is already full, so the link can't be replaced.",
  invite_invalid: "This invitation link isn't valid. Ask your person to send it again.",
  invite_expired: "This invitation has expired. Ask your person for a new link.",
  invite_replaced: "This link was replaced by a newer one. Ask your person for the latest link.",
  seat_taken: "Someone else already joined this booth.",
  blocked: "You can't join this booth.",
  adult_ineligible: "This private session needs age verification you haven't completed.",
  adult_ack_required: "Please review and accept the private-session terms first.",
  adult_unavailable: "Adult private sessions aren't available here.",
  not_ready: "Everyone needs to tap Ready first.",
  capture_in_progress: "A countdown is already running.",
  capture_consent_required: "Everyone needs to agree to this shot first.",
  invalid_shot: "That photo slot doesn't exist in this layout.",
  host_must_end: "As the host, use End room instead.",
  no_partner: "There's no one else in this booth yet.",
  room_full: "This booth is full. Ask the host to make room or start a new booth.",
  invalid_group_size: "A booth can have 2 to 5 people.",
  adult_pair_only: "Private sessions are only for two people.",
  group_too_small: "There are already more people here than that size allows.",
  invalid_layout: "That layout isn't available.",
  cannot_remove_self: "You can't remove yourself — use Leave or End room instead.",
  not_in_room: "That person isn't in this booth anymore.",
};

export function codeFromError(err: unknown): string {
  const msg = typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : String(err ?? "");
  const match = Object.keys(MESSAGES).find((k) => msg === k || msg.includes(k));
  return match ?? "unknown";
}

export function friendlyError(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const code = codeFromError(err);
  return MESSAGES[code] ?? fallback;
}
