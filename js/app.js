var store={get:function(k){try{return localStorage.getItem(k)}catch(e){return null}},set:function(k,v){try{localStorage.setItem(k,v);return true;}catch(e){return false;}}};
var SB=(typeof supabase!=='undefined'&&typeof SUPABASE_URL!=='undefined'&&SUPABASE_URL&&SUPABASE_ANON_KEY&&!SUPABASE_URL.includes('O-SEU-PROJECTO'))?supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY):null;
function pubUrl(path){if(!SB||!path)return null;try{return SB.storage.from('documentos').getPublicUrl(path).data.publicUrl;}catch(e){return null;}}
function dataURLtoFile(url,nome){const m=/^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url||'');if(!m||!m[2])throw new Error('Anexo inválido (esperado ficheiro em base64).');const mime=m[1]||'application/octet-stream';const bstr=atob(m[3]);let n=bstr.length;const u8=new Uint8Array(n);while(n--){u8[n]=bstr.charCodeAt(n);}return new File([u8],nome,{type:mime});}
async function dbLog(a,o){if(!SB)return;try{await SB.from('audit_log').insert({quem:me?me.nome:'Sistema',papel:me?(me.role==='gestor'?'Gestor':'Operador'):'—',acao:a,detalhe:o||''});}catch(e){}}
async function loadFromDB(){
 if(!SB)return;
 try{
  const[cmpsR,dcsR,audR,usrsR]=await Promise.all([
   SB.from('companies').select('*').order('id'),
   SB.from('documents').select('*, renewals(*)').order('val'),
   SB.from('audit_log').select('*').order('created_at',{ascending:false}).limit(500),
   SB.from('app_users').select('id,nome,email,role')]);
  if(cmpsR.error||dcsR.error){alert('⚠️ Falha ao carregar os dados: '+(cmpsR.error||dcsR.error).message);return;}
  const cmps=cmpsR.data,dcs=dcsR.data,aud=audR.data,usrs=usrsR.data;
  companies=cmps.map(c=>({id:c.id,nome:c.nome,nuit:c.nuit,cont:c.cont,loc:c.loc}));
  docs=dcs.map(d=>({id:d.id,emp:d.empresa_id,tipo:d.tipo,num:d.num,ent:d.ent,emi:d.emi,val:d.val,per:d.per,valor:d.valor,resp:d.resp,loc:d.loc,obs:d.obs,regime:d.regime,anexo:d.anexo?{nome:d.anexo.split('/').pop(),url:pubUrl(d.anexo)}:null,hist:(d.renewals||[]).slice().sort((a,b)=>(a.d<b.d?-1:1)).map(r=>({d:r.d,v:r.v,n:r.n,anexo:r.anexo?{nome:r.anexo.split('/').pop(),url:pubUrl(r.anexo)}:null}))}));
  if(aud&&aud.length){audit=aud.slice().reverse().map(a=>({q:a.quem,p:a.papel,a:a.acao,o:a.detalhe,w:a.created_at}));}
  if(usrs&&usrs.length){users=usrs.map(u=>({id:u.id,nome:u.nome,user:u.email,role:u.role}));}
  fillSel();render();
  console.log('MIP DOCUMENTOS: ligado à base de dados.');
 }catch(e){console.error('MIP: falha ao carregar os dados.',e);alert('⚠️ Falha ao carregar os dados. Verifique a ligação.');}
}
const MESES=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const CAT=t=>(/TAE|Letreiro|Resíduos|Predial|Publicidade/.test(t)?['Municipal','cm']:/INSS|IVA|IRPC|IRPS|NUIT|Trabalho|Estrangeir|Saúde|Aptidão/.test(t)?['Fiscal / Laboral','cf']:['Institucional','ci']);
const today=new Date(); today.setHours(0,0,0,0);
function hoje(){const t=new Date();t.setHours(0,0,0,0);return t;}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function safeName(n){return String(n||'anexo').replace(/[^\w.\-À-ÿ]+/g,'_').replace(/^\.+|\.+$/g,'').slice(0,80)||'anexo';}

// Os dados só são carregados depois da autenticação.
let companies=[];
let docs=[];

let filEmp='all', calM=today.getMonth(), calY=today.getFullYear(), renId=null, dtlId=null, lastTab='dash';

function estado(d,tipo){const v=new Date(d+'T00:00:00');if(!d||isNaN(v.getTime()))return{k:'yellow',t:'Sem data',dias:0};const dias=Math.round((v-hoje())/86400000);
 const e=/Estrangeir/.test(tipo||'');
 const crit=e?30:15,att=e?90:30;
 if(dias<0)return{k:'red',t:'Expirado',dias};
 if(dias<=crit)return{k:'orange',t:'Crítico',dias};
 if(dias<=att)return{k:'yellow',t:'Atenção',dias};
 return{k:'green',t:'OK',dias};}
