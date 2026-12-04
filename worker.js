const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Neptune</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #131314;
      color: #e3e3e3;
      margin: 0;
      padding: 0;
      display: flex;
      justify-content: center;
      height: 100dvh;
      overflow: hidden;
    }
    .app {
      width: 100%;
      max-width: 720px;
      display: flex;
      flex-direction: column;
      height: 100dvh;
      background: #131314;
    }
    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.85rem 1rem;
      border-bottom: 1px solid #282a2c;
      background: #131314;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .sparkle {
      width: 18px;
      height: 18px;
      background: linear-gradient(135deg, #4285f4, #9b72cb, #d96570);
      clip-path: polygon(50% 0%, 63% 37%, 100% 50%, 63% 63%, 50% 100%, 37% 63%, 0% 50%, 37% 37%);
    }
    .brand h2 {
      margin: 0;
      font-size: 1.12rem;
      font-weight: 500;
      letter-spacing: 0.2px;
      color: #e3e3e3;
    }
    .model-pill {
      font-size: 0.72rem;
      color: #9aa0a6;
      background: #1e1f20;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      border: 1px solid #333537;
    }
    .actions {
      display: flex;
      gap: 0.45rem;
    }
    .btn-sm {
      padding: 0.4rem 0.75rem;
      font-size: 0.8rem;
      border-radius: 999px;
      border: 1px solid #333537;
      background: #1e1f20;
      color: #e3e3e3;
      cursor: pointer;
      font-weight: 500;
    }
    .btn-sm.active {
      background: #a8c7fa;
      color: #041e49;
      border-color: #a8c7fa;
      font-weight: 600;
    }
    #brain-panel {
      display: none;
      background: #1e1f20;
      border-bottom: 1px solid #333537;
      padding: 0.9rem 1rem;
      max-height: 55%;
      overflow-y: auto;
      font-size: 0.85rem;
    }
    #brain-panel.open { display: block; }
    .brain-section { margin-bottom: 0.9rem; }
    .brain-section:last-child { margin-bottom: 0; }
    .brain-section h4 {
      margin: 0 0 0.5rem 0;
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #a8c7fa;
    }
    .brain-item {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.5rem;
      background: #131314;
      padding: 0.5rem 0.7rem;
      border-radius: 10px;
      margin-bottom: 0.4rem;
      line-height: 1.4;
    }
    .del-btn {
      background: none;
      border: none;
      color: #f28b82;
      font-size: 1.1rem;
      line-height: 1;
      cursor: pointer;
      padding: 0 0.2rem;
    }
    .brain-add {
      display: flex;
      gap: 0.4rem;
      margin-top: 0.45rem;
    }
    .brain-add input {
      flex: 1;
      padding: 0.5rem 0.75rem;
      font-size: 0.84rem;
      border-radius: 999px;
      border: 1px solid #333537;
      background: #131314;
      color: #e3e3e3;
      outline: none;
    }
    #chat-box {
      flex: 1;
      overflow-y: auto;
      padding: 1rem 1rem 0.5rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }
    .msg.user {
      background: #282a2c;
      align-self: flex-end;
      max-width: 82%;
      padding: 0.7rem 1rem;
      border-radius: 20px 20px 4px 20px;
      font-size: 0.95rem;
      line-height: 1.5;
      color: #f1f3f4;
      white-space: pre-wrap;
      word-wrap: break-word;
    }
    .msg.ai {
      align-self: flex-start;
      width: 100%;
      display: flex;
      gap: 0.75rem;
      align-items: flex-start;
      font-size: 0.96rem;
      line-height: 1.6;
      color: #e3e3e3;
    }
    .ai-avatar {
      width: 24px;
      height: 24px;
      min-width: 24px;
      margin-top: 2px;
      background: linear-gradient(135deg, #4285f4, #9b72cb, #d96570);
      clip-path: polygon(50% 0%, 63% 37%, 100% 50%, 63% 63%, 50% 100%, 37% 63%, 0% 50%, 37% 37%);
    }
    .ai-content {
      flex: 1;
      min-width: 0;
      word-wrap: break-word;
    }
    .ai-content strong { color: #ffffff; font-weight: 600; }
    .ai-content ul, .ai-content ol {
      margin: 0.4rem 0;
      padding-left: 1.25rem;
    }
    .ai-content li { margin-bottom: 0.35rem; }
    .ai-content p { margin: 0 0 0.65rem 0; }
    .ai-content p:last-child { margin-bottom: 0; }
    code.inline {
      background: #282a2c;
      padding: 0.12rem 0.38rem;
      border-radius: 5px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.85em;
      color: #a8c7fa;
    }
    .code-wrap {
      background: #1e1f20;
      border: 1px solid #333537;
      border-radius: 12px;
      margin: 0.65rem 0;
      overflow: hidden;
    }
    .code-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.4rem 0.75rem;
      background: #282a2c;
      font-size: 0.75rem;
      color: #9aa0a6;
    }
    pre {
      margin: 0;
      padding: 0.75rem;
      overflow-x: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.83rem;
      color: #e3e3e3;
      line-height: 1.45;
      white-space: pre;
    }
    .msg-footer {
      display: flex;
      gap: 0.5rem;
      margin-top: 0.45rem;
    }
    .copy-btn {
      background: transparent;
      border: 1px solid #333537;
      color: #9aa0a6;
      border-radius: 999px;
      padding: 0.22rem 0.65rem;
      font-size: 0.74rem;
      cursor: pointer;
    }
    .copy-btn:hover { background: #1e1f20; color: #e3e3e3; }
    .input-area {
      padding: 0.65rem 1rem 0.9rem 1rem;
      background: #131314;
    }
    .pill-box {
      display: flex;
      align-items: center;
      background: #1e1f20;
      border: 1px solid #333537;
      border-radius: 28px;
      padding: 0.35rem 0.45rem 0.35rem 1rem;
      gap: 0.5rem;
    }
    .pill-box:focus-within {
      border-color: #a8c7fa;
      background: #242628;
    }
    .pill-box input {
      flex: 1;
      background: transparent;
      border: none;
      color: #e3e3e3;
      font-size: 0.96rem;
      padding: 0.5rem 0;
      outline: none;
    }
    .send-btn {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: none;
      background: #a8c7fa;
      color: #041e49;
      font-weight: 700;
      font-size: 1rem;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .send-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .typing {
      display: inline-flex;
      gap: 4px;
      padding: 0.4rem 0;
    }
    .typing span {
      width: 6px;
      height: 6px;
      background: #a8c7fa;
      border-radius: 50%;
      animation: bounce 1.2s infinite ease-in-out;
    }
    .typing span:nth-child(2) { animation-delay: 0.2s; }
    .typing span:nth-child(3) { animation-delay: 0.4s; }
    @keyframes bounce {
      0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
      40% { transform: scale(1); opacity: 1; }
    }
  </style>
</head>
<body>

  <div class="app">
    <div class="topbar">
      <div class="brand">
        <div class="sparkle"></div>
        <h2>Neptune</h2>
        <span class="model-pill" id="model-badge">3.5 Flash-Lite</span>
      </div>
      <div class="actions">
        <button class="btn-sm" id="brain-toggle" onclick="toggleBrain()">Brain (<span id="brain-count">0</span>)</button>
        <button class="btn-sm" onclick="clearChat()">New chat</button>
      </div>
    </div>

    <div id="brain-panel">
      <div class="brain-section">
        <h4>Style &amp; Behavior Rules</h4>
        <div id="rules-list"></div>
        <div class="brain-add">
          <input id="new-rule-input" placeholder="Add a rule (e.g., Keep replies concise)..." onkeydown="if(event.key==='Enter') uiAddRule()" />
          <button class="btn-sm active" onclick="uiAddRule()">Add</button>
        </div>
      </div>

      <div class="brain-section">
        <h4>Saved Memories</h4>
        <div id="memories-list"></div>
        <div class="brain-add">
          <input id="new-mem-input" placeholder="Save project or personal context..." onkeydown="if(event.key==='Enter') uiAddMem()" />
          <button class="btn-sm active" onclick="uiAddMem()">Add</button>
        </div>
      </div>
    </div>

    <div id="chat-box"></div>

    <div class="input-area">
      <div class="pill-box">
        <input
          id="user-input"
          placeholder="Ask Neptune..."
          onkeydown="if(event.key === 'Enter') handleSend()"
        />
        <button class="send-btn" id="send-btn" onclick="handleSend()" title="Send">&#10148;</button>
      </div>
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
          "Act as an authentic, grounded, insightful collaborator with subtle wit. Never sound robotic or lectured.",
          "Lead directly with the answer in sentence 1. Cut greetings, meta-announcements, and labeled closings.",
          "Use bold key phrases and clean bullet points for scannability, but keep casual advice in natural prose.",
          "Write social copy in plain, natural language without hashtags, emojis, or hyphens."
        ];
        this.memories = saved?.memories || [];
        this.chatHistory = saved?.chatHistory || [];
        this.activeModel = "3.5 Flash-Lite";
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
        return \`You are \${this.name}, an authentic, sharp, adaptive personal AI collaborator.
Balance warmth with candor like a helpful peer. Adapt subtly to the user's tone and energy.

Follow these strict rules:
\${this.rules.map((r, i) => \`\${i + 1}. \${r}\`).join("\\n")}

Context & memories you know about the user:
\${this.memories.length ? this.memories.map(m => \`- \${m}\`).join("\\n") : "- None saved yet."}\`;
      }

      async ask(userText) {
        if (userText.toLowerCase().startsWith("rule:")) {
          const rule = userText.slice(5).trim();
          this.addRule(rule);
          return \`Got it. Added to my rulebook: **"\${rule}"**\`;
        }

        if (userText.toLowerCase().startsWith("remember:")) {
          const fact = userText.slice(9).trim();
          this.remember(fact);
          return \`Saved to memory: **"\${fact}"**\`;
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

    function escapeHTML(str) {
      return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function renderMarkdownBlock(md) {
      let html = escapeHTML(md);
      // Inline code
      html = html.replace(/\`([^\`]+)\`/g, '<code class="inline">$1</code>');
      // Bold
      html = html.replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>');

      const lines = html.split("\\n");
      let out = [];
      let inList = false;

      for (let line of lines) {
        const trimmed = line.trim();
        if (/^[-*]\\s+/.test(trimmed)) {
          if (!inList) { out.push("<ul>"); inList = true; }
          out.push(\`<li>\${trimmed.replace(/^[-*]\\s+/, "")}</li>\`);
        } else {
          if (inList) { out.push("</ul>"); inList = false; }
          if (trimmed === "") {
            continue;
          } else if (trimmed.startsWith("### ")) {
            out.push(\`<p><strong>\${trimmed.slice(4)}</strong></p>\`);
          } else if (trimmed.startsWith("## ")) {
            out.push(\`<p><strong>\${trimmed.slice(3)}</strong></p>\`);
          } else {
            out.push(\`<p>\${line}</p>\`);
          }
        }
      }
      if (inList) out.push("</ul>");
      return out.join("");
    }

    function formatReply(text) {
      const parts = text.split(/\`\`\`([\\s\\S]*?)\`\`\`/g);
      return parts.map((part, idx) => {
        if (idx % 2 === 1) {
          const langMatch = part.match(/^([a-zA-Z0-9_-]+)\\n/);
          const lang = langMatch ? langMatch[1] : "code";
          const cleanCode = langMatch ? part.slice(langMatch[0].length) : part;
          return \`<div class="code-wrap">
            <div class="code-header"><span>\${escapeHTML(lang)}</span></div>
            <pre>\${escapeHTML(cleanCode)}</pre>
          </div>\`;
        }
        return renderMarkdownBlock(part);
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
        const avatar = document.createElement("div");
        avatar.className = "ai-avatar";

        const content = document.createElement("div");
        content.className = "ai-content";
        content.innerHTML = formatReply(text);

        const footer = document.createElement("div");
        footer.className = "msg-footer";

        const copyBtn = document.createElement("button");
        copyBtn.className = "copy-btn";
        copyBtn.textContent = "Copy";
        copyBtn.onclick = () => copyText(copyBtn, text);
        footer.appendChild(copyBtn);

        content.appendChild(footer);
        div.appendChild(avatar);
        div.appendChild(content);
      }
      chatBox.appendChild(div);
      chatBox.scrollTop = chatBox.scrollHeight;
    }

    function showTyping() {
      const div = document.createElement("div");
      div.className = "msg ai";
      div.id = "typing-indicator";
      div.innerHTML = \`<div class="ai-avatar"></div><div class="typing"><span></span><span></span><span></span></div>\`;
      chatBox.appendChild(div);
      chatBox.scrollTop = chatBox.scrollHeight;
    }

    function hideTyping() {
      const el = document.getElementById("typing-indicator");
      if (el) el.remove();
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
        : \`<div style="color:#9aa0a6">No rules set.</div>\`;

      mList.innerHTML = neptune.memories.length
        ? neptune.memories.map((m, i) => \`
            <div class="brain-item">
              <span>\${escapeHTML(m)}</span>
              <button class="del-btn" onclick="deleteMem(\${i})">&times;</button>
            </div>\`).join("")
        : \`<div style="color:#9aa0a6">No memories saved yet.</div>\`;
    }

    function updateUI() {
      document.getElementById("brain-count").textContent = neptune.rules.length + neptune.memories.length;
      document.getElementById("model-badge").textContent = neptune.activeModel;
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
      renderMessage("model", "Fresh session ready. Your rules and saved memories are still active.");
    }

    async function handleSend() {
      const input = document.getElementById("user-input");
      const btn = document.getElementById("send-btn");
      const text = input.value.trim();
      if (!text) return;

      renderMessage("user", text);
      input.value = "";
      btn.disabled = true;
      showTyping();

      const reply = await neptune.ask(text);
      hideTyping();
      renderMessage("model", reply);
      updateUI();

      btn.disabled = false;
    }

    updateUI();
    if (neptune.chatHistory.length > 0) {
      neptune.chatHistory.forEach(item => {
        renderMessage(item.role, item.parts[0].text);
      });
    } else {
      renderMessage("model", "What are we building or working on today?");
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
