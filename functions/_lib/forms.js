// Helpers shared by the form functions (contact, volunteer, newsletter).
// Not a route: it exports no onRequest handlers.

/** Redirect back to the page the form was on, with a status for the page script. */
export function back(request, form, status, fallback = "/") {
  const url = new URL(request.url);
  let ret = String(form?.get?.("return") ?? "");
  // Only same-site paths: never redirect to another host.
  if (!ret.startsWith("/") || ret.startsWith("//")) ret = fallback;
  const [p, hash = ""] = ret.split("#");
  const target = new URL(p, url.origin);
  target.searchParams.set("form", String(form?.get?.("form") ?? ""));
  target.searchParams.set("status", status);
  return Response.redirect(target.href + (hash ? "#" + hash : ""), 303);
}

export async function readForm(request) {
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

export const field = (form, name, max = 5000) => String(form.get(name) ?? "").trim().slice(0, max);

export const isEmail = (s) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s) && s.length <= 254;

/** Cloudflare Turnstile server-side check. */
export async function turnstileOk(form, request, env) {
  if (!env.TURNSTILE_SECRET_KEY) {
    console.error("TURNSTILE_SECRET_KEY is not set");
    return false;
  }
  const token = String(form.get("cf-turnstile-response") ?? "");
  if (!token) return false;
  const body = new FormData();
  body.set("secret", env.TURNSTILE_SECRET_KEY);
  body.set("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) body.set("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  const data = await res.json().catch(() => ({}));
  if (!data.success) console.warn("Turnstile failed:", data["error-codes"]);
  return data.success === true;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Send a plain notification email through Brevo's transactional API. */
export async function sendMail(env, { to, subject, replyTo, rows }) {
  if (!env.BREVO_API_KEY || !env.MAIL_FROM) {
    console.error("BREVO_API_KEY or MAIL_FROM is not set");
    return false;
  }
  const text = rows.map(([k, v]) => `${k}: ${v}`).join("\n\n");
  const html = rows
    .map(([k, v]) => `<p><strong>${esc(k)}</strong><br>${esc(v).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { email: env.MAIL_FROM, name: env.MAIL_FROM_NAME || "Beth Myriam website" },
      to: to.split(",").map((email) => ({ email: email.trim() })).filter((t) => t.email),
      replyTo: replyTo ? { email: replyTo.email, name: replyTo.name || undefined } : undefined,
      subject,
      textContent: text,
      htmlContent: `<html><body>${html}</body></html>`,
    }),
  });
  if (!res.ok) console.error("Brevo email error:", res.status, await res.text().catch(() => ""));
  return res.ok;
}
