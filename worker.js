const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Neptune</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #0b1120;
      color: #f1f5f9;
      margin: 0;
      padding: 0.75rem;
      display: flex;
      justify-content: center;
    }
    .app {
      width: 100%;
      max-width: 560px;
      background: #131c31;
      border: 1px solid #24324d;
      border-radius: 14px;
      padding: 1rem;
      display: flex;
      flex-direction: column;
      height: calc(100dvh - 1.5rem);
    }
    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
    }
    .title-wrap h2 {
      margin: 0;
      font-size: 1.2rem;
      letter-spacing: 0.2px;
    }
    .actions {
      display: flex;
      gap: 0.4rem;
    }
    .btn-sm {
      padding: 0.4rem 0.65rem;
      font-size: 0.8rem;
      border-radius: 8px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #e2e8f0;
      cursor: pointer;
      font-weight: 500;
    }
    .btn-sm.active {
      background: #38bdf8;
      color: #0b1120;
      border-color: #38bdf8;
      font-weight: 600;
    }
    .stats {
      display: flex;
      justify-content: space-between;
      font-size: 0.78rem;
      color: #94a3b8;
      padding-bottom: 0.65rem;
      border-bottom: 1px solid #24324d;
      margin-bottom: 0.75rem;
    }
    #brain-panel {
      display: none;
      background: #0b1120;
      border: 1px solid #24324d;
      border-radius: 10px;
      padding: 0.75rem;
      margin-bottom: 0.75rem;
      max-height: 52%;
      overflow-y: auto;
      font-size: 0.85rem;
    }
    #brain-panel.open { display: block; }
    .brain-section { margin-bottom: 0.85rem; }
    .brain-section:last-child { margin-bottom: 0; }
    .brain-section h4 {
      margin: 0 0 0.45rem 0;
      font-size: 0.8rem;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #38bdf8;
    }
    .brain-item {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.5rem;
      background: #131c31;
      padding: 0.45rem 0.6rem;
      border-radius: 7px;
      margin-bottom: 0.35rem;
      line-height: 1.35;
    }
    .del-btn {
      background: none;
      border: none;
      color: #f87171;
      font-size: 1rem;
      line-height: 1;
      cursor: pointer;
      padding: 0 0.2rem;
    }
    .brain-add {
      display: flex;
      gap: 0.4rem;
      margin-top: 0.4rem;
    }
    .brain-add input {
      padding: 0.45rem 0.6rem;
      font-size: 0.82rem;
    }
    .brain-add button {
      padding: 0.45rem 0.7rem;
      font-size: 0.82rem;
    }
    #chat-box {
      flex: 1;
      overflow-y: auto;
      border: 1px solid #24324d;
      border-radius: 10px;
      padding: 0.75rem;
      margin-bottom: 0.75rem;
      background: #0b1120;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .msg {
      padding: 0.65rem 0.8rem;
      border-radius: 10px;
      font-size: 0.93rem;
      line-height: 1.48;
      word-wrap: break-word;
    }
    .msg.user {
      background: #1e293b;
      align-self: flex-end;
      max-width: 88%;
      color: #f8fafc;
    }
    .msg.ai {
      background: #131c31;
      border: 1px solid #24324d;
      align-self: flex-start;
      width: 100%;
      color: #e2e8f0;
    }
    .msg-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.35rem;
      font-size: 0.76rem;
      color: #38bdf8;
      font-weight: 600;
    }
    .copy-btn {
      background: #1e293b;
      border: 1px solid #334155;
      color: #cbd5e1;
      border-radius: 6px;
      padding: 0.18rem 0.5rem;
      font-size: 0.72rem;
      cursor: pointer;
    }
    .msg-body { white-space: pre-wrap; }
    pre {
      background: #070b14;
      border: 1px solid #24324d;
      border-radius: 8px;
      padding: 0.65rem;
      overflow-x: auto;
      font-size: 0.82rem;
      color: #7dd3fc;
      margin: 0.5rem 0;
      white-space: pre;
    }
    .row {
      display: flex;
      gap: 0.5rem;
    }
    input {
      flex: 1;
      padding: 0.68rem 0.8rem;
      border-radius: 10px;
      border: 1px solid #334155;
      background: #0b1120;
      color: #fff;
      font-size: 0.95rem;
    }
    input:focus {
      outline: none;
      border-color: #38bdf8;
    }
    .send-btn {
      padding: 0.68rem 1.1rem;
      border: none;
      border-radius: 10px;
      background: #38bdf8;
      color: #0b1120;
      font-weight: 700;
      font-size: 0.95rem;
      cursor: pointer;
    }
    .send-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
  </style>
