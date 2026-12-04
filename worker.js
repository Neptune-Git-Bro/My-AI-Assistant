// ============================================================================
// NEPTUNE AI — PRODUCTION CLOUDFLARE WORKER (FRONTEND + API + PAYSTACK WEBHOOK)
// ============================================================================

const SUPABASE_URL = "https://taxccodqdwzjcahqxeul.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_XcSC_32kIuWlIn6oe_VQ4w_zmUfWTqB";
const PAYSTACK_PUBLIC_KEY = "pk_test_d383e7516a8b00904eccab72a2f9cdce002420a4";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. CORS Preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
        },
      });
    }

    // 2. Paystack Webhook Handler (/webhook/paystack)
    if (url.pathname === "/webhook/paystack" && request.method === "POST") {
      return handlePaystackWebhook(request, env);
    }

    // 3. AI Generation Endpoint (/api/generate)
    if (url.pathname === "/api/generate" && request.method === "POST") {
      return handleGenerate(request, env);
    }

    // 4. Serve Frontend Web Application
    return new Response(renderHTML(), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  },
};

// ============================================================================
// BACKEND: PAYSTACK HMAC SHA-512 WEBHOOK VERIFICATION & TIER UPGRADE
// ============================================================================
async function handlePaystackWebhook(request, env) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-paystack-signature");

    if (!signature || !env.PAYSTACK_SECRET_KEY) {
      return new Response("Missing signature or secret", { status: 401 });
    }

    // Verify HMAC-SHA512 signature using Web Crypto API
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(env.PAYSTACK_SECRET_KEY),
      { name: "HMAC", hash: "SHA-512" },
      false,
      ["sign"]
    );
    const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
    const computedHash = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    if (computedHash !== signature) {
      return new Response("Invalid signature", { status: 401 });
    }

    const event = JSON.parse(rawBody);

    if (event.event === "charge.success" && event.data && event.data.status === "success") {
      const metadata = event.data.metadata || {};
      const userId = metadata.user_id;
      const customerEmail = event.data.customer && event.data.customer.email;
      const reference = event.data.reference;

      // Upgrade user in neptune_profiles for 30 days
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const patchPayload = {
        tier: "pro",
        pro_expires_at: expiresAt,
        paystack_reference: reference,
        updated_at: new Date().toISOString(),
      };

      const filterQuery = userId
        ? `id=eq.${encodeURIComponent(userId)}`
        : `email=eq.${encodeURIComponent(customerEmail)}`;

      await fetch(`${env.SUPABASE_URL}/rest/v1/neptune_profiles?${filterQuery}`, {
        method: "PATCH",
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(patchPayload),
      });
    }

    return new Response("OK", { status: 200 });
  } catch (err) {
    return new Response(`Webhook error: ${err.message}`, { status: 500 });
  }
}

