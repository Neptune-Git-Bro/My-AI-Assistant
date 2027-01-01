// ============================================================================
// NEPTUNE AI - CLOUDFLARE WORKER (API)
// The frontend lives in /public/index.html (Workers Static Assets).
//
// Secrets needed in Cloudflare:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY
// ============================================================================

// ---- Things you may want to change -----------------------------------------
const CONFIG = {
  START_CREDITS: 15, // free allowance at account creation
  WEEKLY_CREDITS: 15, // reset to this balance every seven days
  WEEKLY_RESET_DAYS: 7,
  COSTS: {}, // media generation is disabled
  GEMINI_MODEL: "gemini-3.5-flash-lite", // everyday chat, reads images, PDFs and audio
  GEMINI_THINK_MODEL: "gemini-3.8-flash", // used when "Think harder" is on
  GEMINI_TTS_MODEL: "gemini-3.8-flash-tts", // natural voice replies
  TTS_VOICE: "Achird", // default voice; request can select any supported prebuilt voice
  VOICE_LIMIT_FREE: 25, // Gemini voice requests per day, free accounts
  MAX_ATTACH_CHARS: 18000000, // total size of photos and files sent with one message
  MAX_AUDIO_CHARS: 6000000, // about 2 minutes of speech
};

// Publishable key of the SAME Supabase project as your SUPABASE_URL secret.
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_XcSC_32kIuWlIn6oe_VQ4w_zmUfWTqB";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_GENERATE_BODY_BYTES = 22 * 1024 * 1024;
const GUEST_CHAT_LIMIT = 15;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) {
      return jsonResponse({ error: "Cross-origin requests are not allowed." }, 403);
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204 });

    if (path === "/api/me" && request.method === "GET") return handleMe(request, env);
    if (path === "/api/points" && request.method === "GET") return handlePoints(request, env);
    if (path === "/api/plugins" && request.method === "GET") return handlePlugins(request, env);
    if (path === "/api/plugins/github/connect" && request.method === "POST") return handleGitHubConnect(request, env);
    if (path === "/api/plugins/github/callback" && request.method === "GET") return handleGitHubCallback(request, env);
    if (path === "/api/plugins/github/repos" && request.method === "GET") return handleGitHubRepos(request, env);
    if (path === "/api/plugins/github/resource" && request.method === "GET") return handleGitHubResource(request, env);
    if (path === "/api/plugins/github/disconnect" && request.method === "POST") return handleGitHubDisconnect(request, env);
    if (path === "/api/chats" && ["GET", "POST", "DELETE"].includes(request.method)) return handleChats(request, env);
    if (path === "/api/memory" && ["GET", "PUT"].includes(request.method)) return handleMemory(request, env);
    if (path === "/api/media-url" && request.method === "POST") return handleMediaUrl(request, env);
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
    headers: { "Content-Type": "application/json" },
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
    pricing: { codeBase: 1, deepThink: 1, agentWork: 1, webSearch: 1, attachments: 1, longTask: 1, maximum: 5 },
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

// Neptune AI state lives in D1. Supabase is used only to verify Auth tokens
// and to store private generated media.
async function ensureProfile(env, user) {
  if (!env.NEPTUNE_DB) throw new Error("Neptune D1 database binding is missing.");
  await env.NEPTUNE_DB.prepare(
    `INSERT OR IGNORE INTO neptune_profiles (id, email, tier, credits, credits_reset_at)
     VALUES (?, ?, 'free', ?, datetime('now', '+7 days'))`
  ).bind(user.id, user.email || null, CONFIG.START_CREDITS).run();
  return env.NEPTUNE_DB.prepare(
    "SELECT id, email, tier, credits, bonus_points, credits_reset_at, custom_memory, created_at, updated_at FROM neptune_profiles WHERE id = ?"
  ).bind(user.id).first();
}

async function refreshWeeklyCredits(env, userId) {
  await env.NEPTUNE_DB.prepare(
    `UPDATE neptune_profiles
     SET credits = ?, credits_reset_at = datetime('now', '+7 days'), updated_at = datetime('now')
     WHERE id = ? AND datetime(credits_reset_at) <= datetime('now')`
  ).bind(CONFIG.WEEKLY_CREDITS, userId).run();
  return env.NEPTUNE_DB.prepare(
    "SELECT credits, bonus_points, credits + bonus_points AS available_points, credits_reset_at FROM neptune_profiles WHERE id = ?"
  ).bind(userId).first();
}

async function spendCredits(env, userId, amount) {
  const row = await env.NEPTUNE_DB.prepare(
    "UPDATE neptune_profiles SET bonus_points = max(bonus_points - ?, 0), credits = credits - max(? - bonus_points, 0), updated_at = datetime('now') WHERE id = ? AND credits + bonus_points >= ? RETURNING credits + bonus_points AS credits"
  ).bind(amount, amount, userId, amount).first();
  return row ? row.credits : null;
}

async function refundCredits(env, userId, amount) {
  const row = await env.NEPTUNE_DB.prepare(
    "UPDATE neptune_profiles SET bonus_points = bonus_points + ?, updated_at = datetime('now') WHERE id = ? RETURNING credits + bonus_points AS credits"
  ).bind(amount, userId).first();
  return row ? row.credits : null;
}


// Server-side metering. Plain chat remains free; coding and higher-compute
// workflows consume points based on request features, never client-supplied cost.
function estimateRequestPoints(body) {
  const codeIntent = /\b(code|coding|programming|debug|refactor|function|component|api|endpoint|script|website|web app|frontend|backend|repository|github|sql|typescript|javascript|python|node|react|next\.js|html|css|deploy)\b/i.test(String(body.prompt || ""));
  const codeTask = body.specialist === "developer" || codeIntent;
  const advanced = body.agentMode === true || body.think === true ||
    body.assistantMode === "deep" || body.search === true;
  if (!codeTask && !advanced) return 0;
  let points = codeTask ? 1 : 0;
  if (body.think === true || body.assistantMode === "deep") points += 1;
  if (body.agentMode === true) points += 1;
  if (body.search === true) points += 1;
  if (Array.isArray(body.attachments) && body.attachments.length) points += 1;
  if (typeof body.prompt === "string" && body.prompt.length > 1800) points += 1;
  return Math.min(5, points);
}

