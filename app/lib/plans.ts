export const pacificaPlans = {
  solo: {
    name: "Solo",
    monthlyPrice: 79,
    description: "A complete lead workspace for an individual sales professional.",
    seatLimit: 1,
    seats: "1 user",
    numbers: "A local number, included",
  },
  team: {
    name: "Team",
    monthlyPrice: 299,
    description: "Shared calling, follow-up, and visibility for a growing sales team.",
    seatLimit: 5,
    seats: "Up to 5 users",
    numbers: "A local number for each user, included",
  },
  agency: {
    name: "Agency",
    monthlyPrice: 499,
    description: "Advanced lead operations and reporting for established organizations.",
    seatLimit: 10,
    seats: "Up to 10 users",
    numbers: "A local number for each user, included",
  },
} as const;

export type PacificaPlan = keyof typeof pacificaPlans;

// Monthly usage included for each user on every plan. Usage above this, and the
// AI answering add-on, is billed separately.
export const includedUsagePerUser = { callMinutes: 1000, texts: 500 } as const;

// Prices before 2026-12-14. Existing subscriptions at these amounts keep their plan.
export const legacyMonthlyPrices: Record<PacificaPlan, readonly number[]> = {
  solo: [25],
  team: [100],
  agency: [200],
};

export function planFromMonthlyAmount(amountInCents: number | null | undefined): PacificaPlan | null {
  if (typeof amountInCents !== "number") return null;
  for (const plan of Object.keys(pacificaPlans) as PacificaPlan[]) {
    if (pacificaPlans[plan].monthlyPrice * 100 === amountInCents) return plan;
    if (legacyMonthlyPrices[plan].some((price) => price * 100 === amountInCents)) return plan;
  }
  return null;
}

export function planSeatLimit(plan: PacificaPlan) {
  return pacificaPlans[plan].seatLimit;
}

export function planAmountInCents(plan: PacificaPlan) {
  return pacificaPlans[plan].monthlyPrice * 100;
}
