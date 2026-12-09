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
  GEMINI_MODEL: "gemini-3.5-flash-lite", // everyday chat, reads images, PDFs and audio
  GEMINI_THINK_MODEL: "gemini-3.8-flash", // used when "Think harder" is on
  GEMINI_TTS_MODEL: "gemini-3.1-flash-tts-preview", // natural voice replies
  TTS_VOICE: "Achird", // default voice; request can select any supported prebuilt voice
  VOICE_LIMIT_FREE: 25, // Gemini voice requests per day, free accounts
  VOICE_LIMIT_PRO: 300, // per day, Pro and trial
  MAX_ATTACH_CHARS: 18000000, // total size of photos and files sent with one message
  MAX_AUDIO_CHARS: 6000000, // about 2 minutes of speech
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
    if (path === "/api/transcribe" && request.method === "POST") return handleTranscribe(request, env);
    if (path === "/api/tts" && request.method === "POST") return handleTts(request, env);
    if (path === "/api/voice" && request.method === "POST") return handleVoice(request, env);
    if (path === "/api/account/delete" && request.method === "POST") return handleDeleteAccount(request, env);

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

function supabaseBase(env) {
  return String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
}

async function checkUser(request, env) {
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return { user: null, reason: "missing_bearer_token" };
  const baseUrl = supabaseBase(env);
  if (!baseUrl) return { user: null, reason: "missing_supabase_url" };
  try {
    const res = await fetch(`${baseUrl}/auth/v1/user`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { user: null, reason: `supabase_auth_http_${res.status}` };
    const user = await res.json();
    return user && user.id ? { user, reason: null } : { user: null, reason: "supabase_user_missing_id" };
  } catch (err) {
    return { user: null, reason: "supabase_auth_network_error" };
  }
}

async function getUser(request, env) {
  const result = await checkUser(request, env);
  return result.user;
}

// Loads the user's Neptune profile, creating it (with starting credits) on first use.
async function ensureProfile(env, user) {
  const base = `${supabaseBase(env)}/rest/v1/neptune_profiles`;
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
  const res = await fetch(`${supabaseBase(env)}/rest/v1/rpc/${fn}`, {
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
    `${supabaseBase(env)}/rest/v1/neptune_profiles?id=eq.${user.id}&trial_used=eq.false`,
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

    const base = `${supabaseBase(env)}/rest/v1/neptune_profiles`;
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

    if (mode === "chat") {
      return handleChat(env, {
        prompt,
        history,
        attachments: Array.isArray(body.attachments) ? body.attachments : [],
        search: !!body.search,
        think: !!body.think,
        voice: !!body.voice,
        systemPrompt: typeof body.systemPrompt === "string" ? body.systemPrompt.trim().slice(0, 2000) : "",
      });
    }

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

// ---- Gemini helpers -----------------------------------------------------------
const CHAT_SYSTEM =
  "You are Neptune, a sharp, helpful, and direct multi-modal AI assistant. Format responses cleanly with Markdown.";
const VOICE_SYSTEM =
  "You are Neptune in a spoken conversation. Reply in one to four short, natural sentences. " +
  "Use plain spoken language: no markdown, no lists, no emojis and no code blocks. " +
  "Answer in the language the user speaks.";

async function safeJson(request) {
  try {
    return await request.json();
  } catch (err) {
    return {};
  }
}

async function callGemini(env, model, body) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify(body),
    }
  );
  let data = null;
  try {
    data = await res.json();
  } catch (err) {
    data = null;
  }
  if (!res.ok) {
    return { ok: false, status: res.status, error: (data && data.error && data.error.message) || "Gemini request failed." };
  }
  return { ok: true, data };
}

function candidateParts(data) {
  const c = data && data.candidates && data.candidates[0];
  return (c && c.content && c.content.parts) || [];
}

function extractText(data) {
  return candidateParts(data)
    .map((p) => p.text || "")
    .join("")
    .trim();
}

function buildHistory(history) {
  return history
    .slice(-10)
    .filter((m) => m && typeof m.text === "string" && m.text.trim())
    .map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.text.slice(0, 4000) }] }));
}

function startWithUser(contents) {
  while (contents.length && contents[0].role !== "user") contents.shift();
  return contents;
}

function parseJsonLoose(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    /* fall through */
  }
  const match = /\{[\s\S]*\}/.exec(text || "");
  if (match) {
    try {
      return JSON.parse(match[0]);
    } catch (err) {
      /* fall through */
    }
  }
  return { heard: "", reply: String(text || "").trim() };
}