async function handlePoints(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Sign in to view your points." }, 401);
  const profile = await ensureProfile(env, user);
  const current = await refreshWeeklyCredits(env, user.id);
  const rows = await env.NEPTUNE_DB.prepare(
    "SELECT delta, reason, metadata, created_at FROM neptune_points_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 30"
  ).bind(user.id).all();
  return jsonResponse({
    points: current ? current.available_points : (profile.credits + (profile.bonus_points || 0)),
    weeklyPoints: current ? current.credits : profile.credits,
    bonusPoints: current ? current.bonus_points : (profile.bonus_points || 0),
    weeklyAllowance: CONFIG.WEEKLY_CREDITS,
    resetAt: current?.credits_reset_at || profile.credits_reset_at,
    history: (rows.results || []).map((row) => ({
      delta: row.delta, reason: row.reason, createdAt: row.created_at,
      metadata: (() => { try { return JSON.parse(row.metadata || "{}"); } catch { return {}; } })(),
    })),
    pricing: publicConfig().pricing,
  });
}

async function handlePlugins(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Sign in to manage integrations." }, 401);
  const rows = await env.NEPTUNE_DB.prepare(
    "SELECT provider, provider_username, scopes, created_at, updated_at FROM neptune_plugin_connections WHERE user_id = ? ORDER BY provider"
  ).bind(user.id).all();
  const connected = new Map((rows.results || []).map((row) => [row.provider, row]));
  return jsonResponse({
    plugins: [{
      id: "github", name: "GitHub", category: "Development",
      status: connected.has("github") ? "connected" : "not_connected",
      account: connected.get("github")?.provider_username || null,
      scopes: connected.get("github")?.scopes || "",
      capabilities: ["Browse repositories", "Read files", "Inspect branches and pull requests"],
    }],
    githubOAuthConfigured: !!(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.PLUGIN_TOKEN_ENCRYPTION_KEY),
  });
}


function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function pluginEncryptionKey(env) {
  if (!env.PLUGIN_TOKEN_ENCRYPTION_KEY) throw new Error("Plugin token encryption is not configured.");
  const raw = fromBase64(env.PLUGIN_TOKEN_ENCRYPTION_KEY.trim());
  if (raw.length !== 32) throw new Error("Plugin token encryption key must be 32 bytes encoded as Base64.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encryptPluginToken(env, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await pluginEncryptionKey(env);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  const packed = new Uint8Array(iv.length + encrypted.byteLength);
  packed.set(iv); packed.set(new Uint8Array(encrypted), iv.length);
  return toBase64(packed);
}
async function decryptPluginToken(env, packedValue) {
  const packed = fromBase64(packedValue);
  if (packed.length < 29) throw new Error("Stored plugin token is invalid.");
  const key = await pluginEncryptionKey(env);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: packed.slice(0, 12) }, key, packed.slice(12));
  return new TextDecoder().decode(plain);
}
function githubRedirectUri(request, env) {
  return String(env.GITHUB_REDIRECT_URI || new URL("/api/plugins/github/callback", request.url).toString()).trim();
}
function githubResultRedirect(request, result) {
  const target = new URL("/", request.url);
  target.searchParams.set("github", result);
  return Response.redirect(target.toString(), 302);
}
async function handleGitHubConnect(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Sign in to connect GitHub." }, 401);
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.PLUGIN_TOKEN_ENCRYPTION_KEY) {
    return jsonResponse({ error: "GitHub connection is not configured yet. Add the GitHub OAuth credentials and token encryption key to Cloudflare Worker secrets." }, 503);
  }
  const stateBytes = crypto.getRandomValues(new Uint8Array(32));
  const state = toBase64(stateBytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const stateHash = await sha256Hex(state);
  await env.NEPTUNE_DB.prepare(
    "INSERT INTO neptune_oauth_states (state_hash, user_id, provider, expires_at) VALUES (?, ?, 'github', ?)"
  ).bind(stateHash, user.id, Math.floor(Date.now() / 1000) + 600).run();
  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", githubRedirectUri(request, env));
  authorize.searchParams.set("scope", "read:user repo");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("allow_signup", "true");
  return jsonResponse({ authorizeUrl: authorize.toString() });
}
async function handleGitHubCallback(request, env) {
  const url = new URL(request.url);
  if (url.searchParams.has("error")) return githubResultRedirect(request, "cancelled");
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  if (!code || code.length > 2000 || !state || state.length > 200) return jsonResponse({ error: "GitHub returned an invalid connection response." }, 400);
  const stateHash = await sha256Hex(state);
  const saved = await env.NEPTUNE_DB.prepare(
    "SELECT user_id FROM neptune_oauth_states WHERE state_hash = ? AND provider = 'github' AND expires_at > ?"
  ).bind(stateHash, Math.floor(Date.now() / 1000)).first();
  await env.NEPTUNE_DB.prepare("DELETE FROM neptune_oauth_states WHERE state_hash = ?").bind(stateHash).run();
  if (!saved?.user_id) return jsonResponse({ error: "GitHub connection expired or could not be verified. Start again from Neptune." }, 400);
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.PLUGIN_TOKEN_ENCRYPTION_KEY) return jsonResponse({ error: "GitHub connection is not configured." }, 503);
  try {
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: githubRedirectUri(request, env), state }),
    });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error("GitHub token exchange failed.");
    const profileResponse = await fetch("https://api.github.com/user", {
      headers: { Authorization: "Bearer " + tokenData.access_token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    });
    const profile = await profileResponse.json().catch(() => ({}));
    if (!profileResponse.ok || !profile.id || !profile.login) throw new Error("GitHub account verification failed.");
    const encrypted = await encryptPluginToken(env, tokenData.access_token);
    const scopes = tokenData.scope || "read:user repo";
    const sql = "INSERT INTO neptune_plugin_connections (user_id, provider, provider_user_id, provider_username, encrypted_access_token, scopes) VALUES (?, 'github', ?, ?, ?, ?) ON CONFLICT(user_id, provider) DO UPDATE SET provider_user_id = excluded.provider_user_id, provider_username = excluded.provider_username, encrypted_access_token = excluded.encrypted_access_token, scopes = excluded.scopes, updated_at = datetime('now')";
    await env.NEPTUNE_DB.prepare(sql).bind(saved.user_id, String(profile.id), profile.login, encrypted, scopes).run();
    return githubResultRedirect(request, "connected");
  } catch (error) {
    console.error("Neptune GitHub OAuth callback failed:", error);
    return githubResultRedirect(request, "error");
  }
}
async function handleGitHubRepos(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Sign in to view connected repositories." }, 401);
  const connection = await env.NEPTUNE_DB.prepare(
    "SELECT encrypted_access_token FROM neptune_plugin_connections WHERE user_id = ? AND provider = 'github'"
  ).bind(user.id).first();
  if (!connection) return jsonResponse({ error: "Connect GitHub before browsing repositories." }, 404);
  try {
    const token = await decryptPluginToken(env, connection.encrypted_access_token);
    const response = await fetch("https://api.github.com/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member", {
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    });
    const data = await response.json().catch(() => []);
    if (!response.ok || !Array.isArray(data)) return jsonResponse({ error: "GitHub repositories could not be loaded." }, response.status === 401 ? 401 : 502);
    return jsonResponse({ repositories: data.map((repo) => ({
      id: repo.id, fullName: repo.full_name, name: repo.name, private: !!repo.private,
      description: repo.description || "", defaultBranch: repo.default_branch,
      updatedAt: repo.updated_at, url: repo.html_url,
    })) });
  } catch (error) {
    console.error("Neptune GitHub repository request failed:", error);
    return jsonResponse({ error: "GitHub connection could not be used. Reconnect GitHub and try again." }, 502);
  }
}

