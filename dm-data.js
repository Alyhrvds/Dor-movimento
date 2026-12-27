'use strict';
/* Camada de dados da v11: login (Supabase Auth), leitura e gravação no Supabase.
   Mantém o mesmo formato de dados da v10 (db.students, lessons) para as telas não mudarem.
   Só usa a chave pública (publishable). A segurança vem das regras RLS do banco. */
const DM=(()=>{
 const cfg=window.DM_CONFIG||{};
 const TERMO_VERSAO='2026-12-v1';
 const hashInicial=new URLSearchParams(location.hash.replace(/^#/,''));
 const tipoLink=hashInicial.get('type');
 const state={stage:'loading',erro:'',forcada:false};
 let sb=null,user=null,role=null,ultimaCarga=0,fila=Promise.resolve();
 let snap={},snapAulas={};
 const MARCOS=['S0','S4','S8','S12'];
 const METRICAS=['dor','pior','bpi','sono','cst','at1','at2','at3'];
 const DOMINIO='alunos.dormovimento.app'; // o usuário vira um e-mail interno (o Supabase exige e-mail); a pessoa nunca o vê
 const USUARIO_OK=/^[a-z0-9._-]{3,30}$/;
 const paraEmail=v=>{v=String(v||'').trim().toLowerCase();if(!v)return '';if(v.includes('@'))return v;if(!USUARIO_OK.test(v))throw new Error('Invalid login');return v+'@'+DOMINIO;};
 const deEmail=e=>{e=String(e||'');return e.toLowerCase().endsWith('@'+DOMINIO)?e.slice(0,-(DOMINIO.length+1)):e;};
 let senhaDigitada=null;
 const n=v=>v===''||v==null||Number.isNaN(Number(v))?null:Number(v);
 const t=v=>v==null?'':String(v);
 const iso=ms=>new Date(ms).toISOString();
 const semUndef=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined&&v!==null));
 const erroAmigavel=e=>{
  if(e?.aviso)return e.aviso;
  const c=e?.code,m=e?.message||'';
  if(/senha diferente da provis/i.test(m))return m;
  if(/same password|different from the old/i.test(m))return 'Escolha uma senha diferente da atual.';
  if(/should be at least|weak/i.test(m))return 'Use uma senha com pelo menos 8 caracteres.';
  if(c==='23P01'||/exclu/i.test(m))return 'O Gabriel já tem uma aula nesse horário.';
  if(c==='42501'||/row-level security|permission/i.test(m))return 'Sem permissão para essa alteração.';
  if(semRede(e))return 'Sem conexão com a internet.';
  if(/Invalid login/i.test(m))return 'E-mail ou senha inválidos.';
  if(/Email not confirmed/i.test(m))return 'E-mail ainda não confirmado.';
  if(/rate limit|too many/i.test(m))return 'Muitas tentativas. Espere alguns minutos.';
  console.error(e);
  const det=[c,m].filter(Boolean).join(' · ').slice(0,110);
  return 'Não foi possível concluir. Tente de novo.'+(det?' ('+det+')':'');
 };
 const semRede=e=>!navigator.onLine||/fetch|network|load failed/i.test(String(e?.message||e));
 const falha=r=>{if(r.error)throw r.error;return r.data;};

 /* ---------- conversão banco → telas (formato v10) ---------- */
 function montarAlunos(d){
  const por=(lista,k='aluno_id')=>{const m={};for(const x of lista||[])(m[x[k]]??=[]).push(x);return m;};
  const av=por(d.avaliacoes),pl=por(d.plano),tr=por(d.treinos),ca=por(d.cargas),se=por(d.sessoes),ck=por(d.checkins),np=por(d.notas),co=por(d.cobrancas);
  return (d.alunos||[]).map(a=>{
   const s={id:a.id,name:a.nome,goal:a.objetivo,date:a.inicio||'',activities:a.atividades||['','',''],alerts:a.alertas,
    preferred:a.preferencias,availability:a.disponibilidade,summary:a.sintese,continuity:a.continuidade,email:deEmail(a.convite_email),
    linked:!!a.usuario_id,assessment:{},diary:{},plan:[],extraWorkouts:[],loads:[]};
   for(const r of av[a.id]||[])s.assessment[r.marco]=Object.fromEntries(METRICAS.map(k=>[k,r[k]]));
   for(const r of se[a.id]||[])s.diary[r.semana+r.sessao]=semUndef({status:r.status,replacement:r.reposicao,date:r.data,
    duration:r.duracao_min,rpe:r.rpe,before:r.dor_antes,after:r.dor_depois,response:r.resposta,notes:r.notas,aulaId:r.aula_id});
   s.plan=(pl[a.id]||[]).sort((x,y)=>x.ordem-y.ordem).map(r=>({key:r.id,session:r.sessao,id:r.exercicio_id,sets:r.series,
    dose:r.dose,load:r.resistencia,rpe:r.rpe,rest:r.pausa_s,notes:r.notas}));
   s.extraWorkouts=(tr[a.id]||[]).sort((x,y)=>y.criado_em.localeCompare(x.criado_em)).map(r=>({id:r.id,title:r.titulo,exercises:r.exercicios,notes:r.notas}));
   s.loads=(ca[a.id]||[]).sort((x,y)=>x.criado_em.localeCompare(y.criado_em)).map(r=>({id:r.id,week:r.semana,session:r.sessao,
    exercise:r.exercicio,date:r.data||'',sets:r.series,reps:r.reps,kg:r.kg,time:r.tempo_min,seconds:r.segundos,material:r.material,rpe:r.rpe,notes:r.notas}));
   s.checkIns=(ck[a.id]||[]).sort((x,y)=>y.instante.localeCompare(x.instante)).map(r=>({id:r.id,time:Date.parse(r.instante),score:r.dor,activity:r.atividade,notes:r.notas}));
   s.privateNotes=(np[a.id]||[]).sort((x,y)=>y.criado_em.localeCompare(x.criado_em)).map(r=>({id:r.id,time:Date.parse(r.criado_em),text:r.texto}));
   s.charges=(co[a.id]||[]).map(r=>semUndef({id:r.id,description:r.descricao,cents:Number(r.centavos),due:r.vencimento,paid:r.pago_em,method:r.metodo}));
   return s;
  });
 }
 function montarAulas(aulas,remarc){
  const pend={};for(const r of remarc||[])if(r.estado==='pendente')pend[r.aula_id]=r;
  return (aulas||[]).map(r=>semUndef({id:r.id,student:r.aluno_id,title:r.titulo,start:Date.parse(r.inicio),duration:r.duracao_min,
   confirmed:r.confirmada,kept:r.mantida||undefined,result:r.resultado,attendance:r.frequencia,replacement:r.reposicao,
   request:pend[r.id]?Date.parse(pend[r.id].novo_inicio):undefined,requestId:pend[r.id]?.id}));
 }

 /* ---------- conversão telas → linhas do banco (para comparar e gravar) ---------- */
 function linhas(s){
  const o={};
  o.alunos={[s.id]:{id:s.id,nome:s.name,objetivo:t(s.goal),inicio:s.date||null,atividades:[0,1,2].map(i=>t(s.activities?.[i])),
   alertas:t(s.alerts),preferencias:t(s.preferred),disponibilidade:n(s.availability)??3,sintese:t(s.summary),continuidade:t(s.continuity),convite_email:s.email?paraEmail(s.email):null}};
  o.avaliacoes={};
  for(const m of MARCOS){const v=s.assessment?.[m];if(v&&(METRICAS.some(k=>n(v[k])!=null)||snap[s.id]?.avaliacoes?.[m]))
   o.avaliacoes[m]={aluno_id:s.id,marco:m,...Object.fromEntries(METRICAS.map(k=>[k,n(v[k])]))};}
  o.sessoes={};
  for(const [k,e] of Object.entries(s.diary||{})){
   const semana=parseInt(k,10),sessao=k.slice(-1);if(!(semana>=1&&semana<=12)||!'ABC'.includes(sessao))continue;
   o.sessoes[k]={aluno_id:s.id,semana,sessao,status:['pending','done','missed','canceled'].includes(e.status)?e.status:'pending',
    reposicao:['none','due','used'].includes(e.replacement)?e.replacement:'none',data:e.date||null,duracao_min:n(e.duration),rpe:n(e.rpe),
    dor_antes:n(e.before),dor_depois:n(e.after),resposta:t(e.response),notas:t(e.notes)};}
  o.plano_itens={};
  (s.plan||[]).forEach((p,i)=>{o.plano_itens[p.key]={id:p.key,aluno_id:s.id,sessao:p.session,exercicio_id:p.id,series:n(p.sets),dose:t(p.dose),
   resistencia:t(p.load),rpe:n(p.rpe),pausa_s:n(p.rest),notas:t(p.notes),ordem:i};});
  o.treinos_avulsos={};
  for(const w of s.extraWorkouts||[])o.treinos_avulsos[w.id]={id:w.id,aluno_id:s.id,titulo:w.title,exercicios:w.exercises,notas:t(w.notes)};
  o.cargas={};
  for(const c of s.loads||[])if(c.id)o.cargas[c.id]={id:c.id,aluno_id:s.id,semana:n(c.week),sessao:c.session,exercicio:t(c.exercise),data:c.date||null,
   series:n(c.sets),reps:n(c.reps),kg:n(c.kg),tempo_min:n(c.time),segundos:n(c.seconds),material:t(c.material),rpe:n(c.rpe),notas:t(c.notes)};
  o.checkins={};
  for(const c of s.checkIns||[])if(c.id)o.checkins[c.id]={id:c.id,aluno_id:s.id,instante:iso(c.time),dor:c.score,atividade:t(c.activity),notas:t(c.notes)};
  o.notas_privadas={};
  for(const c of s.privateNotes||[])o.notas_privadas[c.id]={id:c.id,aluno_id:s.id,professor_id:user?.id,texto:c.text};
  o.cobrancas={};
  for(const c of s.charges||[])o.cobrancas[c.id]={id:c.id,aluno_id:s.id,descricao:c.description,centavos:c.cents,vencimento:c.due,pago_em:c.paid||null,metodo:c.method||null};
  return o;
 }
 const TABELAS=['alunos','avaliacoes','sessoes','plano_itens','treinos_avulsos','cargas','checkins','notas_privadas','cobrancas'];
 const CONFLITO={avaliacoes:'aluno_id,marco',sessoes:'aluno_id,semana,sessao'};
 const PROF_ONLY=new Set(['alunos','avaliacoes','sessoes','plano_itens','treinos_avulsos','cargas','notas_privadas']);
 function fotografia(){return Object.fromEntries(db.students.map(s=>[s.id,linhas(s)]));}
 const igual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

 /* ---------- leitura ---------- */
 async function carregar(){
  const prof=role==='professor';
  const q=(tab,f)=>{let r=sb.from(tab).select('*');return f?f(r):r;};
  const [alunos,avaliacoes,plano,treinos,cargas,sessoes,checkins,cobrancas,aulas,remarc,notas]=(await Promise.all([
   q('alunos',r=>r.order('nome')),q('avaliacoes'),q('plano_itens'),q('treinos_avulsos'),q('cargas'),q('sessoes'),q('checkins'),q('cobrancas'),
   q('aulas',r=>r.order('inicio')),q('remarcacoes'),prof?q('notas_privadas'):Promise.resolve({data:[]})])).map(falha);
  db.students=montarAlunos({alunos,avaliacoes,plano,treinos,cargas,sessoes,checkins,cobrancas,notas});
  lessons=montarAulas(aulas,remarc);
  try{const v=await sb.from('exercicios').select('id,video_url').not('video_url','is',null);window.DM_VIDEOS=Object.fromEntries((v.data||[]).map(r=>[r.id,r.video_url]));}catch(e){window.DM_VIDEOS=window.DM_VIDEOS||{};}
  try{const x=await sb.rpc('obter_pix');window.DM_PIX=x.data||null;}catch(e){window.DM_PIX=null;}
  if(role==='aluno')studentId=db.students[0]?.id??null;
  else if(!db.students.some(s=>s.id===selected))selected=db.students[0]?.id;
  snap=fotografia();
  snapAulas=Object.fromEntries(lessons.map(l=>[l.id,{...l}]));
  ultimaCarga=Date.now();
 }

 /* ---------- gravação ---------- */
 async function gravarAlunos(){
  const prof=role==='professor';
  if(role==='aluno'){ // pagar cobrança simulada vai por função segura (o aluno não grava direto em cobrancas)
   for(const s of db.students)for(const c of s.charges||[]){
    const antes=snap[s.id]?.cobrancas?.[c.id];
    if(c.paid&&antes&&!antes.pago_em){falha(await sb.rpc('simular_pagamento',{p_cobranca:c.id,p_metodo:c.method}));
     snap[s.id].cobrancas[c.id]={...antes,pago_em:c.paid,metodo:c.method};}
   }
  }
  for(const s of db.students){
   const novo=linhas(s),velho=snap[s.id];
   for(const tab of TABELAS){
    if(prof?false:tab!=='checkins')continue;
    const a=novo[tab],b=velho?.[tab]||{};
    const mudou=Object.entries(a).filter(([k,v])=>!igual(v,b[k]));
    const removidos=Object.keys(b).filter(k=>!(k in a));
    if(tab==='alunos'&&!velho){ // aluno novo: o professor precisa dele antes dos filhos
     const r=a[s.id];falha(await sb.from('alunos').insert({...r,professor_id:user.id}));continue;}
    if(mudou.length){
     const rows=mudou.map(([,v])=>v);
     if(tab==='checkins')falha(await sb.from(tab).insert(rows));
     else if(tab==='alunos')falha(await sb.from(tab).update(rows[0]).eq('id',s.id));
     else falha(await sb.from(tab).upsert(rows,CONFLITO[tab]?{onConflict:CONFLITO[tab]}:undefined));
    }
    if(removidos.length&&prof&&tab!=='alunos'&&tab!=='avaliacoes'&&tab!=='sessoes'){
     const ids=removidos.map(k=>b[k].id);falha(await sb.from(tab).delete().in('id',ids));}
   }
   snap[s.id]=novo;
  }
 }
 async function gravarAulas(){
  const prof=role==='professor';
  for(const l of lessons){
   const p=snapAulas[l.id];
   if(!p){
    if(prof)falha(await sb.from('aulas').insert({id:l.id,aluno_id:l.student,professor_id:user.id,titulo:l.title,inicio:iso(l.start),duracao_min:l.duration,confirmada:!!l.confirmed}));
    continue;}
   if(prof){
    if(p.request&&!l.request&&p.requestId){
     falha(await sb.rpc('decidir_remarcacao',{p_remarcacao:p.requestId,p_aceitar:l.start!==p.start}));
     if(l.attendance!==p.attendance){falha(await sb.from('aulas').update({frequencia:l.attendance??null,reposicao:l.replacement||'none'}).eq('id',l.id));}
     continue;}
    const campos=x=>({titulo:x.title,inicio:iso(x.start),duracao_min:x.duration,confirmada:!!x.confirmed,mantida:!!x.kept,
     resultado:x.result??null,frequencia:x.attendance??null,reposicao:x.replacement||'none'});
    if(!igual(campos(l),campos(p)))falha(await sb.from('aulas').update(campos(l)).eq('id',l.id));
   }else{
    if(!p.confirmed&&l.confirmed)falha(await sb.rpc('confirmar_aula',{p_aula:l.id}));
    if(l.request&&l.request!==p.request)falha(await sb.rpc('solicitar_remarcacao',{p_aula:l.id,p_novo_inicio:iso(l.request)}));
   }
  }
 }
 function enfileirar(tarefa,msgOk){
  fila=fila.then(async()=>{
   try{await tarefa();if(msgOk)notify(msgOk);}
   catch(e){
   console.error(e);
   if(semRede(e)){notify('Sem conexão. Sua alteração ainda não foi salva; ela será enviada quando a internet voltar.');return;}
   notify(erroAmigavel(e),15000);try{await carregar();}catch{}render();}
  });
  return fila;
 }
 async function msgFuncao(e){let st='';try{st=e.context?.status||'';const j=await e.context.clone().json();if(j?.erro)return j.erro;const m=j?.message||j?.msg||j?.error;if(m)return 'Falha na função ('+st+'): '+m;}catch{}return st?'Falha na função (código '+st+'). Veja os Logs da função no Supabase.':null;}
 const definirAcesso=(id,senha)=>{ if(!sb)return Promise.resolve();
  return enfileirar(async()=>{
   const r=await sb.rpc('definir_acesso_aluno',{p_aluno:id,p_senha:senha});
   if(r.error){notify(r.error.message||erroAmigavel(r.error),20000);await carregar();render();return;}
   await carregar();render();notify(r.data==='redefinida'?'Nova senha provisória definida. Passe ao aluno.':'Acesso criado. Passe o e-mail e a senha provisória ao aluno.');
  });};
 const criarProfessor=(email,senha)=>{ if(!sb)return Promise.resolve();
  return enfileirar(async()=>{
   const r=await sb.rpc('criar_professor',{p_email:email,p_senha:senha});
   if(r.error){notify(r.error.message||erroAmigavel(r.error),20000);return;}
   notify('Professor adicionado. Passe o e-mail e a senha provisória a ele.');if(window.atualizarEquipe)await window.atualizarEquipe();
  });};
 const listarProfessores=async()=>falha(await sb.rpc('listar_professores'));
 const removerProfessor=id=>{ if(!sb)return Promise.resolve();
  return enfileirar(async()=>{falha(await sb.rpc('remover_professor',{p_id:id}));if(window.atualizarEquipe)await window.atualizarEquipe();},'Professor removido.');};
 const apagarAluno=id=>{ if(!sb)return Promise.resolve();
  return enfileirar(async()=>{falha(await sb.rpc('apagar_aluno',{p_aluno:id}));delete snap[id];await carregar();render();},'Aluno apagado.');};
 const salvarPix=(chave,nome,cidade)=>{ if(!sb)return Promise.resolve();
  return enfileirar(async()=>{falha(await sb.rpc('salvar_pix',{p_chave:chave,p_nome:nome,p_cidade:cidade}));window.DM_PIX={chave,nome,cidade};render();},'Pix salvo.');};
 const definirVideo=(id,url)=>{ if(!sb)return Promise.resolve();
  return enfileirar(async()=>{falha(await sb.rpc('definir_video_exercicio',{p_id:id,p_url:url}));const u=String(url||'').trim();window.DM_VIDEOS=window.DM_VIDEOS||{};if(u)window.DM_VIDEOS[id]=u;else delete window.DM_VIDEOS[id];render();},url&&String(url).trim()?'Vídeo salvo.':'Vídeo removido.');};
 const sync=msg=>enfileirar(async()=>{await gravarAlunos();},msg);
 const syncAulas=msg=>enfileirar(async()=>{await gravarAulas();await carregar();render();},msg);

 /* ---------- sessão, termo e entrada ---------- */
 async function depoisDeEntrar(){
  const {data:{user:u}}=await sb.auth.getUser();
  user=u;
  const p=falha(await sb.from('perfis').select('papel,senha_provisoria').eq('id',u.id).single());
  role=p.papel;
  if(p.senha_provisoria){state.stage='senha';state.forcada=true;render();return;}
  const ok=falha(await sb.from('consentimentos').select('id').eq('usuario_id',u.id).eq('versao_termo',TERMO_VERSAO).limit(1));
  if(role==='aluno'&&!ok.length){state.stage='termo';render();return;}
  await carregar();
  auth=role;
  state.stage='pronto';
  const destino=location.hash.startsWith('#'+role+'/')?location.hash:'#'+role+'/visao';
  if(location.hash!==destino)location.hash=destino;
  render(true);
 }
 async function iniciar(){
  if(!cfg.supabaseUrl||!cfg.supabaseKey||!window.supabase){state.stage='pronto';render();return;}
  sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'dm-auth'}});
  sb.auth.onAuthStateChange((ev)=>{
   if(ev==='PASSWORD_RECOVERY'){state.stage='senha';render();}
   if(ev==='SIGNED_OUT'&&state.stage==='pronto'){limpar();render();}
  });
  if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost'))navigator.serviceWorker.register('sw.js').catch(()=>{});
  render();
  try{
   const limite=new Promise((_,rej)=>setTimeout(()=>rej(new Error('tempo esgotado ao abrir a sessão')),8000));
   const {data:{session}}=await Promise.race([sb.auth.getSession(),limite]);
   if(tipoLink==='invite'||tipoLink==='recovery'){state.stage='senha';render();return;}
   if(session)await Promise.race([depoisDeEntrar(),new Promise((_,rej)=>setTimeout(()=>rej(new Error('tempo esgotado ao carregar os dados')),15000))]);else{state.stage='pronto';render();}
  }catch(e){console.error(e);try{localStorage.removeItem('dm-auth');}catch{}limpar();state.stage='pronto';render();notify('Não foi possível abrir a sessão. Entre de novo.');}
 }
 function limpar(){state.forcada=false;senhaDigitada=null;user=null;role=null;auth=null;studentId=null;db.students=[];lessons=[];snap={};snapAulas={};}
 async function entrar(email,senha,area){
  const r=await sb.auth.signInWithPassword({email:paraEmail(email),password:senha});
  if(r.error)throw r.error;
  if(area){ // cada login só vale na sua própria área
   const pp=await sb.from('perfis').select('papel').eq('id',r.data.user.id).maybeSingle();
   const papel=pp.data?.papel;
   if(papel&&papel!==area){
    try{await sb.auth.signOut();}catch{}limpar();
    const e=new Error('area errada');
    e.aviso=papel==='professor'?'Esse login é de professor e não pertence à área do aluno. Use a aba Professor.':'Esse login é de aluno e não pertence à área do professor. Use a aba Aluno.';
    throw e;
   }
  }
  senhaDigitada=senha;
  await depoisDeEntrar();
 }
 async function sair(destino){try{await sb.auth.signOut();}catch{}limpar();state.stage='pronto';location.hash=destino||'';render(true);}
 async function definirSenha(senha){
  if(state.forcada&&senhaDigitada&&senha===senhaDigitada)throw new Error('Escolha uma senha diferente da provisória.');
  falha(await sb.auth.updateUser({password:senha}));
  if(state.forcada){falha(await sb.rpc('concluir_primeiro_acesso'));state.forcada=false;}
  senhaDigitada=null;
  await depoisDeEntrar();
 }
 async function aceitarTermo(){
  falha(await sb.from('consentimentos').insert({usuario_id:user.id,versao_termo:TERMO_VERSAO}));
  await depoisDeEntrar();
 }
 async function excluirConta(){
  falha(await sb.rpc('excluir_minha_conta'));
  await sair();
 }
 async function recarregarSeVelho(){
  if(state.stage!=='pronto'||!user||Date.now()-ultimaCarga<60000||dialog.open)return;
  try{await fila;await carregar();render();}catch{}
 }
 window.addEventListener('online',()=>{if(state.stage==='pronto'&&user){sync();syncAulas();}});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recarregarSeVelho();});

 /* ---------- telas novas (mesmo visual da v10) ---------- */
 const TERMO=`<p>Este termo explica como seus dados são usados no programa <b>Dor &amp; Movimento</b>.</p>
 <p><b>Quem cuida dos dados.</b> O educador físico Gabriel Rodrigues Oliveira decide como os dados são usados (controlador). A plataforma é mantida tecnicamente por Alice Rodrigues Vieira (operadora).</p>
 <p><b>Quais dados.</b> Nome, e-mail, objetivo, queixas de dor, alertas de saúde, avaliações, treinos, presença, registros de dor e cobranças. Dados sobre dor e saúde são <b>dados sensíveis</b> pela LGPD.</p>
 <p><b>Para quê.</b> Somente para montar e acompanhar o seu treino e a sua evolução. Não vendemos nem compartilhamos seus dados com terceiros para propaganda.</p>
 <p><b>Quem vê.</b> Você e o Gabriel. As anotações internas do Gabriel ficam só com ele. Os dados ficam em servidores de nuvem (Supabase), com acesso protegido por login.</p>
 <p><b>Seus direitos.</b> Pedir uma cópia, corrigir dados, e <b>excluir sua conta e seus dados</b> a qualquer momento pelo botão "Excluir minha conta" dentro do app. Você também pode retirar este consentimento falando com o Gabriel.</p>`;
 const cartao=(titulo,intro,corpo)=>`<main class="login"><section class="card"><span class="tag">Programa Dor &amp; Movimento</span><h1>${titulo}</h1>${intro?`<p>${intro}</p>`:''}${corpo}</section></main>`;
 function tela(role0){
  if(state.stage==='loading')return cartao('Carregando…','Um instante.','');
  if(state.stage==='senha')return cartao(state.forcada?'Crie sua senha definitiva':'Crie sua senha',state.forcada?'Você entrou com uma senha provisória. Escolha uma senha nova, só sua, com pelo menos 8 caracteres. Ela não é mostrada a ninguém.':'Escolha uma senha de pelo menos 8 caracteres para entrar no app.',
   `<form data-dm="senha"><div class="form-grid"><label class="field full">Nova senha<input name="senha" type="password" minlength="8" autocomplete="new-password" required></label>
   <label class="field full">Repita a senha<input name="senha2" type="password" minlength="8" autocomplete="new-password" required></label></div>
   <div class="message" aria-live="polite"></div><div class="button-row" style="margin-top:13px"><button class="btn" type="submit">Salvar senha</button></div></form>`);
  if(state.stage==='termo')return cartao('Consentimento','Leia o termo antes de começar.',
   `<div class="note" style="max-height:46vh;overflow:auto;margin:12px 0">${TERMO}</div>
   <form data-dm="termo"><label class="field full" style="grid-template-columns:auto 1fr;align-items:start;gap:10px"><input type="checkbox" name="ok" required><span>Li e concordo com o tratamento dos meus dados como descrito acima.</span></label>
   <div class="message" aria-live="polite"></div><div class="button-row" style="margin-top:13px"><button class="btn" type="submit">Aceitar e continuar</button>
   <button class="btn outline" type="button" data-dm-action="sair">Sair</button></div></form>`);
  const nome=role0==='professor'?'professor':'aluno';
  return cartao('Área do '+nome,nome==='professor'?'Acompanhe seus alunos e organize avaliações, treinos e sessões.':'Veja seu treino, suas sessões e seus gráficos de evolução.',
   `<form data-dm="entrar" data-role="${role0}"><div class="form-grid"><label class="field full">E-mail<input name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label>
   <label class="field full">Senha<input name="senha" type="password" autocomplete="current-password" required></label></div>
   <div class="message" aria-live="polite">${esc(state.erro)}</div><div class="button-row" style="margin-top:13px"><button class="btn" type="submit">Entrar</button>
   <button class="text-btn" type="button" data-dm-action="esqueci">Esqueci a senha</button></div></form>
   ${nome==='aluno'?'<p class="muted" style="margin-top:16px">O acesso é criado pelo Gabriel. Use o e-mail e a senha provisória que ele passou; no primeiro acesso você cria a sua senha.</p>':''}`);
 }
 const msg=(form,txt)=>{form.querySelector('.message').textContent=txt;};
 const ocupado=(form,on)=>form.querySelectorAll('button').forEach(b=>b.disabled=on);
 document.addEventListener('submit',async ev=>{
  const form=ev.target,tipo=form.dataset?.dm;if(!tipo)return;
  ev.preventDefault();ocupado(form,true);msg(form,'');
  try{
   if(tipo==='entrar'){
    const d=new FormData(form);await entrar(d.get('email'),d.get('senha'),form.dataset.role);
    if(role&&form.dataset.role!==role&&state.stage==='pronto')location.hash=role+'/visao';
   }
   if(tipo==='senha'){
    const d=new FormData(form);
    if(d.get('senha')!==d.get('senha2')){msg(form,'As senhas não são iguais.');ocupado(form,false);return;}
    await definirSenha(d.get('senha'));
   }
   if(tipo==='termo')await aceitarTermo();
  }catch(e){console.error(e);ocupado(form,false);const f=document.querySelector('form[data-dm]');if(f)msg(f,erroAmigavel(e));}
 });
 /* olho para mostrar/ocultar a senha em todos os campos de senha */
 const OLHO='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
 const OLHO_RISCADO='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.9 10.9 0 0 1 12 19c-6.4 0-10-7-10-7a18 18 0 0 1 4.1-5M9.9 5.2A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-2.2 3.2M1 1l22 22"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
 function colocarOlhos(){
  document.querySelectorAll('input[type=password]:not([data-olho])').forEach(i=>{
   i.dataset.olho='1';
   const w=document.createElement('span');w.className='pw';
   i.parentNode.insertBefore(w,i);w.appendChild(i);
   const b=document.createElement('button');b.type='button';b.className='eye';b.setAttribute('aria-label','Mostrar senha');b.setAttribute('aria-pressed','false');b.innerHTML=OLHO;
   w.appendChild(b);
  });
 }
 new MutationObserver(colocarOlhos).observe(document.documentElement,{childList:true,subtree:true});
 colocarOlhos();
 document.addEventListener('click',ev=>{
  const b=ev.target.closest?.('.eye');if(!b)return;
  const i=b.parentNode.querySelector('input');if(!i)return;
  const ver=i.type==='password';
  i.type=ver?'text':'password';
  b.innerHTML=ver?OLHO_RISCADO:OLHO;
  b.setAttribute('aria-label',ver?'Ocultar senha':'Mostrar senha');b.setAttribute('aria-pressed',ver?'true':'false');
 });
 document.addEventListener('click',async ev=>{
  const b=ev.target.closest?.('[data-dm-action]');if(!b)return;
  const a=b.dataset.dmAction;
  if(a==='sair')await sair();
  if(a==='esqueci'){
   const f=b.closest('form'),email=f.elements.email.value.trim();
   if(!email){msg(f,'Digite seu e-mail e toque de novo.');return;}
   if(f.dataset.role==='aluno'||!email.includes('@')){msg(f,'Para trocar a senha, peça ao Gabriel uma nova senha provisória.');return;}
   const r=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
   msg(f,r.error?erroAmigavel(r.error):'Se o e-mail existir, enviamos um link para criar uma nova senha.');
  }
  if(a==='exportar'){
   const dados={exportado_em:new Date().toISOString(),aluno:db.students[0]||null,aulas:lessons};
   const url=URL.createObjectURL(new Blob([JSON.stringify(dados,null,1)],{type:'application/json'}));
   const l=document.createElement('a');l.href=url;l.download='dor-movimento-meus-dados.json';document.body.appendChild(l);l.click();l.remove();URL.revokeObjectURL(url);
   notify('Arquivo com seus dados baixado.');
  }
  if(a==='excluir'){
   if(!confirm('Excluir sua conta e todos os seus dados? Isso não pode ser desfeito.'))return;
   try{await excluirConta();notify('Conta excluída.');}catch(e){notify(erroAmigavel(e));}
  }
 });
 return {state,ambiente:cfg.ambiente,iniciar,sync,definirAcesso,criarProfessor,listarProfessores,removerProfessor,definirVideo,salvarPix,apagarAluno,syncAulas,tela,sair,get role(){return role;},get ativo(){return !!sb;},get user(){return user;}};
})();
DM.iniciar();