const fmt=v=>{const n=Number(v);return isNaN(n)?'—':n.toLocaleString('pt-PT',{minimumFractionDigits:2})+' MZN';};
const dmy=d=>{if(!d)return '—';const x=new Date(d+'T00:00:00');if(isNaN(x.getTime()))return '—';return x.getDate()+' '+MESES[x.getMonth()].slice(0,3)+' '+x.getFullYear();};
const empNome=id=>{const c=companies.find(x=>x.id==id);return c?c.nome:'—';};
function fmtD(x){return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');}
function calcVenc(d,base){
 const ref=(base&&!isNaN(new Date(base+'T00:00:00').getTime()))?new Date(base+'T00:00:00'):hoje();
 if(/IVA/.test(d.tipo)){const nv=new Date(ref.getFullYear(),ref.getMonth()+1,1);
  if(d.regime&&d.regime.indexOf('Crédito')>-1)return fmtD(new Date(nv.getFullYear(),nv.getMonth(),15));
  return fmtD(new Date(nv.getFullYear(),nv.getMonth()+1,0));}
 if(/IRPC/.test(d.tipo)){const yy=ref.getFullYear();
  const cands=[new Date(yy,3,30),new Date(yy,6,31),new Date(yy,9,30),new Date(yy,0,31)];
  for(const c of cands){if(c>ref)return fmtD(c);}
  return fmtD(new Date(yy+1,0,31));}
 let nv=new Date(d.val);if(isNaN(nv.getTime()))nv=ref;if(d.per==='Mensal')nv.setMonth(nv.getMonth()+1);else if(d.per==='Trimestral')nv.setMonth(nv.getMonth()+3);else nv.setFullYear(nv.getFullYear()+1);
 if(nv<ref)nv=new Date(ref.getFullYear(),ref.getMonth()+(d.per==='Mensal'?1:d.per==='Trimestral'?3:12),ref.getDate());
 return fmtD(nv);}
var quotaWarned=false;
function save(){const ok=store.set('gd_companies',JSON.stringify(companies))&&store.set('gd_docs',JSON.stringify(docs));if(!ok&&!quotaWarned){quotaWarned=true;alert('⚠️ Armazenamento local cheio: os dados mais recentes podem não ter sido guardados neste navegador. Anexos grandes ocupam muito espaço — use a versão com base de dados.');}}
function scoped(){return filEmp==='all'?docs:docs.filter(d=>d.emp==filEmp);}
function allHist(){return docs.flatMap(d=>d.hist.map(x=>({tipo:d.tipo,emp:d.emp,...x})));}

/* ===== WHATSAPP =====
   O bot (automation/whatsapp) envia ao grupo da empresa os alertas de
   vencimento e o relatório de cada actualização. Aqui só criamos o pedido;
   o trigger da base de dados (migration 005) também o faz como rede de segurança. */
function notificarWhatsApp(tipo,doc,dados){
 if(!SB||!doc)return;
 try{
  const p=SB.from('whatsapp_pedidos').insert({
   tipo:tipo,
   documento_id:(typeof doc.id==='number')?doc.id:null,
   autor:me?me.nome:'Sistema',
   origem:'painel MIP',
   referencia:'doc:'+doc.id,
   dados:dados||{}
  });
  if(p&&typeof p.then==='function')p.then(()=>{}).catch(()=>{});
 }catch(e){console.log('MIP: pedido WhatsApp não enviado.',e);}
}

function fillSel(){const s=document.getElementById('selEmp');
 s.innerHTML='<option value="all">🏢 Todas as empresas ('+companies.length+')</option>'+companies.map(c=>'<option value="'+c.id+'">'+esc(c.nome)+'</option>').join('');
 if(filEmp!=='all'&&companies.some(c=>String(c.id)===String(filEmp)))s.value=String(filEmp);
 const f=document.getElementById('fEmp');f.innerHTML=companies.map(c=>'<option value="'+c.id+'">'+esc(c.nome)+'</option>').join('');}

function showTab(id,btn){lastTab=id;
 ['dash','docs','cal','hist','audit','rep'].forEach(t=>document.getElementById('tab-'+t).style.display=t===id?'block':'none');
 document.getElementById('tab-dtl').style.display='none';
 document.querySelectorAll('nav button').forEach(b=>b.classList.remove('active'));
 if(btn)btn.classList.add('active');render();}
function render(){fillSel();renderBanner();renderEmpInfo();renderCards();renderTable();renderCal();renderHist();renderAudit();renderReport();if(dtlId)renderDtl(dtlId);}
function renderBanner(){const exp=scoped().filter(d=>estado(d.val,d.tipo).k==='red');const b=document.getElementById('banner');
 if(exp.length){b.style.display='block';b.innerHTML='⚠️ <b>'+exp.length+' documento(s) EXPIRADO(S):</b> '+exp.map(d=>'<b>'+esc(empNome(d.emp))+'</b> — '+esc(d.tipo)+' (venceu '+Math.abs(estado(d.val).dias)+' dias atrás)').join(' · ')+' — acção urgente!';}
 else b.style.display='none';}
function renderEmpInfo(){const el=document.getElementById('empInfo');
 if(filEmp==='all'){el.innerHTML='';return;}
 const c=companies.find(x=>x.id==filEmp);if(!c){el.innerHTML='';return;}
 el.innerHTML='<div class="card" style="display:flex;gap:26px;align-items:center;flex-wrap:wrap;border-left:4px solid var(--navy);padding:18px 20px"><div style="font-size:36px">🏢</div>'+
 '<div style="flex:1;min-width:220px"><div style="font-size:17px;font-weight:700;color:var(--navy)">'+esc(c.nome)+'</div><div class="mini">Empresa seleccionada</div></div>'+
 '<div><div class="mini">NUIT</div><div style="font-weight:600;font-size:14px">'+esc(c.nuit||'—')+'</div></div>'+
 '<div><div class="mini">Localização</div><div style="font-weight:600;font-size:14px">'+esc(c.loc||'—')+'</div></div>'+
 '<div><div class="mini">Contacto</div><div style="font-weight:600;font-size:14px">'+esc(c.cont||'—')+'</div></div></div>';}
function renderCards(){const list=scoped();const st=list.map(d=>estado(d.val,d.tipo));
 const c={red:st.filter(s=>s.k==='red').length,orange:st.filter(s=>s.k==='orange').length,yellow:st.filter(s=>s.k==='yellow').length,green:st.filter(s=>s.k==='green').length};
 const prev=list.filter(d=>{const s=estado(d.val,d.tipo);return s.dias>=0&&s.dias<=30&&d.valor>0;}).reduce((a,d)=>a+Number(d.valor),0);
 document.getElementById('cards').innerHTML=
  card('🔴','Expirados / em atraso',c.red,'--red')+card('🟠','Críticos (≤15 dias)',c.orange,'--orange')+
  card('🟡','Atenção (≤30 dias)',c.yellow,'--yellow')+card('🟢','Dentro do prazo',c.green,'--green')+
  '<div class="card" style="background:#e6f7f3;border-left:4px solid var(--teal)"><span class="lbl">💰 Gastos próximos 30 dias</span><div class="num" style="color:var(--teal);font-size:20px;margin-top:10px">'+prev.toLocaleString('pt-PT')+' MZN</div></div>';
 const situ=c.red>0?'⚠️ ATENÇÃO — HÁ OBRIGAÇÕES EM ATRASO':(c.orange>0?'🔶 SOB CONTROLO, COM URGÊNCIAS PRÓXIMAS':'🟢 SITUAÇÃO GERAL: CONTROLADO');
 document.getElementById('risk').style.borderLeftColor=c.red>0?'var(--red)':(c.orange>0?'var(--orange)':(c.yellow>0?'var(--yellow)':'var(--green)'));
 const lista=list.filter(d=>estado(d.val,d.tipo).k!=='green').sort((a,b)=>a.val<b.val?-1:1)
  .map(d=>{const s=estado(d.val,d.tipo);return '<li><span class="dot '+s.k+'"></span><b>'+esc(empNome(d.emp))+'</b> · '+esc(d.tipo)+' — '+(s.dias<0?'venceu há '+Math.abs(s.dias)+' dias':'vence em '+s.dias+' dias ('+dmy(d.val)+')')+'</li>';}).join('');
 document.getElementById('risk').innerHTML='<h2>🛡️ Painel de risco</h2><div class="okline">'+situ+'</div><ul>'+(lista||'<li>Sem pendências. ✅</li>')+'</ul>';}
function card(ico,lbl,n,css){const tints={'--red':'#fdecec','--orange':'#fdf1e7','--yellow':'#fdf6e0','--green':'#e9f9ef','--teal':'#e6f7f3'};
 return '<div class="card" style="background:'+(tints[css]||'#ffffff')+';border-left:4px solid var('+css+')"><span class="lbl">'+ico+' '+lbl+'</span><div class="num" style="color:var('+css+')">'+n+'</div></div>';}

function renderTable(){
 const q=(document.getElementById('q').value||'').toLowerCase(),fc=document.getElementById('fCat').value,fs=document.getElementById('fSt').value;
 const rows=scoped().filter(d=>{
  const s=estado(d.val,d.tipo),[cn]=CAT(d.tipo);
  if(fc&&cn!==fc)return false;if(fs&&s.k!==fs)return false;
  if(q&&!(d.tipo+' '+(d.num||'')+' '+(d.ent||'')+' '+(d.resp||'')+' '+empNome(d.emp)).toLowerCase().includes(q))return false;
  return true;}).sort((a,b)=>a.val<b.val?-1:1).map(d=>{
  const s=estado(d.val,d.tipo),[cn,cc]=CAT(d.tipo);
  return '<tr onclick="openDtl('+d.id+')"><td><b>'+esc(d.tipo)+'</b><div class="mini">'+esc(d.num||'')+(d.loc?' · 📍 '+esc(d.loc):'')+'</div></td>'+
  '<td>'+esc(empNome(d.emp))+'</td><td><span class="badge '+cc+'">'+cn+'</span></td>'+
  '<td>'+dmy(d.val)+'<div class="mini">'+(s.dias<0?'há '+Math.abs(s.dias)+' dias':'em '+s.dias+' dias')+'</div></td>'+
  '<td><span class="badge b-'+s.k+'">'+s.t+'</span></td><td>'+fmt(d.valor)+'</td>'+
  '<td>'+(d.anexo?'<a class="att" onclick="event.stopPropagation();baixarDoc('+d.id+')">📎 '+esc(d.anexo.nome)+'</a>':'<span class="mini">—</span>')+'</td></tr>';}).join('');
 document.getElementById('tbody').innerHTML=rows||'<tr><td colspan="7" class="empty">Nenhum documento encontrado.</td></tr>';}

function renderCal(){document.getElementById('calTitle').textContent=MESES[calM]+' '+calY;
 const first=new Date(calY,calM,1).getDay(),dim=new Date(calY,calM+1,0).getDate();
 let h=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(d=>'<div class="dh">'+d+'</div>').join('');
 for(let i=0;i<first;i++)h+='<div class="day empty"></div>';
 for(let d=1;d<=dim;d++){
  const ds=calY+'-'+String(calM+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
  const items=scoped().filter(x=>x.val===ds);
  h+='<div class="day"><div class="dn">'+d+'</div>'+items.map(x=>{const[cn,cc]=CAT(x.tipo);return '<span class="chip '+cc+'" title="'+esc(x.tipo)+'">'+esc(empNome(x.emp).split(' ')[0])+' · '+esc(x.tipo.split(' ').slice(0,2).join(' '))+'</span>';}).join('')+'</div>';}
 document.getElementById('cal').innerHTML=h;}
function chgMonth(n){calM+=n;if(calM<0){calM=11;calY--;}if(calM>11){calM=0;calY++;}renderCal();}

function renderHist(){const ano=hoje().getFullYear();const hh=scoped().flatMap(d=>d.hist.map(x=>({tipo:d.tipo,emp:d.emp,...x})));
 const custos={};hh.forEach(x=>{if(new Date(x.d).getFullYear()===ano&&x.v>0)custos[x.tipo]=(custos[x.tipo]||0)+Number(x.v);});
 const total=Object.values(custos).reduce((a,b)=>a+b,0);
 const prev=scoped().filter(d=>{const s=estado(d.val,d.tipo);return s.dias>=0&&s.dias<=30&&d.valor>0;}).reduce((a,d)=>a+Number(d.valor),0);
 document.getElementById('costCards').innerHTML=
  '<div class="card"><span class="lbl">💰 Total pago em '+ano+' ('+(filEmp==='all'?'todas':esc(empNome(filEmp)))+')</span><div class="num" style="color:var(--teal)">'+total.toLocaleString('pt-PT')+' MZN</div></div>'+
  '<div class="card"><span class="lbl">📆 Previsão próximos 30 dias</span><div class="num" style="color:var(--orange)">'+prev.toLocaleString('pt-PT')+' MZN</div></div>'+
  '<div class="card"><span class="lbl">🧾 Registos de histórico</span><div class="num">'+hh.length+'</div></div>'+
  '<div class="card"><span class="lbl">📄 Documentos activos</span><div class="num">'+scoped().length+'</div></div>';
 document.getElementById('histList').innerHTML=hh.slice().reverse().map(x=>
  '<div class="hist-item"><span>🧾 <b>'+esc(empNome(x.emp))+'</b> · '+esc(x.tipo)+' — '+esc(x.n||'Renovação')+'</span><span>'+dmy(x.d)+' · <b>'+fmt(x.v)+'</b>'+(x.anexo?' · <a class="att" href="'+esc(x.anexo.url)+'" download="'+esc(x.anexo.nome)+'">📎 baixar</a>':'')+'</span></div>').join('')||'<div class="empty">Sem histórico.</div>';}

function renderAudit(){document.getElementById('auditList').innerHTML=audit.slice().reverse().map(x=>{
 const d=new Date(x.w);const stamp=d.getDate()+' '+MESES[d.getMonth()]+' '+d.getFullYear()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
 return '<div class="hist-item"><span><b>'+esc(x.q)+'</b> <span class="mini">('+esc(x.p)+')</span> — '+esc(x.a)+(x.o?' · '+esc(x.o):'')+'</span><span class="mini">'+stamp+'</span></div>';}).join('')||'<div class="empty">Sem actividade registada.</div>';}

function resumoTexto(){const escopo=filEmp==='all'?'Todas as empresas':empNome(filEmp);
 const list=scoped();const cnt={red:0,orange:0,yellow:0,green:0};
 list.forEach(d=>cnt[estado(d.val,d.tipo).k]++);
 const prev=list.filter(d=>{const s=estado(d.val,d.tipo);return s.dias>=0&&s.dias<=30&&d.valor>0;}).reduce((a,d)=>a+Number(d.valor),0);
 const pend=list.filter(d=>estado(d.val,d.tipo).k!=='green').sort((a,b)=>a.val<b.val?-1:1);
 const linhas=['🛡️ *MIP DOCUMENTOS — ESTADO DOS DOCUMENTOS*','_'+escopo+' · '+dmy(fmtD(today))+'_\n',
  '🔴 Expirados / em atraso\n*'+cnt.red+'*','',
  '🟠 Críticos (≤15 dias)\n*'+cnt.orange+'*','',
  '🟡 Atenção (≤30 dias)\n*'+cnt.yellow+'*','',
  '🟢 Dentro do prazo\n*'+cnt.green+'*','',
  '💰 A pagar nos próximos 30 dias: *'+prev.toLocaleString('pt-PT')+' MZN*'];
 if(pend.length){linhas.push('','*Documentos pendentes ('+pend.length+'):*');pend.slice(0,15).forEach(d=>{const s=estado(d.val,d.tipo);linhas.push('• '+empNome(d.emp)+' · '+d.tipo+' — '+(s.dias<0?'venceu há '+Math.abs(s.dias)+' dias':'vence em '+s.dias+' dias')+' ('+dmy(d.val)+')');});}
 return linhas.join('\n');}
function copiarTexto(t){if(navigator.clipboard&&navigator.clipboard.writeText)return navigator.clipboard.writeText(t);
 const a=document.createElement('textarea');a.value=t;document.body.appendChild(a);a.select();try{document.execCommand('copy')}catch(e){}a.remove();return Promise.resolve();}
function copiarResumo(){copiarTexto(resumoTexto()).then(()=>alert('✅ Resumo copiado. Pode colar no grupo de WhatsApp.'));}

function renderReport(){
 const list=scoped().slice().sort((a,b)=>a.val<b.val?-1:1);
 const cnt={red:0,orange:0,yellow:0,green:0};
 list.forEach(d=>cnt[estado(d.val,d.tipo).k]++);
 const prev=list.filter(d=>{const s=estado(d.val,d.tipo);return s.dias>=0&&s.dias<=30&&d.valor>0;}).reduce((a,d)=>a+Number(d.valor),0);
 const titulo=filEmp==='all'?'Todas as empresas':empNome(filEmp);
 document.getElementById('repScope').textContent='Âmbito: '+titulo;
 const grupos=[{k:'red',t:'🔴 EM ATRASO — acção imediata'},{k:'orange',t:'🟠 URGENTE — vencem em menos de 15 dias (30 para estrangeiros)'},{k:'yellow',t:'🟡 EM ATENÇÃO — vencem em menos de 30 dias (90 para estrangeiros)'},{k:'green',t:'🟢 EM DIA — dentro do prazo'}];
 let h='<div class="card" style="margin-bottom:14px"><h2 style="font-size:17px;color:var(--navy)">📋 MIP DOCUMENTOS — Relatório de Estado</h2>';
 h+='<div class="mini" style="margin-top:6px">Emitido em '+dmy(fmtD(today))+' por '+esc(me?me.nome:'—')+' · Âmbito: <b>'+esc(titulo)+'</b></div>';
 h+='<div style="display:flex;gap:22px;margin-top:12px;flex-wrap:wrap;font-size:14px"><span>🔴 <b>'+cnt.red+'</b> em atraso</span><span>🟠 <b>'+cnt.orange+'</b> urgentes</span><span>🟡 <b>'+cnt.yellow+'</b> em atenção</span><span>🟢 <b>'+cnt.green+'</b> em dia</span><span>💰 <b>'+prev.toLocaleString('pt-PT')+' MZN</b> a pagar em 30 dias</span></div></div>';
 grupos.forEach(g=>{
  const items=list.filter(d=>estado(d.val,d.tipo).k===g.k);
  h+='<div class="tblwrap" style="margin-bottom:14px"><table><thead><tr><th colspan="4" style="font-size:12px;color:var(--navy)">'+g.t+' ('+items.length+')</th></tr><tr><th>Documento</th><th>Empresa</th><th>Vencimento</th><th>Valor</th></tr></thead><tbody>';
  h+=items.map(d=>{const s=estado(d.val,d.tipo);return '<tr><td><b>'+esc(d.tipo)+'</b><div class="mini">'+esc(d.num||'')+'</div></td><td>'+esc(empNome(d.emp))+'</td><td>'+dmy(d.val)+'<div class="mini">'+(s.dias<0?Math.abs(s.dias)+' dias em atraso':'faltam '+s.dias+' dias')+'</div></td><td>'+fmt(d.valor)+'</td></tr>';}).join('');
  h+=items.length?'':'<tr><td colspan="4" class="empty">Nenhum documento neste estado.</td></tr>';
  h+='</tbody></table></div>';});
 document.getElementById('repBox').innerHTML=h;}

/* ===== DETALHE ===== */
function openDtl(id){if(!docs.some(x=>x.id==id))return;dtlId=id;renderDtl(id);
 ['dash','docs','cal','hist','audit','rep'].forEach(t=>document.getElementById('tab-'+t).style.display='none');
 document.getElementById('tab-dtl').style.display='block';
 document.querySelectorAll('nav button').forEach(b=>b.classList.remove('active'));}
function renderDtl(id){const d=docs.find(x=>x.id==id);if(!d){document.getElementById('tab-dtl').style.display='none';return;}
 const s=estado(d.val,d.tipo),[cn,cc]=CAT(d.tipo);
 document.getElementById('dtlBox').innerHTML=
 '<span class="back" onclick="goBack()">← Voltar à lista</span><div class="dtl">'+
 '<span class="badge '+cc+'">'+cn+'</span> <span class="badge b-'+s.k+'">'+s.t+(s.dias<0?' ('+Math.abs(s.dias)+' dias em atraso)':' — faltam '+s.dias+' dias')+'</span>'+
 '<h2 style="margin-top:10px">'+esc(d.tipo)+'</h2><div class="mini">'+esc(empNome(d.emp))+(d.num?' · '+esc(d.num):'')+'</div>'+
 '<div class="dgrid">'+
 fg('Empresa / Cliente',empNome(d.emp))+fg('Entidade emissora',d.ent||'—')+fg('Emitido em',d.emi?dmy(d.emi):'—')+
 fg('Válido até',dmy(d.val))+fg('Periodicidade',d.per||'—')+fg('Valor',fmt(d.valor))+
 fg('Responsável',d.resp||'—')+fg('Local físico do original',d.loc||'—')+fg('Observações',d.obs||'—')+'</div>'+
 '<div style="margin-bottom:16px">'+(d.anexo?'<a class="att" href="'+esc(d.anexo.url)+'" download="'+esc(d.anexo.nome)+'">📎 Documento actual: '+esc(d.anexo.nome)+' (clique para baixar)</a>':'<span class="mini">Sem anexo no documento actual</span>')+'</div>'+
 '<div style="display:flex;gap:10px;margin-bottom:20px;flex-wrap:wrap"><button class="btn btn-p" onclick="openRen('+d.id+')">🔄 Renovar / Registar pagamento</button><button class="btn btn-o" onclick="goBack()">Voltar</button>'+(isGestor()?'<button class="btn btn-o" style="color:#fca5a5;border-color:#7f1d1d" onclick="delDoc('+d.id+')">🗑 Apagar documento</button>':'<span class="mini" style="align-self:center">🔒 Apagar: apenas gestores</span>')+'</div>'+
 '<h3 style="font-size:14px;margin-bottom:10px">🧾 Histórico completo ('+d.hist.length+' registos)</h3>'+
 (d.hist.slice().reverse().map((x,i)=>'<div class="hist-item"><span><b>'+dmy(x.d)+'</b> — '+esc(x.n||'Renovação')+'</span><span>'+fmt(x.v)+(x.anexo?' · <a class="att" href="'+esc(x.anexo.url)+'" download="'+esc(x.anexo.nome)+'">📎 baixar anexo</a>':'')+'</span></div>').join('')||'<div class="mini">Sem histórico.</div>')+'</div>';}
function fg(l,v){return '<div class="fg"><label>'+l+'</label><div style="font-size:13.5px">'+esc(v)+'</div></div>';}
function goBack(){dtlId=null;const t=lastTab==='dtl'?'docs':lastTab;showTab(t,document.getElementById('nav-'+t));}

async function delDoc(id){if(!isGestor()){alert('⚠️ Apenas utilizadores GESTORES podem apagar informação.');return;}
 if(!confirm('Apagar definitivamente este documento e todo o seu histórico?'))return;
 const d=docs.find(x=>x.id==id);if(!d)return;
 if(SB){const{error}=await SB.from('documents').delete().eq('id',id);if(error){alert('⚠️ Falha ao apagar na nuvem: '+error.message+'. Nada foi apagado.');return;}}
 logAc('Apagou documento',empNome(d.emp)+' — '+d.tipo);
 docs=docs.filter(x=>x.id!=id);save();
 if(dtlId==id){dtlId=null;goBack();}else render();}

/* ===== ANEXOS ===== */
function pickFile(inp,boxId){const box=document.getElementById(boxId);
 if(!inp.files||!inp.files[0]){box.className='filebox';box.textContent='📎 Clique para anexar o comprovativo';inp._data=null;return;}
 const f=inp.files[0];
 if(f.size>2*1024*1024){alert('⚠️ Ficheiro demasiado grande (máx. 2 MB). Comprima a imagem ou use PDF menor.');inp.value='';return;}
 if(['application/pdf','image/jpeg','image/png'].indexOf(f.type)===-1){alert('⚠️ Tipo de ficheiro não permitido (apenas PDF, JPG ou PNG).');inp.value='';return;}
 const r=new FileReader();
 r.onload=e=>{inp._data={nome:f.name,url:e.target.result};box.className='filebox ok';box.textContent='✅ '+f.name+' ('+Math.round(f.size/1024)+' KB) pronto para guardar';};
 r.readAsDataURL(f);}
function baixarDoc(id){const d=docs.find(x=>x.id==id);if(d&&d.anexo)dl(d.anexo);}
function dl(a){const link=document.createElement('a');link.href=a.url;link.download=a.nome;if(!/^data:/.test(a.url)){link.target='_blank';link.rel='noopener';}document.body.appendChild(link);link.click();link.remove();}

/* ===== MODAIS ===== */
function showM(id){document.getElementById(id).style.display='flex';}
function closeM(id){document.getElementById(id).style.display='none';}
function openAdd(){['fNum','fEnt','fEmi','fVal','fValor','fResp','fLoc','fObs'].forEach(id=>document.getElementById(id).value='');document.getElementById('fTipo').selectedIndex=0;document.getElementById('fPer').value='Anual';document.getElementById('fRegime').value='';const ff=document.getElementById('fFile');ff.value='';ff._data=null;const fb=document.getElementById('fBox');fb.className='filebox';fb.textContent='📎 Clique para anexar o comprovativo físico digitalizado';document.getElementById('fEmi').valueAsDate=today;showM('mAdd');}
function openRen(id){const d=docs.find(x=>x.id==id);if(!d){alert('Documento não encontrado.');return;}renId=id;
 document.getElementById('renInfo').innerHTML='<b>'+esc(empNome(d.emp))+'</b> — <b>'+esc(d.tipo)+'</b>'+(d.num?' ('+esc(d.num)+')':'')+' — vencimento actual: <b>'+dmy(d.val)+'</b> ('+esc(estado(d.val,d.tipo).t)+')';
 document.getElementById('rData').valueAsDate=today;
 document.getElementById('rVenc').value=calcVenc(d,fmtD(today));
 document.getElementById('rValor').value=d.valor||'';const rf=document.getElementById('rFile');rf.value='';rf._data=null;const rb=document.getElementById('rBox');rb.className='filebox';rb.textContent='📎 Clique para anexar o novo comprovativo';document.getElementById('rNota').value='';showM('mRen');}

async function saveAdd(){
 const tipo=fTipo.value,val=fVal.value,att=fFile._data;
 if(!val){alert('⚠️ Indique a data de validade / próximo pagamento.');return;}
 if(!att){alert('⚠️ É OBRIGATÓRIO anexar o documento físico digitalizado (PDF ou imagem).');return;}
 if(!fEmp.value){alert('⚠️ Crie primeiro uma empresa (botão 🏢 Empresas).');return;}
 const novo={id:Date.now(),emp:Number(fEmp.value),tipo,num:fNum.value,ent:fEnt.value,emi:fEmi.value,val:val,per:fPer.value,valor:Number(fValor.value)||0,resp:fResp.value,loc:fLoc.value,obs:fObs.value,regime:fRegime.value,anexo:att,hist:[]};
 if(/IVA|IRPC/.test(tipo)&&fRegime.value)novo.val=calcVenc(novo,novo.emi||fmtD(today));
 docs.push(novo);
 if(SB){try{const path='doc_'+novo.id+'_'+safeName(att.nome);const up=await SB.storage.from('documentos').upload(path,dataURLtoFile(att.url,att.nome));if(up.error)throw up.error;const{data,error}=await SB.from('documents').insert({empresa_id:novo.emp,tipo:novo.tipo,num:novo.num,ent:novo.ent,emi:novo.emi||null,val:novo.val,per:novo.per,valor:novo.valor,resp:novo.resp,loc:novo.loc,obs:novo.obs,regime:novo.regime,anexo:path}).select();if(error)throw error;if(data&&data[0])novo.id=data[0].id;novo.anexo={nome:att.nome,url:pubUrl(path)};}catch(e){console.log(e);alert('⚠️ Documento guardado apenas neste navegador: falha ao gravar na nuvem ('+(e.message||e)+'). Verifique a ligação e tente novamente.');}}
 save();logAc('Registou documento',empNome(novo.emp)+' — '+novo.tipo);notificarWhatsApp('documento_criado',novo,{tipo_documento:novo.tipo,vencimento:novo.val,valor:novo.valor,entidade:novo.ent,anexo:novo.anexo?novo.anexo.nome:''});closeM('mAdd');render();alert('✅ Documento registado com anexo.');}

async function saveRen(){
 const d=docs.find(x=>x.id==renId);if(!d){alert('Documento não encontrado.');return;}const att=rFile._data;
 const dt=rData.value,vv=rVenc.value,vl=rValor.value;
 if(!dt||!vv||!vl){alert('⚠️ Preencha: data do pagamento, novo vencimento e valor pago.');return;}
 if(!att){alert('⚠️ É OBRIGATÓRIO anexar o comprovativo do pagamento.');return;}
 const anterior=d.val;const wasRed=estado(d.val,d.tipo).k==='red';
 if(wasRed&&!rNota.value.trim()){alert('⚠️ Documento EXPIRADO: justificativa obrigatória.');return;}
 const histEntry={d:dt,v:Number(vl)||0,n:rNota.value||'Renovação/pagamento',anexo:att};
 d.hist.push(histEntry);
 d.val=vv;if(vl)d.valor=Number(vl)||0;d.anexo=att;
 if(SB){try{const path='ren_'+Date.now()+'_'+safeName(att.nome);const up=await SB.storage.from('documentos').upload(path,dataURLtoFile(att.url,att.nome));if(up.error)throw up.error;const ins=await SB.from('renewals').insert({documento_id:d.id,d:dt,v:Number(vl)||0,n:rNota.value||'',anexo:path});if(ins.error)throw ins.error;const upd=await SB.from('documents').update({val:vv,valor:Number(vl)||0,anexo:path}).eq('id',d.id);if(upd.error)throw upd.error;const pub={nome:att.nome,url:pubUrl(path)};d.anexo=pub;histEntry.anexo=pub;}catch(e){console.log(e);alert('⚠️ Renovação guardada apenas neste navegador: falha ao gravar na nuvem ('+(e.message||e)+'). Verifique a ligação e tente novamente.');}}
 save();logAc('Renovou / registou pagamento',empNome(d.emp)+' — '+d.tipo);
 notificarWhatsApp('documento_renovado',d,{vencimento_anterior:anterior,vencimento_novo:d.val,valor_anterior:d.valor,valor_novo:Number(vl)||0,nota:rNota.value||'',anexo:att?att.nome:''});
 closeM('mRen');render();if(dtlId)renderDtl(dtlId);alert('✅ Renovação registada com comprovativo anexado.');}

/* ===== EMPRESAS ===== */
function openCmp(){renderCmp();showM('mCmp');}
function renderCmp(){document.getElementById('cmpList').innerHTML=companies.map(c=>{
 const n=docs.filter(d=>d.emp==c.id).length;
 return '<div class="cmp-item"><span><b>'+esc(c.nome)+'</b><div class="mini">NUIT: '+esc(c.nuit||'—')+' · '+esc(c.loc||'—')+' · '+esc(c.cont||'')+' · '+n+' documento(s)</div></span>'+
 (isGestor()?'<button class="btn btn-o" onclick="delCmp('+c.id+')">🗑</button>':'<span class="mini">🔒 só gestor</span>')+'</div>';}).join('');}
async function addCmp(){const n=cNome.value.trim();if(!n){alert('Indique o nome da empresa.');return;}
 const nova={id:Date.now(),nome:n,nuit:cNuit.value,cont:cCont.value,loc:cLoc.value};
 companies.push(nova);
 if(SB){try{const{data,error}=await SB.from('companies').insert({nome:n,nuit:cNuit.value,cont:cCont.value,loc:cLoc.value}).select();if(error)throw error;if(data&&data[0])nova.id=data[0].id;}catch(e){console.log(e);alert('⚠️ Empresa guardada apenas neste navegador: falha ao gravar na nuvem ('+(e.message||e)+').');}}
 cNome.value=cNuit.value=cCont.value=cLoc.value='';save();logAc('Adicionou empresa',n);fillSel();renderCmp();render();}
async function delCmp(id){if(!isGestor()){alert('⚠️ Apenas utilizadores GESTORES podem apagar informação.');return;}
 const empn=empNome(id);const n=docs.filter(d=>d.emp==id).length;
 if(n>0){alert('⚠️ Não é possível apagar: esta empresa tem '+n+' documento(s). Apague os documentos primeiro.');return;}
 if(!confirm('Apagar esta empresa?'))return;
 if(SB){const{error}=await SB.from('companies').delete().eq('id',id);if(error){alert('⚠️ Falha ao apagar na nuvem: '+error.message+'. Nada foi apagado.');return;}}
 companies=companies.filter(c=>c.id!=id);if(filEmp==id)filEmp='all';save();logAc('Apagou empresa',empn);fillSel();renderCmp();render();}

let users=[];
let audit=[];
let me=null;
function isGestor(){return me&&me.role==='gestor';}
function logAc(a,o){audit.push({q:me?me.nome:'Sistema',p:me?(me.role==='gestor'?'Gestor':'Operador'):'—',a:a,o:o,w:new Date().toISOString()});store.set('gd_audit',JSON.stringify(audit));dbLog(a,o);}
function whoAmI(){document.getElementById('who').innerHTML='👤 '+(me?esc(me.nome)+' · '+(me.role==='gestor'?'GESTOR':'Operador'):'');}
async function doLogin(){
 if(doLogin._busy)return;doLogin._busy=true;
 try{
 const emailV=document.getElementById('loginUser').value.trim().toLowerCase();
 const p=document.getElementById('loginPass').value;
 if(SB){
  const{data,error}=await SB.auth.signInWithPassword({email:emailV,password:p});
  if(error){alert('⚠️ Não foi possível autenticar: '+(error.message||'verifique o email e a password.'));return;}
  const{data:u,error:profileError}=await SB.from('app_users').select('id,nome,email,role').eq('auth_id',data.user.id).maybeSingle();
  if(profileError){await SB.auth.signOut();alert('⚠️ Autenticação Supabase funcionou, mas não foi possível ler o perfil. Verifique a política RLS de app_users: '+profileError.message);return;}
  if(!u){await SB.auth.signOut();alert('⚠️ Email e password válidos, mas falta associar este utilizador a um perfil em public.app_users (auth_id deve ser o UUID de Authentication → Users).');return;}
  me={id:u.id,nome:u.nome,user:emailV,role:u.role};
 }else{
  alert('⚠️ Supabase indisponível. Verifique a configuração e a ligação.');return;
 }
 try{sessionStorage.setItem('gd_user',JSON.stringify(me))}catch(e){}
 document.getElementById('loginBg').style.display='none';whoAmI();await loadFromDB();logAc('Início de sessão','');renderAudit();
 }finally{doLogin._busy=false;}}
async function logout(){try{sessionStorage.removeItem('gd_user')}catch(e){}if(SB){try{await SB.auth.signOut()}catch(e){}}location.reload();}
async function restoreSession(){if(!SB)return;try{const{data:{session}}=await SB.auth.getSession();if(!session)return;const{data:u}=await SB.from('app_users').select('id,nome,email,role').eq('auth_id',session.user.id).single();if(u){me={id:u.id,nome:u.nome,user:session.user.email,role:u.role};document.getElementById('loginBg').style.display='none';whoAmI();await loadFromDB();}}catch(e){console.error('Falha ao restaurar sessão',e);}}
document.querySelectorAll('.modal-bg').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)m.style.display='none';}));
document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.modal-bg').forEach(m=>m.style.display='none');});
fillSel();render();if(SB){restoreSession();}