</head>
<body>

  <div class="app">
    <div class="topbar">
      <div class="title-wrap">
        <h2>Neptune</h2>
      </div>
      <div class="actions">
        <button class="btn-sm" id="brain-toggle" onclick="toggleBrain()">Brain</button>
        <button class="btn-sm" onclick="clearChat()">Clear</button>
      </div>
    </div>

    <div class="stats" id="stats"></div>

    <div id="brain-panel">
      <div class="brain-section">
        <h4>Active Rules</h4>
        <div id="rules-list"></div>
        <div class="brain-add">
          <input id="new-rule-input" placeholder="Add a permanent rule..." onkeydown="if(event.key==='Enter') uiAddRule()" />
          <button class="btn-sm active" onclick="uiAddRule()">Add</button>
        </div>
      </div>

      <div class="brain-section">
        <h4>Saved Memories</h4>
        <div id="memories-list"></div>
        <div class="brain-add">
          <input id="new-mem-input" placeholder="Save project or personal info..." onkeydown="if(event.key==='Enter') uiAddMem()" />
          <button class="btn-sm active" onclick="uiAddMem()">Add</button>
        </div>
      </div>
    </div>

    <div id="chat-box"></div>

    <div class="row">
      <input
        id="user-input"
        placeholder="Ask Neptune anything..."
        onkeydown="if(event.key === 'Enter') handleSend()"
      />
      <button class="send-btn" id="send-btn" onclick="handleSend()">Send</button>
    </div>
  </div>

  <script>
    class NeptuneAssistant {
      constructor(name) {
        this.name = name;
        let saved = null;
        try {
          saved = JSON.parse(localStorage.getItem("my_assistant_data"));
        } catch (e) {}

        this.rules = saved?.rules || [
          "Keep answers direct, practical, and free of filler.",
          "Write social copy in plain, natural language without hashtags, emojis, or hyphens.",
          "When writing code, prioritize clean, single-file or modular HTML/CSS/JS."
        ];
        this.memories = saved?.memories || [];
        this.chatHistory = saved?.chatHistory || [];
        this.activeModel = "gemini-3.5-flash-lite";
      }

      save() {
        try {
          localStorage.setItem("my_assistant_data", JSON.stringify({
            rules: this.rules,
            memories: this.memories,
            chatHistory: this.chatHistory.slice(-30)
          }));
        } catch (e) {}
      }

      addRule(rule) {
        if (!rule) return;
        this.rules.push(rule);
        this.save();
      }

      removeRule(index) {
        this.rules.splice(index, 1);
        this.save();
      }

      remember(fact) {
        if (!fact) return;
        this.memories.push(fact);
        this.save();
      }

      removeMemory(index) {
        this.memories.splice(index, 1);
        this.save();
      }

      clearHistory() {
        this.chatHistory = [];
        this.save();
      }

      buildSystemPrompt() {
        return \`You are \${this.name}, the user's personal AI assistant.
Follow these strict style and workflow rules:
\${this.rules.map((r, i) => \`\${i + 1}. \${r}\`).join("\\n")}

Things you know about the user and their projects:
\${this.memories.length ? this.memories.map(m => \`- \${m}\`).join("\\n") : "- None saved yet."}\`;
      }

      async ask(userText) {
        if (userText.toLowerCase().startsWith("rule:")) {
          const rule = userText.slice(5).trim();
          this.addRule(rule);
          return \`Added rule: "\${rule}"\`;
        }

        if (userText.toLowerCase().startsWith("remember:")) {
          const fact = userText.slice(9).trim();
          this.remember(fact);
          return \`Saved memory: "\${fact}"\`;
        }

        this.chatHistory.push({
          role: "user",
          parts: [{ text: userText }]
        });
        this.save();

        try {
          const response = await fetch("/", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: this.buildSystemPrompt() }]
              },
              contents: this.chatHistory
            })
          });

          const data = await response.json();
          if (data.error) {
            throw new Error(data.error.message || "Worker error");
          }

          const reply = data.candidates[0].content.parts[0].text;
          if (data.usedModel) this.activeModel = data.usedModel;
          this.chatHistory.push({
            role: "model",
            parts: [{ text: reply }]
          });
          this.save();

          return reply;
        } catch (err) {
          return \`Error: \${err.message}\`;
        }
      }
    }

    const neptune = new NeptuneAssistant("Neptune");
    const chatBox = document.getElementById("chat-box");
    const statsBox = document.getElementById("stats");

    function escapeHTML(str) {
      return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function formatReply(text) {
      const parts = text.split(/\`\`\`([\\s\\S]*?)\`\`\`/g);
      return parts.map((part, idx) => {
        if (idx % 2 === 1) {
          const cleanCode = part.replace(/^[a-zA-Z0-9_-]+\\n/, "");
          return \`<pre>\${escapeHTML(cleanCode)}</pre>\`;
        }
        return \`<div class="msg-body">\${escapeHTML(part)}</div>\`;
      }).join("");
    }

    function copyText(btn, rawText) {
      navigator.clipboard.writeText(rawText).then(() => {
        const old = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(() => { btn.textContent = old; }, 1500);
      });
    }

    function renderMessage(role, text) {
      const div = document.createElement("div");
      if (role === "user") {
        div.className = "msg user";
        div.textContent = text;
      } else {
        div.className = "msg ai";
        const head = document.createElement("div");
        head.className = "msg-head";
        head.innerHTML = \`<span>Neptune</span>\`;

        const copyBtn = document.createElement("button");
        copyBtn.className = "copy-btn";
        copyBtn.textContent = "Copy";
        copyBtn.onclick = () => copyText(copyBtn, text);
        head.appendChild(copyBtn);

        const body = document.createElement("div");
        body.innerHTML = formatReply(text);

        div.appendChild(head);
        div.appendChild(body);
      }
      chatBox.appendChild(div);
      chatBox.scrollTop = chatBox.scrollHeight;
    }

    function renderBrain() {
      const rList = document.getElementById("rules-list");
      const mList = document.getElementById("memories-list");

      rList.innerHTML = neptune.rules.length
        ? neptune.rules.map((r, i) => \`
            <div class="brain-item">
              <span>\${escapeHTML(r)}</span>
              <button class="del-btn" onclick="deleteRule(\${i})">&times;</button>
            </div>\`).join("")
        : \`<div style="color:#64748b">No rules set.</div>\`;

      mList.innerHTML = neptune.memories.length
        ? neptune.memories.map((m, i) => \`
            <div class="brain-item">
              <span>\${escapeHTML(m)}</span>
              <button class="del-btn" onclick="deleteMem(\${i})">&times;</button>
            </div>\`).join("")
        : \`<div style="color:#64748b">No memories saved yet.</div>\`;
    }

    function updateUI() {
      statsBox.innerHTML = \`
        <span>Rules: \${neptune.rules.length}</span>
        <span>Memories: \${neptune.memories.length}</span>
        <span>\${neptune.activeModel}</span>
      \`;
      renderBrain();
    }

    function toggleBrain() {
      const panel = document.getElementById("brain-panel");
      const btn = document.getElementById("brain-toggle");
      panel.classList.toggle("open");
      btn.classList.toggle("active");
    }

    function uiAddRule() {
      const inp = document.getElementById("new-rule-input");
      if (!inp.value.trim()) return;
      neptune.addRule(inp.value.trim());
      inp.value = "";
      updateUI();
    }

    function deleteRule(i) {
      neptune.removeRule(i);
      updateUI();
    }

    function uiAddMem() {
      const inp = document.getElementById("new-mem-input");
      if (!inp.value.trim()) return;
      neptune.remember(inp.value.trim());
      inp.value = "";
      updateUI();
    }

    function deleteMem(i) {
      neptune.removeMemory(i);
      updateUI();
    }

    function clearChat() {
      neptune.clearHistory();
      chatBox.innerHTML = "";
      renderMessage("model", "Chat cleared. Rules and memories are intact.");
    }

    async function handleSend() {
      const input = document.getElementById("user-input");
      const btn = document.getElementById("send-btn");
      const text = input.value.trim();
      if (!text) return;

      renderMessage("user", text);
      input.value = "";
      btn.disabled = true;
      btn.textContent = "...";

      const reply = await neptune.ask(text);
      renderMessage("model", reply);
      updateUI();

      btn.disabled = false;
      btn.textContent = "Send";
    }

    updateUI();
    if (neptune.chatHistory.length > 0) {
      neptune.chatHistory.forEach(item => {
        renderMessage(item.role, item.parts[0].text);
      });
    } else {
      renderMessage("model", "Neptune online. Tap 'Brain' to manage rules and memories, or send a task.");
    }
  </script>
</body>
</html>`;

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response(HTML, {
        headers: { "Content-Type": "text/html; charset=UTF-8" },
      });
    }

    if (request.method === "POST") {
      if (!env.GEMINI_API_KEY) {
        return new Response(
          JSON.stringify({ error: { message: "GEMINI_API_KEY secret is not set in Cloudflare Worker settings." } }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }

      try {
        const { systemInstruction, contents } = await request.json();
        const models = ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-3.8-flash"];

        for (const model of models) {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ systemInstruction, contents }),
          });

          const data = await res.json();
          if (data.error) {
            const msg = data.error.message.toLowerCase();
            if (msg.includes("high demand") || msg.includes("overloaded") || msg.includes("not found")) continue;
            return new Response(JSON.stringify({ error: data.error }), {
              status: 400,
              headers: { "Content-Type": "application/json" },
            });
          }

          return new Response(JSON.stringify({ ...data, usedModel: model }), {
            headers: { "Content-Type": "application/json" },
          });
        }

        return new Response(JSON.stringify({ error: { message: "All models busy. Try again." } }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: { message: err.message } }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        });
      }
    }

    return new Response("Method Not Allowed", { status: 405 });
  },
};
 