import * as template from './plantilla.js';
import {defaultSettings,addNewSettings,validateSettings} from './plan.js';
import {validatePracticeData} from './practice.js';
import {alarmFingerprint,initialSequence,validSequence} from './voices.js';
import {initialDaily,validateDailyData} from './daily.js';

const DB='NEUROX',VERSION=4,KEY='personal',PREVIOUS='before-prompt06';
let connection;
function applyPersonal(value){
 const update=template.personalUpdate;
 if(!update||!update.id||value.daily.migrations[update.id])return false;
 const patch=typeof update.buildSettings==='function'?update.buildSettings(structuredClone(value.settings)):update.settings;
 if(patch===null)return false;
 if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('La actualización privada del plan no es válida.');
 value.settings={...value.settings,...structuredClone(patch)};
 if(update.sequence)value.sequence=structuredClone(update.sequence);
 value.daily.migrations[update.id]={at:Date.now()};return true;
}
function emptyData(){return {schema:3,revision:0,settings:defaultSettings(),records:{},rewards:{},reviews:{},session:null,voices:{},alarm:{days:[...template.alarmDays],confirmed:null},daily:initialDaily(),sequence:initialSequence()};}
export function initialData(){const value=emptyData();applyPersonal(value);return value;}
function current(raw){
 if(raw===undefined)return initialData();
 if(![1,2,3].includes(raw?.schema)||!raw.settings||!raw.records||!raw.rewards||!raw.reviews||!raw.voices||!raw.alarm)throw Error('Esta versión no puede leer el esquema de tus datos. Se conserva la base original.');
 const value=structuredClone(raw);
 if(value.schema===1)value.settings=addNewSettings(value.settings);
 if(value.schema!==3){value.schema=3;value.daily=initialDaily();value.sequence=initialSequence();}
 if(!value.daily||!value.sequence)throw Error('La estructura del cierre o las voces está incompleta.');
 applyPersonal(value);return value;
}
function validate(value){return validateSettings(value.settings)&&validatePracticeData(value)&&validateDailyData(value)&&validSequence(value.sequence,value.voices);}
function open(){
 if(!connection)connection=new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB,VERSION);let failure;
  request.onupgradeneeded=()=>{
   const db=request.result;if(!db.objectStoreNames.contains('state'))db.createObjectStore('state');if(!db.objectStoreNames.contains('blobs'))db.createObjectStore('blobs');
   const tx=request.transaction,store=tx.objectStore('state'),query=store.get(KEY);
   query.onsuccess=()=>{if(query.result===undefined)return;try{const value=current(query.result);if(!validate(value))throw Error('Los datos migrados no corresponden al formato esperado.');store.put(query.result,PREVIOUS);store.put(value,KEY);}catch(error){failure=Error('No se pudo actualizar la base NEUROX. Se conserva su versión anterior. '+error.message);tx.abort();}};
  };
  request.onblocked=()=>window.dispatchEvent(new CustomEvent('neurox-message',{detail:'Cierra las otras pestañas de NEUROX para abrir la base actualizada.'}));
  request.onerror=()=>{connection=undefined;reject(failure||request.error);};
  request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();connection=undefined;window.dispatchEvent(new CustomEvent('neurox-message',{detail:'La aplicación se está actualizando. Recarga esta pestaña.'}));};resolve(db);};
 });return connection;
}
async function lookup(store,key){const db=await open();return new Promise((resolve,reject)=>{const q=db.transaction(store).objectStore(store).get(key);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}
export function getBlob(hash){return lookup('blobs',hash);}
export async function readBeforeMigration(){return lookup('state',PREVIOUS);}
export async function read(){
 const db=await open();return new Promise((resolve,reject)=>{
  const tx=db.transaction('state','readwrite'),store=tx.objectStore('state'),q=store.get(KEY);let value,failure;
  tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(failure||tx.error);
  q.onsuccess=()=>{try{value=current(q.result);if(!validate(value))throw Error('Los datos no cumplen el formato esperado. Se conserva su copia anterior.');
    if(q.result===undefined||JSON.stringify(value)!==JSON.stringify(q.result)){
     if(q.result!==undefined){const backup=store.get(PREVIOUS);backup.onsuccess=()=>{if(backup.result===undefined)store.put(q.result,PREVIOUS);};}
     store.put(value,KEY);
    }
   }catch(e){failure=e;tx.abort();}};
 });
}
// IndexedDB serializes readers/writers in this transaction, including double-clicks and other tabs.
export async function change(mutator,audio=false,payload){
 const db=await open();return new Promise((resolve,reject)=>{
  const tx=db.transaction(audio?['state','blobs']:['state'],'readwrite'),store=tx.objectStore('state'),q=store.get(KEY);let value,failure;
  tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(failure||tx.error||Error('No se guardaron los cambios.'));
  q.onsuccess=()=>{try{
   value=current(q.result);const oldAlarm=alarmFingerprint(value),oldHashes=audio?new Set(Object.values(value.voices).map(v=>v.hash)):null;
   mutator(value);if(oldAlarm!==alarmFingerprint(value))value.alarm.confirmed=null;
   if(!validate(value))throw Error('El cambio contiene datos incompatibles; no se guardó.');
   if(audio){const blobs=tx.objectStore('blobs'),retained=new Set(Object.values(value.voices).map(v=>v.hash));if(payload&&retained.has(payload.hash)){const check=blobs.getKey(payload.hash);check.onsuccess=()=>{if(check.result===undefined)blobs.add(payload.blob,payload.hash);};}for(const hash of oldHashes)if(!retained.has(hash))blobs.delete(hash);}
   value.revision=(value.revision||0)+1;store.put(value,KEY);
  }catch(e){failure=e;tx.abort();}};
 });
}
