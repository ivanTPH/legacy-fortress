"use client";

import { charityInitial, findCharity } from "../../lib/wishes/charities.mjs";

/** A charity's official app icon where we hold one, otherwise a tile in its colour with its initial. */
export default function CharityMark({ name, number, size = 40 }: { name: string; number?: string | null; size?: number }) {
  const charity = findCharity(number || name) ?? findCharity(name);
  const style = { width: size, height: size, borderRadius: size * 0.22, flex: "0 0 auto" } as const;
  if (charity?.logo) return <img src={charity.logo} alt="" width={size} height={size} style={{ ...style, objectFit: "cover" }} />;
  return <span aria-hidden="true" style={{ ...style, display: "grid", placeItems: "center", background: charity?.color ?? "#8C4A32", color: "#fff", fontWeight: 700, fontSize: size * 0.45 }}>{charityInitial(charity?.name ?? name)}</span>;
}
