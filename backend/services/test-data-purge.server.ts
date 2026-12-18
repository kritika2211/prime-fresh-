import { getSupabaseAdmin, isSupabaseConfigured } from "@backend/config/supabase.server";

const PURGE_SETTING_KEY = "test_data_purge_2026_12_18_v1";

const UUID_TABLES_IN_DELETE_ORDER = [
  "invoices",
  "dispatches",
  "payment_transactions",
  "order_quotation_revisions",
  "order_messages",
  "customer_notifications",
  "guest_otp_challenges",
  "order_items",
  "orders",
  "quotation_items",
  "quotations",
  "enquiry_notes",
  "follow_ups",
  "enquiries",
  "customer_addresses",
  "customers",
  "purchase_items",
  "purchases",
  "suppliers",
  "production_batches",
  "expenses",
  "stock_movements",
  "inventory",
  "notifications",
  "login_history",
  "audit_logs",
] as const;

const VERIFY_EMPTY_TABLES = [
  "orders",
  "quotations",
  "enquiries",
  "customers",
  "invoices",
  "payment_transactions",
  "expenses",
  "purchases",
  "suppliers",
  "production_batches",
  "inventory",
  "notifications",
  "login_history",
  "audit_logs",
] as const;

export type PurgeResult = {
  status: string;
  remainingTotal: number;
  products: number;
  staff: number;
  error?: string;
};

export async function runOneTimeTestDataPurge(): Promise<PurgeResult> {
  if (!isSupabaseConfigured()) {
    return { status: "skipped", remainingTotal: 0, products: 0, staff: 0 };
  }

  const sb = getSupabaseAdmin();
  const { data: existingSetting } = await sb
    .from("business_settings")
    .select("value_json")
    .eq("setting_key", PURGE_SETTING_KEY)
    .maybeSingle();

  const existingJson = existingSetting?.value_json as Record<string, unknown> | null | undefined;
  if (existingJson && existingJson["status"] === "completed") {
    return {
      status: "completed",
      remainingTotal: Number(existingJson["remainingTotal"] ?? 0),
      products: Number(existingJson["products"] ?? 0),
      staff: Number(existingJson["staff"] ?? 0),
    };
  }

  const { error: lockError } = await sb.from("business_settings").insert({
    setting_key: PURGE_SETTING_KEY,
    value_json: { status: "running", startedAt: new Date().toISOString() },
  });

  if (lockError) {
    const { data: currentSetting } = await sb
      .from("business_settings")
      .select("value_json")
      .eq("setting_key", PURGE_SETTING_KEY)
      .maybeSingle();
    const currentJson = currentSetting?.value_json as Record<string, unknown> | null | undefined;
    if (currentJson?.["status"] === "running") {
      return { status: "running", remainingTotal: -1, products: 0, staff: 0 };
    }
    if (currentJson?.["status"] === "completed") {
      return {
        status: "completed",
        remainingTotal: Number(currentJson["remainingTotal"] ?? 0),
        products: Number(currentJson["products"] ?? 0),
        staff: Number(currentJson["staff"] ?? 0),
      };
    }
  }

  try {
    const { data: staffRows } = await sb.from("profiles").select("auth_user_id");
    const staffAuthIds = new Set(
      (staffRows ?? [])
        .map((r) => (r as { auth_user_id?: string | null }).auth_user_id)
        .filter((id): id is string => Boolean(id)),
    );

    const { data: custRows } = await sb.from("customers").select("auth_user_id");
    const buyerAuthIds = (custRows ?? [])
      .map((r) => (r as { auth_user_id?: string | null }).auth_user_id)
      .filter((id): id is string => Boolean(id) && !staffAuthIds.has(id as string));

    const { data: dispatchDocs } = await sb
      .from("documents")
      .select("id, file_url")
      .eq("category", "Dispatch");
    const storagePaths = (dispatchDocs ?? [])
      .map((d) => String((d as { file_url?: string }).file_url ?? ""))
      .filter((url) => url.startsWith("supabase://confidential-docs/"))
      .map((url) => url.slice("supabase://confidential-docs/".length))
      .filter(Boolean);
    if (storagePaths.length > 0) {
      try {
        await sb.storage.from("confidential-docs").remove(storagePaths);
      } catch {
        // Ignore storage cleanup errors so DB cleanup completes.
      }
    }
    const { error: dispatchDocErr } = await sb
      .from("documents")
      .delete()
      .eq("category", "Dispatch");
    if (dispatchDocErr) {
      throw new Error(`Failed clearing dispatch documents: ${dispatchDocErr.message}`);
    }

    for (const table of UUID_TABLES_IN_DELETE_ORDER) {
      const { error } = await sb.from(table).delete().not("id", "is", null);
      if (error) {
        throw new Error(`Failed clearing ${table}: ${error.message}`);
      }
    }

    try {
      await sb.from("raw_material_purchases").delete().not("id", "is", null);
    } catch {
      // Optional legacy table may not exist.
    }

    for (const uid of buyerAuthIds) {
      try {
        await sb.auth.admin.deleteUser(uid);
      } catch {
        // Ignore non-fatal auth user cleanup errors.
      }
    }

    const { error: seqErr } = await sb.from("sequences").delete().not("seq_key", "is", null);
    if (seqErr) {
      throw new Error(`Failed resetting sequences: ${seqErr.message}`);
    }

    let remainingTotal = 0;
    for (const table of VERIFY_EMPTY_TABLES) {
      const { count, error } = await sb.from(table).select("*", { count: "exact", head: true });
      if (error) throw new Error(`Failed verifying ${table}: ${error.message}`);
      remainingTotal += count ?? 0;
    }
    const { count: seqCount, error: seqCountErr } = await sb
      .from("sequences")
      .select("seq_key", { count: "exact", head: true });
    if (seqCountErr) throw new Error(`Failed verifying sequences: ${seqCountErr.message}`);
    remainingTotal += seqCount ?? 0;

    const [{ count: productsCount }, { count: staffCount }] = await Promise.all([
      sb.from("products").select("*", { count: "exact", head: true }),
      sb.from("profiles").select("*", { count: "exact", head: true }),
    ]);

    const completedPayload = {
      status: "completed",
      completedAt: new Date().toISOString(),
      remainingTotal,
      products: productsCount ?? 0,
      staff: staffCount ?? 0,
    };

    await sb
      .from("business_settings")
      .upsert(
        {
          setting_key: PURGE_SETTING_KEY,
          value_json: completedPayload,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "setting_key" },
      );

    return completedPayload;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await sb
      .from("business_settings")
      .upsert(
        {
          setting_key: PURGE_SETTING_KEY,
          value_json: { status: "failed", error: message, failedAt: new Date().toISOString() },
          updated_at: new Date().toISOString(),
        },
        { onConflict: "setting_key" },
      );
    return { status: "failed", remainingTotal: -1, products: 0, staff: 0, error: message };
  }
}
