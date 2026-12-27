// Einstellungen je Gerät (Kanalnamen, zusätzliche Werte auf der Karte, Sperre).
// Die Oberfläche dazu ist die Geräteverwaltung (verwaltung.js).
function ensureDeviceConfig(name){
  if(!S.deviceConfig) S.deviceConfig={};
  if(!S.deviceConfig[name]) S.deviceConfig[name]={channelLabels:{},visibleReadings:[],visibleInternals:[],visibleAttributes:[],locked:false,targetReading:'',actualReading:''};
  const cfg=S.deviceConfig[name];
  if(!Array.isArray(cfg.visibleInternals)) cfg.visibleInternals=[];
  if(!Array.isArray(cfg.visibleAttributes)) cfg.visibleAttributes=[];
  if(typeof cfg.targetReading!=='string') cfg.targetReading='';
  if(typeof cfg.actualReading!=='string') cfg.actualReading='';
  return cfg;
}
function setChannelLabel(name,ch,label){
  const cfg=ensureDeviceConfig(name);
  cfg.channelLabels[ch]=label;
  saveConfig();
}
function setDeviceThermoReading(name,field,value){
  const cfg=ensureDeviceConfig(name);
  cfg[field]=(value||'').trim();
  saveConfig();
}
[ensureDeviceConfig, setChannelLabel, setDeviceThermoReading].forEach(fn => { window[fn.name] = fn; });
