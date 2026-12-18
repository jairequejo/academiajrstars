// Caja shares the authenticated admin session. All mutations use server transactions.
const CAJA_PRODUCTS = {Fresa:{cost:1,emoji:'🍓'},'Plátano':{cost:1,emoji:'🍌'},Verde:{cost:1,emoji:'🌿'}};
const CAJA_PENDING_KEY = 'jr_caja_pending_v1';
let html5QrcodeScanner=null, alumnoActual=null, cajaLookupBusy=false, cajaChargeBusy=false;
let cajaResetTimer=null, cajaAudio=null, cajaNfcReader=null;
let cajaPending=null;
try { cajaPending=JSON.parse(sessionStorage.getItem(CAJA_PENDING_KEY)||'null'); } catch {}
if(cajaPending && (!/^[0-9a-f-]{36}$/i.test(cajaPending.student_id||'') || !/^[0-9a-f-]{36}$/i.test(cajaPending.request_id||'') || !CAJA_PRODUCTS[cajaPending.product])) cajaPending=null;
function cajaStatus(text){document.getElementById('status-nfc').textContent=text;}
function playBeep(tipo){try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;cajaAudio=cajaAudio||new Audio();if(cajaAudio.state==='suspended')cajaAudio.resume().catch(()=>{});const osc=cajaAudio.createOscillator();osc.connect(cajaAudio.destination);osc.frequency.setValueAtTime(tipo==='ok'?880:300,cajaAudio.currentTime);osc.start();osc.stop(cajaAudio.currentTime+.12);}catch{}}
async function initCaja(){
 const auth=document.getElementById('pin-screen'),layout=document.getElementById('caja-layout');
 try{
  const {data,error}=await window.supabaseClient.auth.getSession();
  if(error||!data?.session)throw Error('Ingresa con una cuenta administrativa para abrir la caja.');
  const {error:roleError}=await window.supabaseClient.rpc('admin_caja_consultar_atleta',{p_code:''});
  if(roleError)throw Error('Esta cuenta no tiene acceso administrativo a Caja.');
  auth.hidden=true;layout.hidden=false;layout.style.display='block';
  document.getElementById('caja-nfc-button').hidden=!('NDEFReader' in window);
  if(cajaPending){await consultarAtleta(cajaPending.student_id,true);cajaStatus('Hay un canje pendiente de confirmar. Repite el mismo producto para consultar su resultado.');}
 }catch(error){layout.hidden=true;auth.hidden=false;document.getElementById('caja-auth-message').textContent=error?.message||'No se pudo verificar la sesión. Revisa tu conexión.';}
}
function extractCajaCode(value){
 const raw=String(value||'').trim();if(!raw)return '';
 if(/^https?:\/\//i.test(raw)){try{return new URL(raw).searchParams.get('code')||'';}catch{return '';}}
 if(raw.includes('?code=')){try{return new URL(raw,'https://academiajrstars.com').searchParams.get('code')||'';}catch{return '';}}
 return raw;
}
function pauseCajaScanner(){try{html5QrcodeScanner?.pause(true);}catch{}}
function resumeCajaScanner(){if(alumnoActual||cajaLookupBusy||cajaChargeBusy||cajaPending)return;try{html5QrcodeScanner?.resume();}catch{}}
function initQR(){
 if(html5QrcodeScanner)return;
 try{html5QrcodeScanner=new Html5QrcodeScanner('reader',{fps:10,qrbox:{width:200,height:200},rememberLastUsedCamera:true},false);html5QrcodeScanner.render(onScanSuccess,()=>{});}
 catch{html5QrcodeScanner=null;cajaStatus('No se pudo iniciar la cámara. Usa el código o DNI.');}
}
async function onScanSuccess(decodedText){await consultarAtleta(extractCajaCode(decodedText));}
const NDEF_URI_PREFIXES_CAJA=['','http://www.','https://www.','http://','https://','tel:','mailto:','ftp://anonymous:anonymous@','ftp://ftp.','ftps://','sftp://','smb://','nfs://','ftp://','dav://','news:','telnet://','imap:','rtsp://','urn:','pop:','sip:','sips:','tftp:','btspp://','btl2cap://','btgoep://','tcpobex://','irdaobex://','file://','urn:epc:id:','urn:epc:tag:','urn:epc:pat:','urn:epc:raw:','urn:epc:','urn:nfc:'];
function _cajaNfcExtract(record){try{const bytes=new Uint8Array(record.data.buffer,record.data.byteOffset,record.data.byteLength);let text;if(record.recordType==='url')text=(NDEF_URI_PREFIXES_CAJA[bytes[0]]||'')+new TextDecoder().decode(bytes.slice(1));else if(record.recordType==='text')text=new TextDecoder((bytes[0]&128)?'utf-16':'utf-8').decode(bytes.slice(1+(bytes[0]&63)));else text=new TextDecoder(record.encoding||'utf-8').decode(bytes);return extractCajaCode(text);}catch{return '';}}
async function initNFC(){if(!('NDEFReader' in window)||cajaNfcReader)return;try{const reader=new NDEFReader();await reader.scan();cajaNfcReader=reader;reader.addEventListener('reading',({message})=>{for(const r of message.records){const code=_cajaNfcExtract(r);if(code){consultarAtleta(code);break;}}});document.getElementById('caja-nfc-button').textContent='✓ NFC activo';}catch{cajaStatus('NFC no disponible. Usa cámara o código.');}}
function renderCajaProducts(){
 document.getElementById('cliente-box').classList.toggle('active',!!alumnoActual);
 document.getElementById('menu-grid').classList.toggle('active',!!alumnoActual);
 document.querySelectorAll('.item-btn').forEach(button=>{const product=button.dataset.product;button.disabled=cajaChargeBusy||!alumnoActual||(cajaPending&&cajaPending.product!==product);});
}
async function consultarAtleta(code,restoring=false){
 if(cajaLookupBusy||cajaChargeBusy||(!restoring&&(alumnoActual||cajaPending)))return;
 const clean=extractCajaCode(code);if(!clean)return;
 clearTimeout(cajaResetTimer);cajaLookupBusy=true;alumnoActual=null;pauseCajaScanner();renderCajaProducts();cajaStatus('Buscando alumno…');
 try{
  const {data,error}=await window.supabaseClient.rpc('admin_caja_consultar_atleta',{p_code:clean});
  if(error)throw error;if(!data?.id||data.is_active===false||!Number.isInteger(Number(data.batido_credits)))throw Error('No se encontró un alumno activo con ese código.');
  alumnoActual={id:data.id,name:data.full_name||'Alumno',batido_credits:Number(data.batido_credits)};
  document.getElementById('c-nombre').textContent=alumnoActual.name;document.getElementById('c-num').textContent=String(alumnoActual.batido_credits);
  cajaStatus(cajaPending?'Canje pendiente: pulsa el mismo producto para confirmar el resultado.':'Selecciona el producto que vas a entregar.');playBeep('ok');
 }catch(error){cajaStatus(error?.message||'No se pudo consultar el alumno. Revisa tu conexión.');playBeep('error');}
 finally{cajaLookupBusy=false;renderCajaProducts();resumeCajaScanner();}
}
async function cobrar(nombreBatido){
 if(!alumnoActual||cajaChargeBusy||cajaLookupBusy)return;
 const product=CAJA_PRODUCTS[nombreBatido];if(!product)return;
 if(cajaPending&&(cajaPending.student_id!==alumnoActual.id||cajaPending.product!==nombreBatido)){cajaStatus('Confirma primero el canje pendiente.');return;}
 if(!cajaPending&&alumnoActual.batido_credits<product.cost){cajaStatus('Saldo insuficiente. Revisa el saldo en administración.');playBeep('error');return;}
 if(!cajaPending){
  cajaPending={student_id:alumnoActual.id,product:nombreBatido,request_id:crypto.randomUUID()};
  try{sessionStorage.setItem(CAJA_PENDING_KEY,JSON.stringify(cajaPending));}catch{cajaPending=null;cajaStatus('Activa el almacenamiento de esta pestaña antes de registrar el canje.');return;}
 }
 cajaChargeBusy=true;renderCajaProducts();cajaStatus('Confirmando canje…');
 try{
  const {data,error}=await window.supabaseClient.rpc('admin_caja_canjear_batido',{p_student_id:cajaPending.student_id,p_product:cajaPending.product,p_request_id:cajaPending.request_id});
  if(error)throw error;if(data?.ok!==true||!Number.isInteger(Number(data.balance)))throw Error('El servidor no confirmó el canje.');
  alumnoActual.batido_credits=Number(data.balance);document.getElementById('c-num').textContent=String(data.balance);
  cajaPending=null;try{sessionStorage.removeItem(CAJA_PENDING_KEY);}catch{}cajaStatus('✓ Canje confirmado. Entrega el producto.');playBeep('ok');cajaResetTimer=setTimeout(resetCaja,3000);
 }catch(error){
  if(['22023','40001','42501'].includes(String(error?.code))){cajaPending=null;try{sessionStorage.removeItem(CAJA_PENDING_KEY);}catch{}cajaStatus(error.message||'No se registró el canje.');}
  else cajaStatus((error?.message||'No se confirmó el canje.')+' Pulsa el mismo producto para reintentar sin duplicarlo.');
  playBeep('error');
 }
 finally{cajaChargeBusy=false;renderCajaProducts();}
}
function resetCaja(){
 if(cajaChargeBusy||cajaLookupBusy)return;
 if(cajaPending){cajaStatus('Confirma el canje pendiente antes de pasar a otro alumno. Puedes revisar el historial de saldos.');return;}
 clearTimeout(cajaResetTimer);alumnoActual=null;renderCajaProducts();cajaStatus('Listo para leer QR, NFC o escribir un código.');resumeCajaScanner();document.getElementById('caja-code')?.focus();
}
document.addEventListener('DOMContentLoaded',()=>{
 document.querySelectorAll('.item-btn').forEach(button=>{const text=button.querySelector('.i-name')?.textContent.trim();button.dataset.product=text;button.removeAttribute('onclick');button.addEventListener('click',()=>cobrar(text));});
 document.getElementById('caja-manual-form').addEventListener('submit',e=>{e.preventDefault();consultarAtleta(document.getElementById('caja-code').value);});
 window.supabaseClient?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){document.getElementById('caja-layout').hidden=true;document.getElementById('pin-screen').hidden=false;pauseCajaScanner();}});
 initCaja();
});
