export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // CORS headers for API requests
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    // 1. Public Config Endpoint (exposes only safe public anon keys if configured in Cloudflare Secrets/Vars)
    if (url.pathname === "/api/config" && request.method === "GET") {
      return new Response(
        JSON.stringify({
          supabaseUrl: env.SUPABASE_URL || "",
          supabaseAnonKey: env.SUPABASE_ANON_KEY || "",
          paystackPublicKey: env.PAYSTACK_PUBLIC_KEY || "",
        }),
        {
          headers: { "Content-Type": "application/json", ...corsHeaders },
        }
      );
    }

    // 2. Chat & Media Generation Endpoint (Replicate / OpenAI-compatible backend)
    if (url.pathname === "/api/chat" && request.method === "POST") {
      try {
        const body = await request.json();
        const {
          messages = [],
          mode = "chat",
          systemPrompt = "",
          memory = "",
        } = body;

        const baseInstruction = [
          "You are Neptune, a helpful, intelligent, and creative AI assistant.",
          systemPrompt ? `Active Persona Instructions: ${systemPrompt}` : "",
          memory ? `User Context & Memory: ${memory}` : "",
        ]
          .filter(Boolean)
          .join("\n\n");

        // Image generation via Replicate if REPLICATE_API_TOKEN is set
        if (mode === "image") {
          const lastUserMsg =
            [...messages].reverse().find((m) => m.role === "user")?.content ||
            "A futuristic ocean planet";

          if (!env.REPLICATE_API_TOKEN) {
            return new Response(
              JSON.stringify({
                reply:
                  "Image generation requires REPLICATE_API_TOKEN in your Cloudflare Worker environment variables.",
              }),
              { headers: { "Content-Type": "application/json", ...corsHeaders } }
            );
          }

          const repRes = await fetch(
            "https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${env.REPLICATE_API_TOKEN}`,
                "Content-Type": "application/json",
                Prefer: "wait",
              },
              body: JSON.stringify({
                input: {
                  prompt: lastUserMsg,
                  aspect_ratio: "1:1",
                },
              }),
            }
          );

          const repData = await repRes.json();
          const imageUrl = Array.isArray(repData.output)
            ? repData.output[0]
            : repData.output;

          if (!imageUrl) {
            throw new Error(
              repData.detail || "Image model returned no output."
            );
          }

          return new Response(
            JSON.stringify({
              reply: `Generated visual for: "${lastUserMsg}"`,
              mediaUrl: imageUrl,
              mediaType: "image",
            }),
            { headers: { "Content-Type": "application/json", ...corsHeaders } }
          );
        }

        // Standard Text Chat via Replicate (Meta Llama 3 / DeepSeek) or OpenAI
        if (env.REPLICATE_API_TOKEN) {
          const formattedPrompt = messages
            .map((m) => `${m.role === "user" ? "User" : "Neptune"}: ${m.content}`)
            .join("\n");

          const repRes = await fetch(
            "https://api.replicate.com/v1/models/meta/meta-llama-3-70b-instruct/predictions",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${env.REPLICATE_API_TOKEN}`,
                "Content-Type": "application/json",
                Prefer: "wait",
              },
              body: JSON.stringify({
                input: {
                  system_prompt: baseInstruction,
                  prompt: `${formattedPrompt}\nNeptune:`,
                  max_tokens: 1024,
                  temperature: 0.7,
                },
              }),
            }
          );

          const repData = await repRes.json();
          const replyText = Array.isArray(repData.output)
            ? repData.output.join("")
            : repData.output;

          if (!replyText) {
            throw new Error(repData.detail || "Model returned an empty response.");
          }

          return new Response(JSON.stringify({ reply: replyText.trim() }), {
            headers: { "Content-Type": "application/json", ...corsHeaders },
          });
        }

        if (env.OPENAI_API_KEY) {
          const oaRes = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.OPENAI_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "gpt-4o-mini",
              messages: [
                { role: "system", content: baseInstruction },
                ...messages,
              ],
            }),
          });
          const oaData = await oaRes.json();
          const replyText =
            oaData.choices?.[0]?.message?.content || "No response generated.";
          return new Response(JSON.stringify({ reply: replyText }), {
            headers: { "Content-Type": "application/json", ...corsHeaders },
          });
        }

        return new Response(
          JSON.stringify({
            reply:
              "Neptune backend is online! Add REPLICATE_API_TOKEN (or OPENAI_API_KEY) in Cloudflare Worker Settings > Variables and Secrets to enable live AI responses.",
          }),
          { headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      } catch (err) {
        return new Response(
          JSON.stringify({ error: err.message || "Server error" }),
          {
            status: 500,
            headers: { "Content-Type": "application/json", ...corsHeaders },
          }
        );
      }
    }

    // 3. Paystack Verification Endpoint (upgrades user credits/tier)
    if (url.pathname === "/api/verify-payment" && request.method === "POST") {
      try {
        const { reference, userId, plan } = await request.json();
        if (!env.PAYSTACK_SECRET_KEY) {
          return new Response(
            JSON.stringify({ error: "PAYSTACK_SECRET_KEY not configured" }),
            {
              status: 400,
              headers: { "Content-Type": "application/json", ...corsHeaders },
            }
          );
        }

        const verifyRes = await fetch(
          `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
          {
            headers: {
              Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
            },
          }
        );
        const verifyData = await verifyRes.json();

        if (verifyData.status && verifyData.data?.status === "success") {
          // Update Supabase profile using Service Role Key if provided
          if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && userId) {
            const addCredits = plan === "pro" ? 500 : 100;
            await fetch(
              `${env.SUPABASE_URL}/rest/v1/neptune_profiles?id=eq.${userId}`,
              {
                method: "PATCH",
                headers: {
                  apikey: env.SUPABASE_SERVICE_ROLE_KEY,
                  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  plan_tier: plan === "pro" ? "pro" : "free",
                  credits: addCredits,
                }),
              }
            );
          }
          return new Response(JSON.stringify({ verified: true }), {
            headers: { "Content-Type": "application/json", ...corsHeaders },
          });
        }

        return new Response(
          JSON.stringify({ verified: false, message: "Payment not verified" }),
          {
            status: 400,
            headers: { "Content-Type": "application/json", ...corsHeaders },
          }
        );
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 500,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }
    }

    // 4. Serve Static Frontend Assets from ./public
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Neptune Worker Active", { status: 200 });
  },
};
