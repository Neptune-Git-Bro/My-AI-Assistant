const API_KEY = "AQ.Ab8RN6IyImhZbGKUIoptbWaWWShNgiZr56GwQxlQb082zr0acg";

class PersonalAssistant {
  constructor(name) {
    this.name = name;
    const saved = JSON.parse(localStorage.getItem("my_assistant_data"));
    
    // Your custom "training" rules & style guide
    this.rules = saved?.rules || [
      "Keep answers direct, practical, and free of filler.",
      "Write social copy in plain, natural language without hashtags or em-dashes.",
      "When writing code, prioritize clean, single-file or modular HTML/CSS/JS."
    ];
    
    // Facts & project context it learns from you
    this.memories = saved?.memories || [];
    this.chatHistory = [];
  }

  save() {
    localStorage.setItem("my_assistant_data", JSON.stringify({
      rules: this.rules,
      memories: this.memories
    }));
  }

  addRule(newRule) {
    this.rules.push(newRule);
    this.save();
  }

  remember(fact) {
    this.memories.push(fact);
    this.save();
  }

  buildSystemPrompt() {
    return `You are ${this.name}, the user's personal AI assistant.
Follow these strict style and workflow rules:
${this.rules.map((r, i) => `${i + 1}. ${r}`).join("\n")}

Things you know about the user and their projects:
${this.memories.length ? this.memories.map(m => `- ${m}`).join("\n") : "- None saved yet."}`;
  }

  async askGemini(userText) {
    if (userText.toLowerCase().startsWith("rule:")) {
      const rule = userText.slice(5).trim();
      this.addRule(rule);
      return `Got it. Added to my permanent rulebook: "${rule}"`;
    }

    if (userText.toLowerCase().startsWith("remember:")) {
      const fact = userText.slice(9).trim();
      this.remember(fact);
      return `Saved to memory: "${fact}"`;
    }

    this.chatHistory.push({
      role: "user",
      parts: [{ text: userText }]
    });

    // Falls back automatically if the primary model experiences high demand
    const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-flash-lite"];

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`;
      try {
        const response = await fetch(url, {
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
          if (data.error.message.toLowerCase().includes("high demand")) continue;
          throw new Error(data.error.message);
        }

        const reply = data.candidates[0].content.parts[0].text;
        this.chatHistory.push({
          role: "model",
          parts: [{ text: reply }]
        });

        return reply;
      } catch (err) {
        if (model === models[models.length - 1]) {
          return `Error: ${err.message}. Check your API key in brain.js.`;
        }
      }
    }
    return "Servers are busy right now. Tap Send again in a moment.";
  }
}

const assistant = new PersonalAssistant("Neptune");
const chatBox = document.getElementById("chat-box");
const statsBox = document.getElementById("stats");

function updateUI() {
  statsBox.innerHTML = `
    <span>Rules: ${assistant.rules.length}</span>
    <span>Memories: ${assistant.memories.length}</span>
    <span>Model: Gemini 3.5 Flash-Lite</span>
  `;
}

function addMessage(sender, text, isAI = false) {
  const div = document.createElement("div");
  div.className = "msg" + (isAI ? " ai" : "");
  div.style.whiteSpace = "pre-wrap";
  div.textContent = `${sender}: ${text}`;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
}

async function handleSend() {
  const input = document.getElementById("user-input");
  const text = input.value.trim();
  if (!text) return;

  addMessage("You", text);
  input.value = "";

  const reply = await assistant.askGemini(text);
  addMessage(assistant.name, reply, true);
  updateUI();
}

updateUI();
addMessage(
  assistant.name,
  "Ready. Type 'rule: ...' to train how I behave, 'remember: ...' to save project info, or just ask me to work.",
  true
);