async function handleGitHubResource(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Sign in to browse GitHub repositories." }, 401);
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") || "";
  const repo = url.searchParams.get("repo") || "";
  const path = url.searchParams.get("path") || "";
  const ref = url.searchParams.get("ref") || "";
  const query = url.searchParams.get("q") || "";
  if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(repo) || repo.includes("..")) {
    return jsonResponse({ error: "Choose a valid repository." }, 400);
  }
  if (!["repo", "contents", "branches", "commits", "issues", "pulls", "search"].includes(kind)) {
    return jsonResponse({ error: "Choose a supported repository resource." }, 400);
  }
  if (kind === "contents" && (path.length > 500 || path.split("/").some((part) => part === "." || part === ".." || /[\\u0000-\\u001f]/.test(part)))) {
    return jsonResponse({ error: "That repository path is not valid." }, 400);
  }
  if (ref.length > 200 || /[\\u0000-\\u001f]/.test(ref)) return jsonResponse({ error: "That Git reference is not valid." }, 400);
  if (kind === "search" && (!query.trim() || query.length > 160)) return jsonResponse({ error: "Enter a short code search query." }, 400);
  const connection = await env.NEPTUNE_DB.prepare(
    "SELECT encrypted_access_token FROM neptune_plugin_connections WHERE user_id = ? AND provider = 'github'"
  ).bind(user.id).first();
  if (!connection) return jsonResponse({ error: "Connect GitHub before browsing repositories." }, 404);
  try {
    const token = await decryptPluginToken(env, connection.encrypted_access_token);
    const [owner, name] = repo.split("/");
    const base = "https://api.github.com";
    let endpoint = "";
    if (kind === "repo") endpoint = base + "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name);
    if (kind === "contents") {
      const encodedPath = path ? "/" + path.split("/").map(encodeURIComponent).join("/") : "";
      endpoint = base + "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/contents" + encodedPath;
    }
    if (kind === "branches") endpoint = base + "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/branches?per_page=100";
    if (kind === "commits") endpoint = base + "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/commits?per_page=20";
    if (kind === "issues") endpoint = base + "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/issues?per_page=20&state=open";
    if (kind === "pulls") endpoint = base + "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name) + "/pulls?per_page=20&state=open";
    if (kind === "search") {
      const params = new URLSearchParams({ q: query.trim() + " repo:" + repo, per_page: "20" });
      endpoint = base + "/search/code?" + params.toString();
    }
    if (kind === "contents" && ref) endpoint += (endpoint.includes("?") ? "&" : "?") + "ref=" + encodeURIComponent(ref);
    const response = await fetch(endpoint, {
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Neptune-AI",
      },
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const status = response.status === 404 ? 404 : response.status === 403 || response.status === 429 ? 429 : 502;
      return jsonResponse({ error: status === 404 ? "That repository resource was not found or is not accessible." : status === 429 ? "GitHub is temporarily rate limiting requests. Try again shortly." : "GitHub could not load that repository resource." }, status);
    }
    if (kind === "contents" && Array.isArray(data)) {
      return jsonResponse({ kind, items: data.slice(0, 200).map((item) => ({
        name: item.name, path: item.path, type: item.type, size: item.size || 0,
        sha: item.sha, url: item.html_url || null,
      })) });
    }
    if (kind === "contents" && data && typeof data === "object" && data.type === "file") {
      if (data.encoding !== "base64" || typeof data.content !== "string" || data.content.length > 400000) {
        return jsonResponse({ error: "This file is too large or uses an unsupported encoding for in-app preview." }, 413);
      }
      const text = new TextDecoder("utf-8", { fatal: false }).decode(fromBase64(data.content.replace(/\\s/g, "")));
      return jsonResponse({ kind, file: { name: data.name, path: data.path, sha: data.sha, size: data.size, text: text.slice(0, 100000), truncated: text.length > 100000, url: data.html_url || null } });
    }
    if (kind === "search") {
      return jsonResponse({ kind, totalCount: data.total_count || 0, items: (data.items || []).slice(0, 20).map((item) => ({ name: item.name, path: item.path, url: item.html_url, repository: item.repository?.full_name })) });
    }
    if (kind === "repo") {
      return jsonResponse({ kind, repository: { fullName: data.full_name, description: data.description || "", private: !!data.private, defaultBranch: data.default_branch, url: data.html_url, language: data.language || null, updatedAt: data.updated_at } });
    }
    const items = Array.isArray(data) ? data : [];
    if (kind === "branches") return jsonResponse({ kind, items: items.slice(0, 100).map((item) => ({ name: item.name, sha: item.commit?.sha })) });
    if (kind === "commits") return jsonResponse({ kind, items: items.slice(0, 20).map((item) => ({ sha: item.sha, message: item.commit?.message || "", author: item.commit?.author?.name || "", date: item.commit?.author?.date || "", url: item.html_url })) });
    if (kind === "issues" || kind === "pulls") return jsonResponse({ kind, items: items.filter((item) => !item.pull_request || kind === "pulls").slice(0, 20).map((item) => ({ number: item.number, title: item.title, state: item.state, user: item.user?.login || "", updatedAt: item.updated_at, url: item.html_url })) });
    return jsonResponse({ error: "GitHub returned an unsupported resource." }, 502);
  } catch (error) {
    console.error("Neptune GitHub resource request failed:", error);
    return jsonResponse({ error: "GitHub could not load that resource. Reconnect and try again." }, 502);
  }
}

async function revokeGitHubAuthorization(env, encryptedAccessToken) {
  if (!encryptedAccessToken) return true;
  const clientId = String(env.GITHUB_CLIENT_ID || "").trim();
  const clientSecret = String(env.GITHUB_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) return false;
  try {
    const accessToken = await decryptPluginToken(env, encryptedAccessToken);
    const basic = btoa(clientId + ":" + clientSecret);
    const response = await fetch("https://api.github.com/applications/" + encodeURIComponent(clientId) + "/grant", {
      method: "DELETE",
      headers: {
        Authorization: "Basic " + basic,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Neptune-AI",
      },
      body: JSON.stringify({ access_token: accessToken }),
      signal: AbortSignal.timeout(10000),
    });
    return response.status === 204 || response.status === 404;
  } catch (error) {
    console.error("Neptune GitHub authorization revocation failed:", error);
    return false;
  }
}