// ---- Chat (Gemini) ----------------------------------------------------------
async function handleChat(env, opts) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "GEMINI_API_KEY is not configured in Cloudflare." }, 500);
  }

  const attachments = opts.attachments.slice(0, 6);
  let total = 0;
  const parts = [];
  for (const a of attachments) {
    if (a && typeof a.text === "string") {
      total += a.text.length;
      parts.push({ text: `File "${String(a.name || "file").slice(0, 120)}":\n${a.text.slice(0, 60000)}` });
    } else if (a && typeof a.data === "string" && typeof a.mime === "string") {
      if (!/^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/.test(a.mime)) continue;
      total += a.data.length;
      parts.push({ inlineData: { mimeType: a.mime, data: a.data } });
    }
  }
  if (total > CONFIG.MAX_ATTACH_CHARS) {
    return jsonResponse({ error: "Those files are too large. Try fewer or smaller ones." }, 413);
  }
  parts.push({ text: opts.prompt });

  const contents = startWithUser([...buildHistory(opts.history), { role: "user", parts }]);
  let system = opts.voice ? `${CHAT_SYSTEM}\n${VOICE_SYSTEM}` : CHAT_SYSTEM;
  if (opts.systemPrompt) system += `\n\nWorkspace & User Instructions:\n${opts.systemPrompt}`;
  if (opts.think) system += " Think carefully and work through the problem step by step before answering.";
  const base = { systemInstruction: { parts: [{ text: system }] }, contents };
  const model = opts.think ? CONFIG.GEMINI_THINK_MODEL : CONFIG.GEMINI_MODEL;

  let notice = "";
  let result = await callGemini(env, model, opts.search ? { ...base, tools: [{ google_search: {} }] } : base);

  if (!result.ok && opts.search) {
    notice = "Web search is not available on the current Google AI plan, so this answer comes from the model alone.";
    result = await callGemini(env, model, base);
  }
  if (!result.ok && opts.think) {
    notice = notice || "Think harder was unavailable, so this used the standard model.";
    result = await callGemini(env, CONFIG.GEMINI_MODEL, base);
  }
  if (!result.ok) return jsonResponse({ error: result.error }, 500);

  const text = extractText(result.data) || "No response generated.";
  const meta = result.data.candidates && result.data.candidates[0] && result.data.candidates[0].groundingMetadata;
  const seen = new Set();
  const sources = ((meta && meta.groundingChunks) || [])
    .map((c) => c && c.web)
    .filter((w) => w && w.uri && !seen.has(w.uri) && seen.add(w.uri))
    .slice(0, 5)
    .map((w) => ({ title: w.title || w.uri, uri: w.uri }));

  return jsonResponse({ type: "text", text, sources, notice });
}

// ---- Voice (Gemini audio in, natural voice out) ---------------------------------
async function voiceGate(request, env) {
  const auth = await checkUser(request, env);
  const user = auth.user;
  if (!user) {
    return { response: jsonResponse({ error: "Neptune could not verify your sign-in for voice. Refresh the page and try again.", requiresAuth: true, fallback: true, authReason: auth.reason }, 401) };
  }
  const profile = await ensureProfile(env, user);
  if (!profile) {
    return { response: jsonResponse({ error: "Your account is not set up yet. Try again shortly.", fallback: true }, 500) };
  }
  const access = describeAccess(profile);
  const limit = access.unlimited ? CONFIG.VOICE_LIMIT_PRO : CONFIG.VOICE_LIMIT_FREE;
  const used = await rpc(env, "neptune_use_voice", { uid: user.id, daily_limit: limit });
  if (!used.ok) {
    return {
      response: jsonResponse(
        { error: "Voice is not set up yet. Run the SQL setup in Supabase.", fallback: true },
        500
      ),
    };
  }
  if (used.value === null || used.value === undefined) {
    return {
      response: jsonResponse(
        {
          error: `You have used today's ${limit} voice requests. Using the phone voice instead.`,
          fallback: true,
          limitReached: true,
        },
        429
      ),
    };
  }
  return { user, access, remaining: used.value };
}

const TTS_VOICES = new Set([
  "Achernar", "Achird", "Algenib", "Algieba", "Alnilam", "Aoede", "Autonoe",
  "Callirrhoe", "Charon", "Despina", "Enceladus", "Erinome", "Fenrir", "Gacrux",
  "Iapetus", "Kore", "Laomedeia", "Leda", "Orus", "Puck", "Pulcherrima",
  "Rasalgethi", "Sadachbia", "Sadaltager", "Schedar", "Sulafat", "Umbriel",
  "Vindemiatrix", "Zephyr", "Zubenelgenubi",
]);

async function synthesize(env, text, requestedVoice) {
  const clean = String(text).replace(/\s+/g, " ").trim().slice(0, 1600);
  if (!clean) return { ok: false, error: "Nothing to read." };

  const result = await callGemini(env, CONFIG.GEMINI_TTS_MODEL, {
    contents: [{ parts: [{ text: `Say in a calm, soft-spoken, gentle voice at an unhurried pace: ${clean}` }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICES.has(requestedVoice) ? requestedVoice : CONFIG.TTS_VOICE } } },
    },
  });
  if (!result.ok) return { ok: false, error: result.error };

  const inline = candidateParts(result.data)
    .map((p) => p.inlineData || p.inline_data)
    .find(Boolean);
  if (!inline || !inline.data) return { ok: false, error: "No audio returned." };

  const match = /rate=(\d+)/.exec(inline.mimeType || inline.mime_type || "");
  return { ok: true, data: inline.data, rate: match ? Number(match[1]) : 24000 };
}

