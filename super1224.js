
/* Super 2026-12-24 menu close guarantee: link click and Escape close every panel, aria resets. */
(function(){
  function closeAll(){
    document.querySelectorAll('#menu,.menu,.cl-panel,.menu-panel,.bold-overlay,.mobile-menu').forEach(function(p){
      p.classList.remove('open');
      if(p.classList.contains('menu-panel')||p.classList.contains('bold-overlay')) p.hidden=true;
      if(p.id==='menu') p.setAttribute('aria-hidden','true');
    });
    document.body.classList.remove('menu-open','menuOpen','cl-open','nav-open','bold-nav-open');
    document.body.style.overflow='';document.documentElement.style.overflow='';
    document.querySelectorAll('[aria-expanded]').forEach(function(b){
      var label=(b.getAttribute('aria-label')||'')+' '+b.id+' '+b.className;
      if(/menu|nav/i.test(label)){b.classList.remove('open');b.setAttribute('aria-expanded','false');
        if(/close/i.test(b.getAttribute('aria-label')||'')) b.setAttribute('aria-label',/navigation/i.test(b.getAttribute('aria-label'))?'Open navigation':'Open menu');}
    });
  }
  document.addEventListener('click',function(ev){
    var a=ev.target.closest&&ev.target.closest('#menu a,.menu a,.cl-panel a,.menu-panel a,.bold-overlay a,.mobile-menu a');
    if(a) closeAll();
  },true);
  document.addEventListener('keydown',function(ev){if(ev.key==='Escape')closeAll();},true);
  window.__s24CloseMenu=closeAll;
})();

(function(){var $=function(id){return document.getElementById(id)};var num=function(id){return parseFloat($(id).value)||0};
var money=function(n){return n.toLocaleString('en-US',{maximumFractionDigits:0})};
$('s24-fair-est').addEventListener('click',function(){var clips=num('s24-fair-clips'),base=num('s24-fair-base'),days=num('s24-fair-days'),up=num('s24-fair-uplift'),ex=num('s24-fair-excl');
var production=clips*base,usage=production*(up/100)*(days/30),excl=(production+usage)*(ex/100),total=production+usage+excl;
$('s24-fair-out').textContent='Production: '+money(production)+' sample units.\nPaid usage for '+days+' days: plus '+money(usage)+'.\nExclusivity: plus '+money(excl)+'.\nItemised sample total: '+money(total)+'.\nAgree the real rate in the brief. Private limits stay sealed.';});
$('s24-fair-check').addEventListener('click',function(){var clips=num('s24-fair-dclips'),h=num('s24-fair-hours'),revs=num('s24-fair-revs'),days=num('s24-fair-ddays'),per=num('s24-fair-perday');
var need=clips*h*(1+revs*0.4),have=days*per,slack=have-need;
$('s24-fair-dout').textContent='Work needed: '+need.toFixed(1)+' hours including revision time.\nWorkable time offered: '+have.toFixed(1)+' hours.\n'+(slack>=0?'Feasible, with '+slack.toFixed(1)+' hours of slack. Keep a buffer for feedback delays.':'Not feasible. Short by '+Math.abs(slack).toFixed(1)+' hours. Add days, cut clips or drop a revision round before price is discussed.');});
})();
