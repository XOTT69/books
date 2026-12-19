// Compare only confirmed snapshots. Never write recovery data into the live
// collection without a preview and a separate user action.
const trackedFields=['title','author','image','customCover','seriesName','seriesNumber','genre','language','status','rating','dateStarted','dateFinished','rereads','activeReread','review','journal','highlights','shelves','shelfIds','tags','favorite','deletedAt'];
let protectionQueue=Promise.resolve();
const revisionKey=(uid,id)=>'history34:'+encodeURIComponent(uid)+':'+encodeURIComponent(id);
const missingKey=uid=>'missing34:'+uid;
const protectedValues=book=>Object.fromEntries(trackedFields.filter(k=>Object.hasOwn(book,k)).map(k=>[k,book[k]]));

function recoveryPreview(file){
    if(!currentUser||!libraryReady||pendingImport?.running){alert('Дочекайтеся завершення синхронізації та імпорту.');return;}
    const plan=createRestorePlan(file,currentUser);
    pendingImport=plan;
    renderImportPlan();
    openLibraryTools('import');
}
function protectSnapshot(user,records){
    const key='library_cache_'+user.uid;
    const output=document.getElementById('integrityState');
    protectionQueue=protectionQueue.then(async()=>{
        const previous=await localforage.getItem(key)||[];
        const marker='cacheVersion:'+user.uid;
        if(await localforage.getItem(marker)!==38){
            const prior='previousVersion38:'+user.uid;
            if(previous.length&&!await localforage.getItem(prior))await localforage.setItem(prior,previous);
            await localforage.setItem(marker,38);
        }
        const current=new Map(records.map(book=>[book.id,book]));
        if(current.size!==records.length||!Array.isArray(previous))throw Error('Invalid cache');
        await checkLosses(user,previous,records);
        const lost=new Map((await localforage.getItem(missingKey(user.uid))||[]).map(book=>[book.id,book]));
        for(const book of previous){
            const latest=current.get(book.id);
            if(!latest){lost.set(book.id,book);continue;}
            if(!trackedFields.some(field=>latest[field]!==book[field]&&!dataEquals(latest[field],book[field])))continue;
            const id=revisionKey(user.uid,book.id);
            const entries=await localforage.getItem(id)||[];
            const data=protectedValues(book);
            if(!dataEquals(entries[0]?.data,data)){
                await localforage.setItem(id,[{time:Date.now(),data},...entries.filter(entry=>entry.time>=Date.now()-30*86400000)]);
            }
        }
        // Preserve missing records even across later launches. A new server
        // response can only resolve the warning when that exact ID returns.
        if(lost.size)await localforage.setItem(missingKey(user.uid),[...lost.values()]);
        const absent=[...lost.values()].filter(book=>!current.has(book.id));
        if(!absent.length||records.length)await localforage.setItem(key,records);
        if(user!==currentUser)return;
        const banner=document.getElementById('missingNotice');
        banner.hidden=!absent.length;
        banner.onclick=null;
        output.replaceChildren();
        if(!absent.length){
            output.textContent=previous.length?'Перевірено записи · '+records.length:'Створено початкову копію · '+records.length;
            return;
        }
        output.textContent='На сервері бракує записів · '+absent.length+'. Збережено на пристрої.';
        const recover=document.createElement('button');
        recover.className='secondary-button';
        recover.textContent='Перевірити відсутні книги';
        recover.onclick=()=>{
            if(user!==currentUser)return;
            try{recoveryPreview(absent);}catch{downloadBackup(absent,todayDate());}
        };
        output.append(recover);
        banner.textContent='Потрібна перевірка · відсутніх записів '+absent.length+' · Переглянути';
        banner.onclick=recover.onclick;
    }).catch(error=>{
        console.warn(error);
        if(currentUser===user)output.textContent='Перевірку копії не завершено. Завантажте резервний JSON.';
    });
    return protectionQueue;
}

