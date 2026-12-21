const attendanceNames={done:'Presença', missed:'Falta', canceled:'Cancelamento', pending:'A registrar'};
const replacementNames={none:'Sem reposição', due:'Reposição disponível', used:'Reposição realizada'};

function frequencyRows(student){
 const entries=lessons.filter(item=>item.student===student.id && (item.start<=Date.now()||item.attendance))
  .map(item=>({id:item.id,date:dayKey(item.start),title:item.title+' · '+timeOfDay.format(item.start),
   status:item.attendance||'pending',replacement:item.replacement}));
 for(const [key,record] of Object.entries(student.diary)){
  if(record.aulaId||!['done','missed','canceled'].includes(record.status))continue;
  entries.push({key,date:record.date||'',title:'Semana '+key.slice(0,-1)+' · Sessão '+key.slice(-1),
   status:record.status,replacement:record.replacement});
 }
 return entries.sort((a,b)=>b.date.localeCompare(a.date));
}
function frequencyPage(s,prof){
 const rows=frequencyRows(s);
 const counts=[['Presenças','done'],['Faltas','missed'],['Cancelamentos','canceled'],['Reposições disponíveis','due']];
 const summary=counts.map(([label,key])=>{
  const count=rows.filter(row=>key==='due'?row.replacement==='due':row.status===key).length;
  return `<div class="kpi"><span>${label}</span><b>${count}</b></div>`;
 }).join('');
 return `<div class="kpis">${summary}</div><section class="card track-card">
 <h2>Frequência</h2><p class="muted">Aulas da agenda e sessões registradas no diário.</p>
 ${rows.map(row=>`<div class="entry"><div><strong>${dateLabel(row.date)} · ${esc(row.title)}</strong>
 <p><span class="tag status-${row.status}">${attendanceNames[row.status]}</span>
 ${row.status==='missed'||row.status==='canceled'?replacementNames[row.replacement||'none']:''}</p></div>
 ${prof?`<button class="btn compact outline" data-action="attendance" data-value="${esc(row.id||'diary:'+row.key)}">${row.status==='pending'?'Registrar':'Editar'}</button>`:''}</div>`).join('')||'<p class="empty">Ainda não há registros de frequência.</p>'}</section>`;
}
function openAttendance(value,owner=current().id){
 if(auth!=='professor')return;
 const student=db.students.find(s=>s.id===owner);
 if(!student)return;
 const row=frequencyRows(student).find(r=>(r.id||'diary:'+r.key)===value);
 if(!row)return;
 const future=row.id&&lessons.find(item=>item.id===row.id)?.start>Date.now();
 const choices=Object.entries(attendanceNames).filter(([key])=>future?key==='canceled':key!=='pending');
 openForm('Registrar frequência','attendance',
  `<strong class="full">${esc(student.name)} · ${dateLabel(row.date)} · ${esc(row.title)}</strong>`+
  field('Situação','status',row.status,{choices:[['','Selecione'],...choices],required:true,full:true})+
  field('Reposição','replacement',row.replacement||'none',{choices:Object.entries(replacementNames),full:true}),
  `data-value="${esc(value)}" data-student="${esc(owner)}"`);
 updateReplacement(dialog.querySelector('form'));
}
function updateReplacement(form){
 form.elements.replacement.closest('label').style.display=['missed','canceled'].includes(form.elements.status.value)?'grid':'none';
}
function submitAttendance(form){
 if(auth!=='professor')return;
 const s=db.students.find(row=>row.id===form.dataset.student), value=form.dataset.value;
 if(!s)return;
 const status=form.elements.status.value;
 if(!['done','missed','canceled'].includes(status))return;
 const replacement=status==='done'?'none':form.elements.replacement.value;
 if(value.startsWith('diary:')){
  const entry=s.diary[value.slice(6)];
  if(!entry)return;
  Object.assign(entry,{status,replacement});
  render();
  save('Frequência atualizada no diário.');
 }else{
  const item=lessons.find(row=>row.id===value&&row.student===s.id);
  if(!item||item.start>Date.now()&&status!=='canceled')return;
  Object.assign(item,{attendance:status,replacement});
  delete item.request;
  persistLessons('Frequência atualizada na agenda.');
 }
}

const stampedDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'});
function checkInSummary(s,prof){
 const last=s.checkIns?.[0];
 return `<section class="track-strip"><div><strong>Check-in de dor</strong>
 <div class="muted">${last?`Último registro · ${last.score}/10 · ${stampedDate.format(last.time)}`:prof?'Aguardando o primeiro registro do aluno.':'Como você está antes do treino?'}</div></div>
 <div class="button-row">${prof?'':'<button class="btn compact" data-action="pain">Registrar dor</button>'}
 <a class="text-btn" href="#${auth}/checkin">Histórico</a></div></section>`;
}
function checkInPage(s,prof){
 return `<section class="card track-card"><div class="track-head"><h2>Registros de dor</h2>${prof?'':'<button class="btn" data-action="pain">Registrar dor</button>'}</div>
 ${(s.checkIns||[]).map(log=>`<article class="entry"><div><strong>${stampedDate.format(log.time)} · ${esc(log.activity)}</strong>
 <p class="preserve">${esc(log.notes)}</p></div><strong class="pain-score">${log.score}/10</strong></article>`).join('')||'<p class="empty">Nenhum check-in registrado.</p>'}</section>`;
}
function openPain(){
 if(auth!=='aluno')return;
 const activity=location.hash.endsWith('/avulsos')?'Treino avulso':'Sessão '+session;
 openForm('Check-in de dor','pain',
  '<fieldset class="full pain-scale"><legend>Quanto de dor você sente agora?</legend><div>'+
  Array.from({length:11},(_,i)=>`<label><input type="radio" name="score" value="${i}" required><span>${i}</span></label>`).join('')+
  '</div><p><span>0 · Sem dor</span><span>10 · Pior dor imaginável</span></p></fieldset>'+
  field('Atividade','activity',activity,{full:true,choices:['Sessão A','Sessão B','Sessão C','Treino avulso','Outra atividade'].map(x=>[x,x])})+
  field('Onde sente dor? (opcional)','notes','',{full:true,type:'textarea'})+
  '<div class="note full">O Gabriel poderá consultar este registro na sua ficha.</div>','','','Salvar check-in');
}
function submitPain(form){
 if(auth!=='aluno')return;
 const data=new FormData(form);
 const score=Number(data.get('score'));
 if(!data.has('score')||!Number.isInteger(score)||score<0||score>10)return;
 const student=current();
 student.checkIns??=[];
 student.checkIns.unshift({id:uid(),time:Date.now(),score,activity:data.get('activity'),notes:data.get('notes').trim()});
 render();
 save('Check-in salvo e disponível para o professor.');
}
function privateNotes(s){
 if(auth!=='professor')return '';
 return `<section class="card track-card private-panel"><div class="track-head"><h2>Observações privadas</h2>
 <button class="btn compact" data-action="private-note">Nova observação</button></div>
 <p class="muted">Somente na área do professor. Visível apenas para o professor.</p>
 ${(s.privateNotes||[]).map(note=>`<div class="entry"><div><strong>${stampedDate.format(note.time)}</strong>
 <p class="preserve">${esc(note.text)}</p></div><button class="text-btn" data-action="private-note" data-value="${esc(note.id)}">Editar</button></div>`).join('')||'<p class="empty">Nenhuma observação para este aluno.</p>'}</section>`;
}
function openPrivateNote(id){
 if(auth!=='professor')return;
 const s=current(),note=s.privateNotes?.find(x=>x.id===id);
 openForm('Observação privada · '+s.name,'private-note',field('Anotação do professor','note',note?.text,{type:'textarea',required:true,full:true}),
  note?`data-value="${esc(id)}"`:'');
}
function submitNote(form){
 if(auth!=='professor')return;
 const text=form.elements.note.value.trim();
 if(!text){
  form.elements.note.setCustomValidity('Escreva uma observação.');
  form.elements.note.reportValidity();
  return;
 }
 const student=current();
 student.privateNotes??=[];
 const note=student.privateNotes.find(x=>x.id===form.dataset.value);
 if(note)note.text=text;
 else student.privateNotes.unshift({id:uid(),time:Date.now(),text});
 render();
 save('Observação salva na ficha do professor.');
}

