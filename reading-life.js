// Small panels share the existing sheet, focus management and safe area.
function lifeNode(tag,text,cls=''){
    const el=document.createElement(tag);
    el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
}
function lifeButton(label,action,cls='secondary-button'){
    const b=lifeNode('button',label,cls);
    b.type='button';
    b.onclick=action;
    return b;
}
function lifePanel(title){
    libraryToolsView={mode:'life'};
    const holder=document.getElementById('libraryToolsContent');
    const root=lifeNode('div',null,'life-stack');
    holder.firstElementChild?.cancel?.();
    holder.replaceChildren(root);
    document.getElementById('libraryToolsTitle').textContent=title;
    holder.parentElement.scrollTop=0;
    openSheet('libraryToolsSheet');
    return root;
}
function lifeChoice(label,items,value,action){
    const field=lifeNode('label',label);
    const select=lifeNode('select',null,'search-box');
    for(const [key,text] of items)select.add(new Option(text,key));
    select.value=value;
    select.onchange=()=>action(select.value);
    field.append(select);
    return field;
}
function lifeKey(name){return 'life37:'+currentUser.uid+':'+name;}
function rememberLife(name,value){
    try{localStorage.setItem(lifeKey(name),value);return true;}
    catch{alert('Немає місця для налаштувань на пристрої.');return false;}
}
function bookLifeActions(book,date){
    const row=lifeNode('div',null,'life-row life-actions');
    row.append(lifeButton('Щоденник',()=>openJournal(book,date)),lifeButton('Поділитися',()=>shareTitle(book)));
    return row;
}
const diaryFields={mood:'Настрій',characters:'Улюблені герої',impression:'Мої враження'};
const diaryRatings={plot:'Сюжет',romance:'Романтика',atmosphere:'Атмосфера',ending:'Фінал'};
function journalSummary(record){
    return Object.entries(record.journal||{}).sort().map(([date,value])=>{
        const parts=Object.entries({...diaryFields,...diaryRatings}).filter(([key])=>value?.[key])
            .map(([key,name])=>name+' · '+value[key]+(key in diaryRatings?'/5':''));
        return [date==='current'?'Читаю зараз':formatReadingDate(date)||'Без дати',...parts].join('\n');
    }).join('\n\n');
}
function finishJournal(book,finished){
    const key=book.journal?.current?'current':!book.dateFinished&&book.journal?.undated?'undated':null;
    if(!key||book.journal[finished])return {};
    const journal={...book.journal,[finished]:book.journal[key]};
    delete journal[key];
    return {journal};
}
function openJournal(book,date){
    const user=currentUser;
    const root=lifePanel('Щоденник читання');
    const history=readingHistoryForCard(book);
    const sessions=datedReadings(history);
    const inProgress=book.activeReread||(!book.dateFinished&&book.status==='reading');
    if(inProgress)sessions.push({book,date:'current',label:'Читаю зараз'});
    else if(!book.dateFinished&&!rereads(book).length)sessions.push({book,date:'undated',label:'Без дати'});
    for(const record of history.records){
        for(const key of Object.keys(record.journal||{})){
            if(!sessions.some(s=>s.book.id===record.id&&s.date===key))sessions.push({book:record,date:key,label:'Збережений запис'});
        }
    }
    if(!sessions.length)sessions.push({book,date:'undated',label:'Без дати'});
    const wanted=date||(inProgress?'current':book.dateFinished||'undated');
    const index=sessions.findIndex(s=>s.date===wanted&&s.book.id===book.id);
    let active=index<0?sessions.length-1:index;
    const form=lifeNode('form',null,'life-stack');
    let dirty=false;
    const picker=lifeChoice('Читання',sessions.map((s,i)=>[i,[s.label,formatReadingDate(s.date)].filter(Boolean).join(' · ')]),active,v=>{
        if(dirty&&!confirm('Перейти до іншого читання без збереження змін?')){
            picker.querySelector('select').value=active;
            return;
        }
        active=Number(v);
        fill();
    });
    root.append(lifeNode('h3',book.title),picker,form);
    const compare=lifeNode('section',null,'life-stack');
    root.append(compare);
    function fill(){
        dirty=false;
        const {book:owner,date:key}=sessions[active];
        const base=owner.journal?.[key]||null;
        form.replaceChildren();
        for(const [field,name] of Object.entries(diaryFields)){
            const label=lifeNode('label',name);
            const input=lifeNode(field==='impression'?'textarea':'input',null,'search-box');
            input.name=field;
            input.maxLength=field==='impression'?5000:200;
            input.value=base?.[field]||'';
            label.append(input);
            form.append(label);
        }
        const ratings=lifeNode('div',null,'life-ratings');
        for(const [field,name] of Object.entries(diaryRatings)){
            const label=lifeChoice(name,[['','Без оцінки'],...[1,2,3,4,5].map(n=>[n,n+' / 5'])],base?.[field]||'',()=>{});
            label.querySelector('select').name=field;
            ratings.append(label);
        }
        const save=lifeNode('button','Зберегти враження','primary-button');
        const status=lifeNode('small','', 'text-muted');
        status.role='status';
        form.append(ratings,save,status);
        form.oninput=()=>{dirty=true;status.textContent='';};
        compare.replaceChildren(lifeNode('h3','Як змінювалися враження'));
        for(const record of comparisonRecords.values()){
            const text=journalSummary(record);
            if(text)compare.append(lifeNode('p',text,'life-note'));
        }
        if(compare.children.length===1)compare.append(lifeNode('p','Тут з’являться збережені записи.'));
        form.onsubmit=async event=>{
            event.preventDefault();
            if(user!==currentUser||save.disabled)return;
            if(!libraryReady||!navigator.onLine){
                status.textContent='Дочекайтеся мережі та синхронізації, потім натисніть «Зберегти враження».';
                return;
            }
            const entry=Object.fromEntries(new FormData(form));
            if(!Object.values(entry).some(v=>v.trim())){status.textContent='Додайте враження або оцінку.';return;}
            const controls=[...form.elements,picker.querySelector('select')];
            controls.forEach(el=>el.disabled=true);
            try{
                const result=await changeBook(owner.id,latest=>{
                    if(!dataEquals(latest.journal?.[key]||null,base)||!dataEquals(latest.rereads,owner.rereads)||
                        !dataEquals(latest.activeReread,owner.activeReread)||latest.dateFinished!==owner.dateFinished)throw Error('Changed');
                    return {journal:{...latest.journal,[key]:entry}};
                });
                if(!result)throw Error('Unavailable');
                if(user!==currentUser||!root.isConnected)return;
                // Keep the local comparison independent of snapshot delivery order.
                const copy={...owner,journal:result.journal};
                for(const s of sessions)if(s.book.id===owner.id)s.book=copy;
                comparisonRecords.set(owner.id,copy);
                fill();
                form.querySelector('small').textContent='Збережено';
            }catch{status.textContent='Не збережено. Перевірте мережу й актуальність запису.';}
            finally{controls.forEach(el=>el.disabled=false);}
        };
    }
    const comparisonRecords=new Map(history.records.map(record=>[record.id,record]));
    fill();
}
function openDay(){
    const hour=new Date().getHours();
    const name=currentUser.displayName?.trim().split(/\s+/)[0];
    const root=lifePanel((hour<12?'Доброго ранку':hour<18?'Добрий день':'Добрий вечір')+(name?', '+name:'')+'!');
    const today=todayDate(),month=today.slice(0,7),year=today.slice(0,4);
    const events=calendarEvents();
    const count=prefix=>readingWorks.filter(b=>completionDates(b).some(d=>d.startsWith(prefix))).length;
    root.append(lifeButton('Що почитати сьогодні?',openMood));
    const now=myLibrary.find(b=>b.status==='reading');
    root.append(lifeNode('small',formatReadingDate(today),'text-muted'));
    if(now)root.append(lifeButton('Читаю · '+now.title+' · с. '+currentPages(now),()=>showLibraryBook(now.id)));
    const goal=lifeNode('input',null,'search-box');
    goal.type='number';goal.min=1;goal.max=999;
    goal.value=Number(readPreference(lifeKey('monthly')))||1;
    const title=lifeNode('label','За місяць · '+count(month)+' книг. Моя ціль');
    title.append(goal);
    goal.onchange=()=>{
        if(!goal.value||!goal.checkValidity()||!rememberLife('monthly',goal.value))goal.value=Number(readPreference(lifeKey('monthly')))||1;
    };
    root.append(title,lifeNode('p','За рік · '+count(year)+' з '+(Number(readPreference('readingGoal_'+currentUser.uid))||12)+' книг'));
    const quotes=myLibrary.flatMap(book=>(book.highlights||[]).filter(q=>q.text).map(q=>({book,text:q.text})));
    const quote=quotes[Math.floor(Math.random()*quotes.length)];
    if(quote)root.append(lifeNode('blockquote','«'+quote.text+'»\n'+quote.book.title,'life-note'));
    const past=events.filter(e=>e.date<today&&e.date.slice(4)===today.slice(4));
    if(past.length)root.append(lifeNode('h3','Цього дня раніше'));
    for(const e of past)root.append(lifeButton(e.date.slice(0,4)+' · '+e.book.title,()=>showLibraryBook(e.book.id,e.date)));
    const planned=myLibrary.filter(b=>b.status==='planned');
    const candidates=planned.length?planned:myLibrary.filter(b=>b.favorite);
    const pick=candidates[Math.floor(Date.parse(today)/86400000)%candidates.length];
    if(!pick&&events.length){
        const memory=events[Math.floor(Date.parse(today)/86400000)%events.length];
        root.append(lifeButton('Книга дня · Згадати «'+memory.book.title+'»',()=>showLibraryBook(memory.book.id,memory.date),'primary-button'));
        return;
    }
    if(pick)root.append(lifeButton('Книга дня · '+pick.title,()=>showLibraryBook(pick.id),'primary-button'));
    else root.append(lifeButton('Знайти книгу дня',()=>{closeAllSheets();switchTab('discover');}));
}