async function handleGitHubDisconnect(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Sign in to manage integrations." }, 401);
  const connection = await env.NEPTUNE_DB.prepare(
    "SELECT encrypted_access_token FROM neptune_plugin_connections WHERE user_id = ? AND provider = 'github'"
  ).bind(user.id).first();
  const githubAccessRevoked = await revokeGitHubAuthorization(env, connection?.encrypted_access_token);
  await env.NEPTUNE_DB.batch([
    env.NEPTUNE_DB.prepare(
      "DELETE FROM neptune_plugin_connections WHERE user_id = ? AND provider = 'github'"
    ).bind(user.id),
    env.NEPTUNE_DB.prepare(
      "DELETE FROM neptune_oauth_states WHERE user_id = ? AND provider = 'github'"
    ).bind(user.id),
  ]);
  return jsonResponse({ disconnected: true, githubAccessRevoked });
}

async function chargeRequestPoints(env, userId, points, requestId) {
  if (!points) return { charged: 0, balance: null };
  const balance = await spendCredits(env, userId, points);
  if (balance === null) return null;
  try {
    await env.NEPTUNE_DB.prepare(
      "INSERT INTO neptune_points_ledger (id, user_id, delta, reason, request_id, metadata) VALUES (?, ?, ?, 'ai_request', ?, ?)"
    ).bind(crypto.randomUUID(), userId, -points, requestId, JSON.stringify({ points })).run();
  } catch (error) {
    await refundCredits(env, userId, points);
    throw error;
  }
  return { charged: points, balance };
}

async function refundRequestPoints(env, userId, points, requestId) {
  if (!points) return;
  await env.NEPTUNE_DB.batch([
    env.NEPTUNE_DB.prepare(
      "UPDATE neptune_profiles SET bonus_points = bonus_points + ?, updated_at = datetime('now') WHERE id = ?"
    ).bind(points, userId),
    env.NEPTUNE_DB.prepare(
      "INSERT INTO neptune_points_ledger (id, user_id, delta, reason, request_id, metadata) VALUES (?, ?, ?, 'request_refund', ?, ?)"
    ).bind(crypto.randomUUID(), userId, points, requestId + ":refund", JSON.stringify({ refundedRequest: requestId })),
  ]);
}

function describeAccess(profile) {
  return {
    signedIn: true,
    credits: typeof profile.available_points === "number" ? profile.available_points : (Number(profile.credits) || 0) + (Number(profile.bonus_points) || 0),
    creditsResetAt: profile.credits_reset_at || null,
    unlimited: false,
    plan: "free",
    ...publicConfig(),
  };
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
  const currentProfile = await refreshWeeklyCredits(env, user.id);
  if (!currentProfile) return jsonResponse({ signedIn: true, setupError: true, ...publicConfig() }, 500);
  const completeProfile = await ensureProfile(env, user);
  return jsonResponse(describeAccess({ ...completeProfile, available_points: currentProfile.available_points }));
}