function paymentAlerts(student,prof){
 const rows=paymentList().filter(row=>row.student.id===student.id);
 const pending=rows.filter(row=>row.status!=='paid');
 const latest=rows.find(row=>row.status==='paid');
 if(!rows.length)return '';
 const lines=pending.map(({charge,status})=>`<div><b class="${status==='late'?'late-text':''}">${status==='late'?'Em atraso':'Pendente'} · ${money(charge.cents)}</b> · ${esc(charge.description)} · Vencimento em ${dateLabel(charge.due)}</div>`);
 if(!pending.length)lines.push('<div>Tudo em dia. Nenhuma cobrança pendente.</div>');
 if(latest){
  const charge=latest.charge;
  lines.push(`<div><b>Último pagamento · ${money(charge.cents)}</b> · ${esc(charge.description)} · ${prof?'Recebido':'Pago'} em ${dateLabel(charge.paid)}</div>`);
 }
 return `<aside class="track-strip pay-alerts" role="status"><div><strong>Pagamentos${prof?' de '+esc(student.name):''}</strong>
 ${lines.join('')}</div><button class="btn compact outline" data-action="view-bills">${!prof&&pending.length?'Ver e pagar':'Ver pagamentos'}</button></aside>`;
}

let restSeconds=60,restLeft=60000,restEnd=0,restTick;
function restPanel(){
 return `<section class="track-strip rest-panel" aria-label="Cronômetro de descanso">
 <div><strong>Descanso</strong><div role="timer" id="rest-display"></div></div>
 <div class="rest-controls"><label>Segundos<input id="rest-duration" type="number" min="1" max="3600" required value="${restSeconds}"></label>
 <button class="btn compact" data-action="rest-toggle">Iniciar</button>
 <button class="btn outline compact" data-action="rest-reset">Reiniciar</button></div>
 <div id="rest-result" role="status"></div></section>`;
}
function paintRest(){
 if(restEnd){
  restLeft=Math.max(0,restEnd-Date.now());
  if(!restLeft){
   restEnd=0;
   clearInterval(restTick);
   notify('Descanso concluído!');
  }
 }
 const display=document.querySelector('#rest-display');
 if(!display)return;
 const seconds=Math.ceil(restLeft/1000);
 display.textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
 document.querySelector('#rest-duration').disabled=!!restEnd;
 document.querySelector('[data-action="rest-toggle"]').textContent=restEnd?'Pausar':restLeft&&restLeft<restSeconds*1000?'Continuar':'Iniciar';
 document.querySelector('#rest-result').textContent=restLeft?'':'Descanso concluído!';
}
function controlRest(action,value){
 if(auth!=='aluno')return;
 const input=document.querySelector('#rest-duration');
 if(!input)return;
 if(action==='rest-preset')input.value=value;
 if(!input.reportValidity())return;
 const seconds=Number(input.value);
 if(restEnd&&action==='rest-toggle'){
  restLeft=Math.max(0,restEnd-Date.now());
  restEnd=0;
  clearInterval(restTick);
 }else{
  if(action!=='rest-toggle'||seconds!==restSeconds||!restLeft)restLeft=seconds*1000;
  restSeconds=seconds;
  clearInterval(restTick);
  restEnd=action==='rest-reset'?0:Date.now()+restLeft;
  if(restEnd)restTick=setInterval(paintRest,250);
 }
 paintRest();
 if(action==='rest-preset')input.closest('section').scrollIntoView({block:'center'});
}
function resetRest(){
 clearInterval(restTick);
 restEnd=0;
 restSeconds=60;
 restLeft=60000;
}