async function showRevisions(holder,book){
    const user=currentUser;
    holder.textContent='Перевіряємо попередні версії…';
    try{
        await protectionQueue;
        const entries=await localforage.getItem(revisionKey(user.uid,book.id))||[];
        if(user!==currentUser||!holder.isConnected)return;
        holder.replaceChildren();
        if(!entries.length)holder.textContent='Попередніх версій на цьому пристрої ще немає.';
        for(const {time,data} of entries){
            const item=document.createElement('details');
            const title=document.createElement('summary');
            title.textContent=new Date(time).toLocaleString('uk-UA')+' · '+(data.title||'Без назви');
            const body=document.createElement('p');
            body.textContent=[importSummary('history',data),data.review,journalSummary(data),...(data.highlights||[]).map(q=>q?.text)].filter(Boolean).join('\n');
            item.append(title,body);
            const choose=document.createElement('button');
            choose.type='button';
            choose.className='secondary-button';
            choose.textContent='Порівняти й вибрати поля';
            choose.onclick=()=>{
                if(user!==currentUser||!libraryBook(book.id))return;
                const latest=libraryBook(book.id);
                if(!libraryReady||pendingImport?.running){alert('Дочекайтеся синхронізації.');return;}
                const plan=createRestorePlan([{...latest,...data}],user);
                if(!plan.rows[0].conflicts.length){alert('Дати, нотатки, цитати й щоденник уже збігаються.');return;}
                closeAllSheets();
                pendingImport=plan;
                renderImportPlan();
                openLibraryTools('import');
            };
            item.append(choose);
            selectiveRecovery(item,book.id,data);
            holder.append(item);
        }
    }catch{holder.textContent='Не вдалося прочитати історію на пристрої.';}
}

// Existing fields are always kept by default. Restore missing quotes and
// rereads additively, and re-check each selected field in the transaction.
function recoveryFields(current,data){
    const conflicts=[];
    function offer(id,label,changes){
        const fields=Object.keys(changes);
        if(!fields.length||fields.every(k=>dataEquals(current[k],changes[k])))return;
        const before=Object.fromEntries(fields.map(k=>[k,current[k]]));
        conflicts.push({id,label,fields,before,after:changes,changes});
    }
    if(data.journal)offer('journal','Щоденник',{journal:{...current.journal,...data.journal}});
    if(typeof data.review==='string'&&data.review.trim())offer('notes','Нотатка',{review:data.review});
    if(dateValue(data.dateStarted)||dateValue(data.dateFinished)){
        const dateStarted=dateValue(data.dateStarted)||current.dateStarted||null;
        const dateFinished=dateValue(data.dateFinished)||current.dateFinished||null;
        if(!dateStarted||!dateFinished||dateStarted<=dateFinished)offer('dates','Дати читання',{dateStarted,dateFinished});
    }
    for(const [field,id,label] of [['rereads','rereads','Доповнити перечитування'],['highlights','quotes','Повернути цитати']]){
        if(!Array.isArray(data[field])||!data[field].length)continue;
        const union=[...(current[field]||[])];
        for(const entry of data[field]){
            if(!union.some(existing=>dataEquals(existing,entry)))union.push(entry);
        }
        offer(id,label,{[field]:union});
    }
    return conflicts;
}

