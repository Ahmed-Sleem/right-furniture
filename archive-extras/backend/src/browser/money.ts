/** Display integer server piastres only; never a price calculator. */
export function formatEgp(piastres: number): string {
  if (!Number.isSafeInteger(piastres) || piastres < 0) throw new Error("The amount is not displayable.");
  return `EGP ${Math.floor(piastres / 100)}.${String(piastres % 100).padStart(2, "0")}`;
}
