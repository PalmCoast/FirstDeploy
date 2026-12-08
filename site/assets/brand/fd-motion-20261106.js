(function(){window.__fdm=1;
  var d=document.documentElement;
  var head=document.querySelector('.fd-head');
  function onScroll(){ if(head) head.classList.toggle('scrolled', window.scrollY>8); }
  addEventListener('scroll',onScroll,{passive:true}); onScroll();
  if(!('IntersectionObserver' in window)) return;
  var bar=document.querySelector('.sticky-cta'), ha=document.querySelector('.hero-actions');
  if(bar&&ha){new IntersectionObserver(function(es){bar.classList.toggle('show',!es[0].isIntersecting&&es[0].boundingClientRect.top<0)}).observe(ha);}
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target);}})},{rootMargin:'0px 0px -8% 0px'});
  document.querySelectorAll('.reveal').forEach(function(el,i){
    var sib=el.parentElement?[].indexOf.call(el.parentElement.children,el):0;
    el.style.transitionDelay=Math.min(sib,4)*70+'ms'; io.observe(el);
  });
})();
