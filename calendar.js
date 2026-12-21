const hourMs = 3600000;
const reminderPeriod = 8 * hourMs;
const agendaKey = dbKey + '-aulas';
const shortDate = new Intl.DateTimeFormat('pt-BR', {day:'2-digit', month:'2-digit'});
const timeOfDay = new Intl.DateTimeFormat('pt-BR', {hour:'2-digit', minute:'2-digit'});
const monthName = new Intl.DateTimeFormat('pt-BR', {month:'long', year:'numeric'});
const weekday = new Intl.DateTimeFormat('pt-BR', {weekday:'short'});
const cal = {month:'', day:'', student:''};

function dayKey(date){
 const d = new Date(date);
 return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
}
function lessonTime(timestamp){
 return shortDate.format(timestamp)+' às '+timeOfDay.format(timestamp);
}
let lessons=[];
function lessonsFor(student){
 return lessons.filter(item=>!student || item.student===student).sort((a,b)=>a.start-b.start);
}
function visibleLessons(){
 const teacherCalendar=auth==='professor' && location.hash==='#professor/calendario';
 return lessonsFor(teacherCalendar ? cal.student : current().id);
}
function resetCalendar(){
 cal.student='';
 cal.day='';
 const schedule=lessonsFor(auth==='professor' ? '' : current().id);
 cal.month=dayKey(schedule.find(item=>item.start>Date.now())?.start??Date.now()).slice(0,7);
}
function lessonStatus(item, now=Date.now()){
 if(item.attendance)return item.attendance;
 if(item.request&&item.request>now)return 'request';
 if(item.start<=now)return 'past';
 if(item.confirmed)return 'confirmed';
 return item.start-24*hourMs>now ? 'pending' : 'expired';
}
const statusNames={done:'Presença registrada',missed:'Falta',canceled:'Cancelada',past:'Frequência a registrar',request:'Remarcação solicitada',confirmed:'Confirmada',pending:'A confirmar',expired:'Prazo encerrado'};
function lessonName(item){
 return db.students.find(s=>s.id===item.student)?.name??'Aluno';
}
function renderLesson(item, prof){
 const status=lessonStatus(item);
 const button=(action,text,style='btn compact')=>`<button class="${style}" data-action="lesson-${action}" data-value="${esc(item.id)}">${text}</button>`;
 let details='', actions='';
 if(status==='pending')details='Confirmar até '+lessonTime(item.start-24*hourMs);
 if(status==='expired')details=prof?'Prazo encerrado. Decida se mantém, altera ou cancela esta aula.':'O prazo para confirmar esta aula terminou.';
 if(status==='past'&&!prof)details='Aguardando registro do professor.';
 if(item.attendance){
  if(item.replacement&&item.replacement!=='none')details=replacementNames[item.replacement];
 }
 if(status==='request'){
  details='Novo horário solicitado para '+lessonTime(item.request)+'. '+(prof?'':'Aguardando resposta do Gabriel.');
  if(prof)actions=button('accept','Aprovar horário')+button('decline','Recusar','btn compact outline');
 }else if(status!=='past'&&!item.attendance){
  if(item.result)details=item.result+' '+details;
  if(item.request)details='O horário solicitado já passou. '+details;
  if(prof){
   if(status==='expired')actions=button('keep','Manter aula');
   actions+=button('edit',status==='expired'?'Alterar horário':'Editar','text-btn')+button('cancel','Cancelar aula','text-btn');
  }
  else{
   if(status==='pending')actions=button('confirm','Confirmar presença');
   actions+=button('request','Remarcar','btn compact outline');
  }
 }
 if(prof&&(status==='past'||item.attendance))actions=button('attendance',item.attendance?'Editar frequência':'Registrar frequência','btn compact outline');
 return `<article class="lesson" data-lesson="${esc(item.id)}" tabindex="-1">
  <div class="lesson-date"><strong>${shortDate.format(item.start)}</strong>${weekday.format(item.start)}</div>
  <div class="lesson-info"><div class="lesson-meta">
   <b>${timeOfDay.format(item.start)} · ${item.duration} min</b>
   <span class="class-status class-${status}">${status==='confirmed'&&item.kept?'Mantida pelo professor':statusNames[status]}</span>
  </div>
  <h3>${esc(item.title)}</h3>
  ${prof?`<div>${esc(lessonName(item))}</div>`:''}
  ${details?`<p>${esc(details)}</p>`:''}
  ${actions?`<div class="button-row">${actions}</div>`:''}</div>
 </article>`;
}
function calendarSubtitle(){
 const filtered=db.students.find(student=>student.id===cal.student);
 return filtered?'Agenda de '+filtered.name:'Agenda de todos os alunos';
}
function calendarPage(prof){
 if(!cal.month)resetCalendar();
 const first=new Date(cal.month+'-01T12:00');
 const today=dayKey(Date.now());
 const count=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
 const all=visibleLessons();
 const month=all.filter(item=>dayKey(item.start).startsWith(cal.month));
 const listed=cal.day?month.filter(item=>dayKey(item.start)===cal.day):month;
 const requests=prof?all.filter(item=>lessonStatus(item)==='request'):[];
 const cells=Array.from({length:count},(_,index)=>{
  const date=cal.month+'-'+String(index+1).padStart(2,'0');
  const events=month.filter(item=>dayKey(item.start)===date);
  const label=dateLabel(date)+(events.length?' · '+events.length+' aula(s)':'');
  return `<button data-action="lesson-day" data-value="${date}" aria-label="${label}" aria-pressed="${cal.day===date}" ${date===today?'aria-current="date"':''}>
   ${index+1}<span>${events.slice(0,3).map(item=>`<i class="class-${lessonStatus(item)}"></i>`).join('')}</span>
  </button>`;
 }).join('');
 return `<div class="agenda-head">
  ${prof?field('Filtrar por aluno','lessonStudent',cal.student,{choices:[['','Todos os alunos'],...db.students.map(s=>[s.id,s.name])]})+
  '<button class="btn" data-action="lesson-new">Agendar aula</button>':
  '<p>Confirme sua presença até 24 horas antes da aula. Para mudar o horário, solicite uma remarcação ao Gabriel.</p>'}
 </div>
 ${requests.length?`<details class="agenda-inbox"><summary>Pedidos de remarcação (${requests.length})</summary>
 ${requests.map(item=>`<button class="text-btn" data-action="lesson-find" data-value="${esc(item.id)}">${esc(lessonName(item))} · ${lessonTime(item.start)}</button>`).join('')}</details>`:''}
 <div class="agenda-grid">
  <section class="card calendar-month">
   <div class="calendar-head"><button class="icon-btn" aria-label="Mês anterior" data-action="lesson-month" data-value="-1">‹</button>
    <h2>${monthName.format(first)}</h2>
    <button class="icon-btn" aria-label="Próximo mês" data-action="lesson-month" data-value="1">›</button></div>
   <div class="calendar-days">${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(day=>`<b>${day}</b>`).join('')}
   ${'<span></span>'.repeat(first.getDay())}${cells}</div>
   <div class="agenda-key">${['pending','confirmed','request','expired'].map(key=>`<span><i class="class-${key}"></i>${key==='request'?'Remarcação':statusNames[key]}</span>`).join('')}</div>
   <button class="text-btn" data-action="lesson-today">Hoje</button>
  </section>
  <section class="card lesson-list"><div class="calendar-head"><h2>${cal.day?'Aulas de '+dateLabel(cal.day).slice(0,5):'Aulas do mês'}</h2>
   ${cal.day?'<button class="text-btn" data-action="lesson-all">Ver mês todo</button>':''}</div>
   ${listed.map(item=>renderLesson(item,prof)).join('')||'<p class="empty">Nenhuma aula marcada neste período.</p>'}
  </section>
 </div>`;
}
function persistLessons(message){
 render();
 DM.syncAulas(message);
}
function showDay(date){
 cal.month=date.slice(0,7);
 cal.day=date;
 if(location.hash!=='#'+auth+'/calendario')location.hash=auth+'/calendario';
 else render();
}
function lessonForm(action,item){
 const request=action==='request';
 const date=item?dayKey(item.start):cal.day||(cal.month===paymentDate(2).slice(0,7)?paymentDate(2):cal.month+'-01');
 const time=item?timeOfDay.format(item.start):'09:00';
 const intro=request?`<div class="full"><strong>${esc(item.title)} · ${lessonTime(item.start)}</strong><p class="note">O Gabriel precisa aprovar o novo horário. Até lá, o horário original fica reservado.</p></div>`:
  (item?`<strong class="full">${esc(lessonName(item))}</strong>`:field('Aluno','owner',cal.student||selected,{choices:db.students.map(s=>[s.id,s.name]),full:true}))+
  field('Nome da aula','title',item?.title||'Treino individual',{full:true,required:true});
 const fields=intro+field(request?'Nova data':'Data','date',date,{type:'date',required:true,min:paymentDate(),max:'9999-12-31'})+
  field(request?'Novo horário':'Horário','time',time,{type:'time',required:true})+
  (request?'':field('Duração (minutos)','duration',item?.duration??60,{...nopt(480,1),required:true,full:true})+
   '<div class="full note">Para que o aluno possa confirmar, agende com mais de 24 horas de antecedência.</div>')+
  '<div class="full message" role="alert"></div>';
 openForm(request?'Remarcar aula':item?'Editar aula':'Agendar aula','lesson',fields,
  `data-operation="${action}" data-value="${esc(item?.id)}"`,'',request?'Solicitar remarcação':item?'Salvar alterações':'Agendar');
}
function occupied(start,duration,id){
 const end=start+duration*60000;
 return lessons.some(other=>other.attendance!=='canceled'&&other.id!==id&&other.start<end&&other.start+other.duration*60000>start);
}
function submitLesson(form){
 const op=form.dataset.operation;
 const id=form.dataset.value;
 const item=visibleLessons().find(row=>row.id===id);
 const data=new FormData(form);
 const error=text=>form.querySelector('.message').textContent=text;
 if(op==='request'?auth!=='aluno':auth!=='professor')return;
 if(op!=='new'&&(!item||lessonStatus(item)==='past'))return error('Esta aula já começou ou está indisponível.');
 if(op==='keep'&&lessonStatus(item)==='expired'){
  item.confirmed=true;
  item.kept=true;
  item.result='Aula mantida pelo professor após o prazo.';
  persistLessons('Aula mantida pelo professor.');
  return;
 }
 if(op==='keep')return;
 if(op==='cancel'){
  item.attendance='canceled';
  item.replacement=data.get('replacement')||'none';
  delete item.request;
  persistLessons('Aula cancelada.');
  return;
 }
 if(op==='decline'){
  delete item.request;
  item.result='Remarcação recusada. O horário original foi mantido.';
  persistLessons('Pedido recusado. O horário original foi mantido.');
  return;
 }
 const start=op==='accept'?item.request:new Date(data.get('date')+'T'+data.get('time')).getTime();
 const duration=data.has('duration')?Number(data.get('duration')):item.duration;
 if(!Number.isFinite(start)||start<=Date.now())return error('Escolha um horário futuro.');
 if(occupied(start,duration,id))return error('O Gabriel já tem uma aula nesse horário. Escolha outro horário.');
 if(op==='request'){
  if(lessonStatus(item)==='request'||start===item.start)return error('Escolha um horário diferente do atual.');
  item.request=start;
  delete item.result;
  persistLessons('Pedido enviado ao Gabriel.');
  return;
 }
 if(op==='accept'){
  item.start=start;
  delete item.kept;
  item.confirmed=true;
  item.result='Remarcação aprovada pelo Gabriel.';
  delete item.request;
 }else{
  const title=data.get('title').trim();
  if(!title)return error('Informe o nome da aula.');
  if(item){
   if(item.start!==start){
    delete item.request;
    delete item.kept;
    item.confirmed=false;
    delete item.result;
   }
   Object.assign(item,{title,start,duration});
  }else{
   const student=data.get('owner');
   if(!db.students.some(s=>s.id===student))return error('Selecione um aluno.');
   lessons.push({id:uid(),student,title,start,duration,confirmed:false});
   if(cal.student)cal.student=student;
  }
 }
 cal.month=dayKey(start).slice(0,7);
 cal.day=dayKey(start);
 persistLessons(op==='accept'?'Aula remarcada e confirmada.':item?'Aula atualizada.':'Aula agendada.');
}
function calendarAction(action,id){
 if(!auth)return;
 if(action==='month'){
  const date=new Date(cal.month+'-01T12:00');
  date.setMonth(date.getMonth()+Number(id));
  cal.month=dayKey(date).slice(0,7);
  cal.day='';
  render();
  return;
 }
 if(action==='all'){cal.day='';render();return;}
 if(action==='today'){showDay(paymentDate());return;}
 if(action==='day'){
  showDay(id);
  if(matchMedia('(max-width:740px)').matches)app.querySelector('.lesson-list')?.scrollIntoView({block:'nearest'});
  return;
 }
 const prof=auth==='professor';
 if(action==='new'&&prof){lessonForm(action);return;}
 const item=visibleLessons().find(row=>row.id===id);
 if(!item)return;
 if(action==='find'){
  const focusLesson=()=>{
   const lesson=app.querySelector('[data-lesson="'+CSS.escape(item.id)+'"]');
   lesson?.focus({preventScroll:true});
   lesson?.scrollIntoView({block:'center'});
  };
  const onCalendar=location.hash==='#'+auth+'/calendario';
  if(!onCalendar){
   cal.student='';
   window.addEventListener('hashchange',focusLesson,{once:true});
  }
  showDay(dayKey(item.start));
  if(onCalendar)focusLesson();
  return;
 }
 if(action==='dismiss'){dismissReminder(item);return;}
 const status=lessonStatus(item);
 if(prof&&action==='attendance'){
  openAttendance(item.id,item.student);
  return;
 }
 if(item.attendance)return;
 if(status==='past'){render();notify('Esta aula já começou.');return;}
 if(!prof){
  if(action==='request'&&status!=='request')lessonForm(action,item);
  if(action==='confirm'){
   if(status!=='pending'){render();notify('O prazo de confirmação terminou.');return;}
   item.confirmed=true;
   persistLessons('Presença confirmada para '+lessonTime(item.start)+'.');
  }
  return;
 }
 if(action==='edit'&&status!=='request'){lessonForm(action,item);return;}
 const prompts={keep:['Manter aula sem confirmação','Manter aula'],accept:['Aprovar remarcação','Aprovar e confirmar'],decline:['Recusar remarcação','Manter horário original'],cancel:['Cancelar aula','Confirmar cancelamento']};
 if(!prompts[action]||(['accept','decline'].includes(action)&&!item.request))return;
 const [title,submit]=prompts[action];
 const summary=`<div class="full"><strong>${esc(lessonName(item))} · ${esc(item.title)}</strong>
 <div>Horário original · ${lessonTime(item.start)}</div>
 ${item.request?`<div>Horário solicitado · ${lessonTime(item.request)}</div>`:''}
 </div><div class="full message" role="alert"></div>`;
 const extra=action==='cancel'?field('Reposição','replacement','none',{choices:[['none','Sem reposição'],['due','Reposição disponível']],full:true}):'';
 openForm(title,'lesson',summary+extra,`data-operation="${action}" data-value="${esc(item.id)}"`,'',submit);
}

