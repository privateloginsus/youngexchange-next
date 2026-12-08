// Supabase Edge Function: ye-update-prices
// Legge i prezzi in EUR da CoinGecko per tutti gli asset attivi e li salva con ye_set_prices.
// Da programmare ogni 1-5 minuti (vedi istruzioni). Non e stata provata qui (nessun accesso di rete).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

Deno.serve(async (req) => {
  // Protezione: solo chi conosce il segreto CRON_SECRET puo chiamarla
  const secret = Deno.env.get("CRON_SECRET");
  if (secret && req.headers.get("x-cron-secret") !== secret) {
    return new Response("Non autorizzato", { status: 401 });
  }
  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const { data: assets, error } = await sb
    .from("ye_assets").select("code,coingecko_id").eq("enabled", true).not("coingecko_id", "is", null);
  if (error) return new Response(error.message, { status: 500 });

  const ids = assets!.map((a) => a.coingecko_id).join(",");
  const r = await fetch(
    `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=eur`,
  );
  if (!r.ok) return new Response("CoinGecko " + r.status, { status: 502 });
  const j = await r.json();

  const prices: Record<string, number> = {};
  for (const a of assets!) {
    const p = j[a.coingecko_id]?.eur;
    if (typeof p === "number" && p > 0) prices[a.code] = p;
  }
  const { data: n, error: e2 } = await sb.rpc("ye_set_prices", { p_prices: prices });
  if (e2) return new Response(e2.message, { status: 500 });
  return new Response(JSON.stringify({ updated: n, at: new Date().toISOString() }), {
    headers: { "content-type": "application/json" },
  });
});
