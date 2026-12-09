import { ImageResponse } from "next/og";

export const alt = "Klikilig — You’re invited to a private photo booth.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Generic on purpose: never includes names, room titles, modes, or photos.
export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#FFF8EF", fontFamily: "Georgia, serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 48 }}>
          <div style={{ width: 220, height: 220, background: "#B31936", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", border: "10px dashed #FFF8EF" }}>
            <div style={{ width: 120, height: 120, borderRadius: 999, background: "#FFF8EF", display: "flex", alignItems: "center", justifyContent: "center", color: "#B31936", fontSize: 80 }}>♥</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 110, color: "#431820" }}>Klikilig</div>
            <div style={{ fontSize: 44, color: "#B31936", marginTop: 8 }}>You’re invited to a private photo booth.</div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
