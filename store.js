import * as template from './plantilla.js';
import {defaultSettings,addNewSettings,validateSettings} from './plan.js';
import {validatePracticeData} from './practice.js';
import {alarmFingerprint,initialSequence,validSequence} from './voices.js';
import {initialDaily,validateDailyData,hasDailyPlan,prepareToday,recoverDailyPlan} from './daily.js';

const DB='NEUROX', VERSION=4, KEY='personal', PREVIOUS='before-prompt06';
const FIRST='before-daily-upgrade', LAST='before-daily-latest';
let connection;
function emptyData(){
  return {schema:3,revision:0,settings:defaultSettings(),records:{},rewards:{},reviews:{},session:null,
    voices:{},alarm:{days:[...template.alarmDays],confirmed:null},daily:initialDaily(),sequence:initialSequence()};
}
export function initialData(){return current(undefined);}
function current(raw,previous=[]) {
  if (raw!==undefined && (![1,2,3].includes(raw?.schema)||!raw.settings||!raw.records||
      !raw.rewards||!raw.reviews||!raw.voices||!raw.alarm))
    throw Error('Esta versión no puede leer tus datos. Se conserva la base original.');
  const data=raw===undefined?emptyData():structuredClone(raw);
  if(data.schema===1)data.settings=addNewSettings(data.settings);
  if(data.schema!==3){data.schema=3;data.daily=initialDaily();data.sequence=initialSequence();}
  if(!data.daily||!data.sequence)throw Error('La estructura del cierre o las voces está incompleta.');
  if(!hasDailyPlan(data.settings)){
    // Se guarda el estado original en la misma transacción antes de escribir.
    delete data.settings.dailyPlan;
    recoverDailyPlan(data,[...previous,template.personalUpdate]);
  }
  prepareToday(data);
  return data;
}
function validate(value){return validateSettings(value.settings)&&validatePracticeData(value)&&validateDailyData(value)&&validSequence(value.sequence,value.voices);}
function open(){
  if(!connection)connection=new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB,VERSION);let failure;
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('state'))db.createObjectStore('state');
      if(!db.objectStoreNames.contains('blobs'))db.createObjectStore('blobs');
      const tx=request.transaction,store=tx.objectStore('state'),query=store.get(KEY);
      query.onsuccess=()=>{
        if(query.result===undefined)return;
        try{
          const data=current(query.result);
          if(!validate(data))throw Error('Los datos migrados no corresponden al formato esperado.');
          store.put(query.result,PREVIOUS);
          store.put(query.result,FIRST);
          store.put(data,KEY);
        }catch(error){failure=Error('No se pudo actualizar NEUROX. Se conserva su versión anterior. '+error.message);tx.abort();}
      };
    };
    request.onblocked=()=>window.dispatchEvent(new CustomEvent('neurox-message',{detail:'Cierra las otras pestañas de NEUROX para abrir la base actualizada.'}));
    request.onerror=()=>{connection=undefined;reject(failure||request.error);};
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>{db.close();connection=undefined;window.dispatchEvent(new CustomEvent('neurox-message',{detail:'La aplicación se está actualizando. Recarga esta pestaña.'}));};
      resolve(db);
    };
  });
  return connection;
}
async function lookup(store,key){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const q=db.transaction(store).objectStore(store).get(key);
    q.onsuccess=()=>resolve(q.result);
    q.onerror=()=>reject(q.error);
  });
}
export function getBlob(hash){return lookup('blobs',hash);}
export async function readBeforeMigration(){return lookup('state',PREVIOUS);}
export async function readBeforePlan(){return (await lookup('state',LAST))??lookup('state',FIRST);}
export function read(){return change(null);}

// El estado, su copia y la jornada se confirman o se revierten juntos.
// Las transacciones de rutina no abren el almacén de archivos de audio.
export async function change(mutator,audio=false,payload,options={}){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(audio?['state','blobs']:['state'],'readwrite');
    const store=tx.objectStore('state'), query=store.get(KEY);
    let value,failure;
    tx.oncomplete=()=>resolve(value);
    tx.onabort=()=>reject(failure||tx.error||Error('No se guardaron los cambios.'));
    function fail(error){failure=error;tx.abort();}
    query.onsuccess=()=>{
      const raw=query.result;
      try{
        if (raw&&!hasDailyPlan(raw.settings)) {
          const candidates=[LAST,FIRST,PREVIOUS].map(key=>store.get(key));
          candidates.at(-1).onsuccess=()=>commit(raw,candidates.map(item=>item.result));
        } else commit(raw,[]);
      } catch(error){fail(error);}
    };
    function commit(raw,previous){
      try {
        value=current(raw,previous);
        const oldAlarm=alarmFingerprint(value);
        const oldHashes=audio?new Set(Object.values(value.voices).map(v=>v.hash)):null;
        if(mutator){
          mutator(value);
          if(!options.plan && oldAlarm!==alarmFingerprint(value))value.alarm.confirmed=null;
          prepareToday(value);
        }
        if(!validate(value))throw Error('Los datos no son compatibles. Se conserva el estado anterior.');
        if(!mutator && JSON.stringify(raw)===JSON.stringify(value))return;
        if(raw!==undefined){
          const first=store.getKey(FIRST);
          first.onsuccess=()=>{if(first.result===undefined)store.put(raw,FIRST);};
          if(options.plan || JSON.stringify(raw.settings?.dailyPlan)!==JSON.stringify(value.settings.dailyPlan)){
            store.put(raw,'before-daily-'+Date.now()+'-'+(raw.revision||0));
            store.put(raw,LAST);
          }
          value.revision=(raw.revision||0)+1;
        } else if(mutator)value.revision++;
        if(audio){
          const blobs=tx.objectStore('blobs'),retained=new Set(Object.values(value.voices).map(v=>v.hash));
          if(payload&&retained.has(payload.hash)){
            const check=blobs.getKey(payload.hash);
            check.onsuccess=()=>{if(check.result===undefined)blobs.add(payload.blob,payload.hash);};
          }
          for(const hash of oldHashes)if(!retained.has(hash))blobs.delete(hash);
        }
        store.put(value,KEY);
      } catch(error){fail(error);}
    }
  });
}
