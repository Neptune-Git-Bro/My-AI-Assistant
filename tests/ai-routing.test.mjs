import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.js";

const originalFetch = globalThis.fetch;
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "Content-Type": "application/json" },
});
const chatRequest = () => new Request("https://neptune.test/api/generate", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ mode: "chat", prompt: "Say hello", history: [] }),
});

test("Gemini remains the primary provider when it succeeds", async () => {
  let openAiCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return json({ candidates: [{ content: { parts: [{ text: "Hello from Gemini." }] } }] });
    }
    if (String(url).includes("api.openai.com")) openAiCalls += 1;
    throw new Error("Unexpected provider request");
  };
  try {
    const response = await worker.fetch(chatRequest(), {
      GEMINI_API_KEY: "test-gemini-key",
      OPENAI_API_KEY: "test-openai-key",
    });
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
    if (String(url).includes("generativelanguage.googleapis.com")) return json({ error: { message: "Gemini unavailable" } }, 503);
    if (String(url).includes("api.openai.com")) {
      openAiCalls += 1;
      assert.equal(options.headers.Authorization, "Bearer test-openai-key");
      return json({ choices: [{ message: { content: "Hello from OpenAI fallback." } }] });
    }
    throw new Error("Unexpected provider request");
  };
  try {
    const response = await worker.fetch(chatRequest(), {
      GEMINI_API_KEY: "test-gemini-key",
      OPENAI_API_KEY: "test-openai-key",
    });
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
    if (String(url).includes("api.openai.com")) {
      return json({ choices: [{ message: { content: "OpenAI-only response." } }] });
    }
    throw new Error("Gemini must not be called without its key");
  };
  try {
    const response = await worker.fetch(chatRequest(), { OPENAI_API_KEY: "test-openai-key" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "openai");
    assert.equal(body.text, "OpenAI-only response.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
