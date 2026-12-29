const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');const code=f=>fs.readFileSync(path.join(root,f),'utf8');
const nodes=new Map();function node(id){if(!nodes.has(id))nodes.set(id,{hidden:false,open:false,style:{},textContent:'',value:'',classList:{add(){},remove(){},toggle(){},contains(){return false;}},focus(){},addEventListener(){},querySelector(){return null;}});return nodes.get(id);}
const storage=new Map();const storageAPI={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const doc={getElementById:node,addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null,body:{classList:{add(){},remove(){},toggle(){}}}};
function context(extra={}){return vm.createContext({console,Date,Intl,URL,URLSearchParams,TextDecoder,TextEncoder,Uint8Array,Map,Set,Promise,crypto:require('node:crypto').webcrypto,window:{addEventListener(){},location:{search:'',pathname:'/portal/',hash:''},matchMedia:()=>({matches:false})},document:doc,navigator:{onLine:true},localStorage:storageAPI,sessionStorage:storageAPI,setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},...extra});}
(async()=>{
 const home=context();vm.runInContext(code('js/home.js'),home);
 assert.equal(home.getPortalPaymentState('2026-12-02','2026-12-17').estado_pago,'en-plazo');
 assert.equal(home.getPortalPaymentState('2026-12-01','2026-12-17').estado_pago,'bloqueado');
 assert.equal(home.getPortalPaymentState('2026-12-17','2026-12-17').estado_pago,'al-dia');
 assert.equal(home.getPortalTodayISO(new Date('2026-12-18T02:00:00Z')),'2026-12-17');
 const rows=['2026-12-12','2026-12-10','2026-12-15','2026-12-15'].map(d=>({created_at:d+'T20:00:00Z'}));
 assert.equal(home.getPortalAttendanceSummary(rows,'MJS','2026-12-17').streak,3);
 assert.equal(home.getPortalAttendanceSummary(rows,'MJS','2026-12-24').streak,0);
 assert.equal(home.getPortalAttendanceSummary(rows,'','2026-12-17').scheduleKnown,false);
 console.log('PASS portal: grace, Lima midnight, scheduled streak, duplicates and old absence');
 let posts=[],marked=[],sent=[];
 const worker=context({self:{addEventListener(){}},postMessage:m=>posts.push(m),fetch:async(url,opt)=>{sent.push(JSON.parse(opt.body));return {ok:true,json:async()=>({status:'ok'})};}});
 vm.runInContext(code('js/sync-worker.js'),worker);
 const today=worker.limaDate(),yesterday=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString();
 worker.fixtures=[{local_id:'today',student_id:'s',timestamp:today+'T12:00:00Z'},{local_id:'old',student_id:'s',timestamp:yesterday},{local_id:'bad',student_id:'s',timestamp:'invalid'}];worker.marked=marked;
 vm.runInContext("rpcConfig={url:'https://example.supabase.co',key:'public-fixture'};getPending=async()=>fixtures;markSynced=async ids=>marked.push(...ids)",worker);
 await worker.flush('synthetic-token');assert.equal(sent.length,1);assert.equal(sent[0].p_fecha,today);assert.deepEqual(marked,['today']);
 marked.length=0;worker.fetch=async()=>({ok:true,json:async()=>({status:'error'})});await worker.flush('synthetic-token');assert.equal(marked.length,0);
 console.log('PASS offline sync: only today, invalid dates retained, server rejection never acknowledged');
 let calls=[],attempt=0;
 const win={addEventListener(){},supabaseClient:{rpc:async(name,payload)=>{calls.push({...payload});if(++attempt===1)throw Error('network');return {data:{ok:true,balance:1}};}}};
 const caja=context({window:win});vm.runInContext(code('js/caja.js'),caja);vm.runInContext("alumnoActual={id:'00000000-0000-0000-0000-000000000123',name:'Fixture',batido_credits:2}",caja);
 await caja.cobrar('Fresa');await caja.cobrar('Fresa');assert.equal(calls.length,2);assert.equal(calls[0].p_request_id,calls[1].p_request_id);assert.equal(storage.has('jr_caja_pending_v1'),false);
 console.log('PASS caja: uncertain retry reuses operation ID and clears only on confirmation');
 const qr=context();vm.runInContext(code('js/lib/qrcode-generator-1.4.4.js'),qr);qr.window.qrcode=qr.qrcode;vm.runInContext(code('js/qr-local.js'),qr);
 assert.match(qr.window.JrQrLocal.toDataUrl('https://academiajrstars.com/portal/?code=synthetic-test'),/^data:image\/svg\+xml/);
 console.log('PASS QR local: generated without a network service');
})().catch(e=>{console.error(e);process.exitCode=1;});
