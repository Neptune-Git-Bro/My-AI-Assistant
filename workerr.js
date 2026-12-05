// ============================================================================
// NEPTUNE AI - CLOUDFLARE WORKER (API + PAYSTACK WEBHOOK)
// Frontend lives in /public/index.html and is served via Workers Static Assets
// ============================================================================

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

    // 2. Paystack Webhook (/webhook/paystack)
    if (url.pathname === "/webhook/paystack" && request.method === "POST") {
      return handlePaystackWebhook(request, env);
    }

    // 3. AI Generation (/api/generate)
    if (url.pathname === "/api/generate" && request.method === "POST") {
      return handleGenerate(request, env);
    }

    // Everything else is served from /public by the assets binding.
    // Anything that reaches here did not match a static file.
    return new Response("Not found", { status: 404 });
  },
};

// ============================================================================
// PAYSTACK HMAC SHA-512 WEBHOOK VERIFICATION & TIER UPGRADE
// ============================================================================
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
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
    const computedHash = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    if (!timingSafeEqual(computedHash, signature)) {
      return new Response("Invalid signature", { status: 401 });
    }

    const event = JSON.parse(rawBody);

    if (event.event === "charge.success" && event.data && event.data.status === "success") {
      const metadata = event.data.metadata || {};
      const userId = metadata.user_id;
      const customerEmail = event.data.customer && event.data.customer.email;
      const reference = event.data.reference;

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
// AUTHENTICATED AI ROUTER (GEMINI CHAT + REPLICATE MEDIA)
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

    // Verify user & tier for Pro modes (image, music, video, gif)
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
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${env.GEMINI_API_KEY}`,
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
    } else {
      return jsonResponse({ error: "Unknown mode." }, 400);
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
