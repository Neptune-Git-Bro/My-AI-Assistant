const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Neptune</title>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #131314;
      color: #e3e3e3;
      margin: 0;
      padding: 0;
      height: 100dvh;
      overflow: hidden;
      display: flex;
      justify-content: center;
    }
    .app {
      width: 100%;
      max-width: 760px;
      height: 100dvh;
      display: flex;
      flex-direction: column;
      background: #131314;
      position: relative;
    }

    /* Top Bar */
    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.75rem 1rem;
      background: #131314;
      z-index: 10;
    }
    .top-left {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .icon-btn {
      background: transparent;
      border: none;
      color: #e3e3e3;
      font-size: 1.3rem;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .icon-btn:hover { background: #1e1f20; }
    .brand {
      display: flex;
      align-items: center;
      gap: 0.45rem;
    }
    .sparkle {
      width: 18px;
      height: 18px;
      background: linear-gradient(135deg, #4285f4, #9b72cb, #d96570);
      clip-path: polygon(50% 0%, 63% 37%, 100% 50%, 63% 63%, 50% 100%, 37% 63%, 0% 50%, 37% 37%);
    }
    .brand h2 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 500;
      color: #e3e3e3;
    }
    .new-chat-top {
      background: #1e1f20;
      border: 1px solid #333537;
      color: #e3e3e3;
      padding: 0.38rem 0.75rem;
      border-radius: 999px;
      font-size: 0.8rem;
      cursor: pointer;
    }

    /* Slide-Out Sidebar (Gemini Style) */
    .drawer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.6);
      z-index: 40;
      display: none;
      opacity: 0;
      transition: opacity 0.2s ease;
    }
    .drawer-backdrop.open { display: block; opacity: 1; }
    .drawer {
      position: fixed;
      top: 0;
      left: 0;
      bottom: 0;
      width: 290px;
      max-width: 82vw;
      background: #1e1f20;
      z-index: 50;
      transform: translateX(-100%);
      transition: transform 0.25s cubic-bezier(0.2, 0, 0, 1);
      display: flex;
      flex-direction: column;
      padding: 0.85rem;
    }
    .drawer.open { transform: translateX(0); }
    .drawer-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.85rem;
    }
    .drawer-nav {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      margin-bottom: 1rem;
    }
    .nav-item {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.65rem 0.85rem;
      border-radius: 999px;
      background: transparent;
      border: none;
      color: #e3e3e3;
      font-size: 0.92rem;
      text-align: left;
      cursor: pointer;
    }
    .nav-item:hover, .nav-item.active { background: #282a2c; }
    .drawer-search {
      width: 100%;
      padding: 0.5rem 0.85rem;
      border-radius: 999px;
      border: 1px solid #333537;
      background: #131314;
      color: #e3e3e3;
      font-size: 0.84rem;
      margin-bottom: 0.75rem;
      outline: none;
    }
    .drawer-label {
      font-size: 0.75rem;
      color: #9aa0a6;
      padding: 0 0.75rem;
      margin-bottom: 0.4rem;
      font-weight: 500;
    }
    .history-list {
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }
    .hist-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.55rem 0.85rem;
      border-radius: 999px;
      font-size: 0.86rem;
      color: #c4c7c5;
      cursor: pointer;
      gap: 0.4rem;
    }
    .hist-item:hover { background: #282a2c; }
    .hist-item.active {
      background: #004a77;
      color: #c2e7ff;
      font-weight: 500;
    }
    .hist-title {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1;
    }
    .hist-del {
      background: none;
      border: none;
      color: #9aa0a6;
      font-size: 1rem;
      cursor: pointer;
      padding: 0 0.2rem;
    }
    .drawer-footer {
      border-top: 1px solid #333537;
      padding-top: 0.75rem;
      margin-top: 0.5rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .profile-badge {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }
    .avatar-circle {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: linear-gradient(135deg, #4285f4, #9b72cb);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 0.85rem;
      color: #fff;
    }

    /* Modals (Settings / Hidden Brain & Media Gallery) */
    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.75);
      z-index: 60;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }
    .modal-overlay.open { display: flex; }
    .modal-card {
      background: #1e1f20;
      border: 1px solid #333537;
      border-radius: 18px;
      width: 100%;
      max-width: 520px;
      max-height: 82dvh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .modal-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.9rem 1.1rem;
      border-bottom: 1px solid #333537;
    }
    .modal-head h3 { margin: 0; font-size: 1.05rem; font-weight: 500; }
    .modal-body {
      padding: 1rem;
      overflow-y: auto;
      font-size: 0.88rem;
    }
    .brain-section { margin-bottom: 1.1rem; }
    .brain-section h4 {
      margin: 0 0 0.5rem 0;
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #a8c7fa;
    }
    .brain-item {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.5rem;
      background: #131314;
      padding: 0.55rem 0.75rem;
      border-radius: 10px;
      margin-bottom: 0.4rem;
      line-height: 1.4;
    }
    .brain-add {
      display: flex;
      gap: 0.45rem;
      margin-top: 0.5rem;
    }
    .brain-add input {
      flex: 1;
      padding: 0.5rem 0.8rem;
      border-radius: 999px;
      border: 1px solid #333537;
      background: #131314;
      color: #e3e3e3;
      font-size: 0.85rem;
      outline: none;
    }
    .pill-btn {
      padding: 0.45rem 0.9rem;
      border-radius: 999px;
      border: none;
      background: #a8c7fa;
      color: #041e49;
      font-weight: 600;
      font-size: 0.82rem;
      cursor: pointer;
    }
    .gallery-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
      gap: 0.65rem;
    }
    .gal-card {
      background: #131314;
      border: 1px solid #333537;
      border-radius: 10px;
      padding: 0.5rem;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    .gal-card img, .gal-card video {
      width: 100%;
      border-radius: 6px;
      display: block;
    }
    .gal-caption {
      font-size: 0.74rem;
      color: #9aa0a6;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Main Chat Area */
    #chat-box {
      flex: 1;
      overflow-y: auto;
      padding: 0.75rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .welcome-hero {
      margin: auto 0;
      padding: 1rem 0.5rem;
    }
    .welcome-hero h1 {
      font-size: 1.85rem;
      font-weight: 500;
      margin: 0 0 0.35rem 0;
      background: linear-gradient(90deg, #4285f4, #9b72cb, #d96570);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .welcome-hero p {
      margin: 0 0 1.25rem 0;
      color: #9aa0a6;
      font-size: 1.05rem;
    }
    .starter-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .starter-chip {
      background: #1e1f20;
      border: 1px solid #333537;
      color: #e3e3e3;
      padding: 0.55rem 0.85rem;
      border-radius: 14px;
      font-size: 0.84rem;
      cursor: pointer;
    }
    .starter-chip:hover { background: #282a2c; }

    .msg.user {
      background: #282a2c;
      align-self: flex-end;
      max-width: 84%;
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
    .ai-content ul, .ai-content ol { margin: 0.4rem 0; padding-left: 1.25rem; }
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

    /* Media Outputs inside Chat */
    .media-output {
      margin-top: 0.4rem;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid #333537;
      background: #1e1f20;
      max-width: 100%;
    }
    .media-output img, .media-output video {
      width: 100%;
      max-height: 360px;
      object-fit: contain;
      display: block;
      background: #0b0b0c;
    }
    .media-output audio {
      width: 100%;
      padding: 0.65rem;
      display: block;
    }
    .media-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.45rem 0.75rem;
      font-size: 0.76rem;
      color: #9aa0a6;
      background: #282a2c;
    }
    .dl-link {
      color: #a8c7fa;
      text-decoration: none;
      font-weight: 500;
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

    /* Bottom Mode Selector + Pill Input */
    .input-area {
      padding: 0.4rem 0.85rem 0.85rem 0.85rem;
      background: #131314;
    }
    .mode-bar {
      display: flex;
      gap: 0.35rem;
      overflow-x: auto;
      padding-bottom: 0.5rem;
      scrollbar-width: none;
    }
    .mode-bar::-webkit-scrollbar { display: none; }
    .mode-chip {
      padding: 0.32rem 0.72rem;
      border-radius: 999px;
      border: 1px solid #333537;
      background: #1e1f20;
      color: #c4c7c5;
      font-size: 0.78rem;
      white-space: nowrap;
      cursor: pointer;
    }
    .mode-chip.active {
      background: #004a77;
      border-color: #7fcfff;
      color: #c2e7ff;
      font-weight: 600;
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
    .send-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .typing {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 0.35rem 0;
      font-size: 0.85rem;
      color: #9aa0a6;
    }
    .dots { display: inline-flex; gap: 4px; }
    .dots span {
      width: 6px;
      height: 6px;
      background: #a8c7fa;
      border-radius: 50%;
      animation: bounce 1.2s infinite ease-in-out;
    }
    .dots span:nth-child(2) { animation-delay: 0.2s; }
    .dots span:nth-child(3) { animation-delay: 0.4s; }
    @keyframes bounce {
      0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
      40% { transform: scale(1); opacity: 1; }
    }
  </style>
</head>
<body>

  <!-- Slide-Out Sidebar -->
  <div class="drawer-backdrop" id="drawer-backdrop" onclick="closeDrawer()"></div>
  <aside class="drawer" id="drawer">
    <div class="drawer-head">
      <div class="brand">
        <div class="sparkle"></div>
        <h2>Neptune</h2>
      </div>
      <button class="icon-btn" onclick="closeDrawer()">&times;</button>
    </div>

    <div class="drawer-nav">
      <button class="nav-item" onclick="startNewChat(); closeDrawer();">
        <span>&#9998;</span> New chat
      </button>
      <button class="nav-item" onclick="openGallery(); closeDrawer();">
        <span>&#127912;</span> Media gallery (<span id="media-count">0</span>)
      </button>
    </div>

    <input class="drawer-search" id="hist-search" placeholder="Search chats..." oninput="renderHistoryList()" />
    <div class="drawer-label">Recent</div>
    <div class="history-list" id="history-list"></div>

    <div class="drawer-footer">
      <div class="profile-badge">
        <div class="avatar-circle">N</div>
        <div>
          <div style="font-size:0.88rem;font-weight:500;">Neptune Studio</div>
          <div style="font-size:0.72rem;color:#9aa0a6;">Multi-Modal AI</div>
        </div>
      </div>
      <button class="icon-btn" onclick="openSettings(); closeDrawer();" title="Settings &amp; Personalization">&#9881;</button>
    </div>
  </aside>

  <!-- Hidden Settings & Training Modal -->
  <div class="modal-overlay" id="settings-modal" onclick="if(event.target===this) closeSettings()">
    <div class="modal-card">
      <div class="modal-head">
        <h3>Settings &amp; Personalization</h3>
        <button class="icon-btn" onclick="closeSettings()">&times;</button>
      </div>
      <div class="modal-body">
        <div class="brain-section">
          <h4>Custom Instructions &amp; Style Rules</h4>
          <div id="rules-list"></div>
          <div class="brain-add">
            <input id="new-rule-input" placeholder="Add a behavior rule..." onkeydown="if(event.key==='Enter') uiAddRule()" />
            <button class="pill-btn" onclick="uiAddRule()">Add</button>
          </div>
        </div>
        <div class="brain-section">
          <h4>Saved Context &amp; Memories</h4>
          <div id="memories-list"></div>
          <div class="brain-add">
            <input id="new-mem-input" placeholder="Save project or personal context..." onkeydown="if(event.key==='Enter') uiAddMem()" />
            <button class="pill-btn" onclick="uiAddMem()">Add</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Media Gallery Modal -->
  <div class="modal-overlay" id="gallery-modal" onclick="if(event.target===this) closeGallery()">
    <div class="modal-card">
      <div class="modal-head">
        <h3>Generated Media</h3>
        <button class="icon-btn" onclick="closeGallery()">&times;</button>
      </div>
      <div class="modal-body">
        <div class="gallery-grid" id="gallery-grid"></div>
      </div>
    </div>
  </div>

  <!-- Main App Shell -->
  <div class="app">
    <header class="topbar">
      <div class="top-left">
        <button class="icon-btn" onclick="openDrawer()" aria-label="Menu">&#9776;</button>
        <div class="brand">
          <div class="sparkle"></div>
          <h2>Neptune</h2>
        </div>
      </div>
      <button class="new-chat-top" onclick="startNewChat()">+ New</button>
    </header>

    <main id="chat-box"></main>

    <footer class="input-area">
      <div class="mode-bar" id="mode-bar">
        <button class="mode-chip active" data-mode="chat" onclick="setMode('chat')">Chat &amp; Code</button>
        <button class="mode-chip" data-mode="image" onclick="setMode('image')">Image</button>
        <button class="mode-chip" data-mode="music" onclick="setMode('music')">Music</button>
        <button class="mode-chip" data-mode="video" onclick="setMode('video')">Video</button>
        <button class="mode-chip" data-mode="gif" onclick="setMode('gif')">GIF</button>
      </div>
      <div class="pill-box">
        <input
          id="user-input"
          placeholder="Ask Neptune anything..."
          onkeydown="if(event.key === 'Enter') handleSend()"
        />
        <button class="send-btn" id="send-btn" onclick="handleSend()" title="Send">&#10148;</button>
      </div>
    </footer>
  </div>

  <script>
    const STORAGE_KEY = "neptune_v3_store";
    const LEGACY_KEY = "my_assistant_data";

    class NeptuneStudio {
      constructor() {
        let saved = null;
        let legacy = null;
        try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) {}
        try { legacy = JSON.parse(localStorage.getItem(LEGACY_KEY)); } catch (e) {}

        this.rules = saved?.rules || legacy?.rules || [
          "Act as an authentic, sharp, adaptive AI collaborator with subtle wit. Never sound robotic or lectured.",
          "Lead directly with the answer in sentence 1. Cut greetings, meta-announcements, and labeled closings.",
          "Use bold key phrases and clean bullet points for scannability, but keep casual advice in natural prose.",
          "Write social copy in plain, natural language without hashtags, emojis, or hyphens."
        ];
        this.memories = saved?.memories || legacy?.memories || [];
        this.sessions = saved?.sessions || [];
        this.mediaGallery = saved?.mediaGallery || [];
        this.currentSessionId = saved?.currentSessionId || null;
        this.mode = "chat";

        if (!this.currentSessionId || !this.getSession(this.currentSessionId)) {
          this.createSession(false);
        }
      }

      save() {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({
            rules: this.rules,
            memories: this.memories,
            sessions: this.sessions.slice(0, 25),
            mediaGallery: this.mediaGallery.slice(0, 40),
            currentSessionId: this.currentSessionId
          }));
        } catch (e) {}
      }

      getSession(id) {
        return this.sessions.find(s => s.id === id);
      }

      activeSession() {
        return this.getSession(this.currentSessionId);
      }

      createSession(persist = true) {
        const id = "chat_" + Date.now();
        this.sessions.unshift({
          id,
          title: "New chat",
          messages: []
        });
        this.currentSessionId = id;
        if (persist) this.save();
        return id;
      }

      deleteSession(id) {
        this.sessions = this.sessions.filter(s => s.id !== id);
        if (this.currentSessionId === id) {
          if (this.sessions.length > 0) {
            this.currentSessionId = this.sessions[0].id;
          } else {
            this.createSession(false);
          }
        }
        this.save();
      }

      buildSystemPrompt() {
        return \`You are Neptune, an authentic, sharp, multi-functional personal AI assistant.
Balance warmth with candor like a helpful peer. Adapt subtly to the user's tone and energy.

Follow these strict rules:
\${this.rules.map((r, i) => \`\${i + 1}. \${r}\`).join("\\n")}

Context & memories you know about the user:
\${this.memories.length ? this.memories.map(m => \`- \${m}\`).join("\\n") : "- None saved yet."}\`;
      }

      async send(userText) {
        const session = this.activeSession();
        if (session.messages.length === 0) {
          session.title = userText.length > 36 ? userText.slice(0, 36) + "..." : userText;
        }

        const currentMode = this.mode;
        session.messages.push({
          role: "user",
          type: "text",
          mode: currentMode,
          text: userText
        });
        this.save();

        // Hidden slash/prefix training commands still work seamlessly
        if (currentMode === "chat" && userText.toLowerCase().startsWith("rule:")) {
          const rule = userText.slice(5).trim();
          this.rules.push(rule);
          const reply = \`Added to custom instructions: **"\${rule}"**\`;
          session.messages.push({ role: "model", type: "text", text: reply });
          this.save();
          return { type: "text", text: reply };
        }

        if (currentMode === "chat" && userText.toLowerCase().startsWith("remember:")) {
          const fact = userText.slice(9).trim();
          this.memories.push(fact);
          const reply = \`Saved to context: **"\${fact}"**\`;
          session.messages.push({ role: "model", type: "text", text: reply });
          this.save();
          return { type: "text", text: reply };
        }

        // Build text history for Gemini chat context
        const textContents = session.messages
          .filter(m => m.type === "text" && (m.role === "user" || m.role === "model"))
          .slice(-16)
          .map(m => ({
            role: m.role,
            parts: [{ text: m.text }]
          }));

        try {
          const res = await fetch("/", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: currentMode,
              prompt: userText,
              systemInstruction: { parts: [{ text: this.buildSystemPrompt() }] },
              contents: textContents
            })
          });

          const data = await res.json();
          if (data.error) {
            throw new Error(data.error.message || data.error || "Request failed");
          }

          if (data.mediaUrl) {
            const item = {
              role: "model",
              type: data.mediaType,
              url: data.mediaUrl,
              prompt: userText
            };
            session.messages.push(item);
            this.mediaGallery.unshift({
              type: data.mediaType,
              url: data.mediaUrl,
              prompt: userText,
              createdAt: Date.now()
            });
            this.save();
            return item;
          }

          const replyText = data.candidates[0].content.parts[0].text;
          const msgObj = { role: "model", type: "text", text: replyText };
          session.messages.push(msgObj);
          this.save();
          return msgObj;
        } catch (err) {
          const errObj = { role: "model", type: "text", text: \`Error: \${err.message}\` };
          session.messages.push(errObj);
          this.save();
          return errObj;
        }
      }
    }

    const studio = new NeptuneStudio();
    const chatBox = document.getElementById("chat-box");

    const MODE_PLACEHOLDERS = {
      chat: "Ask Neptune anything...",
      image: "Describe the image to create...",
      music: "Describe the music track (e.g., Lo-fi chill beat with warm piano)...",
      video: "Describe the video scene to generate...",
      gif: "Describe the animated GIF loop..."
    };

    const MODE_LOADING = {
      chat: "Thinking",
      image: "Generating image",
      music: "Composing audio track (takes ~20-40s)",
      video: "Rendering video clip (takes ~30-60s)",
      gif: "Creating animated GIF (takes ~15-30s)"
    };

    function setMode(m) {
      studio.mode = m;
      document.querySelectorAll(".mode-chip").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.mode === m);
      });
      document.getElementById("user-input").placeholder = MODE_PLACEHOLDERS[m] || "Ask Neptune...";
    }

    function escapeHTML(str) {
      return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function renderMarkdownBlock(md) {
      let html = escapeHTML(md);
      html = html.replace(/\`([^\`]+)\`/g, '<code class="inline">$1</code>');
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
          if (trimmed === "") continue;
          if (trimmed.startsWith("### ")) out.push(\`<p><strong>\${trimmed.slice(4)}</strong></p>\`);
          else if (trimmed.startsWith("## ")) out.push(\`<p><strong>\${trimmed.slice(3)}</strong></p>\`);
          else out.push(\`<p>\${line}</p>\`);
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

    function renderWelcome() {
      chatBox.innerHTML = \`
        <div class="welcome-hero">
          <h1>Hello, I'm Neptune</h1>
          <p>How can I help you create, build, or write today?</p>
          <div class="starter-chips">
            <button class="starter-chip" onclick="quickPrompt('image', 'Futuristic neon city skyline at dusk, digital art')">Create an image</button>
            <button class="starter-chip" onclick="quickPrompt('music', 'Smooth afrobeat instrumental with warm synth chords')">Compose music</button>
            <button class="starter-chip" onclick="quickPrompt('video', 'Ocean waves crashing on black volcanic sand at sunset')">Generate a video</button>
            <button class="starter-chip" onclick="quickPrompt('gif', 'Cyberpunk cat wearing glowing glasses nodding to music')">Make a GIF</button>
          </div>
        </div>
      \`;
    }

    function quickPrompt(mode, text) {
      setMode(mode);
      const input = document.getElementById("user-input");
      input.value = text;
      handleSend();
    }

    function renderMessageNode(msg) {
      const div = document.createElement("div");
      if (msg.role === "user") {
        div.className = "msg user";
        const tag = msg.mode && msg.mode !== "chat" ? \`[\${msg.mode.toUpperCase()}] \` : "";
        div.textContent = tag + msg.text;
        return div;
      }

      div.className = "msg ai";
      const avatar = document.createElement("div");
      avatar.className = "ai-avatar";

      const content = document.createElement("div");
      content.className = "ai-content";

      if (msg.type === "image" || msg.type === "gif") {
        content.innerHTML = \`
          <div class="media-output">
            <img src="\${msg.url}" alt="\${escapeHTML(msg.prompt || 'Generated media')}" />
            <div class="media-bar">
              <span>\${msg.type === 'gif' ? 'Animated GIF' : 'Generated Image'}</span>
              <a class="dl-link" href="\${msg.url}" download="neptune-\${Date.now()}.\${msg.type === 'gif' ? 'gif' : 'png'}" target="_blank">Download</a>
            </div>
          </div>\`;
      } else if (msg.type === "music") {
        content.innerHTML = \`
          <div class="media-output">
            <audio controls src="\${msg.url}"></audio>
            <div class="media-bar">
              <span>Generated Audio</span>
              <a class="dl-link" href="\${msg.url}" download="neptune-track.wav" target="_blank">Download</a>
            </div>
          </div>\`;
      } else if (msg.type === "video") {
        content.innerHTML = \`
          <div class="media-output">
            <video controls autoplay loop muted playsinline src="\${msg.url}"></video>
            <div class="media-bar">
              <span>Generated Video</span>
              <a class="dl-link" href="\${msg.url}" download="neptune-video.mp4" target="_blank">Download</a>
            </div>
          </div>\`;
      } else {
        content.innerHTML = formatReply(msg.text);
        const footer = document.createElement("div");
        footer.className = "msg-footer";
        const copyBtn = document.createElement("button");
        copyBtn.className = "copy-btn";
        copyBtn.textContent = "Copy";
        copyBtn.onclick = () => copyText(copyBtn, msg.text);
        footer.appendChild(copyBtn);
        content.appendChild(footer);
      }

      div.appendChild(avatar);
      div.appendChild(content);
      return div;
    }

    function renderActiveChat() {
      const session = studio.activeSession();
      chatBox.innerHTML = "";
      if (!session || session.messages.length === 0) {
        renderWelcome();
        return;
      }
      session.messages.forEach(m => {
        chatBox.appendChild(renderMessageNode(m));
      });
      chatBox.scrollTop = chatBox.scrollHeight;
    }

    function showTyping(mode) {
      const div = document.createElement("div");
      div.className = "msg ai";
      div.id = "typing-indicator";
      const label = MODE_LOADING[mode] || "Thinking";
      div.innerHTML = \`<div class="ai-avatar"></div><div class="typing"><span>\${label}</span><div class="dots"><span></span><span></span><span></span></div></div>\`;
      chatBox.appendChild(div);
      chatBox.scrollTop = chatBox.scrollHeight;
    }

    function hideTyping() {
      const el = document.getElementById("typing-indicator");
      if (el) el.remove();
    }

    /* Sidebar & Modals */
    function openDrawer() {
      renderHistoryList();
      document.getElementById("media-count").textContent = studio.mediaGallery.length;
      document.getElementById("drawer").classList.add("open");
      document.getElementById("drawer-backdrop").classList.add("open");
    }

    function closeDrawer() {
      document.getElementById("drawer").classList.remove("open");
      document.getElementById("drawer-backdrop").classList.remove("open");
    }

    function renderHistoryList() {
      const list = document.getElementById("history-list");
      const query = (document.getElementById("hist-search").value || "").toLowerCase();
      const filtered = studio.sessions.filter(s => s.title.toLowerCase().includes(query));

      list.innerHTML = filtered.map(s => \`
        <div class="hist-item \${s.id === studio.currentSessionId ? 'active' : ''}" onclick="switchSession('\${s.id}')">
          <span class="hist-title">\${escapeHTML(s.title)}</span>
          <button class="hist-del" onclick="event.stopPropagation(); removeSession('\${s.id}')">&times;</button>
        </div>
      \`).join("");
    }

    function switchSession(id) {
      studio.currentSessionId = id;
      studio.save();
      renderActiveChat();
      closeDrawer();
    }

    function removeSession(id) {
      studio.deleteSession(id);
      renderHistoryList();
      renderActiveChat();
    }

    function startNewChat() {
      studio.createSession(true);
      renderActiveChat();
    }

    function openSettings() {
      renderBrain();
      document.getElementById("settings-modal").classList.add("open");
    }

    function closeSettings() {
      document.getElementById("settings-modal").classList.remove("open");
    }

    function renderBrain() {
      const rList = document.getElementById("rules-list");
      const mList = document.getElementById("memories-list");

      rList.innerHTML = studio.rules.length
        ? studio.rules.map((r, i) => \`
            <div class="brain-item">
              <span>\${escapeHTML(r)}</span>
              <button class="hist-del" style="color:#f28b82" onclick="deleteRule(\${i})">&times;</button>
            </div>\`).join("")
        : \`<div style="color:#9aa0a6">No custom rules added.</div>\`;

      mList.innerHTML = studio.memories.length
        ? studio.memories.map((m, i) => \`
            <div class="brain-item">
              <span>\${escapeHTML(m)}</span>
              <button class="hist-del" style="color:#f28b82" onclick="deleteMem(\${i})">&times;</button>
            </div>\`).join("")
        : \`<div style="color:#9aa0a6">No context saved yet.</div>\`;
    }

    function uiAddRule() {
      const inp = document.getElementById("new-rule-input");
      if (!inp.value.trim()) return;
      studio.rules.push(inp.value.trim());
      studio.save();
      inp.value = "";
      renderBrain();
    }

    function deleteRule(i) {
      studio.rules.splice(i, 1);
      studio.save();
      renderBrain();
    }

    function uiAddMem() {
      const inp = document.getElementById("new-mem-input");
      if (!inp.value.trim()) return;
      studio.memories.push(inp.value.trim());
      studio.save();
      inp.value = "";
      renderBrain();
    }

    function deleteMem(i) {
      studio.memories.splice(i, 1);
      studio.save();
      renderBrain();
    }

    function openGallery() {
      const grid = document.getElementById("gallery-grid");
      if (studio.mediaGallery.length === 0) {
        grid.innerHTML = \`<div style="color:#9aa0a6;grid-column:1/-1;">No media generated yet. Switch to Image, Music, Video, or GIF below the chat box to create something.</div>\`;
      } else {
        grid.innerHTML = studio.mediaGallery.map(item => {
          let preview = "";
          if (item.type === "image" || item.type === "gif") preview = \`<img src="\${item.url}" />\`;
          else if (item.type === "video") preview = \`<video src="\${item.url}" muted loop playsinline onmouseover="this.play()" onmouseout="this.pause()"></video>\`;
          else if (item.type === "music") preview = \`<audio controls src="\${item.url}" style="width:100%"></audio>\`;
          return \`
            <div class="gal-card">
              \${preview}
              <div class="gal-caption">\${escapeHTML(item.prompt || item.type)}</div>
              <a class="dl-link" style="font-size:0.74rem" href="\${item.url}" target="_blank">Open / Save</a>
            </div>
          \`;
        }).join("");
      }
      document.getElementById("gallery-modal").classList.add("open");
    }

    function closeGallery() {
      document.getElementById("gallery-modal").classList.remove("open");
    }

    async function handleSend() {
      const input = document.getElementById("user-input");
      const btn = document.getElementById("send-btn");
      const text = input.value.trim();
      if (!text) return;

      const session = studio.activeSession();
      if (session.messages.length === 0) chatBox.innerHTML = "";

      const activeMode = studio.mode;
      const userNode = renderMessageNode({ role: "user", type: "text", mode: activeMode, text });
      chatBox.appendChild(userNode);

      input.value = "";
      btn.disabled = true;
      showTyping(activeMode);

      const replyObj = await studio.send(text);
      hideTyping();
      chatBox.appendChild(renderMessageNode(replyObj));
      chatBox.scrollTop = chatBox.scrollHeight;

      btn.disabled = false;
    }

    // Boot
    renderActiveChat();
  </script>
</body>
</html>`;

async function runReplicateModel(token, modelPath, input) {
  const createRes = await fetch(`https://api.replicate.com/v1/models/${modelPath}/predictions`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
      "Prefer": "wait=55"
    },
    body: JSON.stringify({ input })
  });

  let prediction = await createRes.json();
  if (!createRes.ok) {
    throw new Error(prediction.detail || prediction.error || "Replicate request failed");
  }

  // Poll briefly if still processing after initial wait window
  let attempts = 0;
  while (prediction.status !== "succeeded" && prediction.status !== "failed" && prediction.status !== "canceled" && attempts < 15) {
    await new Promise(r => setTimeout(r, 2500));
    const pollRes = await fetch(prediction.urls.get, {
      headers: { "Authorization": `Bearer ${token}` }
    });
    prediction = await pollRes.json();
    attempts++;
  }

  if (prediction.status !== "succeeded") {
    throw new Error(prediction.error || `Generation ended with status: ${prediction.status}`);
  }

  const out = prediction.output;
  return Array.isArray(out) ? out[0] : out;
}

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response(HTML, {
        headers: { "Content-Type": "text/html; charset=UTF-8" }
      });
    }

    if (request.method === "POST") {
      try {
        const { mode = "chat", prompt, systemInstruction, contents } = await request.json();

        // 1. IMAGE GENERATION (Uses GEMINI_API_KEY via Imagen 3)
        if (mode === "image") {
          if (!env.GEMINI_API_KEY) {
            return new Response(JSON.stringify({ error: { message: "GEMINI_API_KEY is missing in Cloudflare Secrets." } }), { status: 500 });
          }
          const imgUrl = `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${env.GEMINI_API_KEY}`;
          const imgRes = await fetch(imgUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              instances: [{ prompt }],
              parameters: { sampleCount: 1 }
            })
          });
          const imgData = await imgRes.json();
          if (imgData.error) {
            return new Response(JSON.stringify({ error: imgData.error }), { status: 400 });
          }
          const b64 = imgData.predictions?.[0]?.bytesBase64Encoded;
          if (!b64) {
            return new Response(JSON.stringify({ error: { message: "No image returned. Try rephrasing your prompt." } }), { status: 400 });
          }
          return new Response(JSON.stringify({
            mediaType: "image",
            mediaUrl: `data:image/png;base64,${b64}`
          }), { headers: { "Content-Type": "application/json" } });
        }

        // 2. MUSIC, VIDEO & GIF GENERATION (Uses REPLICATE_API_TOKEN)
        if (mode === "music" || mode === "video" || mode === "gif") {
          if (!env.REPLICATE_API_TOKEN) {
            return new Response(JSON.stringify({
              error: { message: "REPLICATE_API_TOKEN is not set in Cloudflare Worker Secrets." }
            }), { status: 500, headers: { "Content-Type": "application/json" } });
          }

          if (mode === "music") {
            const audioUrl = await runReplicateModel(env.REPLICATE_API_TOKEN, "meta/musicgen", {
              prompt,
              duration: 12,
              model_version: "stereo-large",
              output_format: "mp3"
            });
            return new Response(JSON.stringify({ mediaType: "music", mediaUrl: audioUrl }), {
              headers: { "Content-Type": "application/json" }
            });
          }

          if (mode === "video") {
            const videoUrl = await runReplicateModel(env.REPLICATE_API_TOKEN, "wan-video/wan-2.1-t2v-480p", {
              prompt,
              num_frames: 49,
              frames_per_second: 16
            });
            return new Response(JSON.stringify({ mediaType: "video", mediaUrl: videoUrl }), {
              headers: { "Content-Type": "application/json" }
            });
          }

          if (mode === "gif") {
            const gifUrl = await runReplicateModel(env.REPLICATE_API_TOKEN, "lucataco/animate-diff", {
              prompt: `${prompt}, smooth looping animation, vibrant, high quality`,
              num_frames: 16,
              guidance_scale: 7.5,
              num_inference_steps: 25
            });
            return new Response(JSON.stringify({ mediaType: "gif", mediaUrl: gifUrl }), {
              headers: { "Content-Type": "application/json" }
            });
          }
        }

        // 3. CHAT & CODE (Uses GEMINI_API_KEY)
        if (!env.GEMINI_API_KEY) {
          return new Response(JSON.stringify({ error: { message: "GEMINI_API_KEY is missing in Cloudflare Secrets." } }), { status: 500 });
        }

        const models = ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-3.8-flash"];
        for (const model of models) {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ systemInstruction, contents })
          });

          const data = await res.json();
          if (data.error) {
            const msg = data.error.message.toLowerCase();
            if (msg.includes("high demand") || msg.includes("overloaded") || msg.includes("not found")) continue;
            return new Response(JSON.stringify({ error: data.error }), {
              status: 400,
              headers: { "Content-Type": "application/json" }
            });
          }

          return new Response(JSON.stringify({ ...data, usedModel: model }), {
            headers: { "Content-Type": "application/json" }
          });
        }

        return new Response(JSON.stringify({ error: { message: "All chat models busy. Try again." } }), {
          status: 503,
          headers: { "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: { message: err.message } }), {
          status: 500,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    return new Response("Method Not Allowed", { status: 405 });
  }
};
