// Local-only QR generation. qrcode-generator 1.4.4 (MIT) is vendored alongside.
(function(root){
 function toDataUrl(value){
  if(typeof root.qrcode!=='function')throw Error('No se pudo cargar el generador QR local. Actualiza la página.');
  const text=String(value||'');if(!text||text.length>4096)throw Error('Código QR inválido.');
  const qr=root.qrcode(0,'M');qr.addData(text,'Byte');qr.make();
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(qr.createSvgTag(4,16));
 }
 root.JrQrLocal=Object.freeze({toDataUrl});
})(typeof window!=='undefined'?window:globalThis);
