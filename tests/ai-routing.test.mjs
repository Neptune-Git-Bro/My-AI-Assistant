import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker.js";

const originalFetch = globalThis.fetch;
const workerSource = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
const pointsMigration = readFileSync(new URL("../migrations/d1/0002_points_plugins_rewards.sql", import.meta.url), "utf8");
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
const mockD1 = ({ first = null, all = { results: [] }, batch = null } = {}) => ({
  prepare(sql) {
    const statement = {
      sql,
      values: [],
      bind(...values) { this.values = values; return this; },
      async first() { return typeof first === "function" ? first(sql, this.values) : first; },
      async all() { return typeof all === "function" ? all(sql, this.values) : all; },
      async run() { return { success: true }; },
    };
    return statement;
  },
  async batch(statements) {
    return typeof batch === "function" ? batch(statements) : statements.map(() => ({ success: true }));
  },
});

const env = {
  SUPABASE_URL: "https://taxccodqdwzjcahqxeul.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "dummy",
  GEMINI_API_KEY: "test-gemini-key",
  OPENAI_API_KEY: "test-openai-key",
  NEPTUNE_DB: mockD1({ first(sql) { if (sql.startsWith("UPDATE neptune_profiles")) return { credits: 14 }; if (sql.includes("SELECT credits, bonus_points")) return { credits: 14, available_points: 14, bonus_points: 0 }; if (sql.includes("SELECT id, email")) return { id: "test-user-id", credits: 15, custom_memory: null }; return null; } }),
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
    assert.equal("provider" in body, false);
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
    assert.equal("provider" in body, false);
    assert.doesNotMatch(body.notice || "", /OpenAI|Gemini/i);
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
    assert.equal("provider" in body, false);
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

test("guest chat is stopped when the D1 server-side quota is exhausted", async () => {
  let providerCalls = 0;
  globalThis.fetch = async (url) => {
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
      NEPTUNE_DB: mockD1({ first: { request_count: 16, window_started_at: 1790000000 } }),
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

test("video generation remains clearly unavailable without charging credits", async () => {
  const response = await worker.fetch(new Request("https://neptune.test/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-user-token" },
    body: JSON.stringify({ mode: "video", prompt: "a blue planet" }),
  }), env);
  const body = await response.json();
  assert.equal(response.status, 410);
  assert.equal(body.code, "MEDIA_GENERATION_DISABLED");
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


test("cloud chat reads are scoped to the verified Supabase user in D1", async () => {
  let requestedSql = "";
  let requestedBindings = [];
  const db = mockD1({
    all(sql, values) {
      requestedSql = sql;
      requestedBindings = values;
      return { results: [{ chat_id: "chat_1", title: "Private", messages: "[]", updated_at: "2026-12-31", created_at: "2026-12-31" }] };
    },
  });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    throw new Error("Unexpected request: " + String(url));
  };
  try {
    const request = new Request("https://neptune.test/api/chats", {
      headers: { Authorization: "Bearer test-user-token" },
    });
    const response = await worker.fetch(request, { ...env, NEPTUNE_DB: db });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.match(requestedSql, /WHERE user_id = \?/);
    assert.deepEqual(requestedBindings, ["test-user-id"]);
    assert.equal(body.chats[0].chat_id, "chat_1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cloud chat writes use the verified user ID and strip client attachment thumbnails in D1", async () => {
  let statements = [];
  const db = mockD1({
    batch(items) { statements = items; return items.map(() => ({ success: true })); },
  });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    throw new Error("Unexpected request: " + String(url));
  };
  try {
    const request = new Request("https://neptune.test/api/chats", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-user-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        chats: [{
          id: "chat_1",
          user_id: "attacker-controlled-user",
          title: "My chat",
          workspaceId: "ws_general",
          messages: [{
            role: "user", text: "Hello", mode: "chat", assistantMode: "deep",
            specialist: "developer", agentMode: true, search: true, think: true,
            systemPrompt: "Use the developer specialist.",
            attachments: [{ name: "photo.png", kind: "image", thumb: "data:image/png;base64,SECRET" }],
          }],
        }],
      }),
    });
    const response = await worker.fetch(request, { ...env, NEPTUNE_DB: db });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.saved, 1);
    assert.equal(statements.length, 1);
    assert.match(statements[0].sql, /INSERT INTO neptune_chats/);
    assert.equal(statements[0].values[0], "test-user-id");
    const savedMessages = JSON.parse(statements[0].values[4]);
    assert.equal(savedMessages[0].attachments[0].name, "photo.png");
    assert.equal("thumb" in savedMessages[0].attachments[0], false);
    assert.equal(savedMessages[0].mode, "chat");
    assert.equal(savedMessages[0].assistantMode, "deep");
    assert.equal(savedMessages[0].specialist, "developer");
    assert.equal(savedMessages[0].agentMode, true);
    assert.equal(savedMessages[0].search, true);
    assert.equal(savedMessages[0].think, true);
    assert.equal(savedMessages[0].systemPrompt, "Use the developer specialist.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cloud chat deletion is restricted to the verified user and requested chat", async () => {
  let deleteSql = "";
  let deleteBindings = [];
  const db = mockD1();
  const originalPrepare = db.prepare;
  db.prepare = (sql) => {
    const statement = originalPrepare(sql);
    const originalBind = statement.bind;
    statement.bind = (...values) => {
      if (sql.startsWith("DELETE FROM neptune_chats")) {
        deleteSql = sql;
        deleteBindings = values;
      }
      return originalBind.call(statement, ...values);
    };
    return statement;
  };
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    throw new Error("Unexpected request: " + String(url));
  };
  try {
    const request = new Request("https://neptune.test/api/chats?chat_id=chat_1", {
      method: "DELETE",
      headers: { Authorization: "Bearer test-user-token" },
    });
    const response = await worker.fetch(request, { ...env, NEPTUNE_DB: db });
    assert.equal(response.status, 200);
    assert.match(deleteSql, /WHERE user_id = \? AND chat_id = \?/);
    assert.deepEqual(deleteBindings, ["test-user-id", "chat_1"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("cloud chat sync rejects unauthenticated requests", async () => {
  const response = await worker.fetch(new Request("https://neptune.test/api/chats"), env);
  assert.equal(response.status, 401);
});

test("cloud chat sync rejects oversized and malformed chat payloads", async () => {
  const request = new Request("https://neptune.test/api/chats", {
    method: "POST",
    headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
    body: JSON.stringify({ chats: [{ id: "bad", messages: "not-an-array" }] }),
  });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    throw new Error("Invalid chat payload must be rejected before database access");
  };
  try {
    const response = await worker.fetch(request, {
      ...env,
      NEPTUNE_DB: mockD1(),
    });
    assert.equal(response.status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Neptune AI account deletion removes D1-owned AI data and preserves shared Supabase identity", () => {
  assert.match(workerSource, /DELETE FROM neptune_chats WHERE user_id = \?/);
  assert.match(workerSource, /DELETE FROM neptune_voice_usage WHERE user_id = \?/);
  assert.match(workerSource, /DELETE FROM neptune_points_ledger WHERE user_id = \?/);
  assert.match(workerSource, /DELETE FROM neptune_reward_events WHERE user_id = \?/);
  assert.match(workerSource, /DELETE FROM neptune_plugin_connections WHERE user_id = \?/);
  assert.match(workerSource, /DELETE FROM neptune_oauth_states WHERE user_id = \?/);
  assert.match(workerSource, /DELETE FROM neptune_profiles WHERE id = \?/);
  assert.match(workerSource, /revokeGitHubAuthorization\(env, githubConnection\?\.encrypted_access_token\)/);
  assert.match(workerSource, /Shared Supabase Auth and all Wallet-owned tables are intentionally untouched/);
});


test("private memory API returns only the verified user's Neptune profile data from D1", async () => {
  let requestedSql = "";
  let requestedBindings = [];
  const db = mockD1({
    first(sql, values) {
      requestedSql = sql;
      requestedBindings = values;
      return { id: "test-user-id", custom_memory: JSON.stringify({ version: 1, memories: ["private fact"], enabled: true, instructions: "" }) };
    },
  });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    throw new Error("Unexpected request: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/memory", {
      headers: { Authorization: "Bearer test-user-token" },
    }), { ...env, NEPTUNE_DB: db });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.match(requestedSql, /WHERE id = \?/);
    assert.deepEqual(requestedBindings, ["test-user-id"]);
    assert.deepEqual(body.memories, ["private fact"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("private memory writes are bound to the verified user and enforce limits in D1", async () => {
  let updateSql = "";
  let updateBindings = [];
  const db = mockD1({
    first(sql) {
      if (sql.includes("SELECT id, email")) return { id: "test-user-id", custom_memory: null, credits: 15 };
      return null;
    },
  });
  const originalPrepare = db.prepare;
  db.prepare = (sql) => {
    const statement = originalPrepare(sql);
    const originalBind = statement.bind;
    statement.bind = (...values) => {
      if (sql.includes("UPDATE neptune_profiles SET custom_memory")) {
        updateSql = sql;
        updateBindings = values;
      }
      return originalBind.call(statement, ...values);
    };
    return statement;
  };
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    throw new Error("Unexpected request: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/memory", {
      method: "PUT",
      headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
      body: JSON.stringify({ memories: [" I like coding ", "i LIKE CODING"], enabled: false, instructions: "Be concise" }),
    }), { ...env, NEPTUNE_DB: db });
    const body = await response.json();
    const stored = JSON.parse(updateBindings[0]);
    assert.equal(response.status, 200);
    assert.match(updateSql, /WHERE id = \?/);
    assert.equal(updateBindings[1], "test-user-id");
    assert.deepEqual(stored.memories, ["I like coding"]);
    assert.equal(stored.enabled, false);
    assert.equal(stored.instructions, "Be concise");
    assert.equal(body.saved, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("private memory API rejects unauthenticated access", async () => {
  const response = await worker.fetch(new Request("https://neptune.test/api/memory"), env);
  assert.equal(response.status, 401);
});


test("media generation is disabled without spending credits or calling providers", async () => {
  let providerCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { providerCalls += 1; throw new Error("Provider must not be called."); };
  try {
    for (const mode of ["image", "video", "music", "gif"]) {
      const response = await worker.fetch(new Request("https://neptune.test/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer test-user-token" },
        body: JSON.stringify({ mode, prompt: "test media request" }),
      }), env);
      const body = await response.json();
      assert.equal(response.status, 410);
      assert.equal(body.code, "MEDIA_GENERATION_DISABLED");
    }
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("private media URLs cannot be signed for another user's object path", async () => {
  let storageCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("/storage/")) storageCalls += 1;
    throw new Error("Unexpected request");
  };
  try {
    const request = new Request("https://neptune.test/api/media-url", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-user-token" },
      body: JSON.stringify({ path: "another-user/private.png" }),
    });
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 403);
    assert.equal(storageCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("web search mode sends Gemini's Google Search tool and returns grounding sources", async () => {
  let sawSearchTool = false;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) {
      const body = JSON.parse(options.body);
      sawSearchTool = Array.isArray(body.tools) && body.tools.some((tool) => tool.google_search);
      return json({
        candidates: [{
          content: { parts: [{ text: "Here is the current answer." }] },
          groundingMetadata: { groundingChunks: [{ web: { title: "Example source", uri: "https://example.com/source" } }] },
        }],
      });
    }
    throw new Error("Unexpected request: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-user-token" },
      body: JSON.stringify({ mode: "chat", prompt: "Find current information", history: [], search: true }),
    }), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(sawSearchTool, true);
    assert.equal(body.sources[0].uri, "https://example.com/source");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("image attachments are validated and forwarded to Gemini as inline image data", async () => {
  let receivedInlineImage = false;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) {
      const body = JSON.parse(options.body);
      receivedInlineImage = body.contents.some((item) => item.parts.some((part) => part.inlineData && part.inlineData.mimeType === "image/png"));
      return json({ candidates: [{ content: { parts: [{ text: "I can see the image." }] } }] });
    }
    throw new Error("Unexpected request: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-user-token" },
      body: JSON.stringify({
        mode: "chat",
        prompt: "Describe this image",
        history: [],
        attachments: [{ name: "tiny.png", mime: "image/png", data: "iVBORw0KGgo=" }],
      }),
    }), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(receivedInlineImage, true);
    assert.match(body.text, /see the image/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Neptune applies response mode and specialist instructions without exposing provider names", async () => {
  let captured = null;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) {
      captured = JSON.parse(options.body);
      return json({ candidates: [{ content: { parts: [{ text: "Neptune answer." }] } }] });
    }
    throw new Error("Unexpected request");
  };
  try {
    const request = new Request("https://neptune.test/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-user-token" },
      body: JSON.stringify({ mode: "chat", prompt: "Explain a beam", history: [], assistantMode: "deep", specialist: "scholar", agentMode: true }),
    });
    const response = await worker.fetch(request, env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.text, "Neptune answer.");
    assert.equal("provider" in body, false);
    const instruction = captured.systemInstruction.parts[0].text;
    assert.match(instruction, /Response mode: Carefully examine assumptions/);
    assert.match(instruction, /Specialist role: scholar/);
    assert.match(instruction, /structured agent-like way/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("voice system prompt keeps Neptune warm and supports Nigerian Pidgin naturally", () => {
  assert.match(workerSource, /const VOICE_SYSTEM[\s\S]*?warm, lively, confident, and naturally jovial/);
  assert.match(workerSource, /Nigerian Pidgin/);
  assert.match(workerSource, /do not force Pidgin/);
});

test("cloud chat sync keeps only valid HTTP(S) source URLs", async () => {
  let savedMessages = null;
  const db = mockD1({
    batch(items) {
      savedMessages = JSON.parse(items[0].values[4]);
      return items.map(() => ({ success: true }));
    },
  });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    throw new Error("Unexpected request: " + String(url));
  };
  try {
    const request = new Request("https://neptune.test/api/chats", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-user-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        chats: [{
          id: "chat_sources",
          messages: [{
            role: "assistant",
            text: "Sources",
            sources: [
              { title: "Safe", uri: "https://example.com/article" },
              { title: "Other scheme", uri: "ftp://example.com/file" },
              { title: "Also safe", uri: "http://example.org" },
            ],
          }],
        }],
      }),
    });
    const response = await worker.fetch(request, { ...env, NEPTUNE_DB: db });
    assert.equal(response.status, 200);
    assert.deepEqual(savedMessages[0].sources, [
      { title: "Safe", uri: "https://example.com/article" },
      { title: "Also safe", uri: "http://example.org" },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("account deletion removes only the verified user's generated media before D1 data", async () => {
  let deletedPrefixes = null;
  let d1BatchCalled = false;
  const db = mockD1({
    batch(statements) {
      d1BatchCalled = true;
      assert.equal(statements.length, 7);
      return statements.map(() => ({ success: true }));
    },
  });
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes("/auth/v1/user")) return authResponse();
    if (target.endsWith("/storage/v1/object/list/neptune-generated-media")) {
      assert.equal(options.method, "POST");
      const body = JSON.parse(options.body);
      assert.equal(body.prefix, "test-user-id/");
      return json([{ name: "nested-folder", id: null, metadata: null }, { name: "image-one.png", id: "object-1" }, { name: "folder/image-two.jpg", id: "object-2" }]);
    }
    if (target.endsWith("/storage/v1/object/neptune-generated-media")) {
      assert.equal(options.method, "DELETE");
      deletedPrefixes = JSON.parse(options.body).prefixes;
      return json({});
    }
    throw new Error("Unexpected request: " + target);
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/account/delete", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token" },
    }), { ...env, NEPTUNE_DB: db });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(deletedPrefixes, [
      "test-user-id/image-one.png",
      "test-user-id/folder/image-two.jpg",
    ]);
    assert.equal(d1BatchCalled, true);
    assert.equal(body.deletedMediaObjects, 2);
    assert.equal(body.sharedLoginPreserved, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("account deletion retains D1 records when private media deletion fails", async () => {
  let d1BatchCalled = false;
  const db = mockD1({
    batch() {
      d1BatchCalled = true;
      return [];
    },
  });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).endsWith("/storage/v1/object/list/neptune-generated-media")) {
      return json({ message: "storage unavailable" }, 503);
    }
    throw new Error("Unexpected request: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/account/delete", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token" },
    }), { ...env, NEPTUNE_DB: db });
    assert.equal(response.status, 500);
    assert.equal(d1BatchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


function voiceTestDatabase() {
  const runCalls = [];
  const db = {
    prepare(sql) {
      const statement = {
        values: [],
        bind(...values) { this.values = values; return this; },
        async run() { runCalls.push({ sql, values: this.values }); return { success: true }; },
        async first() {
          if (sql.includes("SELECT id, email")) {
            return {
              id: "test-user-id",
              email: "test@example.com",
              tier: "free",
              credits: 15,
              credits_reset_at: "2099-01-01 00:00:00",
              custom_memory: "",
            };
          }
          if (sql.includes("INSERT INTO neptune_voice_usage")) return { count: 1 };
          return null;
        },
      };
      return statement;
    },
    runCalls,
  };
  return db;
}

test("failed transcription refunds the daily voice allowance", async () => {
  const db = voiceTestDatabase();
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return json({ error: { message: "Provider temporarily unavailable" } }, 503);
    }
    throw new Error("Unexpected provider request: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/transcribe", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
      body: JSON.stringify({ audio: "AAAA", mime: "audio/wav" }),
    }), { ...env, NEPTUNE_DB: db });
    assert.equal(response.status, 502);
    const refund = db.runCalls.find((call) => call.sql.includes("UPDATE neptune_voice_usage"));
    assert.ok(refund, "failed transcription must refund its reserved voice request");
    assert.deepEqual(refund.values, ["test-user-id", new Date().toISOString().slice(0, 10)]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("failed text-to-speech refunds the daily voice allowance", async () => {
  const db = voiceTestDatabase();
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return json({ error: { message: "Provider temporarily unavailable" } }, 503);
    }
    throw new Error("Unexpected provider request: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/tts", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello from Neptune." }),
    }), { ...env, NEPTUNE_DB: db });
    assert.equal(response.status, 502);
    const refund = db.runCalls.find((call) => call.sql.includes("UPDATE neptune_voice_usage"));
    assert.ok(refund, "failed TTS must refund its reserved voice request");
    assert.deepEqual(refund.values, ["test-user-id", new Date().toISOString().slice(0, 10)]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("failed guest chat refunds the reserved D1 guest request", async () => {
  const runCalls = [];
  const windowStartedAt = 1790000000;
  const db = {
    prepare(sql) {
      const statement = {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("INSERT INTO neptune_guest_usage")) {
            return { request_count: 1, window_started_at: windowStartedAt };
          }
          return null;
        },
        async run() { runCalls.push({ sql, values: this.values }); return { success: true }; },
      };
      return statement;
    },
  };
  globalThis.fetch = async (url) => {
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return json({ error: { message: "Provider temporarily unavailable" } }, 503);
    }
    throw new Error("Guest chat must not call Supabase Auth: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": "203.0.113.25",
      },
      body: JSON.stringify({ mode: "chat", prompt: "Say hello", history: [] }),
    }), {
      ...env,
      OPENAI_API_KEY: undefined,
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      NEPTUNE_DB: db,
    });
    assert.equal(response.status, 502);
    const refund = runCalls.find((call) => call.sql.includes("UPDATE neptune_guest_usage"));
    assert.ok(refund, "failed guest chat must refund its reserved request");
    assert.equal(refund.values[1], windowStartedAt);
    assert.match(refund.sql, /WHERE guest_key = \? AND window_started_at = \?/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("cloud chat reads are scoped to the verified account ID", async () => {
  let selectSql = "";
  let selectBindings = [];
  const db = mockD1({
    all(sql, values) {
      selectSql = sql;
      selectBindings = values;
      return { results: [{
        chat_id: "private-chat",
        title: "Private conversation",
        messages: JSON.stringify([{ role: "user", text: "Private message" }]),
      }] };
    },
  });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    throw new Error("Unexpected request: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/chats", {
      headers: { Authorization: "Bearer test-user-token" },
    }), { ...env, NEPTUNE_DB: db });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.match(selectSql, /FROM neptune_chats WHERE user_id = \?/);
    assert.deepEqual(selectBindings, ["test-user-id"]);
    assert.equal(body.chats[0].messages[0].text, "Private message");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("private Neptune endpoints reject invalid bearer tokens instead of treating them as guests", async () => {
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return json({ message: "Invalid token" }, 401);
    throw new Error("Private endpoints must reject before touching storage");
  };
  try {
    const paths = [
      new Request("https://neptune.test/api/chats", { headers: { Authorization: "Bearer invalid-token" } }),
      new Request("https://neptune.test/api/memory", { headers: { Authorization: "Bearer invalid-token" } }),
      new Request("https://neptune.test/api/media-url", {
        method: "POST",
        headers: { Authorization: "Bearer invalid-token", "Content-Type": "application/json" },
        body: JSON.stringify({ path: "test-user-id/private.png" }),
      }),
      new Request("https://neptune.test/api/account/delete", {
        method: "POST",
        headers: { Authorization: "Bearer invalid-token" },
      }),
    ];
    for (const request of paths) {
      const response = await worker.fetch(request, { ...env, NEPTUNE_DB: mockD1() });
      assert.equal(response.status, 401, new URL(request.url).pathname);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("media URL signing rejects traversal-like and cross-account paths before storage access", async () => {
  let storageCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("/storage/")) storageCalls += 1;
    throw new Error("Invalid media path must not reach storage");
  };
  try {
    for (const path of [
      "another-user/private.png",
      "test-user-id/../another-user/private.png",
      "test-user-id/folder/../../another-user/private.png",
    ]) {
      const response = await worker.fetch(new Request("https://neptune.test/api/media-url", {
        method: "POST",
        headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      }), env);
      assert.equal(response.status, 403, path);
    }
    assert.equal(storageCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("combined voice refunds its daily allowance when speech generation fails", async () => {
  const db = voiceTestDatabase();
  let geminiCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) {
      geminiCalls += 1;
      if (geminiCalls === 1) {
        return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ heard: "Hello", reply: "Hi there." }) }] } }] });
      }
      return json({ error: { message: "TTS temporarily unavailable" } }, 503);
    }
    throw new Error("Unexpected provider request: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/voice", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
      body: JSON.stringify({ audio: "AAAA", mime: "audio/wav" }),
    }), { ...env, NEPTUNE_DB: db });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.heard, "Hello");
    assert.equal(body.reply, "Hi there.");
    assert.equal(body.audio, null);
    assert.equal(body.remaining, 25);
    assert.match(body.ttsError, /temporarily unavailable/);
    const refund = db.runCalls.find((call) => call.sql.includes("UPDATE neptune_voice_usage"));
    assert.ok(refund, "failed combined voice speech must refund its reserved request");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("combined voice handles thrown speech errors and refunds its daily allowance", async () => {
  const db = voiceTestDatabase();
  let geminiCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    if (String(url).includes("generativelanguage.googleapis.com")) {
      geminiCalls += 1;
      if (geminiCalls === 1) {
        return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ heard: "Hello", reply: "Hi there." }) }] } }] });
      }
      throw new Error("TTS network failure");
    }
    throw new Error("Unexpected provider request: " + String(url));
  };
  try {
    const response = await worker.fetch(new Request("https://neptune.test/api/voice", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
      body: JSON.stringify({ audio: "AAAA", mime: "audio/wav" }),
    }), { ...env, NEPTUNE_DB: db });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.heard, "Hello");
    assert.equal(body.reply, "Hi there.");
    assert.equal(body.audio, null);
    assert.equal(body.remaining, 25);
    assert.match(body.ttsError, /temporarily unavailable/);
    const refund = db.runCalls.find((call) => call.sql.includes("UPDATE neptune_voice_usage"));
    assert.ok(refund, "thrown combined voice speech must refund its reserved request");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Neptune image generation has Workers Logs observability enabled", () => {
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.observability.enabled, true);
  assert.equal(config.observability.logs.enabled, true);
  assert.equal(config.observability.logs.invocation_logs, true);
  assert.equal(config.observability.logs.head_sampling_rate, 1);
});



