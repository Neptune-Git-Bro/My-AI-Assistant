// ============================================================================
// NEPTUNE AI - CLOUDFLARE WORKER (API + PAYSTACK WEBHOOK)
// The frontend lives in /public/index.html (Workers Static Assets).
//
// Secrets needed in Cloudflare:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY,
//   REPLICATE_API_TOKEN, PAYSTACK_SECRET_KEY
// ============================================================================

// ---- Things you may want to change -----------------------------------------
const CONFIG = {
  START_CREDITS: 10, // credits every new account starts with
  TRIAL_DAYS: 7, // length of the one-time free trial
  PRO_DAYS: 30, // days of Pro per payment
  PRO_PRICE_KOBO: 200000, // 2,000 naira, in kobo (Paystack uses kobo)
  COSTS: { image: 1, gif: 2, music: 2, video: 6 }, // credits per generation
  GEMINI_MODEL: "gemini-3.5-flash-lite",
};

// Publishable key of the SAME Supabase project as your SUPABASE_URL secret.
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_XcSC_32kIuWlIn6oe_VQ4w_zmUfWTqB";

const DAY_MS = 24 * 60 * 60 * 1000;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    if (path === "/webhook/paystack" && request.method === "POST") {
      return handlePaystackWebhook(request, env);
    }
    if (path === "/api/me" && request.method === "GET") return handleMe(request, env);
    if (path === "/api/trial" && request.method === "POST") return handleTrial(request, env);
    if (path === "/api/generate" && request.method === "POST") return handleGenerate(request, env);

    // Everything else is served from /public by the assets binding.
    return new Response("Not found", { status: 404 });
  },
};

// ============================================================================
// SMALL HELPERS
// ============================================================================
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

// Works with both the new sb_secret_ keys and the legacy service_role JWT.
function serviceHeaders(env, extra = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key, "Content-Type": "application/json", ...extra };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  return headers;
}

function publicConfig() {
  return {
    costs: CONFIG.COSTS,
    startCredits: CONFIG.START_CREDITS,
    trialDays: CONFIG.TRIAL_DAYS,
    proDays: CONFIG.PRO_DAYS,
    priceKobo: CONFIG.PRO_PRICE_KOBO,
  };
}

async function getUser(request, env) {
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  try {
    const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const user = await res.json();
    return user && user.id ? user : null;
  } catch (err) {
    return null;
  }
}

// Loads the user's Neptune profile, creating it (with starting credits) on first use.
async function ensureProfile(env, user) {
  const base = `${env.SUPABASE_URL}/rest/v1/neptune_profiles`;
  const read = async () => {
    const res = await fetch(`${base}?id=eq.${user.id}&select=*`, { headers: serviceHeaders(env) });
    if (!res.ok) return null;
    const rows = await res.json();
    return rows[0] || null;
  };

  const existing = await read();
  if (existing) return existing;

  await fetch(base, {
    method: "POST",
    headers: serviceHeaders(env, { Prefer: "resolution=ignore-duplicates,return=minimal" }),
    body: JSON.stringify({
      id: user.id,
      email: user.email,
      tier: "free",
      credits: CONFIG.START_CREDITS,
    }),
  });
  return read();
}

function describeAccess(profile) {
  const now = Date.now();
  const proActive =
    profile.tier === "pro" &&
    (!profile.pro_expires_at || new Date(profile.pro_expires_at).getTime() > now);
  const trialActive = !!profile.trial_ends_at && new Date(profile.trial_ends_at).getTime() > now;

  return {
    signedIn: true,
    credits: typeof profile.credits === "number" ? profile.credits : 0,
    unlimited: proActive || trialActive,
    plan: proActive ? "pro" : trialActive ? "trial" : "free",
    proExpiresAt: proActive ? profile.pro_expires_at : null,
    trialEndsAt: trialActive ? profile.trial_ends_at : null,
    trialAvailable: !profile.trial_used && !proActive && !trialActive,
    ...publicConfig(),
  };
}

async function rpc(env, fn, args) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: serviceHeaders(env),
    body: JSON.stringify(args),
  });
  if (!res.ok) return { ok: false, value: null };
  const text = await res.text();
  return { ok: true, value: text ? JSON.parse(text) : null };
}

// ============================================================================
// /api/me  - who am I, how many credits, what plan
// ============================================================================
async function handleMe(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ signedIn: false, ...publicConfig() });

  const profile = await ensureProfile(env, user);
  if (!profile) {
    return jsonResponse({
      signedIn: true,
      credits: 0,
      unlimited: false,
      plan: "free",
      trialAvailable: false,
      setupError: true,
      ...publicConfig(),
    });
  }
  return jsonResponse(describeAccess(profile));
}

