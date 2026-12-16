/** A week of free time is 90 characters, "1" = free: half hours from 8 AM to 5 PM, 18 a day, Monday first. */
export const PER_DAY = 18;

/** Total free hours in a week. */
export const hours = (slots: string) => [...slots].filter((s) => s === "1").length / 2;

/** Free in the normal week, but not in this one. */
export const isMissing = (slots: string, normal: string, i: number) => normal[i] === "1" && slots[i] === "0";
export const missingHours = (slots: string, normal: string) => [...slots].filter((_, i) => isMissing(slots, normal, i)).length / 2;

/** Mark the box of slots between two corners. The first corner decides: starting on a busy slot marks free, and the reverse. */
export function markBox(slots: string, from: number, to: number): string {
  const value = slots[from] === "1" ? "0" : "1";
  const [day1, day2] = [Math.floor(from / PER_DAY), Math.floor(to / PER_DAY)].sort((a, b) => a - b);
  const [n1, n2] = [from % PER_DAY, to % PER_DAY].sort((a, b) => a - b);
  return [...slots].map((old, i) => {
    const day = Math.floor(i / PER_DAY), n = i % PER_DAY;
    return day >= day1 && day <= day2 && n >= n1 && n <= n2 ? value : old;
  }).join("");
}

// A different week stores only its differences from the normal week: "1" free, "0" not free, "-" same as normal.
// So when the normal week changes, every different week is right without being touched.
export const SAME = "-".repeat(PER_DAY * 5);

/** A different week as the student sees it: the normal week with the differences on top. */
export const withNormal = (marks: string, normal: string) => [...marks].map((m, i) => (m === "-" ? normal[i] : m)).join("");

/** The differences to store when the student wants the week to look like `slots`. Slots that look as they did in `before` keep their mark. */
export function weekMarks(slots: string, normal: string, before: string): string {
  if (!slots.includes("1") && normal.includes("1")) return slots; // cleared, like out of town: hours added to normal later don't count
  const old = withNormal(before, normal);
  return [...slots].map((s, i) => (s === old[i] ? before[i] : s === normal[i] ? "-" : s)).join("");
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/** Half hour n of a day (0 = 8:00, 18 = 5:00, the end of the day) → "8:00", 12-hour time. */
export function clock(n: number): string {
  const h = 8 + Math.floor(n / 2);
  return `${h > 12 ? h - 12 : h}:${n % 2 ? "30" : "00"}`;
}

/** Slot 0 → "Mon 8:00", slot 19 → "Tue 8:30". */
export const slotLabel = (i: number) => `${DAYS[Math.floor(i / PER_DAY)]} ${clock(i % PER_DAY)}`;
