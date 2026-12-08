(function(){var b=document.querySelector('.fdx-burger'),m=document.getElementById('fdx-menu'),h=document.querySelector('.fdx-head'),d=document.documentElement;
var p=location.pathname.replace(/index\.html$/,'').replace(/\.html$/,'');
document.querySelectorAll('.fdx-nav a,.fdx-m').forEach(function(a){var u=a.getAttribute('href');if(u&&u.charAt(0)==='/'&&u.indexOf('#')<0&&u.replace(/\/$/,'')===p.replace(/\/$/,'')&&p!=='/')a.setAttribute('aria-current','page');});
if(!b||!m||!h)return;
function set(o){b.setAttribute('aria-expanded',o?'true':'false');b.querySelector('.fdx-burger-l').textContent=o?'Close':'Menu';
 if(o){d.style.setProperty('--fdx-top',h.getBoundingClientRect().bottom+'px');m.hidden=false;d.classList.add('fdx-lock');}else{m.hidden=true;d.classList.remove('fdx-lock');}}
b.addEventListener('click',function(){var o=b.getAttribute('aria-expanded')!=='true';set(o);});
m.addEventListener('click',function(e){if(e.target.closest('a'))set(false);});
addEventListener('keydown',function(e){if(e.key==='Escape'&&!m.hidden){set(false);b.focus();}});
addEventListener('resize',function(){if(innerWidth>1080&&!m.hidden)set(false);});
})();
