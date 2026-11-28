// GET /api/rates — exchange rates for the donation form (see _lib/rates.js).
// 503 when the rate feed is down: the form then stays in EUR.
import { getRates } from "../_lib/rates.js";

export async function onRequestGet() {
  const rates = await getRates();
  if (!rates) return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return Response.json(rates, { headers: { "Cache-Control": "public, max-age=3600" } });
}
