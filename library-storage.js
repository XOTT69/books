let shelvesReady=false;
let profileUnavailable=false;
let snapshotQueue=Promise.resolve();

function libraryBackup(){
    const settings={readingGoal:Number(readPreference('readingGoal_'+currentUser.uid))||12,
        recommendationPreferences,dismissedRecommendations:[...dismissedRecommendations]};
    return {format:'chytayko-library',version:1,settings,shelves:shelfNames,catalog:{...shelfCatalog,...deviceShelfCatalog},
        records:allBookRecords.map(backupBookRecord)};
}

function downloadFile(blob,name){
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download=name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function downloadBackup(file,date){
    const blob=new Blob([JSON.stringify(file,null,2)],{type:'application/json'});
    downloadFile(blob,'chytayko_'+date+'.json');
}

function epubPrefix(user){
    return 'chytayko-epub:'+encodeURIComponent(user.uid)+':';
}

async function localEpub(user,id,previous=false){
    const key=epubPrefix(user)+encodeURIComponent(id);
    if(previous)return localforage.getItem('previous:'+key);
    // Earlier releases stored only the book ID. Leave original files intact.
    return (await localforage.getItem(key))??localforage.getItem('epub_'+id);
}

async function storeEpub(user,id,data,original){
    const key=epubPrefix(user)+encodeURIComponent(id);
    if(original)await localforage.setItem('previous:'+key,original);
    await localforage.setItem(key,data);
}

async function exportEpub(id,previous=false){
    const book=libraryBook(id);
    const user=currentUser;
    if(!book)return;
    const data=await localEpub(user,id,previous).catch(()=>null);
    if(user!==currentUser)return;
    if(!data){alert('Не вдалося прочитати файл на пристрої.');return;}
    downloadFile(new Blob([data],{type:'application/epub+zip'}),previous?book.title+'-попередня.epub':book.lastFileName||book.title+'.epub');
}

function exportLibrary(){
    if(pendingImport?.running){
        alert('Дочекайтеся завершення імпорту, щоб отримати повну копію.');
        return;
    }
    if(!currentUser||!libraryReady){
        alert('Дочекайтеся синхронізації книг.');
        return;
    }
    if(!shelvesReady&&!confirm('Полиці ще не синхронізовано. Завантажити копію книг з доступними на пристрої полицями?'))return;
    downloadBackup(libraryBackup(),todayDate());
}

function updateLibraryCounts(){
    const unknown=myLibrary.filter(book=>!Object.hasOwn(bookStatusLabels,book.status)).length;
    const notes=myLibrary.filter(book=>typeof book.review==='string'&&book.review.trim()).length;
    const quotes=myLibrary.reduce((sum,book)=>sum+(book.highlights?.length||0),0);
    document.getElementById('libraryCounts').textContent=[
        'Записів '+myLibrary.length,'Завершень '+readingWorks.reduce((sum,work)=>sum+completionDates(work).length,0),'Нотаток '+notes,'Цитат '+quotes,
        'У кошику '+trashedBooks.length,...(unknown?['Потребують перевірки у вкладці «Усі» '+unknown]:[])
    ].join(' · ');
}

function dailyBackupKey(uid,date){
    return 'chytayko-copy:'+uid+':'+date;
}

async function showDailyCopies(user){
    const holder=document.getElementById('dailyCopies');
    const prefix=dailyBackupKey(user.uid,'');
    const available=await localforage.keys();
    if(user!==currentUser)return;
    const keys=available.filter(key=>key.startsWith(prefix)).sort().reverse();
    holder.replaceChildren();
    const single=(key,label)=>lifeButton(label,async()=>{
        const file=await localforage.getItem(key).catch(()=>null);
        if(user===currentUser)chooseBackupBook(file);
    });
    for(const key of [updateCopyKey(user.uid),'previousVersion38:'+user.uid,'previousVersion37:'+user.uid]){
        if(available.includes(key))holder.append(single(key,key.startsWith('preUpdate')?'Одна книга до оновлення':key.startsWith('previousVersion38')?'Одна книга до v38':'Одна книга до v37'));
    }
    if(!keys.length)return;
    const details=document.createElement('details');
    const summary=document.createElement('summary');
    summary.textContent='Копії на цьому пристрої · '+keys.length;
    details.append(summary);
    for(const key of keys){
        const date=key.slice(prefix.length);
        const button=document.createElement('button');
        button.className='secondary-button';
        button.textContent='Завантажити · '+formatReadingDate(date);
        button.onclick=async()=>{
            const file=await localforage.getItem(key).catch(()=>null);
            if(user!==currentUser)return;
            if(file)downloadBackup(file,date);
            else alert('Не вдалося прочитати копію.');
        };
        details.append(button,single(key,'Одна книга · '+formatReadingDate(date)));
    }
    holder.append(details);
}

// Preserve the first confirmed snapshot of each active day before edits.
let lastDailyKey;
function saveDailyCopy(){
    saveCloudCopy();
    if(pendingImport?.running)return;
    if(!libraryReady||(!shelvesReady&&!profileUnavailable)||!currentUser||!allBookRecords.length)return;
    const user=currentUser;
    const key=dailyBackupKey(user.uid,todayDate());
    if(lastDailyKey===key)return;
    lastDailyKey=key;
    const file=libraryBackup();
    snapshotQueue=snapshotQueue.then(async()=>{
        const previous=await localforage.getItem(key);
        if(user!==currentUser)return;
        if(!previous){
            verifyCopy(file,user);
            await localforage.setItem(key,file);
        }
        const verified=verifyCopy(await localforage.getItem(key),user,previous||file);
        document.getElementById('verifiedCopy').textContent='Пробне відновлення пройдено · записів '+verified.count+' · читань '+verified.readings;
        if(!previous){
            const keys=(await localforage.keys()).filter(k=>k.startsWith(dailyBackupKey(user.uid,''))).sort().reverse();
            for(const expired of keys.slice(30))await localforage.removeItem(expired);
        }
        await showDailyCopies(user);
    }).catch(error=>{
        console.warn(error);
        if(lastDailyKey===key)lastDailyKey=null;
        if(currentUser===user)document.getElementById('verifiedCopy').textContent='Не вдалося створити локальну копію. Завантажте JSON.';
    });
}

// Each editor keeps the revision it opened, including when its sheet is dismissed.
const reviewDrafts=new Map();
function readReviewHistory(key){
    try{
        const items=JSON.parse(readPreference(key));
        if(Array.isArray(items))return items.filter(item=>typeof item?.text==='string');
    }catch{}
    return [];
}

function bindReviewEditor(book){
    const user=currentUser;
    const id=book.id;
    const key='review:'+user.uid+':'+id;
    const notes=document.getElementById('reviewText_'+id);
    const button=notes.previousElementSibling.querySelector('button');
    const status=document.createElement('div');
    status.className='review-status';
    status.setAttribute('role','status');
    notes.after(status);
    const saved=book.review||'';
    const versionsKey=key+':history';
    const versions=document.createElement('details');
    versions.className='history-edit';
    status.after(versions);
    function displayVersions(){
        const previous=readReviewHistory(versionsKey);
        versions.hidden=!previous.length;
        const title=document.createElement('summary');
        title.textContent='Попередні нотатки на пристрої';
        versions.replaceChildren(title);
        for(const entry of previous){
            const value=document.createElement('p');
            value.textContent=entry.text;
            const restore=document.createElement('button');
            restore.className='secondary-button';
            restore.textContent='Вставити версію за '+new Date(entry.time).toLocaleString('uk-UA');
            restore.onclick=()=>{
                if(notes.value!==base&&!confirm('Замінити поточну чернетку вибраною версією?'))return;
                notes.value=entry.text;
                remember();
                notes.focus();
            };
            versions.append(value,restore);
        }
    }
    displayVersions();
    let draft=reviewDrafts.get(key);
    if(!draft){
        try{draft=JSON.parse(readPreference(key));}catch{}
    }
    let base=saved;
    let timer,saving=false;
    if(draft&&typeof draft.value==='string'&&draft.value!==saved){
        notes.value=draft.value;
        base=draft.base;
        status.textContent='Відновлено чернетку';
    }
    function remember(){
        draft={value:notes.value,base};
        reviewDrafts.set(key,draft);
        try{
            localStorage.setItem(key,JSON.stringify(draft));
            status.textContent='Чернетка на пристрої';
        }catch{status.textContent='Чернетка тільки в пам’яті. Збережіть перед виходом.';}
    }
    async function save(){
        clearTimeout(timer);
        if(saving||user!==currentUser)return;
        const value=notes.value;
        if(!draft&&value===base)return;
        if(!draft||draft.value!==value)remember();
        const pending=draft;
        if(reviewDrafts.has(key)&&reviewDrafts.get(key)!==pending)return;
        saving=true;
        button.disabled=true;
        status.textContent='Зберігаємо…';
        try{
            const changes=await changeBook(id,latest=>{
                const remote=latest.review||'';
                if(remote!==base&&remote!==value){
                    const conflict=new Error('review-conflict');
                    conflict.remote=remote;
                    throw conflict;
                }
                return {review:value};
            });
            if(!changes)throw new Error('unavailable');
            if(base&&base!==value){
                const previous=readReviewHistory(versionsKey);
                try{
                    localStorage.setItem(versionsKey,JSON.stringify([{text:base,time:Date.now()},...previous].slice(0,10)));
                    displayVersions();
                }catch(error){console.warn(error);}
            }
            base=value;
            if(reviewDrafts.get(key)===pending||!reviewDrafts.has(key)){
                reviewDrafts.delete(key);
                try{
                    const local=JSON.parse(readPreference(key));
                    if(local?.value===value)localStorage.removeItem(key);
                }catch{}
                draft=null;
                status.textContent='Збережено';
            }else if(notes.value!==value&&reviewDrafts.get(key)===draft){
                remember();
                timer=setTimeout(save,600);
            }
        }catch(error){
            status.textContent=error.message==='review-conflict'
                ?'Нотатку змінено на іншому пристрої. Скопіюйте чернетку перед заміною.'
                :'Збереження не підтверджено. Повторіть, коли з’явиться зв’язок.';
            if(error.message==='review-conflict'&&user===currentUser){
                const remote=error.remote;
                const compare=document.createElement('details');
                const title=document.createElement('summary');
                title.textContent='Переглянути збережену версію';
                const text=document.createElement('p');
                text.textContent=remote;
                const use=document.createElement('button');
                use.className='secondary-button';
                use.textContent='Зберегти мою версію замість цієї';
                use.onclick=()=>{base=remote;remember();save();};
                compare.append(title,text,use);
                status.append(compare);
            }
        }finally{saving=false;button.disabled=false;}
    }
    notes.oninput=()=>{
        remember();
        clearTimeout(timer);
        timer=setTimeout(save,900);
    };
    button.onclick=save;
    if(draft&&notes.value!==saved)reviewDrafts.set(key,draft);
    else draft=null;
    notes.onblur=()=>{if(draft&&user===currentUser)save();};
}