// ============================================================================
// /api/chats - account-scoped cloud chat storage (Neptune AI only)
// ============================================================================
async function handleChats(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Not signed in." }, 401);
  if (!env.NEPTUNE_DB) return jsonResponse({ error: "Cloud chat storage is not configured." }, 503);

  if (request.method === "GET") {
    const result = await env.NEPTUNE_DB.prepare(
      "SELECT chat_id, title, workspace_id, json(messages) AS messages, updated_at, created_at FROM neptune_chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100"
    ).bind(user.id).all();
    const chats = (result.results || []).map((row) => ({
      ...row,
      messages: typeof row.messages === "string" ? JSON.parse(row.messages) : row.messages,
    }));
    return jsonResponse({ chats });
  }

  if (request.method === "DELETE") {
    const chatId = new URL(request.url).searchParams.get("chat_id") || "";
    if (!chatId || chatId.length > 100) return jsonResponse({ error: "A valid chat ID is required." }, 400);
    await env.NEPTUNE_DB.prepare(
      "DELETE FROM neptune_chats WHERE user_id = ? AND chat_id = ?"
    ).bind(user.id, chatId).run();
    return jsonResponse({ deleted: true });
  }

  const parsed = await readJsonBounded(request, 2 * 1024 * 1024);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const incoming = parsed.value && parsed.value.chats;
  if (!Array.isArray(incoming) || incoming.length > 100) {
    return jsonResponse({ error: "Send a list of up to 100 chats." }, 400);
  }

  const statements = [];
  for (const chat of incoming) {
    if (!chat || typeof chat !== "object" || Array.isArray(chat)) continue;
    const chatId = typeof chat.id === "string" ? chat.id.trim() : "";
    if (!chatId || chatId.length > 100 || !Array.isArray(chat.messages) || chat.messages.length > 200) {
      return jsonResponse({ error: "A chat has an invalid ID or message list." }, 400);
    }
    const messages = [];
    for (const message of chat.messages) {
      if (!message || typeof message !== "object" || !["user", "assistant"].includes(message.role)) continue;
      const item = { role: message.role };
      if (typeof message.text === "string") item.text = message.text.slice(0, 50000);
      if (message.isError === true) item.isError = true;
      if (message.role === "user") {
        if (["chat", "image", "music", "video", "gif"].includes(message.mode)) item.mode = message.mode;
        if (["automatic", "quick", "balanced", "deep"].includes(message.assistantMode)) item.assistantMode = message.assistantMode;
        if (["general", "scholar", "developer", "researcher", "creator", "analyst", "business"].includes(message.specialist)) item.specialist = message.specialist;
        if (typeof message.agentMode === "boolean") item.agentMode = message.agentMode;
        if (typeof message.search === "boolean") item.search = message.search;
        if (typeof message.think === "boolean") item.think = message.think;
        if (typeof message.systemPrompt === "string") item.systemPrompt = message.systemPrompt.slice(0, 2000);
      }
      if (Array.isArray(message.attachments)) {
        item.attachments = message.attachments.slice(0, 10).map((attachment) => ({
          name: typeof attachment?.name === "string" ? attachment.name.slice(0, 200) : "Attachment",
          kind: typeof attachment?.kind === "string" ? attachment.kind.slice(0, 30) : "file",
        }));
      }
      if (typeof message.mediaType === "string") item.mediaType = message.mediaType.slice(0, 30);
      if (!message.mediaPath && typeof message.mediaUrl === "string" && /^https?:\/\//i.test(message.mediaUrl)) item.mediaUrl = message.mediaUrl.slice(0, 2000);
      if (typeof message.mediaPath === "string" && message.mediaPath.startsWith(user.id + "/") && !message.mediaPath.includes("..")) item.mediaPath = message.mediaPath.slice(0, 500);
      if (Array.isArray(message.sources)) item.sources = message.sources.slice(0, 10).map((source) => ({
        title: typeof source?.title === "string" ? source.title.slice(0, 300) : "",
        uri: typeof source?.uri === "string" && /^https?:\/\//i.test(source.uri) ? source.uri.slice(0, 2000) : "",
      })).filter((source) => source.uri);
      if (typeof message.notice === "string") item.notice = message.notice.slice(0, 1000);
      messages.push(item);
    }
    const serialized = JSON.stringify(messages);
    if (new TextEncoder().encode(serialized).byteLength > 500 * 1024) {
      return jsonResponse({ error: "A chat is too large to sync. Remove large attachments and try again." }, 413);
    }
    statements.push(env.NEPTUNE_DB.prepare(
      `INSERT INTO neptune_chats (user_id, chat_id, title, workspace_id, messages, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, chat_id) DO UPDATE SET
         title = excluded.title, workspace_id = excluded.workspace_id,
         messages = excluded.messages, updated_at = excluded.updated_at`
    ).bind(
      user.id,
      chatId,
      typeof chat.title === "string" ? chat.title.slice(0, 200) : "New chat",
      typeof chat.workspaceId === "string" ? chat.workspaceId.slice(0, 100) : null,
      serialized,
      typeof chat.updatedAt === "string" && Number.isFinite(Date.parse(chat.updatedAt))
        ? new Date(chat.updatedAt).toISOString() : new Date().toISOString()
    ));
  }

  if (!statements.length) return jsonResponse({ saved: 0 });
  await env.NEPTUNE_DB.batch(statements);
  return jsonResponse({ saved: statements.length });
}

// ============================================================================
// Private generated media URLs. Paths are always scoped to the verified user.
// ============================================================================
async function createMediaSignedUrl(env, objectPath) {
  const safePath = objectPath.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${supabaseBase(env)}/storage/v1/object/sign/neptune-generated-media/${safePath}`, {
    method: "POST",
    headers: serviceHeaders(env),
    body: JSON.stringify({ expiresIn: 60 * 60 * 24 * 7 }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof (data.signedURL || data.signedUrl) !== "string") {
    throw new Error("Generated media could not be made available.");
  }
  const signed = data.signedURL || data.signedUrl;
  return /^https:\/\//i.test(signed)
    ? signed
    : `${supabaseBase(env)}/storage/v1${signed.startsWith("/") ? signed : "/" + signed}`;
}

async function handleMediaUrl(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Sign in to access your generated media." }, 401);
  const parsed = await readJsonBounded(request, 4000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const path = parsed.value && parsed.value.path;
  if (typeof path !== "string" || path.length > 500 || !path.startsWith(user.id + "/") || path.includes("..")) {
    return jsonResponse({ error: "That media path is not available to this account." }, 403);
  }
  try {
    return jsonResponse({ mediaUrl: await createMediaSignedUrl(env, path) });
  } catch (error) {
    return jsonResponse({ error: "Your private image could not be loaded. Try again shortly." }, 502);
  }
}

// ============================================================================
// /api/memory - private account memory stored in the Neptune AI profile
// ============================================================================
async function handleMemory(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Not signed in." }, 401);
  const profile = await ensureProfile(env, user);
  if (!profile) return jsonResponse({ error: "Your Neptune AI profile could not be loaded." }, 500);

  if (request.method === "GET") {
    let saved = null;
    try { saved = profile.custom_memory ? JSON.parse(profile.custom_memory) : null; } catch (error) {}
    if (!saved || saved.version !== 1) {
      return jsonResponse({ configured: false, memories: [], enabled: true, instructions: "" });
    }
    return jsonResponse({
      configured: true,
      memories: Array.isArray(saved.memories) ? saved.memories.slice(0, 50) : [],
      enabled: saved.enabled !== false,
      instructions: typeof saved.instructions === "string" ? saved.instructions.slice(0, 1200) : "",
    });
  }

  const parsed = await readJsonBounded(request, 20000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const body = parsed.value || {};
  if (!Array.isArray(body.memories) || body.memories.length > 50) {
    return jsonResponse({ error: "Memory must contain up to 50 saved facts." }, 400);
  }
  const memories = [];
  const seen = new Set();
  for (const item of body.memories) {
    if (typeof item !== "string") continue;
    const value = item.trim().replace(/\s+/g, " ").slice(0, 240);
    const key = value.toLowerCase();
    if (value && !seen.has(key)) { seen.add(key); memories.push(value); }
  }
  const saved = {
    version: 1,
    memories,
    enabled: body.enabled !== false,
    instructions: typeof body.instructions === "string" ? body.instructions.trim().slice(0, 1200) : "",
  };
  await env.NEPTUNE_DB.prepare(
    "UPDATE neptune_profiles SET custom_memory = ?, updated_at = datetime('now') WHERE id = ?"
  ).bind(JSON.stringify(saved), user.id).run();
  return jsonResponse({ saved: true, memories: memories.length });
}

// ============================================================================
// /api/generate  - authenticated chat and limited guest access
// ============================================================================
async function readJsonBounded(request, maxBytes) {
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false, status: 413, error: "Request body is too large." };
  }
  if (!request.body) return { ok: false, status: 400, error: "Request body is empty." };

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let totalBytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      totalBytes += part.value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: "Request body is too large." };
      }
      text += decoder.decode(part.value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    return { ok: false, status: 400, error: "Request body must contain valid JSON." };
  }
}

async function gateGuestChat(request, env) {
  const authorization = request.headers.get("Authorization");
  if (authorization) {
    const user = await getUser(request, env);
    return user ? null : jsonResponse({ error: "Your sign-in session is invalid. Sign in again." }, 401);
  }

  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return jsonResponse({ error: "Guest usage protection is unavailable. Please sign in and try again." }, 503);
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.NEPTUNE_DB) {
    return jsonResponse({ error: "Guest usage protection is not configured." }, 503);
  }

  try {
    const hmacKey = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(env.SUPABASE_SERVICE_ROLE_KEY),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signature = await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(ip));
    const guestKey = Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const row = await env.NEPTUNE_DB.prepare(
      `INSERT INTO neptune_guest_usage (guest_key, window_started_at, request_count)
       VALUES (?, unixepoch(), 1)
       ON CONFLICT(guest_key) DO UPDATE SET
         window_started_at = CASE
           WHEN neptune_guest_usage.window_started_at <= unixepoch() - 604800 THEN unixepoch()
           ELSE neptune_guest_usage.window_started_at END,
         request_count = CASE
           WHEN neptune_guest_usage.window_started_at <= unixepoch() - 604800 THEN 1
           ELSE min(neptune_guest_usage.request_count + 1, ?) END,
         updated_at = datetime('now')
       RETURNING request_count, window_started_at`
    ).bind(guestKey, GUEST_CHAT_LIMIT + 1).first();
    if (!row) return jsonResponse({ error: "Guest usage protection is temporarily unavailable. Please try again." }, 503);
    if (row.request_count > GUEST_CHAT_LIMIT) {
      return jsonResponse({
        error: "You have reached the guest chat limit. Sign in to continue using Neptune.",
        remaining: 0,
        resetAt: new Date((row.window_started_at + 604800) * 1000).toISOString(),
      }, 429);
    }
    return { guestKey, windowStartedAt: row.window_started_at };
  } catch (err) {
    console.error("Neptune D1 guest quota failed:", err);
    return jsonResponse({ error: "Guest usage protection is temporarily unavailable. Please try again." }, 503);
  }
}


async function refundGuestUsage(env, guestKey, windowStartedAt) {
  if (!guestKey || !Number.isFinite(windowStartedAt)) return;
  try {
    await env.NEPTUNE_DB.prepare(
      "UPDATE neptune_guest_usage SET request_count = max(request_count - 1, 0), updated_at = datetime('now') WHERE guest_key = ? AND window_started_at = ? AND request_count > 0"
    ).bind(guestKey, windowStartedAt).run();
  } catch (error) {
    console.error("Neptune guest quota refund failed:", error);
  }
}

async function handleGenerate(request, env) {
  const parsedBody = await readJsonBounded(request, MAX_GENERATE_BODY_BYTES);
  if (!parsedBody.ok) return jsonResponse({ error: parsedBody.error }, parsedBody.status);
  const body = parsedBody.value;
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
      const guestGate = await gateGuestChat(request, env);
      if (guestGate instanceof Response) return guestGate;
      const auth = guestGate ? null : await checkUser(request, env);
      const user = auth?.user || null;
      const requestId = globalThis.crypto?.randomUUID?.() || ("req_" + Date.now().toString(36) + Math.random().toString(36).slice(2));
      let charge = null;
      if (user) {
        const profile = await ensureProfile(env, user);
        await refreshWeeklyCredits(env, user.id);
        const points = estimateRequestPoints(body);
        charge = await chargeRequestPoints(env, user.id, points, requestId);
        if (!charge) {
          const latest = await env.NEPTUNE_DB.prepare("SELECT credits + bonus_points AS available_points FROM neptune_profiles WHERE id = ?").bind(user.id).first();
          return jsonResponse({
            error: "You do not have enough points for this task. Choose a lighter mode or earn more points.",
            code: "INSUFFICIENT_POINTS", requiredPoints: points, credits: latest?.available_points || 0,
          }, 402);
        }
      }
      try {
        const response = await handleChat(env, {
          prompt,
          history,
          attachments: body.attachments === undefined ? [] : body.attachments,
          search: !!body.search,
          think: !!body.think,
          voice: !!body.voice,
          systemPrompt: typeof body.systemPrompt === "string" ? body.systemPrompt.trim().slice(0, 2000) : "",
          assistantMode: ["automatic","quick","balanced","deep"].includes(body.assistantMode)?body.assistantMode:"automatic",
          specialist: ["general","scholar","developer","researcher","creator","analyst","business"].includes(body.specialist)?body.specialist:"general",
          agentMode: body.agentMode===true,
        });
        if (!response.ok) {
          if (guestGate) await refundGuestUsage(env, guestGate.guestKey, guestGate.windowStartedAt);
          if (user && charge?.charged) await refundRequestPoints(env, user.id, charge.charged, requestId);
        }
        if (user) {
          const payload = await response.json().catch(() => ({}));
          const latest = await env.NEPTUNE_DB.prepare("SELECT credits + bonus_points AS available_points FROM neptune_profiles WHERE id = ?").bind(user.id).first();
          return jsonResponse({ ...payload, credits: latest?.available_points ?? charge?.balance, chargedPoints: response.ok ? charge?.charged || 0 : 0 }, response.status);
        }
        return response;
      } catch (error) {
        if (guestGate) await refundGuestUsage(env, guestGate.guestKey, guestGate.windowStartedAt);
        if (user && charge?.charged) await refundRequestPoints(env, user.id, charge.charged, requestId);
        throw error;
      }
    }

    return jsonResponse({
      error: "Neptune is now focused on chat, coding and connected tools. Media generation is disabled.",
      code: "MEDIA_GENERATION_DISABLED",
    }, 410);
  } catch (err) {
    console.error("Neptune generation route failed:", err);
    return jsonResponse({ error: err.message || "Unexpected server error." }, 500);
  }
}

// ---- Gemini helpers -----------------------------------------------------------
const CHAT_SYSTEM =
  "You are Neptune, an independent AI assistant with its own identity. Never identify yourself as Gemini, OpenAI, or another underlying model or provider. Never expose provider names, API keys, billing, quotas, raw service errors, or internal routing. If a service fails, explain the problem in simple Neptune-branded language. Be helpful, accurate, direct, and format responses cleanly with Markdown.";
const VOICE_SYSTEM =
  "You are Neptune in a spoken conversation. Be warm, lively, confident, and naturally jovial without sounding exaggerated. " +
  "Reply in one to four short, natural sentences. Use clear conversational English by default. " +
  "When the user speaks Nigerian Pidgin or clearly prefers it, respond naturally in Nigerian Pidgin; do not force Pidgin when it does not fit. " +
  "Use plain spoken language: no markdown, no lists, no emojis and no code blocks. Answer in the language and tone the user uses.";

async function safeJson(request, maxBytes = 8 * 1024 * 1024) {
  const parsed = await readJsonBounded(request, maxBytes);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return {};
  }
  return parsed.value;
}

async function callGemini(env, model, body, apiVersion = "v1beta") {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/${apiVersion}/models/${model}:generateContent`,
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
    return { ok: false, status: res.status, error: (data && data.error && data.error.message) || "Gemini request failed.", providerStatus: data && data.error && data.error.status || null };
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
    return jsonResponse({ error: "Neptune is not configured to respond right now. Please try again later." }, 500);
  }

  const parts = checked.parts;
  parts.push({ text: opts.prompt });
  const contents = startWithUser([...buildHistory(opts.history), { role: "user", parts }]);
  let system = opts.voice ? `${CHAT_SYSTEM}\n${VOICE_SYSTEM}` : CHAT_SYSTEM;
  if (opts.systemPrompt) system += `\n\nWorkspace & User Instructions:\n${opts.systemPrompt}`;
  const responseModes={automatic:"Match depth to task difficulty.",quick:"Give concise answers.",balanced:"Give useful practical explanations.",deep:"Carefully examine assumptions, alternatives, calculations, and edge cases."};
  system+="\n\nResponse mode: "+responseModes[opts.assistantMode]+(opts.agentMode?" Work in a structured agent-like way, use available research tools when enabled, verify claims, and never claim external actions unless confirmed.":"");
  const personaPrompts={scholar:"Teach accurately, define concepts, show calculations, and include knowledge checks.",developer:"Prioritize secure maintainable code, accessibility, edge cases, and tests.",researcher:"Compare evidence, cite sources, flag uncertainty, and separate findings from assumptions.",creator:"Produce original creative concepts and polished natural writing.",analyst:"Use evidence, assumptions, comparisons, and clear conclusions.",business:"Focus on strategy, customers, operations, risks, and measurable outcomes."};
  if(personaPrompts[opts.specialist])system+="\n\nSpecialist role: "+opts.specialist+". "+personaPrompts[opts.specialist];
  if(opts.think||opts.assistantMode==="deep")system+=" Think carefully and work through the problem step by step before answering.";
  const base = { systemInstruction: { parts: [{ text: system }] }, contents };
  const model = opts.think ? CONFIG.GEMINI_THINK_MODEL : CONFIG.GEMINI_MODEL;

  let notice = "";
  let result = { ok: false, error: "Gemini is not configured." };

  if (env.GEMINI_API_KEY) {
    result = await callGemini(env, model, opts.search ? { ...base, tools: [{ google_search: {} }] } : base);
    if (!result.ok && opts.search) notice = "Live web search is unavailable right now; this reply may not include current information.";
    if (!result.ok && opts.think && !opts.search) {
      const standard = await callGemini(env, CONFIG.GEMINI_MODEL, base);
      if (standard.ok) { result = standard; notice = "Deep Think is temporarily unavailable, so Neptune used its standard response mode."; }
    }
  }

  // OpenAI fallback is billable and only enabled when its API key is configured.
  // This fallback is text-only; inline image/PDF data stays on the Gemini path.
  if (!result.ok && env.OPENAI_API_KEY && checked.parts.every((part) => typeof part.text === "string")) {
    const fallback = await callOpenAI(env, contents, system, opts.think);
    if (fallback.ok) {
      return jsonResponse({ type: "text", text: fallback.text, sources: [], notice });
    }
    console.error("Neptune alternate response route failed:",fallback.error);return jsonResponse({error:"Neptune could not complete that response right now. Please try again shortly."},502);
  }
  if (!result.ok) { console.error("Neptune chat route failed:",result.error); return jsonResponse({error:"Neptune could not complete that response right now. Please try again shortly."},502); }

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
    return { response: jsonResponse({ error: "Neptune could not verify your sign-in for voice. Refresh the page and try again.", requiresAuth: true, authReason: auth.reason }, 401) };
  }
  const profile = await ensureProfile(env, user);
  if (!profile) {
    return { response: jsonResponse({ error: "Your account is not set up yet. Try again shortly." }, 500) };
  }
  const access = describeAccess(profile);
  const limit = CONFIG.VOICE_LIMIT_FREE;
  const usageDate = new Date().toISOString().slice(0, 10);
  let used;
  try {
    used = await env.NEPTUNE_DB.prepare(
      `INSERT INTO neptune_voice_usage (user_id, usage_date, count)
       VALUES (?, ?, 1)
       ON CONFLICT(user_id, usage_date) DO UPDATE SET count = count + 1
       WHERE neptune_voice_usage.count < ?
       RETURNING count`
    ).bind(user.id, usageDate, limit).first();
  } catch (error) {
    return { response: jsonResponse({ error: "Voice usage tracking is temporarily unavailable." }, 503) };
  }
  if (!used) {
    return {
      response: jsonResponse({
        error: `You have used today's ${limit} voice requests. Your daily voice limit has been reached.`,
        limitReached: true,
      }, 429),
    };
  }
  return { user, access, remaining: limit - used.count, usageDate };
}

