/* Master audit fix: Escape closes menus, remove injected email pills. */
(function(){
 clean();
 document.addEventListener('keydown',function(ev){
  if(ev.key!=='Escape')return;
  document.querySelectorAll('#menu.open,#siteMenu,.menu.open,.cl-panel.open,.bold-overlay.open,.mobile-menu.open,.menu-panel:not([hidden])').forEach(function(p){
    if(p.id==='siteMenu'&&!document.body.classList.contains('menuOpen')&&!p.classList.contains('open'))return;
    p.classList.remove('open'); if(p.classList.contains('menu-panel'))p.hidden=true;
  });
  document.body.classList.remove('menu-open','menuOpen','cl-open','nav-open');
  document.querySelectorAll('[aria-expanded="true"]').forEach(function(b){if(/menu/i.test(b.getAttribute('aria-label')||'')||/menu/i.test(b.id))b.setAttribute('aria-expanded','false');});
  document.querySelectorAll('.menu-btn.open,.menuBtn.open,#menuBtn.open').forEach(function(b){b.classList.remove('open');});
 });
})();
