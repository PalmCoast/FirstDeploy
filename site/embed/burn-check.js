/*! First Deploy AI Burn Check embed v1 | https://firstdeploy.ai/burn-check/embed/
 *  Self-contained. Runs in the visitor's browser (Shadow DOM). No tracking, no cookies, no network calls.
 *  Deploy path: /embed/burn-check.js   Math mirrors https://firstdeploy.ai/burn-check/ (defaults shown and editable). */
(function () {
  'use strict';
  if (window.__fdBurnCheckLoaded) return;
  window.__fdBurnCheckLoaded = true;
  var CUR = document.currentScript;

  var BASE = 'https://firstdeploy.ai/burn-check/';
  var host = '';
  try { host = String(location.hostname || '').toLowerCase().replace(/[^a-z0-9.-]/g, '').slice(0, 60); } catch (e) {}
  function link(content) {
    return BASE + '?utm_source=embed&utm_medium=referral&utm_campaign=traffic-1208&utm_content=' +
      encodeURIComponent(content + (host ? '-' + host : ''));
  }

  var CSS = [
    ':host{display:block;max-width:560px;margin:16px 0;font:15px/1.5 Manrope,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0A2540}',
    '*{box-sizing:border-box}',
    '.card{background:#FBF9F5;border:1px solid rgba(10,37,64,.16);border-radius:16px;padding:18px}',
    '.eyebrow{margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#1E6B66}',
    'h2{margin:0 0 6px;font-size:20px;line-height:1.25;font-weight:800;color:#0A2540}',
    'p{margin:0 0 10px;color:#2A3D52}',
    '.fine{font-size:13px;color:#475B6E}',
    '.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}',
    '@media (max-width:420px){.grid{grid-template-columns:1fr}}',
    'label{display:block;font-size:13px;font-weight:700;color:#0A2540}',
    'input{width:100%;margin-top:4px;padding:9px 10px;font:inherit;color:#0A2540;background:#fff;border:1px solid rgba(10,37,64,.35);border-radius:10px}',
    'input:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #2F6FA8;outline-offset:2px}',
    '.row{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 12px}',
    'button{font:inherit;font-weight:700;padding:8px 12px;border-radius:10px;border:1px solid rgba(10,37,64,.35);background:#fff;color:#0A2540;cursor:pointer}',
    '.out{margin:12px 0;padding:12px;border-radius:12px;background:#fff;border:1px solid rgba(10,37,64,.12)}',
    '.kv{display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid rgba(10,37,64,.08)}',
    '.kv:last-child{border-bottom:0}',
    '.kv b{font-variant-numeric:tabular-nums;color:#0A2540}',
    '.flag{margin:8px 0 0;padding:8px 10px;border-radius:10px;background:#E3ECF7;color:#1F4E80;font-size:14px}',
    '.err{color:#8A2A12;font-size:13px;margin:6px 0 0;min-height:1em}',
    '.cta{display:inline-block;padding:10px 14px;border-radius:10px;background:#1E6B66;color:#fff;font-weight:800;text-decoration:none}',
    '.pow{margin:12px 0 0;font-size:12.5px;color:#475B6E}',
    '.pow a,.more a{color:#1F4E80;font-weight:700}'
  ].join('');

  var HTML = [
    '<div class="card" role="group" aria-label="AI Burn Check calculator">',
    '<p class="eyebrow">Free tool · AI Burn Check</p>',
    '<h2>What does your AI agent spend actually cost per run?</h2>',
    '<p class="fine">Enter your numbers. It runs in your browser and sends nothing anywhere.</p>',
    '<div class="grid">',
    '<label>Paid AI seats<input id="seats" type="number" min="0" step="1" inputmode="decimal"></label>',
    '<label>Cost per seat ($/month)<input id="plan" type="number" min="0" step="any" inputmode="decimal"></label>',
    '<label>Top-offs ($/month)<input id="top" type="number" min="0" step="any" inputmode="decimal"></label>',
    '<label>Scheduled routines<input id="rout" type="number" min="0" step="1" inputmode="decimal"></label>',
    '<label>Runs per routine per day<input id="runs" type="number" min="0" step="any" inputmode="decimal"></label>',
    '<label>Spend from routines (%)<input id="share" type="number" min="0" max="100" step="any" value="70" inputmode="decimal"></label>',
    '</div>',
    '<p class="fine">Routine share starts at 70%, our working assumption, not a benchmark. Change it to match your team.</p>',
    '<div class="row"><button type="button" id="ex">Load example numbers</button><button type="button" id="clr">Clear</button></div>',
    '<p class="err" id="err" role="alert"></p>',
    '<div class="out" id="out" aria-live="polite"><span class="fine">Fill in the first five boxes to see your numbers.</span></div>',
    '<p class="more">The full check also estimates reducible spend from polling, duplicate runs and history re-reads, with a plain fix for each. <a id="more" href="' + link('widget-more') + '" target="_blank" rel="noopener">Open the full free burn check</a></p>',
    '<p class="pow"><a id="pow" href="' + link('widget-powered-by') + '" target="_blank" rel="noopener">Powered by First Deploy</a></p>',
    '</div>'
  ].join('');

  function money(n) {
    var d = n >= 100 ? 0 : 2;
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function int(n) { return Math.round(n).toLocaleString('en-US'); }

  function mount(target) {
    var root = target.attachShadow ? target.attachShadow({ mode: 'open' }) : target;
    root.innerHTML = '<style>' + CSS + '</style>' + HTML;
    var $ = function (id) { return root.getElementById ? root.getElementById(id) : root.querySelector('#' + id); };
    var ids = ['seats', 'plan', 'top', 'rout', 'runs', 'share'];

    function read(id) {
      var v = $(id).value;
      if (v === '') return null;
      var n = Number(v);
      return isFinite(n) ? n : NaN;
    }
    function calc() {
      var err = $('err'), out = $('out');
      var vals = {};
      var empty = false, bad = false;
      ids.forEach(function (id) {
        var n = read(id);
        if (id === 'top' && n === null) n = 0;          // top-offs may be blank
        if (n === null) empty = true;
        else if (isNaN(n) || n < 0 || (id === 'share' && n > 100)) bad = true;
        vals[id] = n;
      });
      err.textContent = bad ? 'Enter a number of 0 or more in each box. The routine share must be 100 or less.' : '';
      if (bad || empty) {
        out.innerHTML = '<span class="fine">Fill in the first five boxes to see your numbers.</span>';
        return;
      }
      var monthly = vals.seats * vals.plan + vals.top;
      var runsMo = vals.rout * vals.runs * 30;
      var routSpend = monthly * (vals.share / 100);
      var rows = [
        ['Monthly AI spend', money(monthly)],
        ['Per year at this rate', money(monthly * 12)],
        ['Routine runs per month', int(runsMo)],
        ['Cost per routine run', runsMo > 0 ? money(routSpend / runsMo) : '–']
      ];
      var h = rows.map(function (r) { return '<div class="kv"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
      if (vals.runs > 12) {
        h += '<p class="flag">Routines that run more than 12 times a day are often polling for changes. Worth a look in the full check.</p>';
      }
      out.innerHTML = h;
    }
    ids.forEach(function (id) { $(id).addEventListener('input', calc); });
    $('ex').addEventListener('click', function () {
      var ex = { seats: 12, plan: 30, top: 200, rout: 8, runs: 24, share: 70 };   // example only, labelled as such
      ids.forEach(function (id) { $(id).value = ex[id]; });
      calc();
      $('err').textContent = 'Example numbers only. Replace them with yours.';
    });
    $('clr').addEventListener('click', function () {
      ids.forEach(function (id) { $(id).value = id === 'share' ? '70' : ''; });
      calc();
    });
    calc();
  }

  function init() {
    var targets = document.querySelectorAll('[data-fd-burn-check], #fd-burn-check');
    if (!targets.length) {
      var s = CUR;
      if (!s || !s.parentNode) return;
      var d = document.createElement('div');
      s.parentNode.insertBefore(d, s);
      targets = [d];
    }
    Array.prototype.forEach.call(targets, function (t) { if (!t.__fdMounted) { t.__fdMounted = true; mount(t); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
