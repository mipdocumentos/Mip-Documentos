(function(){
  var R2_OK=(typeof R2_UPLOAD_URL!=='undefined'&&R2_UPLOAD_URL&&!String(R2_UPLOAD_URL).includes('O-SEU')&&typeof R2_PUBLIC_URL!=='undefined'&&R2_PUBLIC_URL&&!String(R2_PUBLIC_URL).includes('O-SEU'));
  if(!R2_OK){console.log('MIP: R2 não configurado — a usar Supabase Storage');return;}
  window.pubUrl=function(path){
    if(!path)return null;
    if(/^https?:\/\//i.test(path))return path;
    return String(R2_PUBLIC_URL).replace(/\/$/,'')+'/'+String(path).replace(/^\//,'');
  };
  window.uploadAnexo=async function(path,file){
    const headers={'Content-Type':file.type||'application/octet-stream'};
    if(typeof R2_UPLOAD_SECRET!=='undefined'&&R2_UPLOAD_SECRET)headers['Authorization']='Bearer '+R2_UPLOAD_SECRET;
    try{if(typeof SB!=='undefined'&&SB){const{data:{session}}=await SB.auth.getSession();if(session&&session.access_token)headers['X-Supabase-Token']=session.access_token;}}catch(e){}
    const res=await fetch(String(R2_UPLOAD_URL).replace(/\/$/,'')+'/'+encodeURIComponent(path),{method:'PUT',headers,body:file});
    if(!res.ok){const t=await res.text().catch(()=> '');throw new Error('R2 upload '+res.status+(t?': '+t.slice(0,200):''));}
    return pubUrl(path);
  };
  // Intercept Supabase storage upload when R2 is on
  function patch(){
    if(typeof SB==='undefined'||!SB||!SB.storage)return false;
    const origFrom=SB.storage.from.bind(SB.storage);
    SB.storage.from=function(bucket){
      const api=origFrom(bucket);
      if(bucket==='documentos'){
        api.upload=async function(path,file,opts){
          await uploadAnexo(path,file);
          return {data:{path:path},error:null};
        };
        api.getPublicUrl=function(path){
          return {data:{publicUrl:pubUrl(path)}};
        };
      }
      return api;
    };
    console.log('MIP: armazenamento de anexos → Cloudflare R2');
    return true;
  }
  if(!patch()){
    // SB pode ainda não existir; tentar de novo no load
    window.addEventListener('load',function(){patch();});
    setTimeout(patch,0);
    setTimeout(patch,500);
  }
})();
