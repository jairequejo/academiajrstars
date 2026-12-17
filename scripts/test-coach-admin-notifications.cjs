// Integration smoke test for the real admin notification renderer and RPC loader.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../js/admin.js'),'utf8');
const section = source.slice(source.indexOf('function computeNotifSignature()'),source.indexOf('window.refreshAdminNotifications = refreshAdminNotifications;'));
const elements = new Map();
for (const id of ['topbar-notif-btn','topbar-notif-badge','notif-modal-content','admin-notificaciones-modal'])
 elements.set(id,{hidden:true,open:false,innerHTML:'',textContent:'',attrs:{},classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v;}});
let failAlerts = false;
const state = {hoy:[],manana:[],pendingPre:0,loaded:false};
const context = vm.createContext({
 adminNotifState:state, ADMIN_NOTIF_SEEN_KEY:'test',
 getAdminLimaParts:()=>({year:2026,month:12,day:17}),
 escapeAdminHtml:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
 document:{getElementById:id=>elements.get(id)},localStorage:{getItem:()=>null,setItem(){}},
 window:{supabaseClient:{
  from:()=>({select(){return this;},eq(){return this;},not:async()=>({data:[],error:null})}),
  rpc:async name=>name==='admin_alertas_asistencia' ? failAlerts ? {error:true} : {data:[{id:'alert-1',student_id:'demo',full_name:'<script>demo</script>',overdue_days:16,attendance_date:'2026-12-17'}]} : {data:{items:[]}}
 }},console,Date
});
vm.runInContext(section,context);
(async()=>{
 await context.refreshAdminNotifications();
 context.renderNotifModalBody();
 const html=elements.get('notif-modal-content').innerHTML;
 assert.match(html,/Asistencias con pago pendiente/);
 assert.match(html,/16 días/);
 assert.match(html,/data-attendance-reviewed="alert-1"/);
 assert.ok(!html.includes('<script>'));
 assert.equal(elements.get('topbar-notif-badge').textContent,'1');
 assert.equal(elements.get('topbar-notif-badge').hidden,false);
 const sig=context.computeNotifSignature();
 state.attendanceAlerts[0].id='alert-2';
 assert.notEqual(sig,context.computeNotifSignature());
 failAlerts=true;
 await context.refreshAdminNotifications();context.renderNotifModalBody();
 assert.match(elements.get('notif-modal-content').innerHTML,/No se pudieron cargar los avisos/);
 assert.equal(state.attendanceAlerts.length,1,'Transient failure must retain existing alerts');
 console.log('PASS: admin inbox, unread badge, signature, escaped names and retry state');
})().catch(e=>{console.error(e);process.exitCode=1;});
