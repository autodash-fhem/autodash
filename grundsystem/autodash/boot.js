// ── Boot ─────────────────────────────────────────────────
(async()=>{
  // Statische Module brauchen keine FHEM-Verbindung, also zuerst laden –
  // sie können z.B. schon den Setup-Screen (Themes/Iconpacks) betreffen.
  await loadStaticModules();
  await loadFunktionen();
  reapplyThemesAfterModuleLoad();

  // Immer versuchen Konfig aus FHEM zu laden, wenn URL bekannt
  if(S.fhemUrl){
    S.screen='loading'; render();
    try{
      // Dynamische (FHEM-gespeicherte) Module vor allem anderen laden,
      // damit sie z.B. neue Gerätetypen rechtzeitig für detectType() anmelden.
      await loadDynamicModules();
      reapplyThemesAfterModuleLoad();

      // Geräteliste + gespeicherte Konfig parallel laden
      const [devData] = await Promise.all([
        fhemJson('jsonlist2'),
        loadConfig(),
      ]);
      S.allDevices=(devData.Results||[]).filter(d=>!EXCLUDED_TYPES.includes(d.Internals?.TYPE||''));
      S.filtered=S.allDevices;
      dedupeRooms();

      if(S.selectedIds.size>0){
        await pollAll();
        S.screen='dash';
        S.activeTab='__home__';
        S.pollTimer=setInterval(pollAll,30000);
      } else {
        // Noch nichts eingerichtet: Willkommen
        EN.erst=true; S.screen='einrichtung'; ubNeu();
      }
    }catch(e){
      console.warn('Boot fehlgeschlagen:',e);
      S.screen='setup';
    }
  }
  render();
})();
