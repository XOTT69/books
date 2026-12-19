// Exercise the exact restore parser in memory. No Firestore writes, even for missing IDs.
function verifyCopy(copy,user,source=copy){
    if(!user||currentUser!==user||!copy?.records?.length||!dataEquals(source,copy))throw Error('Incomplete copy');
    const plan=createRestorePlan(copy,user);
    const replay=plan.rows.map(row=>({...row.data,id:row.ref.id}));
    if(!dataEquals(replay,copy.records))throw Error('Restore mismatch');
    return {count:replay.length,readings:plan.count};
}
function readingLoss(previous,records){
    const current=new Map(records.map(book=>[book.id,book]));
    return previous.filter(book=>{
        const latest=current.get(book.id);
        if(!latest)return true;
        if(isBookTrashed(book))return false;
        const dates=new Set(completionDates(latest));
        return isBookTrashed(latest)||new Set(completionDates(book)).size>dates.size;
    });
}
function lossPanel(user,losses){
    const banner=document.getElementById('readingWarning');
    banner.hidden=!losses.length;
    banner.onclick=null;
    if(!losses.length)return;
    banner.textContent='Стало менше книг або читань · Перевірити ('+losses.length+')';
    banner.onclick=()=>{
        if(user!==currentUser)return;
        const root=lifePanel('Перевірка бібліотеки');
        root.append(lifeNode('p','Попередні версії на цьому пристрої. Перегляньте зміни перед відновленням.'));
        for(const record of losses)root.append(lifeButton(record.title+' · '+completionDates(record).join(', '),()=>recoveryPreview([record])));
        root.append(lifeButton('Підтверджую зміни',async()=>{
            if(user!==currentUser||!confirm('Прибрати попередження? Книги та їхня історія залишаться без змін.'))return;
            const key='loss38:'+user.uid;
            await protectionQueue;
            if(!dataEquals(losses,await localforage.getItem(key))){alert('Список змінився. Відкрийте його ще раз.');return;}
            await localforage.setItem(key,[]);
            if(user===currentUser){banner.hidden=true;closeAllSheets();}
        }));
    };
}
async function checkLosses(user,previous,records){
    const key='loss38:'+user.uid;
    const existing=(await localforage.getItem(key))||[];
    const losses=new Map(readingLoss(existing,records).map(book=>[book.id,book]));
    for(const book of readingLoss(previous,records))if(!losses.has(book.id))losses.set(book.id,book);
    const list=[...losses.values()];
    if(!dataEquals(existing,list))await localforage.setItem(key,list);
    if(user===currentUser)lossPanel(user,list);
}
function selectiveRecovery(holder,id,data){
    const user=currentUser;
    const latest=libraryBook(id);
    if(!latest)return;
    const group=lifeNode('details',null,'history-edit');
    group.append(lifeNode('summary','Відновити один елемент'));
    function add(label,changes){
        group.append(lifeButton(label,()=>{
            if(user!==currentUser||!libraryBook(id)||!libraryReady)return;
            const current=libraryBook(id);
            if(Object.keys(changes).some(key=>!dataEquals(current[key],latest[key]))){
                alert('Запис змінився. Відкрийте історію ще раз.');return;
            }
            recoveryPreview([{...current,...changes}]);
        }));
    }
    if(data.review&&data.review!==latest.review)add('Нотатка · '+data.review.slice(0,60),{review:data.review});
    for(const q of data.highlights||[]){
        if(!latest.highlights?.some(v=>dataEquals(v,q)))add('Цитата · '+q.text.slice(0,80),{highlights:[...(latest.highlights||[]),q]});
    }
    for(const [date,entry] of Object.entries(data.journal||{})){
        if(!dataEquals(latest.journal?.[date],entry))add('Щоденник · '+(formatReadingDate(date)||date),{journal:{...latest.journal,[date]:entry}});
    }
    for(const [date,starts] of readingStartsByCompletion([data])){
        if(completionDates(latest).includes(date))continue;
        const started=[...starts].sort()[0]||null;
        // Preserve the current first reading if it already has a date.
        const changes=latest.dateFinished?{rereads:[...(latest.rereads||[]),{started,finished:date}]}:
            {dateFinished:date,dateStarted:started||latest.dateStarted||null};
        if(!changes.dateStarted||changes.dateStarted<=date)add('Читання · '+formatReadingDate(date),changes);
    }
    if(group.children.length>1)holder.append(group);
}
async function saveEditedFields(book,fields){
    const saved=await changeBook(book.id,latest=>{
        for(const key of Object.keys(fields)){
            if(!dataEquals(book[key],latest[key])&&!dataEquals(fields[key],latest[key]))throw Error('edit-conflict');
        }
        return fields;
    });
    if(!saved)throw Error('edit-conflict');
}
