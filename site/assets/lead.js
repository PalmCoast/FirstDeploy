(function(){
var css='.fdl,.fdl *{box-sizing:border-box}'+'.fdl-bg{position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,.82);display:flex;align-items:flex-end;justify-content:center;padding:0}'+
'@media(min-width:640px){.fdl-bg{align-items:center;padding:1.5rem}}'+
'.fdl{width:100%;max-width:440px;background:#0b1736;border:1px solid rgba(125,211,252,.22);border-radius:16px 16px 0 0;padding:1.5rem 1.25rem 1.75rem;color:#f8fafc;font-family:"IBM Plex Sans",system-ui,sans-serif;box-shadow:0 0 40px rgba(34,211,238,.25);max-height:100vh;overflow:auto}'+
'@media(min-width:640px){.fdl{border-radius:16px;padding:1.75rem}}'+
'.fdl h2{font-family:"Big Shoulders Display","Arial Narrow",Impact,sans-serif;font-size:1.9rem;line-height:1.05;letter-spacing:.01em;margin:0 0 .35rem;text-transform:uppercase}'+
'.fdl p{color:#94a3b8;font-size:.95rem;margin:0 0 1rem}'+
'.fdl label{display:block;font-size:.85rem;color:#cbd5e1;margin:.7rem 0 .25rem}'+
'.fdl input{width:100%;font:inherit;font-size:16px;padding:.75rem .85rem;border-radius:10px;border:1px solid rgba(125,211,252,.3);background:#06102a;color:#f8fafc}'+
'.fdl input:focus{outline:2px solid #22d3ee;outline-offset:1px}'+
'.fdl button[type=submit]{width:100%;margin-top:1.1rem;padding:.9rem;border:0;border-radius:10px;background:#22d3ee;color:#020617;font-weight:700;font-size:1rem;cursor:pointer}'+
'.fdl button[type=submit][disabled]{opacity:.6}'+
'.fdl .fdl-x{float:right;background:none;border:0;color:#94a3b8;font-size:1.6rem;line-height:1;cursor:pointer;padding:0 .25rem}'+
'.fdl .fdl-err{color:#fca5a5;font-size:.85rem;margin-top:.6rem;min-height:1em}'+
'.fdl small{display:block;color:#94a3b8;font-size:.78rem;margin-top:.8rem}';
function isGo(a){try{var u=new URL(a.href,location.href);if(u.origin!==location.origin)return null;var p=u.pathname.replace(/\/$/,'');return (p==='/go/deposit'||p==='/go/start')?u:null;}catch(e){return null;}}
var el,form,target;
function build(){
 var s=document.createElement('style');s.textContent=css;document.head.appendChild(s);
 el=document.createElement('div');el.className='fdl-bg';el.hidden=true;
 el.innerHTML='<div class="fdl" role="dialog" aria-modal="true" aria-labelledby="fdl-h"><button type="button" class="fdl-x" aria-label="Close">&times;</button>'+
 '<h2 id="fdl-h">Before checkout</h2><p>Tell us where to reach you so we can set up your desk. Then you go straight to secure checkout.</p>'+
 '<form name="fd-lead" method="POST" data-netlify="true" netlify-honeypot="bot-field" novalidate>'+
 '<input type="hidden" name="form-name" value="fd-lead"><input type="hidden" name="target"><input type="hidden" name="from"><input type="hidden" name="page">'+
 '<p hidden><label>Leave blank <input name="bot-field"></label></p>'+
 '<label for="fdl-name">Name</label><input id="fdl-name" name="name" autocomplete="name">'+
 '<label for="fdl-biz">Business (optional)</label><input id="fdl-biz" name="business" autocomplete="organization">'+
 '<label for="fdl-phone">Phone (optional)</label><input id="fdl-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel">'+
 '<label for="fdl-email">Email *</label><input id="fdl-email" name="email" type="email" autocomplete="email" inputmode="email" required>'+
 '<div class="fdl-err" aria-live="polite"></div><button type="submit">Continue to checkout</button>'+
 '<small>We only use this to follow up about your setup. Questions? Call 320-335-6186.</small></form></div>';
 document.body.appendChild(el);form=el.querySelector('form');
 el.querySelector('.fdl-x').onclick=close;el.addEventListener('click',function(e){if(e.target===el)close();});
 document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!el.hidden)close();});
 form.addEventListener('submit',submit);
}
function open(u){if(!el)build();try{if(window.posthog)posthog.capture('fd_lead_open',{target:u.pathname,page:location.pathname});}catch(_){}target=u;form.elements.target.value=u.pathname+u.search;form.elements.from.value=u.searchParams.get('from')||'';form.elements.page.value=location.pathname;form.querySelector('.fdl-err').textContent='';el.hidden=false;document.body.style.overflow='hidden';setTimeout(function(){form.elements.name.focus();},30);}
function close(){el.hidden=true;document.body.style.overflow='';}
var PL={deposit:'https://buy.stripe.com/4gMaEX4MA1izdL77ea2ZO1G',start:'https://buy.stripe.com/cNi7sL92QbXdbCZ5622ZO1H'};
function cl(s,m){return String(s||'').toLowerCase().replace(/[^a-z0-9-]/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,m||40);}
function payUrl(t,email){var name=t.pathname.replace(/\/$/,'').split('/').pop();var base=PL[name];if(!base)return null;
 var from=cl(t.searchParams.get('from'))||cl(location.pathname.replace(/\.html$/,'').replace(/^\/+|\/+$/g,'').replace(/\//g,'-'))||'home';
 var src=cl(t.searchParams.get('src'),24);var ref=('fd_'+(src?src+'_':'')+from+'_'+name).replace(/[^A-Za-z0-9_-]/g,'_').slice(0,200);
 var u=new URL(base);u.searchParams.set('prefilled_email',email);u.searchParams.set('client_reference_id',ref);
 u.searchParams.set('utm_source','firstdeploy.ai');u.searchParams.set('utm_medium','site');u.searchParams.set('utm_campaign',name);u.searchParams.set('utm_content',from);if(src)u.searchParams.set('utm_term',src);return u.toString();}
window.__fdPayUrl=payUrl;
function go(){var p=target.pathname+target.search,u=payUrl(target,form.elements.email.value.trim());if(!u){location.href=p;return;}
 try{fetch(p,{redirect:'manual',keepalive:true,credentials:'same-origin'}).catch(function(){});}catch(_){}
 location.href=u;}
function submit(e){
 e.preventDefault();var err=form.querySelector('.fdl-err');
 var ph=form.elements.phone.value.replace(/\D/g,''),em=form.elements.email.value.trim();
 if(ph.length&&ph.length<10){err.textContent='Please enter a phone number we can reach.';form.elements.phone.focus();return;}
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){err.textContent='Please enter a valid email.';form.elements.email.focus();return;}
 var b=form.querySelector('button[type=submit]');b.disabled=true;b.textContent='Saving…';
 var body=new URLSearchParams(new FormData(form)).toString();
 var done=false;function fin(){if(done)return;done=true;go();}
 fetch('/',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:body}).then(function(r){
  if(!r.ok)throw 0;
  try{if(window.gtag){gtag('event','generate_lead',{event_label:'Lead',link_path:target.pathname,event_callback:fin});gtag('event','Lead',{link_path:target.pathname});}}catch(_){}
  try{if(window.posthog)posthog.capture('fd_lead',{target:target.pathname});}catch(_){}
  setTimeout(fin,900);
 }).catch(function(){b.disabled=false;b.textContent='Continue to checkout';err.textContent='Could not save. Please try again or call 320-335-6186.';});
}
function gate(e){if(e.defaultPrevented||e.button>1)return;var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;var u=isGo(a);if(!u)return;e.preventDefault();open(u);}
document.addEventListener('click',gate,false);document.addEventListener('auxclick',gate,false);
})();