// Dedicated owner-only Firestore collection, separate from books.
// An atomic transaction publishes the manifest with every part or none.
const cloudCollection=user=>db.collection('users').doc(user.uid).collection('libraryBackups');
const cloudPreference=user=>'dailyCloud34:'+user.uid;
let cloudRunning=null;
let cloudCompleted='';
function backupDigestText(file){
    return JSON.stringify(file);
}
async function digestText(text){
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
async function writeCloudFile(collection,date,file,user){
    const text=backupDigestText(file);
    const bytes=new TextEncoder().encode(text);
    if(!file.records.length||bytes.length>7000000)throw Error('backup-size');
    const parts=text.match(/[\s\S]{1,150000}/gu);
    const digest=await digestText(text);
    const ref=collection.doc(date);
    return db.runTransaction(async tx=>{
        const saved=await tx.get(ref);
        if(user!==currentUser)throw Error('account');
        if(saved.exists)return saved.data();
        const manifest={date,digest,count:file.records.length,parts:parts.length};
        parts.forEach((text,i)=>tx.set(ref.collection('parts').doc(String(i)),{text}));
        tx.set(ref,manifest);
        return manifest;
    });
}
async function readCloudFile(ref,manifest){
    if(!Number.isInteger(manifest.parts)||manifest.parts<1||manifest.parts>47)throw Error('Invalid manifest');
    const parts=await Promise.all(Array.from({length:manifest.parts},(_,i)=>ref.collection('parts').doc(String(i)).get()));
    const text=parts.map(part=>part.data().text).join('');
    if(await digestText(text)!==manifest.digest)throw Error('Checksum mismatch');
    const file=JSON.parse(text);
    if(file.records.length!==manifest.count)throw Error('Record count mismatch');
    return file;
}

function resetCloud(){
    cloudCompleted='';
    document.getElementById('cloudCopies').replaceChildren();
    document.getElementById('cloudStatus').textContent='';
    document.getElementById('cloudEnabled').checked=Boolean(currentUser&&readPreference(cloudPreference(currentUser))==='yes');
}
function changeCloud(enabled){
    if(!currentUser)return;
    try{localStorage.setItem(cloudPreference(currentUser),enabled?'yes':'no');}
    catch{resetCloud();alert('Не вдалося зберегти налаштування на пристрої.');return;}
    if(enabled)saveCloudCopy();
    else document.getElementById('cloudStatus').textContent='Автоматичні копії вимкнено. Наявні копії залишаються в хмарі.';
}
async function saveCloudCopy(){
    const user=currentUser,date=todayDate();
    if(!user||readPreference(cloudPreference(user))!=='yes'||cloudRunning===user||cloudCompleted===user.uid+date)return;
    const status=document.getElementById('cloudStatus');
    if(!libraryReady||!shelvesReady||pendingImport?.running||!allBookRecords.length){
        status.textContent='Очікуємо повну синхронізацію книг і полиць.';
        return;
    }
    cloudRunning=user;
    status.textContent='Перевіряємо хмарну копію…';
    try{
        const file=libraryBackup();
        await protectionQueue;
        if(currentUser!==user||!libraryReady||!shelvesReady||pendingImport?.running||readPreference(cloudPreference(user))!=='yes')return;
        const ids=new Set(file.records.map(book=>book.id));
        const missing=await localforage.getItem(missingKey(user.uid))||[];
        if(missing.some(book=>!ids.has(book.id)))throw Error('incomplete');
        if(currentUser!==user)return;
        const collection=cloudCollection(user);
        const manifest=await writeCloudFile(collection,date,file,user);
        const verified=await readCloudFile(collection.doc(date),manifest);
        if(currentUser===user)verifyCopy(verified,user);
        if(user!==currentUser||readPreference(cloudPreference(user))!=='yes')return;
        status.textContent='Перевірена копія за '+formatReadingDate(date)+' · записів '+manifest.count;
        cloudCompleted=user.uid+date;
    }catch(error){
        if(user===currentUser)status.textContent=error.message==='incomplete'?'Копію призупинено. Перевірте відсутні записи.':
            'Хмарну копію не підтверджено. Завантажте JSON на пристрій.';
    }finally{if(cloudRunning===user)cloudRunning=null;}
}

async function listCloudCopies(){
    const user=currentUser;
    if(!user)return;
    const holder=document.getElementById('cloudCopies');
    holder.textContent='Шукаємо копії…';
    try{
        const result=await cloudCollection(user).orderBy('date','desc').limit(30).get({source:'server'});
        if(user!==currentUser)return;
        holder.textContent=result.empty?'Збережених копій поки немає.':'Останні копії';
        for(const doc of result.docs){
            const button=document.createElement('button');
            button.className='secondary-button';
            button.textContent='Порівняти · '+formatReadingDate(doc.id)+' · '+doc.data().count+' зап.';
            const compare=async single=>{
                if(user!==currentUser)return;
                button.disabled=true;
                try{
                    const file=await readCloudFile(doc.ref,doc.data());
                    if(user===currentUser)single?chooseBackupBook(file):recoveryPreview(file);
                }catch{if(user===currentUser)alert('Не вдалося перевірити копію. Змін немає.');}
                finally{button.disabled=false;}
            };
            button.onclick=()=>compare(false);
            holder.append(button,lifeButton('Одна книга · '+formatReadingDate(doc.id),()=>compare(true)));
        }
    }catch{if(user===currentUser)holder.textContent='Не вдалося прочитати хмарні копії. Перевірте доступ і мережу.';}
}