// Eventos dos elementos estáticos da página.
document.querySelector('[data-bind-click="1"]').addEventListener('click', function(event){showTab('dash',this);});
document.querySelector('[data-bind-click="2"]').addEventListener('click', function(event){showTab('docs',this);});
document.querySelector('[data-bind-click="3"]').addEventListener('click', function(event){showTab('cal',this);});
document.querySelector('[data-bind-click="4"]').addEventListener('click', function(event){showTab('hist',this);});
document.querySelector('[data-bind-click="5"]').addEventListener('click', function(event){showTab('audit',this);});
document.querySelector('[data-bind-click="6"]').addEventListener('click', function(event){showTab('rep',this);});
document.querySelector('[data-bind-change="7"]').addEventListener('change', function(event){filEmp=this.value;render();});
document.querySelector('[data-bind-click="8"]').addEventListener('click', function(event){openCmp();});
document.querySelector('[data-bind-click="9"]').addEventListener('click', function(event){openAdd();});
document.querySelector('[data-bind-click="10"]').addEventListener('click', function(event){logout();});
document.querySelector('[data-bind-keydown="11"]').addEventListener('keydown', function(event){if(event.key==='Enter')doLogin();});
document.querySelector('[data-bind-keydown="12"]').addEventListener('keydown', function(event){if(event.key==='Enter')doLogin();});
document.querySelector('[data-bind-click="13"]').addEventListener('click', function(event){doLogin();});
document.querySelector('[data-bind-input="14"]').addEventListener('input', function(event){renderTable();});
document.querySelector('[data-bind-change="15"]').addEventListener('change', function(event){renderTable();});
document.querySelector('[data-bind-change="16"]').addEventListener('change', function(event){renderTable();});
document.querySelector('[data-bind-click="17"]').addEventListener('click', function(event){chgMonth(-1);});
document.querySelector('[data-bind-click="18"]').addEventListener('click', function(event){chgMonth(1);});
document.querySelector('[data-bind-click="19"]').addEventListener('click', function(event){window.print();});
document.querySelector('[data-bind-click="20"]').addEventListener('click', function(event){document.getElementById('fFile').click();});
document.querySelector('[data-bind-change="21"]').addEventListener('change', function(event){pickFile(this,'fBox');});
document.querySelector('[data-bind-click="22"]').addEventListener('click', function(event){closeM('mAdd');});
document.querySelector('[data-bind-click="23"]').addEventListener('click', function(event){saveAdd();});
document.querySelector('[data-bind-click="24"]').addEventListener('click', function(event){document.getElementById('rFile').click();});
document.querySelector('[data-bind-change="25"]').addEventListener('change', function(event){pickFile(this,'rBox');});
document.querySelector('[data-bind-click="26"]').addEventListener('click', function(event){closeM('mRen');});
document.querySelector('[data-bind-click="27"]').addEventListener('click', function(event){saveRen();});
document.querySelector('[data-bind-click="28"]').addEventListener('click', function(event){closeM('mCmp');});
document.querySelector('[data-bind-click="29"]').addEventListener('click', function(event){addCmp();});
document.querySelector('[data-bind-click="30"]').addEventListener('click', function(event){copiarResumo();});

