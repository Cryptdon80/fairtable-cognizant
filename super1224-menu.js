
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