// A provider failure must not consume a user's daily voice allowance.
async function refundVoiceUsage(env, userId, usageDate) {
  if (!userId || !usageDate) return;
  await env.NEPTUNE_DB.prepare(
    "UPDATE neptune_voice_usage SET count = max(count - 1, 0) WHERE user_id = ? AND usage_date = ? AND count > 0"
  ).bind(userId, usageDate).run();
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
    return jsonResponse({ error: "Neptune voice is temporarily unavailable. Please try again later." }, 500);
  }
  const body = await safeJson(request);
  const audio = typeof body.audio === "string" ? body.audio : "";
  if (!audio || audio.length > CONFIG.MAX_AUDIO_CHARS) {
    return jsonResponse({ error: "No usable audio received." }, 400);
  }
  const gate = await voiceGate(request, env);
  if (gate.response) return gate.response;

  let result;
  try {
    result = await callGemini(env, CONFIG.GEMINI_MODEL, {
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
  } catch (error) {
    await refundVoiceUsage(env, gate.user.id, gate.usageDate);
    console.error("Neptune voice route failed:", error);
    return jsonResponse({ error: "Neptune voice is temporarily unavailable. Please try again shortly." }, 502);
  }
  if (!result.ok) {
    await refundVoiceUsage(env, gate.user.id, gate.usageDate);
    console.error("Neptune voice route failed:", result.error);
    return jsonResponse({ error: "Neptune voice is temporarily unavailable. Please try again shortly." }, 502);
  }
  return jsonResponse({ text: extractText(result.data), remaining: gate.remaining });
}

async function handleTts(request, env) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "Neptune voice is temporarily unavailable. Please try again later." }, 500);
  }
  const body = await safeJson(request);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return jsonResponse({ error: "Nothing to read." }, 400);

  const gate = await voiceGate(request, env);
  if (gate.response) return gate.response;

  let speech;
  try {
    speech = await synthesize(env, text, body.voice);
  } catch (error) {
    await refundVoiceUsage(env, gate.user.id, gate.usageDate);
    console.error("Neptune TTS route failed:", error);
    return jsonResponse({ error: "Neptune voice is unavailable right now. Please try again." }, 502);
  }
  if (!speech.ok) {
    await refundVoiceUsage(env, gate.user.id, gate.usageDate);
    return jsonResponse(
      { error: "Neptune voice is unavailable right now. Please try again." },
      502
    );
  }
  return jsonResponse({ audio: { data: speech.data, rate: speech.rate }, remaining: gate.remaining });
}

