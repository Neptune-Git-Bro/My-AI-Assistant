// ============================================================================
// NEPTUNE AI - CLOUDFLARE WORKER (API)
// The frontend lives in /public/index.html (Workers Static Assets).
//
// Secrets needed in Cloudflare:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY,
//   REPLICATE_API_TOKEN
// ============================================================================

// ---- Things you may want to change -----------------------------------------
const CONFIG = {
  START_CREDITS: 15, // free allowance at account creation
  WEEKLY_CREDITS: 15, // reset to this balance every seven days
  WEEKLY_RESET_DAYS: 7,
  COSTS: { image: 1, gif: 2, music: 2, video: 6 }, // credits per generation
  GEMINI_MODEL: "gemini-3.5-flash-lite", // everyday chat, reads images, PDFs and audio
  GEMINI_THINK_MODEL: "gemini-3.8-flash", // used when "Think harder" is on
  GEMINI_TTS_MODEL: "gemini-3.1-flash-tts-preview", // natural voice replies
  TTS_VOICE: "Achird", // default voice; request can select any supported prebuilt voice
  VOICE_LIMIT_FREE: 25, // Gemini voice requests per day, free accounts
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

    if (path === "/api/me" && request.method === "GET") return handleMe(request, env);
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
    weeklyCredits: CONFIG.WEEKLY_CREDITS,
    weeklyResetDays: CONFIG.WEEKLY_RESET_DAYS,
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
      credits_reset_at: new Date(Date.now() + CONFIG.WEEKLY_RESET_DAYS * DAY_MS).toISOString(),
    }),
  });
  return read();
}

function describeAccess(profile) {
  return {
    signedIn: true,
    credits: typeof profile.credits === "number" ? profile.credits : 0,
    creditsResetAt: profile.credits_reset_at || null,
    unlimited: false,
    plan: "free",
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
// /api/me  - authenticated account and current weekly credit balance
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
      setupError: true,
      ...publicConfig(),
    });
  }
  const refreshed = await rpc(env, "neptune_refresh_weekly_credits", { p_uid: user.id });
  if (!refreshed.ok || typeof refreshed.value !== "number") {
    return jsonResponse({ signedIn: true, setupError: true, error: "Weekly credits could not be refreshed.", ...publicConfig() }, 500);
  }
  const currentProfile = await ensureProfile(env, user);
  if (!currentProfile) return jsonResponse({ signedIn: true, setupError: true, ...publicConfig() }, 500);
  return jsonResponse(describeAccess(currentProfile));
}

