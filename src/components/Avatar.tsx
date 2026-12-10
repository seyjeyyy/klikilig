/**
 * Profile avatar: the person's initials on a chosen color. The `avatar` column stores
 * a color key; older emoji values fall back to the default color.
 */
export const AVATAR_COLORS = [
  { id: "berry", label: "Berry", bg: "from-[#ff7a95] to-[#b31936]" },
  { id: "peach", label: "Peach", bg: "from-[#ffc9a3] to-[#ff8a5c]" },
  { id: "sunny", label: "Sunny", bg: "from-[#ffe07a] to-[#f2a93b]" },
  { id: "mint", label: "Mint", bg: "from-[#a8e6cf] to-[#3fae82]" },
  { id: "sky", label: "Sky", bg: "from-[#a0d8ff] to-[#4a90d9]" },
  { id: "lilac", label: "Lilac", bg: "from-[#d7c2ff] to-[#8a63e8]" },
  { id: "rose", label: "Rose", bg: "from-[#ffd1dc] to-[#f06292]" },
  { id: "cocoa", label: "Cocoa", bg: "from-[#c99a7d] to-[#6b4148]" },
  { id: "night", label: "Night", bg: "from-[#6b6f9c] to-[#2b2d52]" },
  { id: "wine", label: "Wine", bg: "from-[#8f1029] to-[#431820]" },
] as const;

export const DEFAULT_AVATAR = "berry";

export function avatarColor(key: string | null | undefined) {
  return (AVATAR_COLORS.find((c) => c.id === key) ?? AVATAR_COLORS[0]).bg;
}

export function initials(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "K";
  const first = Array.from(parts[0])[0] ?? "";
  const second = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] ?? "" : "";
  return (first + second).toUpperCase();
}

export function Avatar({ name, color, size = 36, className = "" }: { name: string | null | undefined; color: string | null | undefined; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-grid shrink-0 place-items-center rounded-full bg-gradient-to-br font-semibold text-white ${avatarColor(color)} ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {initials(name)}
    </span>
  );
}