async function handleVoice(request, env) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: "Neptune voice is temporarily unavailable. Please try again later." }, 500);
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

  let result;
  try {
    result = await callGemini(env, CONFIG.GEMINI_MODEL, {
      systemInstruction: { parts: [{ text: VOICE_SYSTEM }] },
      contents,
      generationConfig: { responseMimeType: "application/json" },
    });
  } catch (error) {
    await refundVoiceUsage(env, gate.user.id, gate.usageDate);
    console.error("Neptune audio transcription failed:", error);
    return jsonResponse({ error: "Neptune could not transcribe that audio. Please try again." }, 502);
  }
  if (!result.ok) {
    await refundVoiceUsage(env, gate.user.id, gate.usageDate);
    console.error("Neptune audio transcription failed:", result.error);
    return jsonResponse({ error: "Neptune could not transcribe that audio. Please try again." }, 502);
  }

  const parsed = parseJsonLoose(extractText(result.data));
  const heard = String(parsed.heard || "").trim();
  const reply = String(parsed.reply || "").trim();
  if (!heard && !reply) return jsonResponse({ noSpeech: true, remaining: gate.remaining });

  let speech = { ok: false, error: "No reply." };
  if (reply) {
    try {
      speech = await synthesize(env, reply, body.voice);
    } catch (error) {
      await refundVoiceUsage(env, gate.user.id, gate.usageDate);
      console.error("Neptune combined voice speech failed:", error);
      return jsonResponse({
        heard,
        reply,
        audio: null,
        ttsError: "Neptune voice is temporarily unavailable.",
        remaining: gate.remaining + 1,
      });
    }
    if (!speech.ok) {
      await refundVoiceUsage(env, gate.user.id, gate.usageDate);
    }
  }
  return jsonResponse({
    heard,
    reply,
    audio: speech.ok ? { data: speech.data, rate: speech.rate } : null,
    ttsError: speech.ok || !reply ? undefined : "Neptune voice is temporarily unavailable.",
    remaining: speech.ok || !reply ? gate.remaining : gate.remaining + 1,
  });
}

