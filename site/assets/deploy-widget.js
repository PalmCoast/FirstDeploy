/* First Deploy chat widget (phase 1 preview).
   Embed on any page:
   <script src="https://firstdeploy.ai/assets/deploy-widget.js" data-deploy-id="dk_xxx" async></script>
   Optional: data-endpoint="https://firstdeploy.ai/api/deploy/chat"
             data-kit-endpoint="https://firstdeploy.ai/api/deploy/kit/dk_xxx"
   Answers come from the grounded kit endpoint; the widget itself holds no logic
   beyond rendering, history, and a graceful take-a-message fallback on errors. */
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script || script.dataset.fdWidget) return;
  script.dataset.fdWidget = "1";
  var kitId = script.dataset.deployId || "";
  if (!kitId) return;
  var origin = "";
  try { origin = new URL(script.src).origin; } catch (e) { origin = location.origin; }
  var endpoint = script.dataset.endpoint || origin + "/api/deploy/chat";
  var kitEndpoint = script.dataset.kitEndpoint || origin + "/api/deploy/kit/" + encodeURIComponent(kitId);

  var NAVY = "#020617", PANEL = "#0b1736", LINE = "rgba(125,211,252,.35)", CYAN = "#67e8f9", WHITE = "#f8fafc", MUTE = "#94a3b8";

  var launcher = document.createElement("button");
  launcher.type = "button";
  launcher.setAttribute("aria-label", "Open chat");
  launcher.textContent = "Chat";
  launcher.style.cssText =
    "position:fixed;right:18px;bottom:18px;z-index:2147483000;background:" + CYAN + ";color:" + NAVY +
    ";border:0;border-radius:999px;padding:12px 20px;font:600 15px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 30px rgba(34,211,238,.35)";

  var panel = document.createElement("section");
  panel.setAttribute("aria-label", "Business chat assistant");
  panel.style.cssText =
    "position:fixed;right:18px;bottom:76px;z-index:2147483000;width:min(360px,calc(100vw - 36px));max-height:min(540px,calc(100vh - 110px));display:none;flex-direction:column;background:" + PANEL +
    ";border:1px solid " + LINE + ";border-radius:16px;color:" + WHITE + ";font:14px/1.5 system-ui,sans-serif;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.5)";

  var header = document.createElement("div");
  header.style.cssText = "padding:12px 16px;border-bottom:1px solid " + LINE + ";display:flex;justify-content:space-between;align-items:center";
  var title = document.createElement("strong");
  title.textContent = "Ask us";
  var closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = "×";
  closeBtn.setAttribute("aria-label", "Close chat");
  closeBtn.style.cssText = "background:transparent;border:0;color:" + MUTE + ";font-size:20px;cursor:pointer;line-height:1";
  header.appendChild(title);
  header.appendChild(closeBtn);

  var demos = document.createElement("div");
  demos.style.cssText = "padding:8px 12px 0;display:flex;flex-wrap:wrap;gap:6px";
  var log = document.createElement("div");
  log.style.cssText = "flex:1;overflow-y:auto;padding:12px 16px;display:flex;flex-direction:column;gap:8px";
  var form = document.createElement("form");
  form.style.cssText = "display:flex;gap:8px;padding:12px;border-top:1px solid " + LINE;
  var input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Ask about hours, services, location…";
  input.maxLength = 1000;
  input.setAttribute("aria-label", "Your message");
  input.style.cssText = "flex:1;background:" + NAVY + ";color:" + WHITE + ";border:1px solid " + LINE + ";border-radius:10px;padding:10px 12px;font:inherit";
  var send = document.createElement("button");
  send.type = "submit";
  send.textContent = "Send";
  send.style.cssText = "background:" + CYAN + ";color:" + NAVY + ";border:0;border-radius:10px;padding:10px 14px;font:600 14px system-ui,sans-serif;cursor:pointer";
  form.appendChild(input);
  form.appendChild(send);
  panel.appendChild(header);
  panel.appendChild(demos);
  panel.appendChild(log);
  panel.appendChild(form);

  function bubble(text, mine) {
    var b = document.createElement("div");
    b.textContent = text;
    b.style.cssText =
      "max-width:85%;padding:9px 12px;border-radius:12px;white-space:pre-wrap;word-break:break-word;" +
      (mine
        ? "align-self:flex-end;background:" + CYAN + ";color:" + NAVY
        : "align-self:flex-start;background:" + NAVY + ";border:1px solid " + LINE + ";color:" + WHITE);
    log.appendChild(b);
    log.scrollTop = log.scrollHeight;
    return b;
  }

  var history = [];
  var greeted = false;
  var bizName = "";

  function greet() {
    if (greeted) return;
    greeted = true;
    fetch(kitEndpoint, { headers: { accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (kit) {
        if (kit && kit.profile && kit.profile.name) {
          bizName = kit.profile.name;
          title.textContent = bizName;
        }
        var greeting =
          (kit && kit.chatWidget && kit.chatWidget.greeting) ||
          (bizName ? "Hi! I'm the assistant for " + bizName + ". Ask me about hours, services, or location — or leave a message and the team will follow up."
                   : "Hi! Ask me about this business — hours, services, location — or leave a message and the team will follow up.");
        bubble(greeting, false);
        var qs = (kit && kit.demoQuestions) || [];
        qs.slice(0, 3).forEach(function (q) {
          var chip = document.createElement("button");
          chip.type = "button";
          chip.textContent = q;
          chip.style.cssText = "background:transparent;color:" + CYAN + ";border:1px solid " + LINE + ";border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer";
          chip.addEventListener("click", function () { ask(q); });
          demos.appendChild(chip);
        });
      })
      .catch(function () {
        bubble("Hi! Ask me about this business — hours, services, location — or leave a message and the team will follow up.", false);
      });
  }

  function ask(text) {
    var msg = String(text || "").trim();
    if (!msg) return;
    bubble(msg, true);
    history.push({ role: "user", content: msg });
    input.value = "";
    var pending = bubble("…", false);
    fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: kitId, message: msg, history: history.slice(-8) }),
    })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (data) {
        var reply = data.reply || "I can take a message for the team so they can follow up — please share your name, a callback number, and what it's about.";
        pending.textContent = reply;
        history.push({ role: "assistant", content: reply });
      })
      .catch(function () {
        pending.textContent = "I can take a message for the team so they can follow up — please share your name, a callback number, and what it's about.";
      });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    ask(input.value);
  });

  function toggle(open) {
    panel.style.display = open ? "flex" : "none";
    launcher.style.display = open ? "none" : "";
    if (open) {
      greet();
      setTimeout(function () { input.focus(); }, 30);
    }
  }
  launcher.addEventListener("click", function () { toggle(true); });
  closeBtn.addEventListener("click", function () { toggle(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") toggle(false); });

  document.body.appendChild(launcher);
  document.body.appendChild(panel);

  // Optional: open via window.__fdChat.open()
  window.__fdChat = { open: function () { toggle(true); }, close: function () { toggle(false); }, ask: ask, kitId: kitId };
})();