async function handleTranscribe(request, env) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "GEMINI_API_KEY is not configured in Cloudflare." }, 500);
  }
  const body = await safeJson(request);
  const audio = typeof body.audio === "string" ? body.audio : "";
  if (!audio || audio.length > CONFIG.MAX_AUDIO_CHARS) {
    return jsonResponse({ error: "No usable audio received." }, 400);
  }
  const gate = await voiceGate(request, env);
  if (gate.response) return gate.response;

  const result = await callGemini(env, CONFIG.GEMINI_MODEL, {
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: body.mime || "audio/wav", data: audio } },
          {
            text: "Transcribe this audio exactly as spoken. Return only the transcript text and nothing else. If there is no speech, return an empty string.",
          },
        ],
      },
    ],
  });
  if (!result.ok) return jsonResponse({ error: result.error }, 500);
  return jsonResponse({ text: extractText(result.data), remaining: gate.remaining });
}

async function handleTts(request, env) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "GEMINI_API_KEY is not configured in Cloudflare.", fallback: true }, 500);
  }
  const body = await safeJson(request);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return jsonResponse({ error: "Nothing to read." }, 400);

  const gate = await voiceGate(request, env);
  if (gate.response) return gate.response;

  const speech = await synthesize(env, text, body.voice);
  if (!speech.ok) {
    return jsonResponse(
      { error: "Natural voice is unavailable right now. Using the phone voice.", fallback: true, detail: speech.error },
      502
    );
  }
  return jsonResponse({ audio: { data: speech.data, rate: speech.rate }, remaining: gate.remaining });
}

async function handleVoice(request, env) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "GEMINI_API_KEY is not configured in Cloudflare.", fallback: true }, 500);
  }
  const body = await safeJson(request);
  const audio = typeof body.audio === "string" ? body.audio : "";
  if (!audio || audio.length > CONFIG.MAX_AUDIO_CHARS) {
    return jsonResponse({ error: "No usable audio received." }, 400);
  }
  const gate = await voiceGate(request, env);
  if (gate.response) return gate.response;

  const contents = startWithUser([
    ...buildHistory(Array.isArray(body.history) ? body.history : []),
    {
      role: "user",
      parts: [
        { inlineData: { mimeType: body.mime || "audio/wav", data: audio } },
        {
          text: 'Respond with JSON only, in exactly this shape: {"heard":"<what the user said, transcribed>","reply":"<your spoken reply>"}. If there is no speech, use empty strings.',
        },
      ],
    },
  ]);

  const result = await callGemini(env, CONFIG.GEMINI_MODEL, {
    systemInstruction: { parts: [{ text: VOICE_SYSTEM }] },
    contents,
    generationConfig: { responseMimeType: "application/json" },
  });
  if (!result.ok) return jsonResponse({ error: result.error, fallback: true }, 500);

  const parsed = parseJsonLoose(extractText(result.data));
  const heard = String(parsed.heard || "").trim();
  const reply = String(parsed.reply || "").trim();
  if (!heard && !reply) return jsonResponse({ noSpeech: true, remaining: gate.remaining });

  const speech = reply ? await synthesize(env, reply, body.voice) : { ok: false, error: "No reply." };
  return jsonResponse({
    heard,
    reply,
    audio: speech.ok ? { data: speech.data, rate: speech.rate } : null,
    ttsError: speech.ok ? undefined : speech.error,
    remaining: gate.remaining,
  });
}

// ============================================================================
// /api/account/delete - deletes Neptune AI data only; preserves shared login
// and all Neptune Wallet records in this shared Supabase project.
// ============================================================================
async function handleDeleteAccount(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Not signed in." }, 401);

  const userId = encodeURIComponent(user.id);
  const base = supabaseBase(env);
  // Delete child records first. Deleting sessions also cascades their messages.
  // Never delete auth.users or public.profiles: those belong to shared identity
  // and Neptune Wallet, respectively.
  const aiTables = [
    ["neptune_messages", `user_id=eq.${userId}`],
    ["neptune_sessions", `user_id=eq.${userId}`],
    ["neptune_prompts", `user_id=eq.${userId}`],
    ["neptune_personas", `user_id=eq.${userId}`],
    ["neptune_workspaces", `user_id=eq.${userId}`],
    ["neptune_voice_usage", `user_id=eq.${userId}`],
    ["neptune_profiles", `id=eq.${userId}`],
  ];

  try {
    for (const [table, filter] of aiTables) {
      const response = await fetch(`${base}/rest/v1/${table}?${filter}`, {
        method: "DELETE",
        headers: serviceHeaders(env, { Prefer: "return=minimal" }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        console.error("Neptune AI data deletion failed for", table, response.status, detail);
        return jsonResponse({
          error: "Neptune AI data deletion is incomplete. Your shared login and Neptune Wallet data were not intentionally deleted. Please retry or contact support."
        }, 500);
      }
    }

    return jsonResponse({ deleted: true, scope: "neptune_ai_only", sharedLoginPreserved: true });
  } catch (err) {
    console.error("Neptune AI account data deletion failed:", err);
    return jsonResponse({ error: "Neptune AI data deletion failed. Please try again." }, 500);
  }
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
