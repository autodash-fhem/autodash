// Welche Geräte in den festen Tabs „Sensoren“ und „Heizung“ erscheinen.
// Eingestellt wird das in der Geräteverwaltung unter „Anzeige“.
function setTabMembership(kind, id, val){
  const key = kind==='heating' ? 'heatingTabOverride' : 'sensorTabOverride';
  if(!S[key]) S[key]={};
  if(val==='') delete S[key][id];
  else S[key][id] = val==='1';
  saveConfig();
}
window.setTabMembership = setTabMembership;
