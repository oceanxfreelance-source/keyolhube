import type { Tone } from "@/ui/core";
export const salesTone = (s: string, overdue = false): Tone =>
  overdue ? "red" : s === "paid" || s === "accepted" ? "green" : s === "issued" || s === "sent" ? "blue" : s === "partially_paid" ? "amber" : s === "declined" || s === "void" ? "red" : s === "invoiced" ? "navy" : "neutral";