// ============================================================================
// BACKEND: AUTHENTICATED AI ROUTER (GEMINI CHAT + REPLICATE MEDIA)
// ============================================================================
async function handleGenerate(request, env) {
  try {
    const body = await request.json();
    const { prompt, mode = "chat", history = [] } = body;
    const authHeader = request.headers.get("Authorization") || "";
    const token = authHeader.replace("Bearer ", "").trim();

    if (!prompt || !prompt.trim()) {
      return jsonResponse({ error: "Prompt cannot be empty." }, 400);
    }

    // Verify User & Tier for Pro Modes (image, music, video, gif)
    let userProfile = null;
    if (token) {
      const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${token}`,
        },
      });
      if (userRes.ok) {
        const userData = await userRes.json();
        const profRes = await fetch(
          `${env.SUPABASE_URL}/rest/v1/neptune_profiles?id=eq.${userData.id}&select=*`,
          {
            headers: {
              apikey: env.SUPABASE_SERVICE_ROLE_KEY,
              Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            },
          }
        );
        if (profRes.ok) {
          const rows = await profRes.json();
          userProfile = rows[0] || null;
        }
      }
    }

    const isProMode = ["image", "music", "video", "gif"].includes(mode);
    const hasActivePro =
      userProfile &&
      userProfile.tier === "pro" &&
      (!userProfile.pro_expires_at || new Date(userProfile.pro_expires_at) > new Date());

    if (isProMode && !hasActivePro) {
      return jsonResponse(
        {
          error: "Pro subscription required for Image, Music, Video, and GIF generation.",
          requiresPro: true,
        },
        403
      );
    }

    // MODE 1: TEXT CHAT (GEMINI)
    if (mode === "chat") {
      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "GEMINI_API_KEY is not configured in Cloudflare." }, 500);
      }

      const contents = [
        ...history.slice(-10).map((m) => ({
          role: m.role === "user" ? "user" : "model",
          parts: [{ text: m.text }],
        })),
        { role: "user", parts: [{ text: prompt }] },
      ];

      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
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

      const geminiData = await geminiRes.json();
      if (!geminiRes.ok) {
        return jsonResponse(
          { error: (geminiData.error && geminiData.error.message) || "Gemini API request failed." },
          500
        );
      }

      const reply =
        (geminiData.candidates &&
          geminiData.candidates[0] &&
          geminiData.candidates[0].content &&
          geminiData.candidates[0].content.parts &&
          geminiData.candidates[0].content.parts[0] &&
          geminiData.candidates[0].content.parts[0].text) ||
        "No response generated.";
      return jsonResponse({ type: "text", text: reply });
    }

    // MODE 2: PRO MEDIA GENERATION (REPLICATE)
    if (!env.REPLICATE_API_TOKEN) {
      return jsonResponse({ error: "REPLICATE_API_TOKEN is not configured in Cloudflare." }, 500);
    }

    let modelEndpoint = "";
    let replicateInput = {};

    if (mode === "image") {
      modelEndpoint = "https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions";
      replicateInput = { prompt, num_outputs: 1, aspect_ratio: "1:1", output_format: "webp" };
    } else if (mode === "music") {
      modelEndpoint = "https://api.replicate.com/v1/models/meta/musicgen/predictions";
      replicateInput = { prompt, duration: 10, model_version: "stereo-large" };
    } else if (mode === "video") {
      modelEndpoint = "https://api.replicate.com/v1/models/minimax/video-01/predictions";
      replicateInput = { prompt };
    } else if (mode === "gif") {
      modelEndpoint = "https://api.replicate.com/v1/models/lucataco/hotshot-xl/predictions";
      replicateInput = { prompt, mp4: false };
    }

    const startRes = await fetch(modelEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.REPLICATE_API_TOKEN}`,
        "Content-Type": "application/json",
        Prefer: "wait=55",
      },
      body: JSON.stringify({ input: replicateInput }),
    });

    const prediction = await startRes.json();
    if (!startRes.ok) {
      return jsonResponse(
        { error: prediction.detail || "Media generation failed to start." },
        500
      );
    }

    let finalPred = prediction;
    let attempts = 0;
    while (
      (finalPred.status === "starting" || finalPred.status === "processing") &&
      attempts < 15
    ) {
      await new Promise((r) => setTimeout(r, 2500));
      const pollRes = await fetch(finalPred.urls.get, {
        headers: { Authorization: `Bearer ${env.REPLICATE_API_TOKEN}` },
      });
      finalPred = await pollRes.json();
      attempts++;
    }

    if (finalPred.status !== "succeeded") {
      return jsonResponse(
        { error: finalPred.error || `Generation status: ${finalPred.status}` },
        500
      );
    }

    const mediaUrl = Array.isArray(finalPred.output)
      ? finalPred.output[0]
      : finalPred.output;

    return jsonResponse({
      type: mode,
      mediaUrl,
      text: `Generated ${mode} for: "${prompt}"`,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Unexpected server error." }, 500);
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

// ============================================================================
// FRONTEND: EDITORIAL UI (LIGHT/DARK/SYSTEM, NEPTUNE EMBLEM, MULTI-OAUTH)
// ============================================================================
function renderHTML() {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <title>Neptune — Multi-Modal AI Studio</title>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
  <script src="https://js.paystack.co/v1/inline.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/marked/marked.min.js"></script>
  <style>
    :root {
      --font-sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
      --font-mono: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
      --radius-sm: 8px;
      --radius-md: 12px;
      --radius-lg: 18px;
      --radius-pill: 999px;
      --transition: 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
    }

    /* DARK THEME (DEFAULT) */
    [data-theme="dark"] {
      --bg-app: #0c0e12;
      --bg-sidebar: #11141a;
      --bg-surface: #171b23;
      --bg-surface-hover: #1e232e;
      --bg-active-item: #1c2432;
      --bg-user-bubble: #1e2532;
      --bg-input: #151921;
      --bg-modal: #141820;
      --border-subtle: rgba(255, 255, 255, 0.08);
      --border-strong: rgba(255, 255, 255, 0.15);
      --text-primary: #f1f5f9;
      --text-secondary: #94a3b8;
      --text-muted: #64748b;
      --accent: #38bdf8;
      --accent-soft: rgba(56, 189, 248, 0.14);
      --accent-text: #08121e;
      --pro-gold: #f59e0b;
      --pro-soft: rgba(245, 158, 11, 0.14);
      --danger: #ef4444;
      --shadow-lg: 0 20px 45px rgba(0, 0, 0, 0.55);
    }

    /* LIGHT THEME */
    [data-theme="light"] {
      --bg-app: #f8fafc;
      --bg-sidebar: #f1f5f9;
      --bg-surface: #ffffff;
      --bg-surface-hover: #e2e8f0;
      --bg-active-item: #e0f2fe;
      --bg-user-bubble: #0f172a;
      --bg-input: #ffffff;
      --bg-modal: #ffffff;
      --border-subtle: rgba(15, 23, 42, 0.08);
      --border-strong: rgba(15, 23, 42, 0.16);
      --text-primary: #0f172a;
      --text-secondary: #475569;
      --text-muted: #64748b;
      --accent: #0284c7;
      --accent-soft: rgba(2, 132, 199, 0.1);
      --accent-text: #ffffff;
      --pro-gold: #d97706;
      --pro-soft: rgba(217, 119, 6, 0.12);
      --danger: #dc2626;
      --shadow-lg: 0 20px 45px rgba(15, 23, 42, 0.12);
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-tap-highlight-color: transparent;
    }

    html, body {
      height: 100%;
      width: 100%;
      background: var(--bg-app);
      color: var(--text-primary);
      font-family: var(--font-sans);
      overflow: hidden;
      line-height: 1.5;
    }

    .app-shell {
      display: flex;
      height: 100dvh;
      width: 100%;
      position: relative;
    }

    /* SIDEBAR */
    .sidebar {
      width: 284px;
      background: var(--bg-sidebar);
      border-right: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      height: 100%;
      z-index: 40;
      transition: transform 0.25s ease;
    }

    @media (max-width: 820px) {
      .sidebar {
        position: fixed;
        top: 0;
        left: 0;
        bottom: 0;
        transform: translateX(-100%);
        box-shadow: var(--shadow-lg);
      }
      .sidebar.open {
        transform: translateX(0);
      }
    }

    .sidebar-backdrop {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(3px);
      z-index: 35;
    }
    .sidebar-backdrop.show {
      display: block;
    }

    .sidebar-header {
      padding: 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--border-subtle);
    }

    .brand-lockup {
      display: flex;
      align-items: center;
      gap: 10px;
      font-weight: 700;
      font-size: 16px;
      letter-spacing: -0.02em;
      color: var(--text-primary);
    }

    .icon-btn {
      background: transparent;
      border: 1px solid transparent;
      color: var(--text-secondary);
      width: 34px;
      height: 34px;
      border-radius: var(--radius-sm);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: var(--transition);
    }
    .icon-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .sidebar-actions {
      padding: 12px 14px 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .nav-action-btn {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
      transition: var(--transition);
    }
    .nav-action-btn:hover {
      border-color: var(--border-strong);
      background: var(--bg-surface-hover);
    }

    .nav-action-btn .count-pill {
      margin-left: auto;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: var(--radius-pill);
      background: var(--accent-soft);
      color: var(--accent);
    }

    .search-box-wrap {
      padding: 6px 14px 10px;
      position: relative;
    }
    .search-box-wrap svg {
      position: absolute;
      left: 25px;
      top: 50%;
      transform: translateY(-55%);
      color: var(--text-muted);
      pointer-events: none;
    }
    .search-input {
      width: 100%;
      padding: 8px 12px 8px 34px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 13px;
      outline: none;
    }
    .search-input:focus {
      border-color: var(--accent);
    }

    .section-label {
      padding: 4px 16px 6px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }

    .chat-list {
      flex: 1;
      overflow-y: auto;
      padding: 0 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .chat-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 11px;
      border-radius: var(--radius-md);
      font-size: 13.5px;
      color: var(--text-secondary);
      cursor: pointer;
      border-left: 3px solid transparent;
      transition: var(--transition);
    }
    .chat-item:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }
    .chat-item.active {
      background: var(--bg-active-item);
      color: var(--text-primary);
      font-weight: 600;
      border-left-color: var(--accent);
    }
    .chat-item-title {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 195px;
    }
    .chat-del-btn {
      background: none;
      border: none;
      color: var(--text-muted);
      cursor: pointer;
      padding: 2px 5px;
      border-radius: 4px;
      font-size: 14px;
    }
    .chat-del-btn:hover {
      color: var(--danger);
    }

    /* SIDEBAR FOOTER: THEME SWITCHER + ACCOUNT CARD */
    .sidebar-footer {
      padding: 12px 14px;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      gap: 10px;
      background: var(--bg-sidebar);
    }

    .theme-switcher {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 3px;
      gap: 3px;
    }
    .theme-btn {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font-size: 11.5px;
      font-weight: 500;
      padding: 6px 4px;
      border-radius: 9px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      transition: var(--transition);
    }
    .theme-btn.active {
      background: var(--bg-active-item);
      color: var(--accent);
      font-weight: 600;
    }

    .account-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 10px;
      border-radius: var(--radius-md);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
    }
    .account-info {
      display: flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
    }
    .avatar-circle {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 700;
      font-size: 13px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .account-meta {
      min-width: 0;
    }
    .account-name {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 130px;
    }
    .account-sub {
      font-size: 11px;
      color: var(--text-muted);
    }

    .auth-trigger-btn {
      padding: 6px 11px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: transparent;
      color: var(--text-primary);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .auth-trigger-btn:hover {
      background: var(--bg-surface-hover);
    }

    /* MAIN WORKSPACE */
    .main-area {
      flex: 1;
      display: flex;
      flex-direction: column;
      height: 100%;
      min-width: 0;
      background: var(--bg-app);
    }

    .topbar {
      height: 58px;
      padding: 0 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--border-subtle);
      background: var(--bg-app);
      flex-shrink: 0;
    }

    .topbar-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .mobile-menu-btn {
      display: none;
    }
    @media (max-width: 820px) {
      .mobile-menu-btn {
        display: inline-flex;
      }
    }

    .topbar-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .tier-badge {
      padding: 5px 11px;
      border-radius: var(--radius-pill);
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.04em;
      cursor: pointer;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .tier-badge.pro {
      background: var(--pro-soft);
      border-color: rgba(245, 158, 11, 0.35);
      color: var(--pro-gold);
    }

    .new-chat-pill {
      padding: 6px 12px;
      border-radius: var(--radius-pill);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }

    /* MESSAGES FEED */
    .messages-container {
      flex: 1;
      overflow-y: auto;
      padding: 24px 16px;
      display: flex;
      flex-direction: column;
      gap: 18px;
      max-width: 820px;
      width: 100%;
      margin: 0 auto;
    }

    .welcome-hero {
      margin: auto;
      text-align: center;
      max-width: 440px;
      padding: 20px 12px;
    }
    .welcome-emblem {
      width: 56px;
      height: 56px;
      margin: 0 auto 16px;
      border-radius: 16px;
      background: var(--accent-soft);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--accent);
    }
    .welcome-hero h1 {
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-bottom: 8px;
    }
    .welcome-hero p {
      font-size: 14px;
      color: var(--text-secondary);
      margin-bottom: 20px;
    }
    .starter-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      text-align: left;
    }
    .starter-chip {
      padding: 11px 12px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 12.5px;
      cursor: pointer;
      transition: var(--transition);
    }
    .starter-chip:hover {
      border-color: var(--accent);
    }

    .msg-row {
      display: flex;
      gap: 12px;
      align-items: flex-start;
    }
    .msg-row.user {
      justify-content: flex-end;
    }

    .bot-avatar {
      width: 30px;
      height: 30px;
      border-radius: 9px;
      background: var(--accent-soft);
      color: var(--accent);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 2px;
    }

    .msg-bubble {
      max-width: 85%;
      padding: 12px 15px;
      border-radius: var(--radius-lg);
      font-size: 14.5px;
      line-height: 1.6;
      word-break: break-word;
    }
    .msg-row.user .msg-bubble {
      background: var(--bg-user-bubble);
      color: #f8fafc;
      border-bottom-right-radius: 4px;
    }
    .msg-row.assistant .msg-bubble {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      color: var(--text-primary);
      border-top-left-radius: 4px;
    }

    .msg-bubble pre {
      background: #090b0f;
      color: #e2e8f0;
      padding: 12px;
      border-radius: 10px;
      overflow-x: auto;
      font-family: var(--font-mono);
      font-size: 12.5px;
      margin: 10px 0;
    }
    .msg-bubble code {
      font-family: var(--font-mono);
      font-size: 13px;
    }

    .media-output {
      margin-top: 10px;
      border-radius: var(--radius-md);
      overflow: hidden;
      border: 1px solid var(--border-subtle);
    }
    .media-output img, .media-output video {
      width: 100%;
      display: block;
      max-height: 380px;
      object-fit: cover;
    }
    .media-output audio {
      width: 100%;
      padding: 8px;
    }

    /* COMPOSER BAR */
    .composer-wrap {
      padding: 10px 14px calc(12px + env(safe-area-inset-bottom));
      max-width: 820px;
      width: 100%;
      margin: 0 auto;
    }

    .mode-strip {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 8px;
      scrollbar-width: none;
    }
    .mode-strip::-webkit-scrollbar {
      display: none;
    }

    .mode-pill {
      padding: 5px 12px;
      border-radius: var(--radius-pill);
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: var(--transition);
    }
    .mode-pill.active {
      background: var(--accent);
      color: var(--accent-text);
      border-color: var(--accent);
    }
    .mode-pill .pro-dot {
      font-size: 10px;
      padding: 1px 5px;
      border-radius: 6px;
      background: var(--pro-soft);
      color: var(--pro-gold);
    }
    .mode-pill.active .pro-dot {
      background: rgba(0, 0, 0, 0.2);
      color: inherit;
    }

    .composer-box {
      display: flex;
      align-items: flex-end;
      gap: 8px;
      background: var(--bg-input);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-lg);
      padding: 8px 10px 8px 14px;
    }
    .composer-box:focus-within {
      border-color: var(--accent);
    }

    .composer-textarea {
      flex: 1;
      border: none;
      background: transparent;
      color: var(--text-primary);
      font-family: inherit;
      font-size: 14.5px;
      resize: none;
      max-height: 130px;
      min-height: 24px;
      outline: none;
      padding: 4px 0;
    }

    .send-btn {
      width: 36px;
      height: 36px;
      border-radius: 12px;
      border: none;
      background: var(--accent);
      color: var(--accent-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      transition: var(--transition);
    }
    .send-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    /* MODALS (AUTH, PRO UPGRADE, GALLERY) */
    .modal-overlay {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.65);
      backdrop-filter: blur(5px);
      z-index: 60;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .modal-overlay.open {
      display: flex;
    }

    .modal-card {
      width: 100%;
      max-width: 400px;
      background: var(--bg-modal);
      border: 1px solid var(--border-strong);
      border-radius: 20px;
      padding: 24px;
      box-shadow: var(--shadow-lg);
      position: relative;
      max-height: 90dvh;
      overflow-y: auto;
    }

    .modal-close {
      position: absolute;
      top: 16px;
      right: 16px;
      background: var(--bg-surface-hover);
      border: none;
      color: var(--text-secondary);
      width: 30px;
      height: 30px;
      border-radius: 50%;
      cursor: pointer;
      font-size: 16px;
    }

    .auth-header {
      text-align: center;
      margin-bottom: 18px;
    }
    .auth-header h2 {
      font-size: 20px;
      font-weight: 700;
      margin-top: 10px;
    }
    .auth-header p {
      font-size: 13px;
      color: var(--text-secondary);
      margin-top: 4px;
    }

    .oauth-stack {
      display: flex;
      flex-direction: column;
      gap: 9px;
      margin-bottom: 16px;
    }

    .oauth-btn {
      width: 100%;
      padding: 11px 14px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 13.5px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      cursor: pointer;
      transition: var(--transition);
    }
    .oauth-btn:hover {
      background: var(--bg-surface-hover);
    }

    .divider-line {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--text-muted);
      font-size: 12px;
      margin-bottom: 16px;
    }
    .divider-line::before, .divider-line::after {
      content: "";
      flex: 1;
      height: 1px;
      background: var(--border-subtle);
    }

    .auth-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 3px;
      margin-bottom: 14px;
    }
    .auth-tab {
      padding: 7px;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font-size: 13px;
      font-weight: 600;
      border-radius: 9px;
      cursor: pointer;
    }
    .auth-tab.active {
      background: var(--bg-active-item);
      color: var(--accent);
    }

    .field-group {
      margin-bottom: 12px;
    }
    .field-group label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      color: var(--text-secondary);
      margin-bottom: 5px;
    }
    .field-input-wrap {
      position: relative;
    }
    .field-input {
      width: 100%;
      padding: 10px 12px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 14px;
      outline: none;
    }
    .field-input:focus {
      border-color: var(--accent);
    }
    .toggle-pw-btn {
      position: absolute;
      right: 10px;
      top: 50%;
      transform: translateY(-50%);
      background: none;
      border: none;
      color: var(--text-muted);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }

    .primary-submit-btn {
      width: 100%;
      padding: 12px;
      border-radius: var(--radius-md);
      border: none;
      background: var(--accent);
      color: var(--accent-text);
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      margin-top: 4px;
    }

    .auth-footer-links {
      margin-top: 12px;
      text-align: center;
    }
    .text-link-btn {
      background: none;
      border: none;
      color: var(--accent);
      font-size: 12.5px;
      cursor: pointer;
    }

    .status-banner {
      font-size: 12.5px;
      padding: 9px 11px;
      border-radius: var(--radius-sm);
      margin-bottom: 12px;
      display: none;
    }
    .status-banner.error {
      display: block;
      background: rgba(239, 68, 68, 0.14);
      color: #f87171;
      border: 1px solid rgba(239, 68, 68, 0.3);
    }
    .status-banner.success {
      display: block;
      background: rgba(16, 185, 129, 0.14);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.3);
    }

    /* PRO CARD */
    .pro-price-box {
      padding: 16px;
      border-radius: var(--radius-md);
      background: var(--pro-soft);
      border: 1px solid rgba(245, 158, 11, 0.3);
      margin: 14px 0;
      text-align: center;
    }
    .pro-price-box .amount {
      font-size: 28px;
      font-weight: 800;
      color: var(--pro-gold);
    }
    .pro-perks {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 9px;
      margin-bottom: 18px;
      font-size: 13.5px;
      color: var(--text-secondary);
    }
    .pro-perks li {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .gallery-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-top: 14px;
    }
    .gallery-card {
      border-radius: var(--radius-md);
      overflow: hidden;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
    }
    .gallery-card img {
      width: 100%;
      height: 120px;
      object-fit: cover;
      display: block;
    }
    .gallery-card p {
      padding: 6px 8px;
      font-size: 11px;
      color: var(--text-secondary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  </style>
</head>
<body>

<div class="app-shell">
  <div class="sidebar-backdrop" id="sidebarBackdrop" onclick="toggleSidebar(false)"></div>

  <!-- SIDEBAR -->
  <aside class="sidebar" id="sidebar">
    <div class="sidebar-header">
      <div class="brand-lockup">
        <!-- Custom Neptune Orbital Trident SVG Emblem -->
        <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <circle cx="16" cy="16" r="11" stroke="var(--accent)" stroke-width="2" stroke-opacity="0.35"/>
          <ellipse cx="16" cy="16" rx="14.5" ry="5.5" transform="rotate(-24 16 16)" stroke="var(--accent)" stroke-width="1.8"/>
          <path d="M16 6.5V25.5M11.5 10.5V14.5C11.5 16.985 13.515 19 16 19C18.485 19 20.5 16.985 20.5 14.5V10.5" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M14 8.5L16 6L18 8.5" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>Neptune</span>
      </div>
      <button class="icon-btn" onclick="toggleSidebar(false)" aria-label="Close sidebar">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>

    <div class="sidebar-actions">
      <button class="nav-action-btn" onclick="createNewChat()">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
        <span>New conversation</span>
      </button>
      <button class="nav-action-btn" onclick="openModal('galleryModal')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
        <span>Media gallery</span>
        <span class="count-pill" id="galleryCount">0</span>
      </button>
    </div>

    <div class="search-box-wrap">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
      <input type="text" class="search-input" id="chatSearchInput" placeholder="Search history..." oninput="renderChatList()" />
    </div>

    <div class="section-label">Recent Sessions</div>
    <div class="chat-list" id="chatList"></div>

    <div class="sidebar-footer">
      <!-- 3-Way Theme Switcher -->
      <div class="theme-switcher" role="group" aria-label="Theme mode">
        <button class="theme-btn" data-theme-val="light" onclick="setTheme('light')">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
          Light
        </button>
        <button class="theme-btn" data-theme-val="dark" onclick="setTheme('dark')">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>
          Dark
        </button>
        <button class="theme-btn" data-theme-val="system" onclick="setTheme('system')">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>
          System
        </button>
      </div>

      <!-- User Account Status -->
      <div class="account-card">
        <div class="account-info">
          <div class="avatar-circle" id="userAvatar">N</div>
          <div class="account-meta">
            <div class="account-name" id="userDisplayName">Guest Session</div>
            <div class="account-sub" id="userPlanLabel">Free Tier</div>
          </div>
        </div>
        <button class="auth-trigger-btn" id="authActionBtn" onclick="handleAuthButtonClick()">Sign in</button>
      </div>
    </div>
  </aside>

  <!-- MAIN WORKSPACE -->
  <main class="main-area">
    <header class="topbar">
      <div class="topbar-left">
        <button class="icon-btn mobile-menu-btn" onclick="toggleSidebar(true)" aria-label="Open menu">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
        </button>
        <div class="brand-lockup">
          <svg width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <circle cx="16" cy="16" r="11" stroke="var(--accent)" stroke-width="2" stroke-opacity="0.35"/>
            <ellipse cx="16" cy="16" rx="14.5" ry="5.5" transform="rotate(-24 16 16)" stroke="var(--accent)" stroke-width="1.8"/>
            <path d="M16 6.5V25.5M11.5 10.5V14.5C11.5 16.985 13.515 19 16 19C18.485 19 20.5 16.985 20.5 14.5V10.5" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>Neptune</span>
        </div>
      </div>

      <div class="topbar-right">
        <button class="tier-badge" id="headerTierBadge" onclick="openModal('proModal')">FREE · Upgrade</button>
        <button class="new-chat-pill" onclick="createNewChat()">+ New</button>
      </div>
    </header>

    <section class="messages-container" id="messagesContainer"></section>

    <div class="composer-wrap">
      <div class="mode-strip" id="modeStrip">
        <button class="mode-pill active" data-mode="chat" onclick="selectMode('chat')">Chat</button>
        <button class="mode-pill" data-mode="image" onclick="selectMode('image')">Image <span class="pro-dot">PRO</span></button>
        <button class="mode-pill" data-mode="music" onclick="selectMode('music')">Music <span class="pro-dot">PRO</span></button>
        <button class="mode-pill" data-mode="video" onclick="selectMode('video')">Video <span class="pro-dot">PRO</span></button>
        <button class="mode-pill" data-mode="gif" onclick="selectMode('gif')">GIF <span class="pro-dot">PRO</span></button>
      </div>

      <div class="composer-box">
        <textarea
          id="promptInput"
          class="composer-textarea"
          rows="1"
          placeholder="Message Neptune..."
          oninput="autoResizeTextarea(this)"
          onkeydown="handleComposerKey(event)"
        ></textarea>
        <button class="send-btn" id="sendBtn" onclick="sendMessage()" aria-label="Send message">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
        </button>
      </div>
    </div>
  </main>
</div>

<!-- AUTH MODAL (GOOGLE, GITHUB, EMAIL) -->
<div class="modal-overlay" id="authModal">
  <div class="modal-card">
    <button class="modal-close" onclick="closeModal('authModal')">&times;</button>
    <div class="auth-header">
      <div class="welcome-emblem" style="width:44px;height:44px;margin-bottom:8px;">
        <svg width="24" height="24" viewBox="0 0 32 32" fill="none">
          <ellipse cx="16" cy="16" rx="14.5" ry="5.5" transform="rotate(-24 16 16)" stroke="currentColor" stroke-width="2"/>
          <path d="M16 6.5V25.5M11.5 10.5V14.5C11.5 16.985 13.515 19 16 19C18.485 19 20.5 16.985 20.5 14.5V10.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        </svg>
      </div>
      <h2 id="authTitle">Welcome to Neptune</h2>
      <p>Sync your workspace and unlock Pro media tools</p>
    </div>

    <div class="status-banner" id="authStatus"></div>

    <div class="oauth-stack">
      <button class="oauth-btn" onclick="signInWithOAuthProvider('google')">
        <svg width="18" height="18" viewBox="0 0 24 24">
          <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
          <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"/>
          <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"/>
          <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
        </svg>
        Continue with Google
      </button>

      <button class="oauth-btn" onclick="signInWithOAuthProvider('github')">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/>
        </svg>
        Continue with GitHub
      </button>
    </div>

    <div class="divider-line">or continue with email</div>

    <div class="auth-tabs">
      <button class="auth-tab active" id="tabSignin" onclick="switchAuthTab('signin')">Sign In</button>
      <button class="auth-tab" id="tabSignup" onclick="switchAuthTab('signup')">Create Account</button>
    </div>

    <form onsubmit="handleEmailAuth(event)">
      <div class="field-group">
        <label for="authEmail">Email Address</label>
        <input type="email" id="authEmail" class="field-input" placeholder="you@example.com" required />
      </div>
      <div class="field-group">
        <label for="authPassword">Password</label>
        <div class="field-input-wrap">
          <input type="password" id="authPassword" class="field-input" placeholder="••••••••" minlength="6" required />
          <button type="button" class="toggle-pw-btn" onclick="togglePasswordVisibility()">Show</button>
        </div>
      </div>
      <button type="submit" class="primary-submit-btn" id="emailAuthSubmitBtn">Sign In</button>
    </form>

    <div class="auth-footer-links">
      <button type="button" class="text-link-btn" onclick="sendPasswordReset()">Forgot password?</button>
    </div>
  </div>
</div>

<!-- PRO UPGRADE MODAL -->
<div class="modal-overlay" id="proModal">
  <div class="modal-card">
    <button class="modal-close" onclick="closeModal('proModal')">&times;</button>
    <div class="auth-header">
      <h2>Neptune Pro Studio</h2>
      <p>Full multi-modal creative generation</p>
    </div>

    <div class="pro-price-box">
      <div class="amount">₦2,000 <span style="font-size:13px;font-weight:500;">/ month</span></div>
      <div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">Instant activation via Paystack</div>
    </div>

    <ul class="pro-perks">
      <li><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--pro-gold)" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg> High-resolution AI Image generation</li>
      <li><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--pro-gold)" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg> Custom stereo Music & Afrobeat tracks</li>
      <li><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--pro-gold)" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg> AI Video clips & animated GIF loops</li>
      <li><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--pro-gold)" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg> Unlimited Gemini fast chat & code help</li>
    </ul>

    <button class="primary-submit-btn" style="background:var(--pro-gold);color:#090d16;" onclick="startPaystackCheckout()">
      Upgrade Now — ₦2,000
    </button>
  </div>