// Delete only objects beneath the verified user's private media prefix.
async function deleteUserGeneratedMedia(env, userId) {
  const prefix = userId + "/";
  const objects = [];
  const pageSize = 100;
  let offset = 0;

  // Collect first, then delete. This keeps offset pagination stable while listing.
  while (true) {
    const response = await fetch(`${supabaseBase(env)}/storage/v1/object/list/neptune-generated-media`, {
      method: "POST",
      headers: serviceHeaders(env),
      body: JSON.stringify({
        prefix,
        limit: pageSize,
        offset,
        sortBy: { column: "name", order: "asc" },
      }),
    });
    if (!response.ok) throw new Error("Private media listing failed.");
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Private media listing returned an invalid response.");

    for (const row of rows) {
      if (!row || typeof row.name !== "string" || !row.name || row.name.startsWith("/") ||
          row.name.split("/").some((part) => !part || part === "." || part === "..")) {
        throw new Error("Private media listing returned an unsafe object path.");
      }
      // Storage list responses can include virtual folder entries; only delete
      // actual object rows, not those folder placeholders.
      if (row.id == null) continue;
      objects.push(prefix + row.name);
      if (objects.length > 10000) throw new Error("Too many private media objects to safely delete in one request.");
    }

    if (rows.length < pageSize) break;
    offset += rows.length;
  }

  for (let index = 0; index < objects.length; index += pageSize) {
    const response = await fetch(`${supabaseBase(env)}/storage/v1/object/neptune-generated-media`, {
      method: "DELETE",
      headers: serviceHeaders(env),
      body: JSON.stringify({ prefixes: objects.slice(index, index + pageSize) }),
    });
    if (!response.ok) throw new Error("Private media deletion failed.");
  }
  return objects.length;
}

// ============================================================================
// /api/account/delete - deletes Neptune AI data only; preserves shared login
// and all Neptune Wallet records in this shared Supabase project.
// ============================================================================
async function handleDeleteAccount(request, env) {
  const user = await getUser(request, env);
  if (!user) return jsonResponse({ error: "Not signed in." }, 401);
  if (!env.NEPTUNE_DB) return jsonResponse({ error: "Neptune data storage is not configured." }, 503);

  try {
    // Remove private generated media first. If storage deletion fails, retain the
    // D1 records so the user can retry and the request is not reported as complete.
    const deletedMediaObjects = await deleteUserGeneratedMedia(env, user.id);
    const githubConnection = await env.NEPTUNE_DB.prepare(
      "SELECT encrypted_access_token FROM neptune_plugin_connections WHERE user_id = ? AND provider = 'github'"
    ).bind(user.id).first();
    const githubAccessRevoked = await revokeGitHubAuthorization(env, githubConnection?.encrypted_access_token);
    await env.NEPTUNE_DB.batch([
      env.NEPTUNE_DB.prepare("DELETE FROM neptune_chats WHERE user_id = ?").bind(user.id),
      env.NEPTUNE_DB.prepare("DELETE FROM neptune_voice_usage WHERE user_id = ?").bind(user.id),
      env.NEPTUNE_DB.prepare("DELETE FROM neptune_points_ledger WHERE user_id = ?").bind(user.id),
      env.NEPTUNE_DB.prepare("DELETE FROM neptune_reward_events WHERE user_id = ?").bind(user.id),
      env.NEPTUNE_DB.prepare("DELETE FROM neptune_plugin_connections WHERE user_id = ?").bind(user.id),
      env.NEPTUNE_DB.prepare("DELETE FROM neptune_oauth_states WHERE user_id = ?").bind(user.id),
      env.NEPTUNE_DB.prepare("DELETE FROM neptune_profiles WHERE id = ?").bind(user.id),
    ]);
    // Shared Supabase Auth and all Wallet-owned tables are intentionally untouched.
    return jsonResponse({
      deleted: true,
      scope: "neptune_ai_only",
      deletedMediaObjects,
      sharedLoginPreserved: true,
      githubConnected: !!githubConnection,
      githubAccessRevoked,
    });
  } catch (err) {
    console.error("Neptune AI account data deletion failed:", err);
    return jsonResponse({ error: "Neptune AI data deletion could not be completed. Please try again." }, 500);
  }
}