// A dismissed notice stays hidden for the rest of its eight-hour window.
const reminderKeys={aluno:agendaKey+'-lembretes',professor:agendaKey+'-lembretes-professor'};
const reminders={};
let agendaTimer;
function roleNotices(){
 return reminders[auth]??=readStorage('localStorage',reminderKeys[auth],{});
}
function saveReminders(){
 try{localStorage.setItem(reminderKeys[auth],JSON.stringify(roleNotices()));}catch{}
}
function dismissReminder(item){
 const notice=roleNotices()[item.id];
 if(!notice)return;
 notice.dismissed=true;
 saveReminders();
 refreshAgenda();
}
function noticeRow(item,status,notice,onCalendar){
 const prof=auth==='professor';
 const title=(prof?lessonName(item)+' · ':'')+item.title;
 const deadline=lessonTime(item.start-24*hourMs);
 let message='Confirme até '+deadline+'.';
 if(prof){
  if(status==='request')message='Remarcação solicitada para '+lessonTime(item.request)+'.';
  if(status==='pending')message='Aguardando confirmação até '+deadline+'.';
  if(status==='expired')message='Sem confirmação até o prazo de 24 h. Decida o que fazer com a aula.';
  if(status==='confirmed')message=item.result||'Presença confirmada · Aula nas próximas 24 horas.';
 }
 const viewLabel=status==='request'?'Analisar pedido':status==='expired'?'Decidir sobre a aula':'Ver aula';
 return `<div class="class-notice" data-shown="${notice.shown}">
  <div><strong>${esc(title)} · ${lessonTime(item.start)}</strong>
  <span>${message}</span></div>
  <div class="button-row">
   ${prof||onCalendar?`<button class="btn ink compact" data-action="lesson-find" data-value="${esc(item.id)}">${viewLabel}</button>`:`
   <button class="btn ink compact" data-action="lesson-confirm" data-value="${esc(item.id)}">Confirmar</button>
   <button class="text-btn" data-action="lesson-request" data-value="${esc(item.id)}">Remarcar</button>`}
   <button class="icon-btn" aria-label="Dispensar lembrete de ${esc(title)}" data-action="lesson-dismiss" data-value="${esc(item.id)}">×</button>
  </div></div>`;
}
function refreshAgenda(){
 clearTimeout(agendaTimer);
 const panel=document.querySelector('#class-reminders');
 const agenda=document.querySelector('#class-agenda');
 if(!panel&&!agenda)return;
 const prof=auth==='professor';
 const saved=roleNotices();
 const now=Date.now();
 let next=Infinity;
 let updated=false;
 const notices=[];
 const priority={request:0,expired:1,confirmed:2,pending:3};
 for(const item of visibleLessons()){
  const status=lessonStatus(item,now);
  if(status==='past'||item.attendance)continue;
  if(status==='request')next=Math.min(next,item.request);
  if(item.start>now)next=Math.min(next,item.start);
  const deadline=item.start-24*hourMs;
  if(status==='pending')next=Math.min(next,deadline+1);
  if(!prof&&status!=='pending')continue;
  if(status==='confirmed'&&now<deadline){
   next=Math.min(next,deadline);
   continue;
  }
  if(!panel||document.hidden)continue;
  let notice=saved[item.id];
  const changed=prof&&(notice?.status!==status||notice?.request!==item.request);
  if(!notice||changed||notice.start!==item.start||now>=notice.shown+reminderPeriod){
   notice={start:item.start,shown:now,dismissed:false,status,request:item.request};
   saved[item.id]=notice;
   updated=true;
  }
  next=Math.min(next,notice.shown+reminderPeriod);
  if(!notice.dismissed)notices.push({status,html:noticeRow(item,status,notice,!!agenda)});
 }
 if(updated)saveReminders();
 if(panel&&!document.hidden){
  const hint=prof?'Lembretes a cada 8 horas. Aulas confirmadas aparecem nas 24 horas anteriores ao início.':
   'Os lembretes se repetem a cada 8 horas até a confirmação, o pedido de remarcação ou o fim do prazo.';
  if(prof)notices.sort((a,b)=>priority[a.status]-priority[b.status]);
  const rows=notices.map(entry=>entry.html);
  const more=prof&&rows.length>2?`<details><summary>Mais lembretes (${rows.length-2})</summary>${rows.splice(2).join('')}</details>`:'';
  const html=rows.length?`<aside class="class-alert"><b>${prof?'Lembretes da agenda':'Lembretes de aula'}</b>${rows.join('')}${more}<small>${hint}</small></aside>`:'';
  if(panel.dataset.html!==html){
   const expanded=panel.querySelector('details')?.open;
   panel.innerHTML=html;
   panel.dataset.html=html;
   if(expanded)panel.querySelector('details')?.setAttribute('open','');
  }
 }
 if(Number.isFinite(next))agendaTimer=setTimeout(updateCalendarClock,Math.min(2147483647,Math.max(1,next-now)));
}
function updateCalendarClock(){
 const agenda=document.querySelector('#class-agenda');
 if(agenda)agenda.innerHTML=calendarPage(auth==='professor');
 refreshAgenda();
}
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden)updateCalendarClock();
});
window.addEventListener('storage',event=>{
 for(const [role,key] of Object.entries(reminderKeys)){
  if(event.key!==key)continue;
  delete reminders[role];
  if(auth===role)refreshAgenda();
 }
});