// ============================================================================
// /api/generate  - chat is free; media generation spends weekly credits
// ============================================================================
async function handleGenerate(request, env) {
  let body;
  try {
    body = await request.json();
  } catch (err) {
    return jsonResponse({ error: "Request body must contain valid JSON." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "Request body must be a JSON object." }, 400);
  }
  try {
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const mode = body.mode || "chat";
    const history = Array.isArray(body.history) ? body.history : [];

    if (!prompt) return jsonResponse({ error: "Prompt cannot be empty." }, 400);
    if (prompt.length > 4000) return jsonResponse({ error: "Prompt is too long. Keep it under 4,000 characters." }, 400);

    if (mode === "chat") {
      return handleChat(env, {
        prompt,
        history,
        attachments: body.attachments === undefined ? [] : body.attachments,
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

    const refreshed = await rpc(env, "neptune_refresh_weekly_credits", { p_uid: user.id });
    if (!refreshed.ok || typeof refreshed.value !== "number") {
      return jsonResponse({ error: "Weekly credits could not be refreshed. Please try again later." }, 500);
    }
    const currentProfile = await ensureProfile(env, user);
    if (!currentProfile) return jsonResponse({ error: "Your account is not set up yet." }, 500);
    const access = describeAccess(currentProfile);
    let credits = access.credits;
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
    const charged = true;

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

// ---- Attachment validation -------------------------------------------------
const MAX_ATTACHMENT_COUNT = 6;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENT_TEXT_CHARS = 60000;
const ALLOWED_INLINE_MIME = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "image/heic", "image/heif", "application/pdf",
]);

function cleanAttachmentName(value) {
  return String(value || "file").replace(/[\x00-\x1f\x7f]/g, "").slice(0, 120) || "file";
}

function decodedBase64Length(data) {
  if (!data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return -1;
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return (data.length / 4) * 3 - padding;
}

function hasValidFileSignature(mime, data) {
  // Decode only the first 32 Base64 characters; supported signatures fit here.
  let header;
  try { header = atob(data.slice(0, 32)); } catch (err) { return false; }
  const byte = (i) => header.charCodeAt(i);
  const ascii = (start, end) => header.slice(start, end);

  if (mime === "image/jpeg") return byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff;
  if (mime === "image/png") return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => byte(i) === v);
  if (mime === "image/gif") return ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a";
  if (mime === "image/webp") return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (mime === "application/pdf") return ascii(0, 5) === "%PDF-";
  if (mime === "image/heic" || mime === "image/heif") {
    if (ascii(4, 8) !== "ftyp") return false;
    return ["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(ascii(8, 12));
  }
  return false;
}

function validateChatAttachments(input) {
  if (!Array.isArray(input)) return { ok: false, status: 400, error: "Attachments must be a list." };
  if (input.length > MAX_ATTACHMENT_COUNT) return { ok: false, status: 400, error: "You can attach up to 6 files at a time." };

  let total = 0;
  const parts = [];
  for (const attachment of input) {
    if (!attachment || typeof attachment !== "object" || Array.isArray(attachment)) {
      return { ok: false, status: 400, error: "One of the attachments is invalid." };
    }

    const name = cleanAttachmentName(attachment.name);
    if (typeof attachment.text === "string") {
      if (attachment.text.length > MAX_ATTACHMENT_TEXT_CHARS) {
        return { ok: false, status: 413, error: name + " is too large. Text files must be 60,000 characters or fewer." };
      }
      total += attachment.text.length;
      parts.push({ text: 'File "' + name + '":\n' + attachment.text });
    } else {
      if (typeof attachment.data !== "string" || typeof attachment.mime !== "string") {
        return { ok: false, status: 400, error: name + " is not a supported attachment." };
      }

      const mime = attachment.mime.trim().toLowerCase();
      if (!ALLOWED_INLINE_MIME.has(mime)) {
        return { ok: false, status: 400, error: name + " has an unsupported file type." };
      }
      const byteLength = decodedBase64Length(attachment.data);
      if (byteLength <= 0) return { ok: false, status: 400, error: name + " is not valid Base64 file data." };
      if (byteLength > MAX_ATTACHMENT_BYTES) return { ok: false, status: 413, error: name + " is larger than 10 MB." };
      if (!hasValidFileSignature(mime, attachment.data)) {
        return { ok: false, status: 415, error: name + " does not match its declared file type." };
      }

      total += attachment.data.length;
      parts.push({ inlineData: { mimeType: mime, data: attachment.data } });
    }

    if (total > CONFIG.MAX_ATTACH_CHARS) {
      return { ok: false, status: 413, error: "Those files are too large together. Try fewer or smaller ones." };
    }
  }
  return { ok: true, parts };
}

// ---- OpenAI fallback (enabled only when an OpenAI API key is configured) ----
async function callOpenAI(env, contents, system, think) {
  if (!env.OPENAI_API_KEY) return { ok: false, error: "OpenAI fallback is not enabled." };
  const messages = [{ role: "system", content: system }];
  for (const item of contents) {
    const text = (item.parts || []).map((part) => part && part.text ? part.text : "").filter(Boolean).join("\n");
    if (!text) continue;
    messages.push({ role: item.role === "model" ? "assistant" : "user", content: text });
  }
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.OPENAI_API_KEY },
    body: JSON.stringify({ model: think ? "gpt-4.1" : "gpt-4.1-mini", messages, max_completion_tokens: 4096 }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: data && data.error && data.error.message ? data.error.message : "OpenAI request failed." };
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  return typeof text === "string" && text.trim() ? { ok: true, text: text.trim() } : { ok: false, error: "OpenAI returned an empty response." };
}
// ---- Chat (Gemini) ----------------------------------------------------------
async function handleChat(env, opts) {
  const checked = validateChatAttachments(opts.attachments);
  if (!checked.ok) return jsonResponse({ error: checked.error }, checked.status);

  if (!env.GEMINI_API_KEY && !env.OPENAI_API_KEY) {
    return jsonResponse({ error: "No AI provider is configured. Add Gemini or OpenAI billing credentials in Cloudflare." }, 500);
  }

  const parts = checked.parts;
  parts.push({ text: opts.prompt });
  const contents = startWithUser([...buildHistory(opts.history), { role: "user", parts }]);
  let system = opts.voice ? `${CHAT_SYSTEM}\n${VOICE_SYSTEM}` : CHAT_SYSTEM;
  if (opts.systemPrompt) system += `\n\nWorkspace & User Instructions:\n${opts.systemPrompt}`;
  if (opts.think) system += " Think carefully and work through the problem step by step before answering.";
  const base = { systemInstruction: { parts: [{ text: system }] }, contents };
  const model = opts.think ? CONFIG.GEMINI_THINK_MODEL : CONFIG.GEMINI_MODEL;

  let notice = "";
  let provider = "gemini";
  let result = { ok: false, error: "Gemini is not configured." };

  if (env.GEMINI_API_KEY) {
    result = await callGemini(env, model, opts.search ? { ...base, tools: [{ google_search: {} }] } : base);
    if (!result.ok && opts.search) notice = "Live web search was unavailable from Gemini; the fallback answer may not include live search results.";
    if (!result.ok && opts.think && !opts.search) {
      const standard = await callGemini(env, CONFIG.GEMINI_MODEL, base);
      if (standard.ok) { result = standard; notice = "The advanced Gemini model was unavailable, so the standard Gemini model answered."; }
    }
  }

  // OpenAI fallback is billable and only enabled when its API key is configured.
  // This fallback is text-only; inline image/PDF data stays on the Gemini path.
  if (!result.ok && env.OPENAI_API_KEY && checked.parts.every((part) => typeof part.text === "string")) {
    const fallback = await callOpenAI(env, contents, system, opts.think);
    if (fallback.ok) {
      provider = "openai";
      return jsonResponse({ type: "text", text: fallback.text, sources: [], notice: [notice, "Neptune used its configured OpenAI fallback."].filter(Boolean).join(" "), provider });
    }
    return jsonResponse({ error: fallback.error, provider: "openai" }, 502);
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

  return jsonResponse({ type: "text", text, sources, notice, provider });
}

// ---- Voice (Gemini audio in, natural voice out) ---------------------------------
async function voiceGate(request, env) {
  const auth = await checkUser(request, env);
  const user = auth.user;
  if (!user) {
    return { response: jsonResponse({ error: "Neptune could not verify your sign-in for voice. Refresh the page and try again.", requiresAuth: true, authReason: auth.reason }, 401) };
  }
  const profile = await ensureProfile(env, user);
  if (!profile) {
    return { response: jsonResponse({ error: "Your account is not set up yet. Try again shortly." }, 500) };
  }
  const access = describeAccess(profile);
  const limit = CONFIG.VOICE_LIMIT_FREE;
  const used = await rpc(env, "neptune_use_voice", { uid: user.id, daily_limit: limit });
  if (!used.ok) {
    return {
      response: jsonResponse(
        { error: "Voice is not set up yet. Run the SQL setup in Supabase." },
        500
      ),
    };
  }
  if (used.value === null || used.value === undefined) {
    return {
      response: jsonResponse(
        {
          error: `You have used today's ${limit} voice requests. Your daily voice limit has been reached.`,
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

  const femaleVoices = new Set([
    "Achernar", "Aoede", "Autonoe", "Callirrhoe", "Despina", "Erinome",
    "Gacrux", "Kore", "Laomedeia", "Leda", "Pulcherrima", "Sulafat",
    "Vindemiatrix", "Zephyr",
  ]);
  const voiceName = TTS_VOICES.has(requestedVoice) ? requestedVoice : CONFIG.TTS_VOICE;
  const voiceStyle = femaleVoices.has(voiceName)
    ? "Use a clearly feminine adult voice."
    : "Use a clearly masculine adult voice.";

  const result = await callGemini(env, CONFIG.GEMINI_TTS_MODEL, {
    contents: [{ parts: [{ text: `Speak the following text in a calm, natural, soft-spoken voice at an unhurried pace. ${voiceStyle} Keep the selected voice's gender clear and consistent. Text: ${clean}` }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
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
    return jsonResponse({ error: "GEMINI_API_KEY is not configured in Cloudflare." }, 500);
  }
  const body = await safeJson(request);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return jsonResponse({ error: "Nothing to read." }, 400);

  const gate = await voiceGate(request, env);
  if (gate.response) return gate.response;

  const speech = await synthesize(env, text, body.voice);
  if (!speech.ok) {
    return jsonResponse(
      { error: "Natural voice is unavailable right now. Please try again.", detail: speech.error },
      502
    );
  }
  return jsonResponse({ audio: { data: speech.data, rate: speech.rate }, remaining: gate.remaining });
}

async function handleVoice(request, env) {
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
  if (!result.ok) return jsonResponse({ error: result.error }, 500);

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