// ============================================================================
// /api/trial  - start the one-time free trial
// ============================================================================
async function handleTrial(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Sign in to start your free trial.", requiresAuth: true }, 401);

  const profile = await ensureProfile(env, user);
  if (!profile) return jsonResponse({ error: "Your account is not set up yet. Try again shortly." }, 500);

  if (describeAccess(profile).unlimited) {
    return jsonResponse({ error: "You already have full access." }, 400);
  }
  if (profile.trial_used) {
    return jsonResponse({ error: "Your free trial has already been used." }, 400);
  }

  const endsAt = new Date(Date.now() + CONFIG.TRIAL_DAYS * DAY_MS).toISOString();
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/neptune_profiles?id=eq.${user.id}&trial_used=eq.false`,
    {
      method: "PATCH",
      headers: serviceHeaders(env, { Prefer: "return=representation" }),
      body: JSON.stringify({ trial_used: true, trial_ends_at: endsAt, updated_at: new Date().toISOString() }),
    }
  );
  const rows = res.ok ? await res.json() : [];
  if (!rows[0]) return jsonResponse({ error: "Could not start the trial. Please try again." }, 400);
  return jsonResponse(describeAccess(rows[0]));
}

// ============================================================================
// PAYSTACK WEBHOOK  - verifies signature, checks amount, grants 30 days of Pro
// ============================================================================
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function handlePaystackWebhook(request, env) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-paystack-signature");

    if (!signature || !env.PAYSTACK_SECRET_KEY) {
      return new Response("Missing signature or secret", { status: 401 });
    }

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(env.PAYSTACK_SECRET_KEY),
      { name: "HMAC", hash: "SHA-512" },
      false,
      ["sign"]
    );
    const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
    const computed = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    if (!timingSafeEqual(computed, signature)) {
      return new Response("Invalid signature", { status: 401 });
    }

    const event = JSON.parse(rawBody);
    const data = event.data || {};
    if (event.event !== "charge.success" || data.status !== "success") {
      return new Response("OK", { status: 200 });
    }

    // Ignore payments below the Pro price (the amount is set in the browser,
    // so it must be re-checked here).
    if (Number(data.amount) < CONFIG.PRO_PRICE_KOBO || data.currency !== "NGN") {
      return new Response("Ignored: amount too low", { status: 200 });
    }

    const metadata = data.metadata || {};
    const userId = metadata.user_id;
    const email = data.customer && data.customer.email;
    const reference = data.reference;
    if (!userId && !email) return new Response("Ignored: no user", { status: 200 });

    const base = `${env.SUPABASE_URL}/rest/v1/neptune_profiles`;
    const filter = userId
      ? `id=eq.${encodeURIComponent(userId)}`
      : `email=eq.${encodeURIComponent(email)}`;

    const lookup = await fetch(`${base}?${filter}&select=id,pro_expires_at,paystack_reference`, {
      headers: serviceHeaders(env),
    });
    const rows = lookup.ok ? await lookup.json() : [];
    const existing = rows[0];

    // Paystack can send the same event more than once.
    if (existing && existing.paystack_reference === reference) {
      return new Response("OK", { status: 200 });
    }

    // Renewing early adds 30 days on top of the time already left.
    const currentEnd =
      existing && existing.pro_expires_at ? new Date(existing.pro_expires_at).getTime() : 0;
    const startFrom = currentEnd > Date.now() ? currentEnd : Date.now();
    const expiresAt = new Date(startFrom + CONFIG.PRO_DAYS * DAY_MS).toISOString();
    const now = new Date().toISOString();

    if (existing) {
      await fetch(`${base}?id=eq.${existing.id}`, {
        method: "PATCH",
        headers: serviceHeaders(env, { Prefer: "return=minimal" }),
        body: JSON.stringify({
          tier: "pro",
          pro_expires_at: expiresAt,
          paystack_reference: reference,
          updated_at: now,
        }),
      });
    } else if (userId) {
      await fetch(base, {
        method: "POST",
        headers: serviceHeaders(env, { Prefer: "resolution=merge-duplicates,return=minimal" }),
        body: JSON.stringify({
          id: userId,
          email,
          tier: "pro",
          pro_expires_at: expiresAt,
          paystack_reference: reference,
          credits: CONFIG.START_CREDITS,
        }),
      });
    }

    return new Response("OK", { status: 200 });
  } catch (err) {
    return new Response(`Webhook error: ${err.message}`, { status: 500 });
  }
}

// ============================================================================
// /api/generate  - chat is free; media costs credits (unless Pro or trial)
// ============================================================================
async function handleGenerate(request, env) {
  try {
    const body = await request.json();
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const mode = body.mode || "chat";
    const history = Array.isArray(body.history) ? body.history : [];

    if (!prompt) return jsonResponse({ error: "Prompt cannot be empty." }, 400);
    if (prompt.length > 4000) return jsonResponse({ error: "Prompt is too long. Keep it under 4,000 characters." }, 400);

    if (mode === "chat") return handleChat(env, prompt, history);

    const cost = CONFIG.COSTS[mode];
    if (!cost) return jsonResponse({ error: "Unknown mode." }, 400);

    const user = await getUser(request, env);
    if (!user) {
      return jsonResponse(
        { error: "Sign in to generate media. New accounts start with free credits.", requiresAuth: true },
        401
      );
    }

    const profile = await ensureProfile(env, user);
    if (!profile) {
      return jsonResponse({ error: "Your account is not set up yet. Try again shortly." }, 500);
    }

    const access = describeAccess(profile);
    let credits = access.credits;
    let charged = false;

    if (!access.unlimited) {
      const spend = await rpc(env, "neptune_spend_credits", { uid: user.id, amount: cost });
      if (!spend.ok) {
        return jsonResponse({ error: "Credits are not set up yet. Please try again later." }, 500);
      }
      if (spend.value === null || spend.value === undefined) {
        return jsonResponse(
          { error: `Not enough credits. ${mode} costs ${cost}.`, requiresUpgrade: true, credits },
          402
        );
      }
      credits = spend.value;
      charged = true;
    }

    const result = await runReplicate(env, mode, prompt);

    if (!result.ok) {
      if (charged) {
        const refund = await rpc(env, "neptune_refund_credits", { uid: user.id, amount: cost });
        credits = refund.ok && typeof refund.value === "number" ? refund.value : credits + cost;
      }
      return jsonResponse({ error: `${result.error} Your credits were not used.`, credits }, 500);
    }

    return jsonResponse({
      type: mode,
      mediaUrl: result.mediaUrl,
      text: `Here is your ${mode}: "${prompt}"`,
      credits,
      unlimited: access.unlimited,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Unexpected server error." }, 500);
  }
}

// ---- Chat (Gemini) ----------------------------------------------------------
async function handleChat(env, prompt, history) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "GEMINI_API_KEY is not configured in Cloudflare." }, 500);
  }

  const contents = [
    ...history
      .slice(-10)
      .filter((m) => m && typeof m.text === "string" && m.text.trim())
      .map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.text }] })),
    { role: "user", parts: [{ text: prompt }] },
  ];
  while (contents.length && contents[0].role !== "user") contents.shift();

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: "You are Neptune, a sharp, helpful, and direct multi-modal AI assistant. Format responses cleanly with Markdown.",
            },
          ],
        },
        contents,
      }),
    }
  );

  const data = await res.json();
  if (!res.ok) {
    return jsonResponse({ error: (data.error && data.error.message) || "Gemini request failed." }, 500);
  }

  const parts =
    data.candidates &&
    data.candidates[0] &&
    data.candidates[0].content &&
    data.candidates[0].content.parts;
  const reply = (parts && parts[0] && parts[0].text) || "No response generated.";
  return jsonResponse({ type: "text", text: reply });
}

// ---- Media (Replicate) --------------------------------------------------------
async function runReplicate(env, mode, prompt) {
  if (!env.REPLICATE_API_TOKEN) {
    return { ok: false, error: "REPLICATE_API_TOKEN is not configured in Cloudflare." };
  }

  const models = {
    image: {
      url: "https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions",
      input: { prompt, num_outputs: 1, aspect_ratio: "1:1", output_format: "webp" },
    },
    music: {
      url: "https://api.replicate.com/v1/models/meta/musicgen/predictions",
      input: { prompt, duration: 10, model_version: "stereo-large" },
    },
    video: {
      url: "https://api.replicate.com/v1/models/minimax/video-01/predictions",
      input: { prompt },
    },
    gif: {
      url: "https://api.replicate.com/v1/models/lucataco/hotshot-xl/predictions",
      input: { prompt, mp4: false },
    },
  };
  const model = models[mode];
  if (!model) return { ok: false, error: "Unknown mode." };

  try {
    const startRes = await fetch(model.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.REPLICATE_API_TOKEN}`,
        "Content-Type": "application/json",
        Prefer: "wait=55",
      },
      body: JSON.stringify({ input: model.input }),
    });
    let prediction = await startRes.json();
    if (!startRes.ok) {
      return { ok: false, error: prediction.detail || "Media generation failed to start." };
    }

    let attempts = 0;
    while (
      (prediction.status === "starting" || prediction.status === "processing") &&
      attempts < 15
    ) {
      await new Promise((r) => setTimeout(r, 2500));
      const poll = await fetch(prediction.urls.get, {
        headers: { Authorization: `Bearer ${env.REPLICATE_API_TOKEN}` },
      });
      prediction = await poll.json();
      attempts++;
    }

    if (prediction.status !== "succeeded") {
      return { ok: false, error: prediction.error || `Generation ended with status: ${prediction.status}.` };
    }

    const mediaUrl = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    if (!mediaUrl) return { ok: false, error: "The model returned no output." };
    return { ok: true, mediaUrl };
  } catch (err) {
    return { ok: false, error: err.message || "Media generation failed." };
  }
}
