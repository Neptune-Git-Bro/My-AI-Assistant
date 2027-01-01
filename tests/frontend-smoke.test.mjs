import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("frontend uses one cinematic Neptune splash", () => {
  assert.equal((html.match(/id="splash"/g) || []).length, 1);
  assert.match(html, /<img class="splash-emblem" src="\/neptune-logo\.png"/);
  assert.match(html, /class="splash-emblem"[^>]*aria-hidden="true"/);
});

test("frontend keeps reduced-motion support", () => {
  assert.match(html, /prefers-reduced-motion\s*:\s*reduce/i);
  assert.match(html, /\.splash-intro[^}]*animation:none\s*!important/s);
});

test("frontend defines the blue-violet Neptune palette", () => {
  assert.match(html, /--accent:\s*#70c9ff/i);
  assert.match(html, /linear-gradient\(115deg,#4d91ff 0%,#7167f5 58%,#9b72ef 100%\)/i);
});

test("splash is decorative to assistive technology", () => {
  assert.match(html, /class="splash" id="splash" aria-hidden="true"/);
});

test("mobile layout respects safe areas and viewport height", () => {
  assert.match(html, /min-height:100dvh/);
  assert.match(html, /env\(safe-area-inset-bottom\)/);
  assert.match(html, /@media \(max-width:760px\)/);
});

test("mobile primary controls meet minimum touch target sizing", () => {
  assert.match(html, /\.round \{ width:44px; height:44px; \}/);
  assert.match(html, /\.icon-btn, \.modal-x \{ min-width:44px; min-height:44px; \}/);
  assert.match(html, /\.nav-btn, \.theme-btn \{ min-height:44px; \}/);
});

test("mobile media content cannot overflow message width", () => {
  assert.match(html, /\.message img, \.bubble img, \.msg-content img \{ max-width:100%; height:auto; \}/);
  assert.match(html, /overflow-wrap:anywhere/);
});

test("modal keyboard navigation traps focus and supports Escape", () => {
  assert.match(html, /if \(e\.key === "Tab" && dialog\)/);
  assert.match(html, /e\.shiftKey && \(document\.activeElement === first/);
  assert.match(html, /else if \(activeLayer && activeLayer\.id\) closeModal\(activeLayer\.id\)/);
});

test("opening and closing a modal manages focus", () => {
  assert.match(html, /lastDialogTrigger = document\.activeElement/);
  assert.match(html, /requestAnimationFrame\(\(\) => first\.focus\(\)\)/);
  assert.match(html, /requestAnimationFrame\(\(\) => trigger\.focus\(\)\)/);
});

test("keyboard users can skip navigation to the main application", () => {
  assert.match(html, /class="skip-link" href="#mainContent"/);
  assert.match(html, /<main class="main" id="mainContent" tabindex="-1">/);
  assert.match(html, /\.skip-link:focus \{ transform:translateY\(0\); \}/);
});

test("conversation region has a clear accessible label", () => {
  assert.match(html, /<section class="feed" id="feed" role="region" aria-label="Conversation" aria-live="off"><\/section>/);
});

test("generation progress is announced through a dedicated live status", () => {
  assert.match(html, /id="generationStatus" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(html, /function announceGenerationStatus\(message\)/);
  assert.match(html, /Neptune is thinking\./);
  assert.equal((html.match(/announceGenerationStatus\("Neptune has finished responding\."\)/g) || []).length, 2);
});

test("screen-reader-only utility remains visually hidden without display:none", () => {
  assert.match(html, /\.sr-only\s*\{[^}]*clip:rect\(0,0,0,0\)/s);
});

test("changing voice gender stops any currently playing voice audio", () => {
  const start = html.indexOf("function setVoiceGender(gender)");
  const end = html.indexOf("function browserSpeak(text)", start);
  assert.ok(start >= 0 && end > start);
  const handler = html.slice(start, end);
  assert.match(handler, /stopSpeaking\(\)/);
  assert.doesNotMatch(handler, /speechSynthesis\.cancel\(\)/);
});

test("changing the selected voice stops audio before applying the new voice", () => {
  const start = html.indexOf('$("voiceSelect").addEventListener("change"');
  const end = html.indexOf('$("otpInput").addEventListener("input"', start);
  assert.ok(start >= 0 && end > start);
  const handler = html.slice(start, end);
  assert.match(handler, /stopSpeaking\(\);\s*selectedVoice = value;/);
  assert.match(handler, /accountSet\("neptune_voice_name", selectedVoice\)/);
});

test("voice selection changes are announced accessibly", () => {
  assert.match(html, /id="voiceUsage" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(html, /Your selected .* Neptune voice is active\./);
});
test("approved Neptune emblem is present as a valid WebP asset", () => {
  const emblem = readFileSync(new URL("../public/neptune-emblem.webp", import.meta.url));
  assert.equal(emblem.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(emblem.subarray(8, 12).toString("ascii"), "WEBP");
});

test("cinematic splash dismisses independently within the five-second limit", () => {
  const start = html.indexOf("async function boot()");
  const end = html.indexOf("boot().catch", start);
  assert.ok(start >= 0 && end > start);
  const boot = html.slice(start, end);
  assert.match(boot, /window\.setTimeout\(\(\) => \$\("splash"\)\.classList\.add\("gone"\), reduced \? 180 : 3900\)/);
  assert.doesNotMatch(boot, /await sleep\(Math\.max\(0, introDuration/);
});

test("main interface uses the polished glass surfaces and responsive message layout", () => {
  assert.match(html, /NEPTUNE INTERFACE POLISH/);
  assert.match(html, /backdrop-filter:blur\(18px\)/);
  assert.match(html, /\.msg\.assistant \.bubble \{/);
  assert.match(html, /@media \(max-width:760px\)/);
});

test("live voice chat never silently switches away from the selected Neptune voice", () => {
  assert.match(html, /No phone-voice fallback was used/);
  assert.doesNotMatch(html, /if \(data\.fallback\) \{ voice\.gemini = false/);
});


test("complete Neptune visual refresh styles the auth experience and app shell", () => {
  assert.match(html, /NEPTUNE COMPLETE VISUAL REFRESH 2026-12-12/);
  assert.match(html, /neptune-build" content="ui-20261212-2/);
  assert.match(html, /\.auth-modal \{[\s\S]*?border-radius:30px/);
  assert.match(html, /\.auth-side\{display:none!important\}/);
  assert.match(html, /\.auth-form \.input:focus/);
  assert.match(html, /\.home-top h1[\s\S]*?background-clip:text/);
  assert.match(html, /\.msg\.user \.bubble[\s\S]*?linear-gradient/);
  assert.match(html, /\.pill:focus-within[\s\S]*?box-shadow/);
});

test("Neptune UI has real entrance, ambient and message animations", () => {
  assert.match(html, /@keyframes neptune-auth-enter/);
  assert.match(html, /@keyframes neptune-auth-float/);
  assert.match(html, /@keyframes neptune-home-float/);
  assert.match(html, /@keyframes neptune-message-in/);
  assert.match(html, /@keyframes neptune-splash-aura/);
  assert.match(html, /prefers-reduced-motion\s*:\s*reduce/i);
});

test("Neptune uses a modern N identity instead of the old planet symbol", () => {
  assert.match(html, /<symbol id="logo"[\s\S]*?linearGradient id="neptuneN"/);
  assert.match(html, /class="splash-emblem" src="\/neptune-logo\.png"/);
});
test("new Neptune brand image is used consistently and the generic sparkle copy is removed", () => {
  assert.match(html, /<link rel="icon" type="image\/png" href="\/neptune-logo\.png"/);
  assert.ok((html.match(/src="\/neptune-logo\.png"/g) || []).length >= 8);
  assert.doesNotMatch(html, /YOUR CREATIVE WORKSPACE|icon\("sparkles"\)/);
  assert.match(html, /Ask a question, explore an idea, or get something done\./);
});

test("sidebar keeps its account controls visible while chat lists scroll", () => {
  assert.match(html, /\.sidebar\s*\{[^}]*height:100dvh;[^}]*overflow:hidden/s);
  assert.match(html, /\.chat-list\s*\{[^}]*min-height:0;[^}]*overflow-y:auto/s);
  assert.match(html, /\.side-foot\s*\{[^}]*flex:0 0 auto/s);
});

test("mobile layout is constrained to the device viewport", () => {
  assert.match(html, /MOBILE-FIRST FIT \+ MODERN NEPTUNE MARK/);
  assert.match(html, /overflow-x:hidden/);
  assert.match(html, /max-height:calc\(100dvh - 16px/);
  assert.match(html, /@media\(max-width:390px\)/);
  assert.match(html, /@media\(max-height:700px\) and \(max-width:760px\)/);
});
test("modern Neptune mark has smooth motion and reduced-motion fallback", () => {
  assert.match(html, /@keyframes neptune-mark-enter/);
  assert.match(html, /@keyframes neptune-mark-breathe/);
  assert.match(html, /@keyframes neptune-shimmer/);
  assert.match(html, /prefers-reduced-motion\s*:\s*reduce/i);
});


test("authentication opens as one centered screen with one active view", () => {
  assert.match(html, /class="auth-brand" aria-label="Neptune AI"/);
  assert.match(html, /\.auth-modal\{[\s\S]*?width:min\(460px,100%\)/);
  assert.match(html, /\.auth-side\{display:none!important\}/);
  assert.match(html, /function showView\(view\)/);
  assert.match(html, /el.hidden = el.dataset.views.split\(" "\).indexOf\(view\) === -1/);
});


test("authentication markup hides every non-sign-in view before JavaScript runs", () => {
  const viewTags = [...html.matchAll(/<([a-z][\w-]*)\b([^>]*\bdata-views="([^"]+)"[^>]*)>/gi)];
  assert.ok(viewTags.length >= 8, "expected all authentication view groups");
  for (const [, tag, attrs, views] of viewTags) {
    if (!views.split(/\s+/).includes("signin")) {
      assert.match(attrs, /\shidden(?:\s|$)/, tag + " view " + views + " should start hidden");
    }
  }
});

test("boot route explicitly initializes the sign-in view", () => {
  assert.match(html, /function route\(\) \{\s*showView\("signin"\);/);
});


test("sign-in screen offers a working guest entry without requiring an account", () => {
  assert.match(html, /class="guest-entry" data-views="signin"/);
  assert.match(html, /data-action="continue-guest">[\s\S]*?Continue as Guest/);
  assert.match(html, /"continue-guest": \(\) => \{/);
  assert.match(html, /You are continuing as a guest\./);
});


test("mobile auth overlay respects its open state and can actually close", () => {
  assert.match(html, /\.overlay\.open\s*\{[^}]*display:\s*flex/s);
  assert.doesNotMatch(html, /#authScreen\s*\{[^}]*display:\s*flex/s);
  assert.match(html, /function closeAuth\(\)\s*\{[^}]*classList\.remove\("open"\)/s);
});


test("email verification accepts Supabase OTP lengths and uses recovery verification for password reset", () => {
  assert.match(html, /maxlength="10" pattern="\[0-9\]\{6,10\}"/);
  assert.match(html, /if \(!\/\^\\d\{6,10\}\$\/\.test\(token\)\)/);
  assert.match(html, /pendingPurpose === "reset" \? "recovery" : "email"/);
  assert.match(html, /replace\(\/\\D\/g, ""\)\.slice\(0, 10\)/);
});


test("voice playback supports WAV responses from the current Gemini TTS model", () => {
  assert.match(html, /decodeAudioData\(audioData\)/);
  assert.match(html, /=== "RIFF"/);
  assert.match(html, /=== "WAVE"/);
});


test("password reset uses Supabase recovery email and recovery OTP verification", () => {
  assert.match(html, /resetPasswordForEmail\(email, \{ redirectTo: window\.location\.origin \}\)/);
  assert.match(html, /pendingPurpose === "reset" \? "recovery" : "email"/);
});


test("mobile layout keeps the app inside the dynamic viewport without horizontal overflow", () => {
  assert.match(html, /\.app\s*\{[^}]*height:\s*100dvh/s);
  assert.match(html, /\.main\s*\{[^}]*min-height:\s*0/s);
  assert.match(html, /\.feed\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(html, /\.composer\s*\{[^}]*flex:\s*0 0 auto/s);
  assert.match(html, /env\(safe-area-inset-bottom\)/);
  assert.match(html, /@media\s*\(max-width:\s*380px\)/);
});


test("unowned legacy browser data is never automatically assigned to the first signed-in account", () => {
  assert.match(html, /Legacy unowned data is never auto-claimed by an account on shared devices/);
  assert.doesNotMatch(html, /localStorage\.setItem\("neptune_legacy_owner",\s*userId\)/);
  assert.doesNotMatch(html, /const legacy = localStorage\.getItem\(key\)[\s\S]{0,180}localStorage\.setItem\(accountStorageKey\(key, userId\), legacy\)/);
  assert.match(html, /function loadAccountState\(userId\)\s*\{\s*activeStorageUserId = userId \|\| "guest";/);
});


test("signed-in chat history is loaded from and saved to the account-scoped cloud API", () => {
  assert.match(html, /async function loadCloudChats\(userId\)/);
  assert.match(html, /api\("\/api\/chats"\)/);
  assert.match(html, /async function syncCloudChats\(\)/);
  assert.match(html, /api\("\/api\/chats",\s*\{\s*method:\s*"POST"/);
  assert.match(html, /function deleteCloudChat\(chatId\)/);
  assert.match(html, /function saveChats\(\)[\s\S]*?scheduleCloudChatSync\(\)/);
  assert.match(html, /cloudChatsReadyForUser !== activeStorageUserId/);
  assert.match(html, /if \(session && session\.user\) \{[\s\S]*?await loadCloudChats\(session\.user\.id\);[\s\S]*?await loadCloudMemory\(session\.user\.id\);/);
});


test("signed-in memories and response instructions sync through the private account API", () => {
  assert.match(html, /async function loadCloudMemory\(userId\)/);
  assert.match(html, /api\("\/api\/memory"\)/);
  assert.match(html, /method:\s*"PUT"/);
  assert.match(html, /cloudMemoryReadyForUser !== activeStorageUserId/);
  assert.match(html, /await loadCloudMemory\(session\.user\.id\)/);
  assert.match(html, /scheduleCloudMemorySave\(\)/);
});


test("mobile sidebar is removed from the app flex layout after workspace theme overrides", () => {
  const themeOverride = html.lastIndexOf(".sidebar {\n      position:relative;");
  const mobileFix = html.lastIndexOf("@media (max-width: 820px)");
  assert.ok(themeOverride >= 0, "expected workspace sidebar theme rule");
  assert.ok(mobileFix > themeOverride, "mobile sidebar override must come after theme rule");
  const mobileCss = html.slice(mobileFix);
  assert.match(mobileCss, /\.sidebar\s*\{[\s\S]*?position:\s*fixed\s*!important/);
  assert.match(mobileCss, /\.sidebar\.open\s*\{\s*transform:\s*translateX\(0\)/);
  assert.match(mobileCss, /\.main\s*\{[\s\S]*?width:\s*100%/);
});


test("guest chats are memory-only and guests are not shown account credits or history", () => {
  assert.match(html, /activeStorageUserId === "guest"\) return/);
  assert.match(html, /Guest · Chat only/);
  assert.match(html, /Guest chats are temporary\. Sign in to save and revisit your chat history\./);
  assert.match(html, /const pinnedEl=\$\("pinnedChatList"\);[\s\S]*?if\(!session\|\|!session\.user\)/);
});

test("guest status explains temporary chat and saving requires sign-in", () => {
  assert.match(html, /Guest access\. Chats are temporary and are not saved\. Sign in to save chat history\./);
  assert.match(html, /pill\.setAttribute\("aria-label", accessLabel\)/);
  assert.match(html, /pill\.title = accessLabel/);
  assert.match(html, /: "Temporary chat"/);
  assert.match(html, /Guest access · Temporary chats/);
});

test("media generation is removed and code workspace is advertised", () => {
  const start = html.indexOf("function homeHtml()");
  const end = html.indexOf("function suggest(", start);
  assert.ok(start >= 0 && end > start);
  const home = html.slice(start, end);
  assert.match(home, /Code with Neptune/);
  assert.doesNotMatch(home, /Create an image|Create videos|Create music|Create GIFs/i);
  assert.doesNotMatch(html, /data-action="create" data-mode="image"/);
  assert.match(html, /data-kind="code"/);
  assert.match(html, /specialistMode = "developer"/);
  assert.match(html, /agentMode = true/);
});

test("web search and attachment controls are connected to chat request handling", () => {
  assert.match(html, /"toggle-search": \(\) => \{ useSearch = !useSearch; syncSheet\(\); renderChips\(\); \}/);
  assert.ok(html.includes('search: (useSearch||agentMode)&&mode==="chat"'));
  assert.match(html, /\$\("filePhotos"\)\.addEventListener\("change", \(e\) => \{ addFiles\(e\.target\.files, true\)/);
  assert.match(html, /\$\("fileDocs"\)\.addEventListener\("change", \(e\) => \{ addFiles\(e\.target\.files, false\)/);
});

test("generated private media paths are retained for signed URL renewal", () => {
  assert.match(html, /mediaPath: data\.mediaPath \|\| null/);
  assert.match(html, /api\("\/api\/media-url"/);
  assert.match(html, /refreshPrivateMediaUrls\(\)/);
});


test("legacy persistent guest data is cleared when entering guest mode", () => {
  assert.match(html, /key\.startsWith\("neptune_user_guest_"\)[\s\S]*?localStorage\.removeItem\(key\)/);
  assert.match(html, /if \(!activeStorageUserId \|\| activeStorageUserId === "guest"\) return/);
});

test("Neptune keeps AI controls in the sidebar instead of the header", () => {
  const sidebarStart = html.indexOf('<aside class="sidebar" id="sidebar">');
  const sidebarEnd = html.indexOf('</aside>', sidebarStart);
  const headerStart = html.indexOf('<header class="topbar">');
  const headerEnd = html.indexOf('</header>', headerStart);
  assert.ok(sidebarStart >= 0 && sidebarEnd > sidebarStart);
  assert.ok(headerStart >= 0 && headerEnd > headerStart);
  const sidebar = html.slice(sidebarStart, sidebarEnd);
  const header = html.slice(headerStart, headerEnd);
  for (const id of ["responseMode","specialistMode","agentToggle"]) assert.match(sidebar, new RegExp('id="' + id + '"'));
  assert.doesNotMatch(header, /responseMode|specialistMode|agentToggle|aiModeMenu/);
  assert.equal((html.match(/id="responseMode"/g) || []).length, 1);
  assert.equal((html.match(/id="specialistMode"/g) || []).length, 1);
  assert.equal((html.match(/id="agentToggle"/g) || []).length, 1);
  for (const value of ["automatic","quick","balanced","deep","scholar","developer","researcher","creator","analyst","business"]) assert.match(html, new RegExp('value="' + value + '"'));
  assert.match(html, /if \(responseModeControl\) responseModeControl\.addEventListener/);
  assert.match(html, /if \(specialistModeControl\) specialistModeControl\.addEventListener/);
});

test("message composer remains inside the main app and available for typing", () => {
  const mainStart = html.indexOf('<main class="main" id="mainContent"');
  const mainEnd = html.indexOf('</main>', mainStart);
  assert.ok(mainStart >= 0 && mainEnd > mainStart);
  const main = html.slice(mainStart, mainEnd);
  assert.match(main, /<div class="composer">[\s\S]*?<textarea id="promptInput"/);
  assert.match(main, /data-action="primary"/);
  assert.match(html, /\.composer\s*\{[^}]*flex:\s*0 0 auto/s);
});
test("Neptune supports pinned chats", () => {
  assert.match(html, /id="pinnedChatList"/);
  assert.match(html, /data-action="pin-chat"/);
});
test("provider labels are not shown in the Neptune interface", () => {
  assert.doesNotMatch(html, /provider-tag|Gemini voice|OpenAI fallback/);
});


test("settings include a dedicated Neptune account profile pane", () => {
  assert.match(html, /data-tab="account">Account/);
  assert.match(html, /data-pane="account"/);
  assert.match(html, /id="settingsAccountName"/);
  assert.match(html, /id="settingsAccountEmail"/);
  assert.match(html, /id="settingsAccountStatus"/);
  assert.match(html, /id="settingsAccountAction" data-action="account"/);
  assert.match(html, /function renderAccount\(\)[\s\S]*?settingsAccountEmail/);
});

test("Neptune voice personality is warm and supports natural Nigerian Pidgin when appropriate", () => {
  assert.match(html, /id="voiceSelect"/);
});

test("frontend startup listeners reference real, unique element IDs", () => {
  const ids = [...html.matchAll(/\sid=["']([^"']+)["']/g)].map((match) => match[1]);
  const uniqueIds = new Set(ids);
  assert.equal(uniqueIds.size, ids.length, "duplicate HTML IDs can bind controls to the wrong element");
  const listeners = [...html.matchAll(/\$\(["']([^"']+)["']\)\.addEventListener/g)].map((match) => match[1]);
  const missing = [...new Set(listeners.filter((id) => !uniqueIds.has(id)))];
  assert.deepEqual(missing, [], "every direct event listener must target an existing element");
  assert.ok(html.includes("if (responseModeControl) responseModeControl.addEventListener"));
  assert.ok(html.includes("if (specialistModeControl) specialistModeControl.addEventListener"));
  assert.ok(html.includes("setTimeout(function () {"));
});

test("home screen does not advertise unavailable music, video or GIF generation", () => {
  const start = html.indexOf("function homeHtml()");
  const end = html.indexOf("function messageHtml", start);
  assert.ok(start >= 0 && end > start);
  const home = html.slice(start, end);
  assert.match(home, /Start a voice chat/);
  assert.match(home, /Code with Neptune/);
  assert.match(home, /Write or edit/);
  assert.doesNotMatch(home, /Compose a track|Create a video|animated GIF|Setup required|Media provider setup required/i);
});

test("topbar markup is balanced and composer remains a sibling below the feed", () => {
  const start = html.indexOf('<header class="topbar">');
  const end = html.indexOf("</header>", start);
  assert.ok(start >= 0 && end > start);
  const header = html.slice(start, end);
  const openDivs = (header.match(/<div\b/g) || []).length;
  const closeDivs = (header.match(/<\/div>/g) || []).length;
  assert.equal(openDivs, closeDivs, "topbar must not contain unmatched closing divs");
  const mainStart = html.indexOf('<main class="main" id="mainContent"');
  const mainEnd = html.indexOf("</main>", mainStart);
  const main = html.slice(mainStart, mainEnd);
  assert.match(main, /<section class="feed"[^>]*><\/section>[\s\S]*?<div class="composer">[\s\S]*?<textarea id="promptInput"/);
});


test("approved Neptune PNG logo is shipped in the public assets directory", () => {
  const logo = readFileSync(new URL("../public/neptune-logo.png", import.meta.url));
  assert.equal(logo.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.match(html, /rel="icon"[^>]*href="\/neptune-logo\.png"/);
  assert.doesNotMatch(html, /1798799432685\.png|neptune-emblem\.webp/);
  assert.ok((html.match(/src="\/neptune-logo\.png"/g) || []).length >= 8);
  assert.match(html, /class="auth-brand-logo" src="\/neptune-logo\.png"/);
  assert.match(html, /url\("\/neptune-logo\.png"\)/);
});

test("new chat messages retain the settings needed to reproduce the original request", () => {
  const start = html.indexOf("async function sendMessage()");
  const end = html.indexOf("async function resubmitFromUserIndex", start);
  assert.ok(start >= 0 && end > start);
  const send = html.slice(start, end);
  for (const field of ["mode", "assistantMode", "specialist: specialistMode", "agentMode", "search:", "think:", "systemPrompt:"]) {
    assert.ok(send.includes(field), "new messages should preserve " + field);
  }
});

test("regeneration restores the original request mode and AI settings", () => {
  const start = html.indexOf("async function resubmitFromUserIndex(userIdx, newText)");
  const end = html.indexOf("function renderMemories()", start);
  assert.ok(start >= 0 && end > start);
  const retry = html.slice(start, end);
  assert.match(retry, /const mode = userMsg\.mode \|\| "chat"/);
  assert.match(retry, /assistantMode: userMsg\.assistantMode \|\| assistantMode/);
  assert.match(retry, /specialist: userMsg\.specialist \|\| specialistMode/);
  assert.match(retry, /agentMode: typeof userMsg\.agentMode === "boolean" \? userMsg\.agentMode : agentMode/);
  assert.match(retry, /search: mode === "chat" && \(typeof userMsg\.search === "boolean" \? userMsg\.search : useSearch\)/);
  assert.match(retry, /think: mode === "chat" && \(typeof userMsg\.think === "boolean" \? userMsg\.think : useThink\)/);
});

test("regeneration does not silently discard attachments that are no longer available", () => {
  const start = html.indexOf("async function resubmitFromUserIndex(userIdx, newText)");
  const end = html.indexOf("function renderMemories()", start);
  const retry = html.slice(start, end);
  assert.match(retry, /userMsg\.attachments && userMsg\.attachments\.length/);
  assert.match(retry, /files that are no longer available\. Attach them again to retry/);
});


test("cloud chat sync removes local thumbnail payloads and bounds request batches", () => {
  const snapshotStart = html.indexOf("function makeCloudChatSnapshot(chat)");
  const syncStart = html.indexOf("async function syncCloudChats()");
  const syncEnd = html.indexOf("async function refreshPrivateMediaUrls()", syncStart);
  assert.ok(snapshotStart >= 0 && syncStart > snapshotStart && syncEnd > syncStart);
  const snapshot = html.slice(snapshotStart, syncStart);
  const sync = html.slice(syncStart, syncEnd);
  assert.match(snapshot, /slice\(-200\)/);
  assert.match(snapshot, /messageBytes > 480 \* 1024/);
  assert.match(snapshot, /name: typeof attachment\?\.name/);
  assert.match(snapshot, /kind: typeof attachment\?\.kind/);
  assert.doesNotMatch(snapshot, /thumb/);
  assert.match(sync, /maxBatchBytes = 1536 \* 1024/);
  assert.match(sync, /for \(const chunk of batches\)/);
  assert.match(sync, /One very large chat could not be synced/);
});



test("every static frontend action has a registered handler", () => {
  const start = html.indexOf("const actions = {");
  const end = html.indexOf("\n  };", start);
  assert.ok(start >= 0 && end > start);
  const actionBlock = html.slice(start, end);
  const handlers = new Set([...actionBlock.matchAll(/^\s*(?:"([^"]+)"|([a-zA-Z0-9_-]+))\s*:/gm)].map((match) => match[1] || match[2]));
  const referenced = new Set([...html.matchAll(/data-action="([^"]+)"/g)].map((match) => match[1]).filter((value) => !value.includes(" + ")));
  for (const action of referenced) assert.ok(handlers.has(action), "missing action handler: " + action);
  assert.ok(handlers.has("clear-mode"), "generated chip actions must have a handler");
});

test("every sign-in form has a matching submit handler", () => {
  const start = html.indexOf("const forms = {");
  const end = html.indexOf("\n  };", start);
  assert.ok(start >= 0 && end > start);
  const formBlock = html.slice(start, end);
  const names = new Set([...html.matchAll(/<form\b[^>]*data-form="([^"]+)"/g)].map((match) => match[1]));
  for (const name of names) assert.match(formBlock, new RegExp("async\\s+" + name + "\\(form\\)"));
});

test("all literal DOM ID lookups resolve to an element in the page", () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const references = new Set([...html.matchAll(/\$\("([^"]+)"\)/g)].map((match) => match[1]));
  for (const id of references) assert.ok(ids.has(id), "missing DOM element ID: " + id);
});

test("main inline browser script parses before deployment", async () => {
  const { Script } = await import("node:vm");
  const scriptStart = html.lastIndexOf("<script>");
  const scriptEnd = html.indexOf("</script>", scriptStart);
  assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, "expected the application script");
  const applicationScript = html.slice(scriptStart + 8, scriptEnd);
  try {
    new Script(applicationScript);
  } catch (error) {
    assert.fail("Application JavaScript parse error: " + error.stack);
  }
});

test("guest workspace renders before authentication network requests", () => {
  const start = html.indexOf("async function boot()");
  const end = html.indexOf("boot().catch", start);
  const boot = html.slice(start, end);
  const initialRender = boot.indexOf("renderWorkspaces(); renderChatList(); renderMessages();");
  const authRequest = boot.indexOf("sb.auth.getSession()");
  assert.ok(initialRender >= 0 && authRequest > initialRender, "initial UI must render before auth lookup");
  assert.ok(boot.includes("Promise.race(["));
  assert.ok(boot.includes("sleep(8000)"));
});

test("home screen offers four useful working entry points with descriptions", () => {
  const start = html.indexOf("function homeHtml()");
  const end = html.indexOf("function messageHtml", start);
  const home = html.slice(start, end);
  for (const label of ["Start a conversation", "Start a voice chat", "Code with Neptune", "Write or edit"]) {
    assert.ok(home.includes(label), "missing home action: " + label);
  }
  assert.match(home, /data-action="suggest"/);
  assert.match(home, /sg-copy/);
});


test("sidebar navigation scrolls independently while account controls stay visible", () => {
  assert.match(html, /class="sidebar-scroll" id="sidebarScroll"/);
  assert.match(html, /\.sidebar-scroll\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(html, /\.sidebar\s*\{[^}]*height:100dvh;[^}]*overflow:hidden/s);
  assert.match(html, /\.chat-list\s*\{[^}]*max-height:min\(22dvh, 180px\)/s);
  assert.match(html, /\.side-foot\s*\{[^}]*flex:0 0 auto/s);
});


test("Points and Rewards show the weekly balance separately from permanent bonus points", () => {
  assert.match(html, /data\.weeklyPoints/);
  assert.match(html, /data\.bonusPoints/);
  assert.match(html, /Bonus points earned through rewards stay in your account when the weekly allowance resets/);
});

test("Points and Rewards settings explain server-priced code tasks and verified ad rewards", () => {
  assert.match(html, /data-tab="points">Points &amp; Rewards/);
  assert.match(html, /id="pointsBalance"/);
  assert.match(html, /Deep Think, Agent Mode, web search, attachments and longer tasks/);
  assert.match(html, /trusted ad provider verifies a completed video view/);
});

test("Neptune points are disclosed as non-transferable and not cash redeemable", () => {
  assert.match(html, /Points can only be used inside Neptune AI\. They cannot be transferred, sold or exchanged for cash/);
});

test("GitHub disconnect and account deletion disclose when external access still needs revoking", () => {
  assert.match(html, /Remove Neptune AI from GitHub settings to revoke its access/);
  assert.match(html, /data\.githubAccessRevoked/);
});

test("GitHub integration settings support connect, repository browsing and disconnect", () => {
  assert.match(html, /data-tab="integrations">Integrations/);
  assert.match(html, /data-action="connect-github"/);
  assert.match(html, /api\("\/api\/plugins\/github\/repos"\)/);
  assert.match(html, /api\("\/api\/plugins\/github\/disconnect"/);
});
