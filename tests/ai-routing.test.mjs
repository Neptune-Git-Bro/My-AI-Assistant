import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker.js";

const originalFetch = globalThis.fetch;
const workerSource = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "Content-Type": "application/json" },
});
const chatRequest = () => new Request("https://neptune.test/api/generate", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer test-user-token",
  },
  body: JSON.stringify({ mode: "chat", prompt: "Say hello", history: [] }),
});
const authResponse = () => json({ id: "test-user-id", email: "test@example.com" });
const env = {
  SUPABASE_URL: "https://taxccodqdwzjcahqxeul.supabase.co",
  GEMINI_API_KEY: "test-gemini-key",
  OPENAI_API_KEY: "test-openai-key",
};

test("Gemini remains the primary provider when it succeeds", async () => {
  let openAiCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return json({ candidates: [{ content: { parts: [{ text: "Hello from Gemini." }] } }] });
    }
    if (String(url).includes("api.openai.com")) openAiCalls += 1;
    throw new Error("Unexpected provider request");
  };
  try {
    const response = await worker.fetch(chatRequest(), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "gemini");
    assert.equal(body.text, "Hello from Gemini.");
    assert.equal(openAiCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OpenAI is used only as the configured fallback when Gemini fails", async () => {
  let openAiCalls = 0;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) return json({ error: { message: "Gemini unavailable" } }, 503);
    if (String(url).includes("api.openai.com")) {
      openAiCalls += 1;
      assert.equal(options.headers.Authorization, "Bearer test-openai-key");
      return json({ choices: [{ message: { content: "Hello from OpenAI fallback." } }] });
    }
    throw new Error("Unexpected provider request");
  };
  try {
    const response = await worker.fetch(chatRequest(), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "openai");
    assert.match(body.notice, /OpenAI fallback/);
    assert.equal(body.text, "Hello from OpenAI fallback.");
    assert.equal(openAiCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OpenAI can serve chat when Gemini is not configured", async () => {
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("api.openai.com")) {
      return json({ choices: [{ message: { content: "OpenAI-only response." } }] });
    }
    throw new Error("Gemini must not be called without its key");
  };
  try {
    const response = await worker.fetch(chatRequest(), {
      ...env,
      GEMINI_API_KEY: undefined,
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "openai");
    assert.equal(body.text, "OpenAI-only response.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cross-origin API requests are rejected", async () => {
  const request = new Request("https://neptune.test/api/generate", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "chat", prompt: "hello" }),
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 403);
});

test("guest chat is stopped when the server-side quota is exhausted", async () => {
  let providerCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/rest/v1/rpc/neptune_consume_guest_request")) {
      return json([{ allowed: false, remaining: 0, reset_at: "2026-12-23T00:00:00Z" }]);
    }
    if (String(url).includes("generativelanguage.googleapis.com")) providerCalls += 1;
    throw new Error("Unexpected request");
  };
  try {
    const request = new Request("https://neptune.test/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
      body: JSON.stringify({ mode: "chat", prompt: "Say hello", history: [] }),
    });
    const response = await worker.fetch(request, {
      ...env,
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
    });
    const body = await response.json();
    assert.equal(response.status, 429);
    assert.equal(body.remaining, 0);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("oversized generation requests are rejected before parsing", async () => {
  const request = new Request("https://neptune.test/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": String(23 * 1024 * 1024) },
    body: "{}",
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 413);
});

test("media modes are disabled without calling the old media provider", async () => {
  let externalCalls = 0;
  globalThis.fetch = async () => { externalCalls += 1; throw new Error("No external calls expected"); };
  try {
    const request = new Request("https://neptune.test/api/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer test-user-token",
      },
      body: JSON.stringify({ mode: "image", prompt: "a blue planet" }),
    });
    const response = await worker.fetch(request, env);
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.mediaUnavailable, true);
    assert.equal(externalCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
test("oversized voice payloads are rejected before parsing", async () => {
  const request = new Request("https://neptune.test/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": String(9 * 1024 * 1024) },
    body: "{}",
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 400);
});


test("Neptune uses the supported Gemini 3.8 Flash TTS model", () => {
  assert.match(workerSource, /GEMINI_TTS_MODEL:\s*"gemini-3\.8-flash-tts"/);
});