test("points API keeps weekly allowance and permanent bonus points visible separately", () => {
  assert.match(workerSource, /weeklyPoints: current \? current\.credits : profile\.credits/);
  assert.match(workerSource, /bonusPoints: current \? current\.bonus_points : \(profile\.bonus_points \|\| 0\)/);
  assert.match(workerSource, /credits \+ bonus_points AS available_points/);
});

test("coding and high-compute requests use server-side point metering with refunds", () => {
  assert.match(workerSource, /function estimateRequestPoints\(body\)/);
  assert.match(workerSource, /const codeTask = body\.specialist === "developer"/);
  assert.match(workerSource, /return Math\.min\(5, points\)/);
  assert.match(workerSource, /INSUFFICIENT_POINTS/);
  assert.match(workerSource, /refundRequestPoints\(env, user\.id, charge\.charged, requestId\)/);
  assert.match(workerSource, /neptune_points_ledger/);
});

test("GitHub disconnect revokes the OAuth grant before deleting local connection data", () => {
  assert.match(workerSource, /DELETE FROM neptune_plugin_connections WHERE user_id = \? AND provider = 'github'/);
  assert.match(workerSource, /DELETE FROM neptune_oauth_states WHERE user_id = \? AND provider = 'github'/);
  assert.match(workerSource, /api\.github\.com\/applications\//);
  assert.match(workerSource, /method: "DELETE"/);
  assert.match(workerSource, /Authorization: "Basic " \+ basic/);
  assert.match(workerSource, /access_token: accessToken/);
});

test("GitHub repository resource API is authenticated and restricted to read-only resource types", () => {
  assert.match(workerSource, /\/api\/plugins\/github\/resource/);
  assert.match(workerSource, /\["repo", "contents", "branches", "commits", "issues", "pulls", "search"\]/);
  assert.match(workerSource, /https:\/\/api\.github\.com/);
  assert.match(workerSource, /Authorization: "Bearer " \+ token/);
  assert.match(workerSource, /AbortSignal\.timeout\(10000\)/);
  assert.doesNotMatch(workerSource, /api\/plugins\/github\/resource[^\n]*method:\s*"POST"/);
});

test("GitHub resource API rejects malformed repository identifiers before calling GitHub", async () => {
  const originalFetch = globalThis.fetch;
  let githubCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) return authResponse();
    githubCalls += 1;
    throw new Error("GitHub must not be called for an invalid repository.");
  };
  try {
    const request = new Request("https://neptune.test/api/plugins/github/resource?kind=contents&repo=evil.example%2Frepo", {
      headers: { Authorization: "Bearer test-user-token" },
    });
    const response = await worker.fetch(request, env);
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.match(body.error, /valid repository/i);
    assert.equal(githubCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GitHub resource API requires Neptune authentication", async () => {
  const response = await worker.fetch(new Request("https://neptune.test/api/plugins/github/resource?kind=branches&repo=owner%2Frepo"), env);
  assert.equal(response.status, 401);
});

test("GitHub OAuth uses short-lived state and encrypted per-user tokens", () => {
  assert.match(workerSource, /neptune_oauth_states/);
  assert.match(workerSource, /expires_at > \?/);
  assert.match(workerSource, /crypto\.subtle\.encrypt\(\{ name: "AES-GCM"/);
  assert.match(workerSource, /crypto\.subtle\.decrypt\(\{ name: "AES-GCM"/);
  assert.match(workerSource, /WHERE user_id = \? AND provider = 'github'/);
  assert.match(workerSource, /api\.github\.com\/user\/repos/);
});

test("plugin token secrets are required and never returned by the plugin catalog", () => {
  assert.match(workerSource, /PLUGIN_TOKEN_ENCRYPTION_KEY/);
  assert.match(workerSource, /githubOAuthConfigured/);
  assert.doesNotMatch(workerSource, /encrypted_access_token:\s*connection/);
});


test("earned bonus points are kept separate from the weekly allowance", () => {
  assert.match(pointsMigration, /bonus_points INTEGER NOT NULL DEFAULT 0/);
  assert.match(workerSource, /bonus_points = max\(bonus_points - \?, 0\)/);
  assert.match(workerSource, /credits = credits - max\(\? - bonus_points, 0\)/);
  assert.match(workerSource, /bonus_points = bonus_points \+ \?/);
  assert.match(workerSource, /SET credits = \?, credits_reset_at = datetime/);
});


test("code requests are metered even when the developer specialist is not selected", () => {
  assert.match(workerSource, /const codeIntent = \/\\b\(code\|coding\|programming/);
  assert.match(workerSource, /body\.specialist === "developer" \|\| codeIntent/);
});