</div>

<!-- MEDIA GALLERY MODAL -->
<div class="modal-overlay" id="galleryModal">
  <div class="modal-card" style="max-width:480px;">
    <button class="modal-close" onclick="closeModal('galleryModal')">&times;</button>
    <h2 style="font-size:18px;font-weight:700;">Media Gallery</h2>
    <p style="font-size:12.5px;color:var(--text-secondary);">Your generated visuals from this device</p>
    <div class="gallery-grid" id="galleryGrid"></div>
  </div>
</div>

<script>
  // ==========================================================================
  // INITIALIZATION & STATE
  // ==========================================================================
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  let currentUser = null;
  let currentSession = null;
  let userTier = "free";
  let authMode = "signin";
  let activeMode = "chat";
  let isGenerating = false;

  let chats = JSON.parse(localStorage.getItem("neptune_chats") || "[]");
  let activeChatId = localStorage.getItem("neptune_active_chat") || null;
  let mediaGallery = JSON.parse(localStorage.getItem("neptune_gallery") || "[]");

  // ==========================================================================
  // THEME MANAGEMENT (LIGHT / DARK / SYSTEM)
  // ==========================================================================
  const systemMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  function applyResolvedTheme(pref) {
    const resolved = pref === "system"
      ? (systemMediaQuery.matches ? "dark" : "light")
      : pref;
    document.documentElement.setAttribute("data-theme", resolved);

    document.querySelectorAll(".theme-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.themeVal === pref);
    });
  }

  function setTheme(pref) {
    localStorage.setItem("neptune_theme", pref);
    applyResolvedTheme(pref);
  }

  systemMediaQuery.addEventListener("change", () => {
    if ((localStorage.getItem("neptune_theme") || "system") === "system") {
      applyResolvedTheme("system");
    }
  });

  // Apply saved theme immediately
  applyResolvedTheme(localStorage.getItem("neptune_theme") || "system");

  // ==========================================================================
  // SUPABASE AUTH & PROFILE SYNC
  // ==========================================================================
  async function initAuth() {
    const { data } = await sb.auth.getSession();
    if (data && data.session) {
      currentSession = data.session;
      currentUser = data.session.user;
      await fetchUserProfile();
    }
    updateAccountUI();

    sb.auth.onAuthStateChange(async (_event, session) => {
      currentSession = session;
      currentUser = (session && session.user) || null;
      if (currentUser) {
        await fetchUserProfile();
        closeModal("authModal");
      } else {
        userTier = "free";
      }
      updateAccountUI();
    });
  }

  async function fetchUserProfile() {
    if (!currentUser) return;
    const { data } = await sb
      .from("neptune_profiles")
      .select("tier, pro_expires_at")
      .eq("id", currentUser.id)
      .single();

    if (data) {
      const expired = data.pro_expires_at && new Date(data.pro_expires_at) <= new Date();
      userTier = data.tier === "pro" && !expired ? "pro" : "free";
    }
  }

  function updateAccountUI() {
    const avatarEl = document.getElementById("userAvatar");
    const nameEl = document.getElementById("userDisplayName");
    const planEl = document.getElementById("userPlanLabel");
    const btnEl = document.getElementById("authActionBtn");
    const badgeEl = document.getElementById("headerTierBadge");

    if (currentUser) {
      const label = (currentUser.user_metadata && currentUser.user_metadata.full_name) || currentUser.email || "Member";
      avatarEl.textContent = label.charAt(0).toUpperCase();
      nameEl.textContent = label;
      planEl.textContent = userTier === "pro" ? "Pro Studio Active" : "Free Tier";
      btnEl.textContent = "Sign out";
    } else {
      avatarEl.textContent = "N";
      nameEl.textContent = "Guest Session";
      planEl.textContent = "Sign in to sync";
      btnEl.textContent = "Sign in";
    }

    if (userTier === "pro") {
      badgeEl.textContent = "PRO ACTIVE";
      badgeEl.classList.add("pro");
    } else {
      badgeEl.textContent = "FREE · Upgrade";
      badgeEl.classList.remove("pro");
    }
  }

  function handleAuthButtonClick() {
    if (currentUser) {
      sb.auth.signOut();
    } else {
      openModal("authModal");
    }
  }

  async function signInWithOAuthProvider(provider) {
    showAuthStatus("", "");
    const { error } = await sb.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (error) {
      showAuthStatus(error.message, "error");
    }
  }

  function switchAuthTab(tab) {
    authMode = tab;
    document.getElementById("tabSignin").classList.toggle("active", tab === "signin");
    document.getElementById("tabSignup").classList.toggle("active", tab === "signup");
    document.getElementById("emailAuthSubmitBtn").textContent =
      tab === "signin" ? "Sign In" : "Create Account";
    showAuthStatus("", "");
  }

  function togglePasswordVisibility() {
    const pwInput = document.getElementById("authPassword");
    const btn = event.target;
    if (pwInput.type === "password") {
      pwInput.type = "text";
      btn.textContent = "Hide";
    } else {
      pwInput.type = "password";
      btn.textContent = "Show";
    }
  }

  async function handleEmailAuth(e) {
    e.preventDefault();
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;
    const submitBtn = document.getElementById("emailAuthSubmitBtn");
    submitBtn.disabled = true;

    try {
      if (authMode === "signup") {
        const { error } = await sb.auth.signUp({ email, password });
        if (error) throw error;
        showAuthStatus("Account created! Check your email or sign in now.", "success");
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        closeModal("authModal");
      }
    } catch (err) {
      showAuthStatus(err.message, "error");
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function sendPasswordReset() {
    const email = document.getElementById("authEmail").value.trim();
    if (!email) {
      showAuthStatus("Enter your email address above first.", "error");
      return;
    }
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
    });
    if (error) {
      showAuthStatus(error.message, "error");
    } else {
      showAuthStatus("Password reset link sent to your email.", "success");
    }
  }

  function showAuthStatus(msg, type) {
    const el = document.getElementById("authStatus");
    el.className = "status-banner" + (type ? " " + type : "");
    el.textContent = msg;
  }

  // ==========================================================================
  // PAYSTACK CHECKOUT (₦2,000 / MONTH)
  // ==========================================================================
  function startPaystackCheckout() {
    if (!currentUser) {
      closeModal("proModal");
      openModal("authModal");
      showAuthStatus("Sign in first so Pro attaches to your account.", "error");
      return;
    }

    const handler = PaystackPop.setup({
      key: PAYSTACK_PUBLIC_KEY,
      email: currentUser.email,
      amount: 2000 * 100, // ₦2,000 in kobo
      currency: "NGN",
      ref: "NEP_" + Date.now() + "_" + Math.floor(Math.random() * 10000),
      metadata: {
        user_id: currentUser.id,
        plan: "neptune_pro_monthly",
      },
      callback: function () {
        closeModal("proModal");
        userTier = "pro";
        updateAccountUI();
        setTimeout(fetchUserProfile, 2500);
      },
    });

    handler.openIframe();
  }

  // ==========================================================================
  // CHAT SESSIONS & MESSAGING
  // ==========================================================================
  function getActiveChat() {
    let chat = chats.find((c) => c.id === activeChatId);
    if (!chat) {
      chat = { id: "chat_" + Date.now(), title: "New conversation", messages: [] };
      chats.unshift(chat);
      activeChatId = chat.id;
      saveChats();
    }
    return chat;
  }

  function saveChats() {
    localStorage.setItem("neptune_chats", JSON.stringify(chats));
    localStorage.setItem("neptune_active_chat", activeChatId || "");
    renderChatList();
  }

  function createNewChat() {
    const chat = { id: "chat_" + Date.now(), title: "New conversation", messages: [] };
    chats.unshift(chat);
    activeChatId = chat.id;
    saveChats();
    renderMessages();
    toggleSidebar(false);
  }

  function switchChat(id) {
    activeChatId = id;
    saveChats();
    renderMessages();
    toggleSidebar(false);
  }

  function deleteChat(e, id) {
    e.stopPropagation();
    chats = chats.filter((c) => c.id !== id);
    if (activeChatId === id) {
      activeChatId = (chats[0] && chats[0].id) || null;
    }
    saveChats();
    renderMessages();
  }

  function renderChatList() {
    const listEl = document.getElementById("chatList");
    const query = (document.getElementById("chatSearchInput").value || "").toLowerCase();
    const filtered = chats.filter((c) => c.title.toLowerCase().includes(query));

    listEl.innerHTML = filtered
      .map(
        (c) => `
      <div class="chat-item ${c.id === activeChatId ? "active" : ""}" onclick="switchChat('${c.id}')">
        <span class="chat-item-title">${escapeHtml(c.title)}</span>
        <button class="chat-del-btn" onclick="deleteChat(event, '${c.id}')" title="Delete">&times;</button>
      </div>`
      )
      .join("");
  }

  function selectMode(mode) {
    if (mode !== "chat" && userTier !== "pro") {
      openModal("proModal");
      return;
    }
    activeMode = mode;
    document.querySelectorAll(".mode-pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.mode === mode);
    });
    const placeholders = {
      chat: "Message Neptune...",
      image: "Describe the image to generate...",
      music: "Describe the beat, mood, or instruments...",
      video: "Describe the video scene...",
      gif: "Describe the looping GIF animation...",
    };
    document.getElementById("promptInput").placeholder = placeholders[mode];
  }

  function useStarterPrompt(text) {
    const input = document.getElementById("promptInput");
    input.value = text;
    sendMessage();
  }

  async function sendMessage() {
    if (isGenerating) return;
    const input = document.getElementById("promptInput");
    const prompt = input.value.trim();
    if (!prompt) return;

    const chat = getActiveChat();
    if (chat.messages.length === 0) {
      chat.title = prompt.slice(0, 38);
    }

    chat.messages.push({ role: "user", text: prompt });
    input.value = "";
    input.style.height = "auto";
    saveChats();
    renderMessages();

    isGenerating = true;
    document.getElementById("sendBtn").disabled = true;

    const container = document.getElementById("messagesContainer");
    const loadingId = "loading_" + Date.now();
    container.insertAdjacentHTML(
      "beforeend",
      `<div class="msg-row assistant" id="${loadingId}">
        <div class="bot-avatar">
          <svg width="16" height="16" viewBox="0 0 32 32" fill="none"><ellipse cx="16" cy="16" rx="14.5" ry="5.5" transform="rotate(-24 16 16)" stroke="currentColor" stroke-width="2"/><path d="M16 6.5V25.5M11.5 10.5V14.5C11.5 16.985 13.515 19 16 19C18.485 19 20.5 16.985 20.5 14.5V10.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
        </div>
        <div class="msg-bubble" style="color:var(--text-secondary);">Thinking...</div>
      </div>`
    );
    container.scrollTop = container.scrollHeight;

    try {
      const headers = { "Content-Type": "application/json" };
      if (currentSession && currentSession.access_token) {
        headers["Authorization"] = "Bearer " + currentSession.access_token;
      }

      const res = await fetch("/api/generate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          prompt,
          mode: activeMode,
          history: chat.messages.slice(-8),
        }),
      });

      const data = await res.json();
      const loader = document.getElementById(loadingId);
      if (loader) loader.remove();

      if (!res.ok) {
        if (data.requiresPro) openModal("proModal");
        chat.messages.push({ role: "assistant", text: "Error: " + (data.error || "Request failed.") });
      } else {
        chat.messages.push({
          role: "assistant",
          text: data.text || "",
          mediaType: data.type,
          mediaUrl: data.mediaUrl || null,
        });

        if (data.mediaUrl && (data.type === "image" || data.type === "gif")) {
          mediaGallery.unshift({ url: data.mediaUrl, prompt });
          localStorage.setItem("neptune_gallery", JSON.stringify(mediaGallery.slice(0, 40)));
          updateGalleryUI();
        }
      }
    } catch (err) {
      const loader = document.getElementById(loadingId);
      if (loader) loader.remove();
      chat.messages.push({ role: "assistant", text: "Network error: " + err.message });
    } finally {
      isGenerating = false;
      document.getElementById("sendBtn").disabled = false;
      saveChats();
      renderMessages();
    }
  }

  function renderMessages() {
    const container = document.getElementById("messagesContainer");
    const chat = chats.find((c) => c.id === activeChatId);

    if (!chat || chat.messages.length === 0) {
      container.innerHTML = `
        <div class="welcome-hero">
          <div class="welcome-emblem">
            <svg width="30" height="30" viewBox="0 0 32 32" fill="none">
              <circle cx="16" cy="16" r="11" stroke="currentColor" stroke-width="2" stroke-opacity="0.35"/>
              <ellipse cx="16" cy="16" rx="14.5" ry="5.5" transform="rotate(-24 16 16)" stroke="currentColor" stroke-width="1.8"/>
              <path d="M16 6.5V25.5M11.5 10.5V14.5C11.5 16.985 13.515 19 16 19C18.485 19 20.5 16.985 20.5 14.5V10.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
            </svg>
          </div>
          <h1>What are we building today?</h1>
          <p>Ask anything, debug code, or switch modes below to create visuals, audio, and motion.</p>
          <div class="starter-grid">
            <button class="starter-chip" onclick="useStarterPrompt('Write a clean responsive navbar in HTML and CSS')">Responsive navbar code</button>
            <button class="starter-chip" onclick="useStarterPrompt('Give me 5 sharp product launch hooks')">Product launch hooks</button>
            <button class="starter-chip" onclick="useStarterPrompt('Explain how webhooks verify HMAC signatures')">How webhooks work</button>
            <button class="starter-chip" onclick="useStarterPrompt('Draft a concise investor update email')">Investor update draft</button>
          </div>
        </div>`;
      return;
    }

    container.innerHTML = chat.messages
      .map((m) => {
        if (m.role === "user") {
          return `<div class="msg-row user"><div class="msg-bubble">${escapeHtml(m.text)}</div></div>`;
        }

        let mediaHtml = "";
        if (m.mediaUrl) {
          if (m.mediaType === "image" || m.mediaType === "gif") {
            mediaHtml = `<div class="media-output"><img src="${m.mediaUrl}" alt="Generated media" loading="lazy"/></div>`;
          } else if (m.mediaType === "video") {
            mediaHtml = `<div class="media-output"><video src="${m.mediaUrl}" controls playsinline></video></div>`;
          } else if (m.mediaType === "music") {
            mediaHtml = `<div class="media-output"><audio src="${m.mediaUrl}" controls></audio></div>`;
          }
        }

        const formattedText = window.marked ? marked.parse(m.text || "") : escapeHtml(m.text || "");
        return `
          <div class="msg-row assistant">
            <div class="bot-avatar">
              <svg width="16" height="16" viewBox="0 0 32 32" fill="none"><ellipse cx="16" cy="16" rx="14.5" ry="5.5" transform="rotate(-24 16 16)" stroke="currentColor" stroke-width="2"/><path d="M16 6.5V25.5M11.5 10.5V14.5C11.5 16.985 13.515 19 16 19C18.485 19 20.5 16.985 20.5 14.5V10.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
            </div>
            <div class="msg-bubble">${formattedText}${mediaHtml}</div>
          </div>`;
      })
      .join("");

    container.scrollTop = container.scrollHeight;
  }

  function updateGalleryUI() {
    document.getElementById("galleryCount").textContent = mediaGallery.length;
    const grid = document.getElementById("galleryGrid");
    if (mediaGallery.length === 0) {
      grid.innerHTML = `<p style="grid-column:1/-1;text-align:center;color:var(--text-muted);padding:24px 0;font-size:13px;">No generated images yet.</p>`;
      return;
    }
    grid.innerHTML = mediaGallery
      .map(
        (item) => `
      <div class="gallery-card">
        <img src="${item.url}" alt="Gallery item" loading="lazy"/>
        <p>${escapeHtml(item.prompt)}</p>
      </div>`
      )
      .join("");
  }

  // ==========================================================================
  // UI HELPERS
  // ==========================================================================
  function toggleSidebar(open) {
    document.getElementById("sidebar").classList.toggle("open", open);
    document.getElementById("sidebarBackdrop").classList.toggle("show", open);
  }

  function openModal(id) {
    toggleSidebar(false);
    document.getElementById(id).classList.add("open");
  }

  function closeModal(id) {
    document.getElementById(id).classList.remove("open");
  }

  function autoResizeTextarea(el) {
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 130) + "px";
  }

  function handleComposerKey(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Boot
  renderChatList();
  renderMessages();
  updateGalleryUI();
  initAuth();
</script>
</body>
</html>`;
}

