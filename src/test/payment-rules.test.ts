// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const order = { id: "o1", total_paise: 0, paid_paise: 0 };
const writes: string[] = [];

vi.mock("@backend/config/supabase.server", async (original) => ({
  ...(await original<object>()),
  getSupabaseAdmin: () => ({
    from: (table: string) => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { ...order }, error: null }) }) }),
      update: () => ({ eq: async () => (writes.push(table), { error: null }) }),
      insert: () => (writes.push(table), { select: () => ({ single: async () => ({}) }) }),
    }),
  }),
}));

const { recordPaymentTransaction } = await import("@backend/services/factory-accounting.server");

const pay = (amountPaise: number) =>
  recordPaymentTransaction({ id: "s1", email: "s@example.com" } as never, {
    direction: "received",
    orderId: "o1",
    partyName: "Buyer",
    amountPaise,
    paymentDate: "",
    paymentMode: "UPI",
    referenceNumber: "",
    notes: "",
  });

describe("payment recording", () => {
  beforeEach(() => {
    writes.length = 0;
  });

  it("refuses a payment on an order that has no confirmed price", async () => {
    order.total_paise = 0;
    await expect(pay(100)).rejects.toThrow(/pricing/i);
    expect(writes).toEqual([]);
  });

  it("refuses more than the outstanding balance instead of capping it", async () => {
    Object.assign(order, { total_paise: 1000, paid_paise: 600 });
    await expect(pay(500)).rejects.toThrow(/outstanding balance/i);
    expect(writes).toEqual([]);
  });
});
