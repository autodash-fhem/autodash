// Lädt functions/*.js (siehe functions/manifest.json -- einzige Stelle, die
// festlegt, welche Grunddateien existieren) nacheinander als normale
// globale <script>-Tags (kein ES-Modul-Scope, absichtlich -- siehe
// core.js-Kommentar), danach ganz zuletzt boot.js. "async=false" pro Element
// garantiert die Ladereihenfolge trotz dynamischem Nachladen.
// Bewusst eine externe Datei statt Inline-Skript in index.html -- manche
// FHEMWEB-/Browser-Umgebungen blockieren Inline-JavaScript per Content-
// Security-Policy, externe <script src="...">-Dateien laufen überall.
(function(){
  const V = BUILD_VERSION; // aus core.js, dort mit dem core.js-Tag in index.html synchron halten
  function loadScript(src){
    return new Promise(resolve=>{
      const s=document.createElement('script');
      s.src=src; s.async=false;
      s.onload=()=>resolve();
      s.onerror=()=>{ console.warn('Konnte nicht geladen werden:',src); resolve(); };
      document.body.appendChild(s);
    });
  }
  (async()=>{
    let files=[];
    try{
      const res=await fetch(`functions/manifest.json?v=${encodeURIComponent(V)}`);
      if(res.ok) files=await res.json();
    }catch(e){ console.warn('functions/manifest.json nicht ladbar', e); }
    for(const f of files){ await loadScript(`functions/${f}?v=${encodeURIComponent(V)}`); }
    await loadScript(`boot.js?v=${encodeURIComponent(V)}`);
  })();
})();
