// Offline queue for the static deployment. A record is acknowledged only after
// today's authenticated RPC succeeds; older days remain pending for admin review.
const DB_NAME = 'jrstars_offline';
const DB_VERSION = 1;
const STORE = 'pending_scans';
let authToken = null;
let rpcConfig = null;
let flushRunning = false;

function limaDate(value = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
}
function openDB() {
    return new Promise((resolve,reject) => {
        const req=indexedDB.open(DB_NAME,DB_VERSION);
        req.onupgradeneeded=e=>{
            const db=e.target.result;
            if(!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE,{keyPath:'local_id'});
        };
        req.onsuccess=e=>resolve(e.target.result);
        req.onerror=e=>reject(e.target.error);
    });
}
async function queueRecord(record) {
    if(!record?.local_id || !record.student_id || !Number.isFinite(Date.parse(record.timestamp))) throw Error('Registro local inválido.');
    const db=await openDB();
    return new Promise((resolve,reject)=>{
        const tx=db.transaction(STORE,'readwrite');
        tx.objectStore(STORE).put({...record,synced:false});
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onerror=()=>{db.close();reject(tx.error);};
        tx.onabort=()=>{db.close();reject(tx.error || Error('No se guardó el registro.'));};
    });
}
async function getPending() {
    const db=await openDB();
    return new Promise((resolve,reject)=>{
        const tx=db.transaction(STORE,'readonly');
        // Boolean values are not IndexedDB keys; old getAll(false) always failed.
        const req=tx.objectStore(STORE).getAll();
        req.onsuccess=()=>{resolve(req.result.filter(row=>row.synced!==true));};
        req.onerror=()=>reject(req.error);
        tx.oncomplete=()=>db.close();
    });
}
async function markSynced(ids) {
    if(!ids.length)return;
    const db=await openDB();
    return new Promise((resolve,reject)=>{
        const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
        for(const id of ids){const req=store.get(id);req.onsuccess=()=>{if(req.result)store.put({...req.result,synced:true});};}
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onerror=()=>{db.close();reject(tx.error);};
        tx.onabort=()=>{db.close();reject(tx.error || Error('No se confirmó la cola.'));};
    });
}
async function flush(token) {
    if(flushRunning)return;
    if(!token || !rpcConfig){postMessage({type:'sync_skip',reason:'no_access'});return;}
    flushRunning=true;
    let inserted=0,duplicates=0;
    try {
        const records=await getPending();
        for(const record of records){
            if(!Number.isFinite(Date.parse(record.timestamp)) || limaDate(record.timestamp)!==limaDate()){
                postMessage({type:'sync_expired',local_id:record.local_id});continue;
            }
            const response=await fetch(rpcConfig.url+'/rest/v1/rpc/entrenador_marcar_asistencia',{
                method:'POST',headers:{'Content-Type':'application/json',apikey:rpcConfig.key,Authorization:'Bearer '+rpcConfig.key},
                body:JSON.stringify({p_token:token,p_student_id:record.student_id,p_credential_id:record.credential_id || null,p_fecha:limaDate(record.timestamp),p_source:record.source || 'qr'})
            });
            if(!response.ok)throw Error('El servidor no confirmó la asistencia pendiente ('+response.status+').');
            const result=await response.json();
            if(!['ok','duplicado'].includes(result?.status))throw Error('Respuesta de sincronización no válida.');
            await markSynced([record.local_id]);
            if(result.status==='duplicado')duplicates++;else inserted++;
        }
        postMessage({type:'sync_ok',inserted,duplicates});
    } catch(e){postMessage({type:'sync_error',error:e.message});}
    finally {flushRunning=false;await countPending();}
}
async function countPending(){
    try {const records=await getPending();postMessage({type:'queue_count',count:records.length,expired:records.filter(r=>!Number.isFinite(Date.parse(r.timestamp)) || limaDate(r.timestamp)!==limaDate()).length});}
    catch(e){postMessage({type:'sync_error',error:e.message});}
}
self.addEventListener('message',async ({data})=>{
    if(data.type==='set_token'){
        authToken=data.token;
        if(typeof data.api_url==='string' && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(data.api_url) && typeof data.api_key==='string')rpcConfig={url:data.api_url,key:data.api_key};
        if(navigator.onLine)await flush(authToken);
    }
    if(data.type==='queue'){
        try {await queueRecord(data.record);postMessage({type:'queue_saved',local_id:data.record.local_id});await countPending();if(navigator.onLine)await flush(authToken);}
        catch(e){postMessage({type:'queue_error',local_id:data.record?.local_id,error:e.message});}
    }
    if(data.type==='flush')await flush(authToken || data.token);
    if(data.type==='count')await countPending();
});
self.addEventListener('online',()=>flush(authToken));