const caseThemes=[['rose','Пудра'],['oak','Дуб'],['night','Графіт']];
function renderCase(container,entries){
    const groups=new Map([['',[]],...libraryShelfOptions.map(s=>[s.id,[]])]);
    for(const entry of entries){
        const ids=[...bookShelfIds(entry.book)].filter(id=>groups.has(id));
        for(const id of ids.length?ids:[''])groups.get(id).push(entry);
    }
    const root=lifeNode('div',null,'life-stack');
    root.append(lifeButton('Мої полиці',openLibraryShelves));
    if(libraryShelfOptions.length)root.append(lifeNode('small','Потягніть за ⠿ на іншу полицю або торкніться для вибору.','text-muted'));
    for(const [id,books] of groups){
        if(!id&&!books.length)continue;
        const unit=lifeNode('section',null,'case-unit');
        unit.dataset.unit=id;
        const header=lifeNode('div',null,'life-row');
        const style=readPreference(lifeKey('case:'+id))||'rose';
        unit.dataset.tone=style;
        header.append(lifeNode('h3',shelvesById.get(id)?.name||'Без полиці'),
            lifeChoice('Оздоблення',caseThemes,style,tone=>{
                if(rememberLife('case:'+id,tone))unit.dataset.tone=tone;
            }));
        unit.append(header);
        const rail=lifeNode('div',null,'case-rail');
        if(!books.length)rail.append(lifeNode('small','Перетягніть сюди книгу'));
        for(const {book,date} of books){
            const volume=lifeNode('article');
            volume.dataset.id=book.id;
            if(date)volume.dataset.finished=date;
            const button=lifeNode('button',null,'book-card-main');
            button.innerHTML='<img loading="lazy" decoding="async" alt="" '+libraryCoverAttributes(book)+'>';
            button.append(lifeNode('strong',book.title));
            if(date)button.append(lifeNode('small',formatReadingDate(date)));
            volume.append(button);
            if(libraryShelfOptions.some(s=>s.id!==id)){
                const move=lifeButton('⠿',()=>chooseMove(book,id),'move-book');
                move.setAttribute('aria-label','Перемістити · '+book.title);
                enableCaseDrag(move,book,id);
                volume.append(move);
            }
            rail.append(volume);
        }
        unit.append(rail);
        root.append(unit);
    }
    booksMarkup=undefined;
    container.replaceChildren(root);
}
function chooseMove(book,from){
    const root=lifePanel('Перемістити на полицю');
    root.append(lifeNode('h3',book.title));
    for(const {id,name} of libraryShelfOptions)if(id!==from)root.append(lifeButton(name,()=>{
        closeAllSheets();
        moveVolume(book.id,from,id);
    }));
}
async function moveVolume(id,from,to){
    const user=currentUser,book=libraryBook(id);
    if(!user||!book||!shelvesById.has(to)||to===from||from&&!bookShelfIds(book).has(from))return;
    const before=deviceShelfMembership[id];
    if(before||[from,to].some(key=>key&&deviceShelfCatalog[key])){
        const next={...before,[to]:true};
        if(from)next[from]=false;
        deviceShelfMembership[id]=next;
        if(!saveDeviceShelves(user)){
            if(before)deviceShelfMembership[id]=before;
            else delete deviceShelfMembership[id];
            alert('Не вдалося зберегти переміщення на пристрої.');
        }
        refreshShelfViews();
        return;
    }
    try{
        await changeBook(id,latest=>{
            const ids=new Set(labelNames(latest.shelfIds));
            ids.add(to);
            ids.delete(from);
            const changes={shelfIds:[...ids]};
            if(from&&latest.shelves)changes.shelves=latest.shelves.filter(name=>legacyShelfId(name)!==from);
            return changes;
        });
    }catch(error){if(currentUser===user)showWriteError(error);}
}
function enableCaseDrag(handle,book,from){
    let start,target,dragging=false,frame;
    handle.onpointerdown=e=>{
        if(!e.isPrimary||e.button!==0)return;
        handle.setPointerCapture(e.pointerId);
        start={x:e.clientX,y:e.clientY};
        dragging=false;
    };
    handle.onpointermove=e=>{
        if(!start||!handle.hasPointerCapture(e.pointerId))return;
        const dx=e.clientX-start.x,dy=e.clientY-start.y;
        if(!dragging&&Math.hypot(dx,dy)<8)return;
        dragging=true;
        handle.style.transform='translate('+dx+'px,'+dy+'px)';
        handle.classList.add('moving');
        cancelAnimationFrame(frame);
        function track(){
            if(!handle.isConnected)return;
            const unit=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-unit]');
            target?.classList.remove('case-drop');
            target=unit?.dataset.unit&&unit.dataset.unit!==from?unit:null;
            target?.classList.add('case-drop');
            const speed=e.clientY<90?-8:e.clientY>innerHeight-130?8:0;
            if(speed){const screen=document.getElementById('appScreen');if(screen.scrollHeight>screen.clientHeight)screen.scrollBy(0,speed);else window.scrollBy(0,speed);frame=requestAnimationFrame(track);}
        }
        track();
    };
    handle.onclick=()=>{if(!dragging)chooseMove(book,from);dragging=false;};
    handle.onlostpointercapture=handle.onpointercancel=handle.onpointerup=e=>{
        if(!start)return;
        start=null;
        cancelAnimationFrame(frame);
        handle.style.transform='';
        handle.classList.remove('moving');
        target?.classList.remove('case-drop');
        if(dragging&&target&&e.type==='pointerup')moveVolume(book.id,from,target.dataset.unit);
        target=null;
    };
}

