// POST /api/newsletter — adds a subscriber to a Brevo contact list.
// Env: BREVO_API_KEY, BREVO_LIST_ID, TURNSTILE_SECRET_KEY
// Optional: BREVO_DOI_TEMPLATE_ID — when set, Brevo sends a double opt-in
// email first and the contact joins the list only after confirming; the
// confirmation link lands on /newsletter-welcome/.
import { back, readForm, field, isEmail, turnstileOk } from "../_lib/forms.js";
import { langOf, path } from "../_lib/lang.js";

export async function onRequestPost({ request, env }) {
  const form = await readForm(request);
  if (!form) return back(request, null, "error");
  if (field(form, "website")) return back(request, form, "sent"); // honeypot

  const email = field(form, "email", 254).toLowerCase();
  const firstName = field(form, "firstName", 100);
  const lastName = field(form, "lastName", 100);
  if (!isEmail(email) || !firstName || !lastName || form.get("consent") !== "yes") {
    return back(request, form, "invalid");
  }
  if (!(await turnstileOk(form, request, env))) return back(request, form, "captcha");

  const listId = Number(env.BREVO_LIST_ID);
  if (!env.BREVO_API_KEY || !listId) {
    console.error("BREVO_API_KEY or BREVO_LIST_ID is not set");
    return back(request, form, "error");
  }
  const attributes = { FIRSTNAME: firstName, LASTNAME: lastName };
  const doi = Number(env.BREVO_DOI_TEMPLATE_ID);
  const origin = new URL(request.url).origin;

  const [endpoint, body] = doi
    ? ["contacts/doubleOptinConfirmation", {
        email, attributes, includeListIds: [listId], templateId: doi,
        redirectionUrl: `${origin}${path("/newsletter-welcome/", langOf(form.get("lang")))}`,
      }]
    : ["contacts", { email, attributes, listIds: [listId], updateEnabled: true }];

  const res = await fetch(`https://api.brevo.com/v3/${endpoint}`, {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    console.error("Brevo contacts error:", res.status, await res.text().catch(() => ""));
    return back(request, form, "error");
  }
  return back(request, form, doi ? "confirm" : "sent");
}

export function onRequestGet({ request }) {
  return Response.redirect(new URL("/#newsletter", request.url).href, 303);
}
