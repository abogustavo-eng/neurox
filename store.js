import {alarmDays} from './plantilla.js';
import {defaultSettings, addNewSettings, validateSettings} from './plan.js';
import {validatePracticeData} from './practice.js';
import {alarmFingerprint} from './voices.js';

const DB = 'NEUROX', VERSION = 3, KEY = 'personal';
let connection;
export function initialData() {
  return {schema:2, revision:0, settings:defaultSettings(), records:{}, rewards:{}, reviews:{}, session:null,
    voices:{}, alarm:{days:[...alarmDays],confirmed:null}};
}
function open() {
  if (!connection) connection = new Promise((resolve,reject)=>{
    const request = indexedDB.open(DB, VERSION);
    let upgradeError;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('state')) db.createObjectStore('state');
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      const tx=request.transaction, state=tx.objectStore('state'), query=state.get(KEY);
      query.onsuccess=()=>{
        if (query.result===undefined) return;
        try {
          const migrated=current(query.result);
          if (!validateSettings(migrated.settings) || !validatePracticeData(migrated)) throw new Error('Los datos guardados no corresponden al formato esperado.');
          state.put(migrated,KEY);
        } catch(error) {
          upgradeError=new Error('No se pudo actualizar la base NEUROX. Se conserva la versión anterior. '+error.message);
          tx.abort();
        }
      };
    };
    request.onblocked = () => window.dispatchEvent(new CustomEvent('neurox-message',{detail:'Cierra las otras pestañas de NEUROX para abrir la base actualizada.'}));
    request.onerror = () => { connection=undefined; reject(upgradeError || request.error); };
    request.onsuccess = () => {
      const db=request.result;
      db.onversionchange=()=>{db.close();connection=undefined;window.dispatchEvent(new CustomEvent('neurox-message',{detail:'La aplicación se está actualizando. Recarga esta pestaña.'}));};
      resolve(db);
    };
  });
  return connection;
}
function current(value) {
  if (value===undefined) return initialData();
  if (![1,2].includes(value?.schema) || !value.settings || !value.records || !value.rewards || !value.reviews || !value.voices || !value.alarm)
    throw new Error('Esta versión no puede leer el esquema de tus datos. Se conserva la base original.');
  if (value.schema===1) return {...value,schema:2,settings:addNewSettings(value.settings)};
  return value;
}
async function lookup(store,key) {
  const db=await open();
  return new Promise((resolve,reject)=>{
    const q=db.transaction(store).objectStore(store).get(key);
    q.onsuccess=()=>resolve(q.result);
    q.onerror=()=>reject(q.error);
  });
}
export async function read() { return current(await lookup('state',KEY)); }
export function getBlob(hash) { return lookup('blobs',hash); }

// La lectura y la modificación comparten transacción. IndexedDB serializa escritores entre pestañas.
export async function change(mutator, audio=false, payload) {
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(audio ? ['state','blobs'] : ['state'],'readwrite');
    const state=tx.objectStore('state'), request=state.get(KEY);
    let value, failure;
    tx.oncomplete=()=>resolve(value);
    tx.onabort=()=>reject(failure || tx.error || new Error('No se guardaron los cambios.'));
    request.onsuccess=()=>{
      try {
        value=current(request.result);
        const oldAlarm=alarmFingerprint(value);
        const oldHashes=audio ? new Set(Object.values(value.voices).map(v=>v.hash)) : null;
        mutator(value);
        if (oldAlarm!==alarmFingerprint(value)) value.alarm.confirmed=null;
        if (audio) {
          const blobs=tx.objectStore('blobs');
          const retained=new Set(Object.values(value.voices).map(v=>v.hash));
          if (payload && retained.has(payload.hash)) {
            const check=blobs.getKey(payload.hash);
            check.onsuccess=()=>{if(check.result===undefined) blobs.add(payload.blob,payload.hash);};
          }
          for (const hash of oldHashes) if (!retained.has(hash)) blobs.delete(hash);
        }
        value.revision=(value.revision||0)+1;
        state.put(value,KEY);
      } catch (e) {failure=e;tx.abort();}
    };
  });
}