const tasteHints={
    enemies:['Від ворогів до кохання','от врагов до любви',/ворог.{0,50}кохан|враг.{0,50}люб|ненавист.{0,50}(кохан|люб)|enemies to lovers/],
    marriage:['Фіктивний шлюб','фиктивный брак',/(фіктивн|фиктивн|договірн|договорн).{0,12}(шлюб|брак)|fake marriage/],
    chance:['Другий шанс','второй шанс',/другий шанс|второй шанс|second chance/],
    academy:['Магічна академія','магическая академия',/академ.{0,30}(магі|маги|дракон|чарів)|(?:магі|маги|дракон|чарів).{0,30}академ/]
};
let tastes={},similarCandidate=null;
function setupTastes(){
    similarCandidate=null;
    tastes={};
    if(currentUser)try{tastes=JSON.parse(readPreference(lifeKey('taste')))||{};}catch{}
    const form=document.getElementById('tasteForm');
    const levels=[['','Будь-який рівень'],['1','Легкий акцент'],['2','Помітна лінія'],['3','У центрі сюжету']];
    function draw(){
        form.replaceChildren(lifeNode('small','Для добірки «Вам може сподобатися». Рівні приблизні, за описом і жанром. Достатньо одного сюжету. Якщо вибрати статус серії, книги з невідомим статусом не показуємо.','text-muted'));
        moodFields(form);
        for(const [key,[label]] of Object.entries(tasteHints)){
            const field=lifeNode('label',label,'taste-check');
            const box=lifeNode('input');
            box.type='checkbox';box.name=key;box.checked=!!tastes[key];
            field.prepend(box);
            form.append(field);
        }
        for(const [key,title,options] of [['love','Романтика',levels],['magic','Фентезі',levels],
            ['series','Серія',[['','Усі книги'],['done','Завершена'],['ongoing','Ще виходить']]]]){
            const field=lifeChoice(title,options,tastes[key]||'',()=>{});
            field.querySelector('select').name=key;
            form.append(field);
        }
        const row=lifeNode('div',null,'life-row');
        row.append(lifeNode('button','Застосувати','primary-button'),lifeButton('Скинути',()=>apply({})));
        form.append(row);
        form.parentNode.querySelector('summary').textContent='Сюжети й настрій'+(Object.values(tastes).some(Boolean)?' · обрано':'');
    }
    function apply(value){
        if(!rememberLife('taste',JSON.stringify(value)))return;
        tastes=value;
        draw();
        form.parentNode.open=false;
        loadRealRecommendations('auto');
    }
    form.onsubmit=e=>{e.preventDefault();apply(Object.fromEntries(new FormData(form)));};
    draw();
}
function tasteReason(book){
    const text=[book.title,book.description,book.genre].join(' ').toLowerCase();
    const reasons=[];
    if(skipTopic(book)||!moodMatches(text,reasons))return null;
    const selected=Object.entries(tasteHints).filter(([key])=>tastes[key]);
    if(selected.length){
        const hit=selected.find(([,hint])=>hint[2].test(text));
        if(!hit)return null;
        reasons.push(hit[1][0]);
    }
    for(const [key,label,pattern] of [
        ['love','Романтика',/кохан|романтич|любов|влюб|закох|romance|romantasy/g],
        ['magic','Фентезі',/магі|маги|чаклу|дракон|чарів|волшеб|фентез|фэнтез|fantasy|romantasy/g]]){
        if(!tastes[key])continue;
        const score=Math.min(3,(text.match(pattern)||[]).length+Number(!!String(book.genre).toLowerCase().match(pattern)));
        if(score!==Number(tastes[key]))return null;
        reasons.push(label+' '+score+'/3');
    }
    if(tastes.series){
        const status=/(сері|сери|цикл).{0,14}(триває|продолжается|ще виходить|не заверш)|незавершен.{0,6}(сері|сери|цикл)/.test(text)?'ongoing':
            /завершен.{0,6}(сері|сери|цикл)|(сері|сери|цикл).{0,7}завершен|(заключн|фінальн|финальн).{0,10}(книг|том).{0,10}(сері|сери|цикл)/.test(text)?'done':'';
        if(status!==tastes.series)return null;
        reasons.push(status==='done'?'Завершена серія':'Серія триває');
    }
    return reasons.join(' · ');
}
function tasteQueries(codes){
    return Object.entries(tasteHints).filter(([key])=>tastes[key]).flatMap(([,hint])=>
        codes.map(language=>({source:'google',language,query:hint[language==='uk'?0:1]})));
}
