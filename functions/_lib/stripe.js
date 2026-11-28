// Minimal Stripe API helper for the Pages Functions. Not a route.

/** GET (no body) or POST (URLSearchParams body); `method` overrides (e.g. DELETE). */
export async function stripe(env, path, body, method) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(body && { "Content-Type": "application/x-www-form-urlencoded" }),
    },
    body,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message ?? String(res.status));
  return data;
}
