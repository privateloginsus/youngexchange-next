// Supabase Edge Function: ye-update-prices (v2)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "content-type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const secret = Deno.env.get("CRON_SECRET");
  const isCron = !!secret && req.headers.get("x-cron-secret") === secret;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  if (!isCron) {
    const { data: last } = await sb.from("ye_prices").select("updated_at").neq("currency", "EUR")
      .order("updated_at", { ascending: false }).limit(1);
    const t = last?.[0]?.updated_at ? new Date(last[0].updated_at).getTime() : 0;
    if (Date.now() - t < 45_000) return json({ skipped: true, reason: "recent" });
  }
  const { data: assets, error } = await sb.from("ye_assets").select("code,coingecko_id")
    .eq("enabled", true).not("coingecko_id", "is", null);
  if (error) return json({ error: error.message }, 500);
  const ids = assets!.map((a) => a.coingecko_id).join(",");
  const r = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=eur`);
  if (!r.ok) return json({ error: "CoinGecko " + r.status }, 502);
  const j = await r.json();
  const prices: Record<string, number> = {};
  for (const a of assets!) {
    const p = j[a.coingecko_id]?.eur;
    if (typeof p === "number" && p > 0) prices[a.code] = p;
  }
  const { data: n, error: e2 } = await sb.rpc("ye_set_prices", { p_prices: prices });
  if (e2) return json({ error: e2.message }, 500);
  return json({ updated: n, at: new Date().toISOString() });
});
