// Feuchte-Sensor je virtuellem Ventil und Ventile als zusätzliche Sensor-Karte.
// Eingestellt wird beides in der Geräteverwaltung unter „Anzeige“.
function setHumiditySource(thvId, sensorId){
  if(!S.humidityMap) S.humidityMap={};
  if(sensorId) S.humidityMap[thvId]=sensorId;
  else delete S.humidityMap[thvId];
  saveConfig();
}
function toggleSensorDuplicate(id, on){
  if(!S.sensorDuplicates) S.sensorDuplicates=new Set();
  if(on){
    S.sensorDuplicates.add(id);
  } else {
    S.sensorDuplicates.delete(id);
    const dupId=sensorDupId(id);
    S.rooms.forEach(r=>{r.deviceIds=r.deviceIds.filter(x=>x!==dupId);});
  }
  saveConfig();
}
[setHumiditySource, toggleSensorDuplicate].forEach(fn => { window[fn.name] = fn; });
