// Public output is deliberately constructed without spreading the private book.
function publicTitle(book){
    return {title:String(book.title||''),author:String(book.author||'')};
}
async function shareText(text){
    try{
        if(navigator.share)await navigator.share({text});
        else{await navigator.clipboard.writeText(text);alert('Скопійовано');}
    }catch(e){if(e.name!=='AbortError')prompt('Скопіюйте текст',text);}
}
function shareTitle(book){
    const data=publicTitle(book);
    const root=lifePanel('Поділитися книгою');
    root.append(lifeNode('p',[data.title,data.author].join('\n'),'life-note'),
        lifeNode('small','Лише назва й автор. Усі ваші записи приватні.','text-muted'),
        lifeButton('Надіслати',()=>shareText([data.title,data.author].join(' — ')),'primary-button'),
        lifeButton('Спільна полиця або порада',()=>sharedShelf(data)));
    const canvas=storyCard(data);
    root.append(canvas,lifeButton('Завантажити Stories · PNG',()=>canvas.toBlob(blob=>{
        if(blob)downloadFile(blob,'chytayko-story.png');
        else alert('Не вдалося створити зображення.');
    })));
}
function storyCard({title,author}){
    const canvas=lifeNode('canvas',null,'story-card');
    canvas.width=1080;canvas.height=1920;
    const ctx=canvas.getContext('2d');
    const bg=ctx.createLinearGradient(0,0,1080,1920);
    bg.addColorStop(0,'#fff8f9');bg.addColorStop(1,'#e9bed1');
    ctx.fillStyle=bg;ctx.fillRect(0,0,1080,1920);
    ctx.strokeStyle='#b58097';ctx.lineWidth=3;
    ctx.beginPath();ctx.roundRect(74,95,932,1730,466);ctx.stroke();
    ctx.textAlign='center';
    ctx.fillStyle='#86526a';ctx.font='52px Georgia';
    ctx.fillText('ЧитайКо',540,320);
    ctx.font='96px Georgia';ctx.fillText('♡',540,500);
    function wrap(text,mid,size,limit){
        ctx.font=size+'px Georgia';
        const lines=[];
        let line='';
        for(const word of text.split(/\s+/)){
            if(line&&ctx.measureText(line+' '+word).width>805){lines.push(line);line='';}
            line+=(line?' ':'')+word;
        }
        lines.push(line);
        if(lines.length>limit){lines.length=limit;lines[limit-1]+='…';}
        lines.forEach((value,i)=>ctx.fillText(value,540,mid+size*1.18*(i-(lines.length-1)/2),805));
    }
    ctx.fillStyle='#482939';wrap(title,910,85,6);
    ctx.fillStyle='#79485e';wrap(author,1370,51,3);
    ctx.fillText('✧',540,1610);
    return canvas;
}

async function sharedShelf(selected){
    const user=currentUser;
    const root=lifePanel('Читаємо разом');
    const active=()=>user===currentUser&&root.isConnected&&libraryToolsView?.mode==='life';
    const pairs=db.collection('readingPairs');
    const timestamp=()=>firebase.firestore.FieldValue.serverTimestamp();
    const server={source:'server'};
    const status=lifeNode('p','Перевіряю доступ…','text-muted');
    status.role='status';
    const list=lifeNode('div',null,'life-stack');
    root.append(lifeNode('small','Спільна полиця для двох. Учасники бачать тільки назву полиці та додані вручну назви книг з авторами. Код діє 24 години для першого, хто його прийме. Надішліть його приватно.','text-muted'),status,list);
    if(selected)root.prepend(lifeNode('strong',selected.title));
    let busy=false;
    async function run(action){
        if(!active()||busy)return;
        if(!navigator.onLine){status.textContent='Потрібне підключення до мережі.';return;}
        busy=true;
        status.textContent='Зачекайте…';
        try{
            await action();
            if(active())await refresh();
        }catch(error){
            if(active()){
                status.textContent=error.code==='permission-denied'?'Немає доступу до спільної полиці. Перевірте запрошення або доступність функції.':'Не вдалося оновити спільні полиці. Перевірте мережу.';
                if(error.code==='permission-denied')list.replaceChildren();
            }
        }
        finally{busy=false;}
    }
    function post(ref,kind){
        if(confirm('Додати «'+selected.title+'» для обох учасників?')){
            run(()=>ref.collection('items').add({...publicTitle(selected),kind,sender:user.uid,created:timestamp()}));
        }
    }
    async function refresh(){
        const snapshots=await Promise.all(['owner','guest'].map(field=>pairs.where(field,'==',user.uid).get(server)));
        if(!active())return;
        const docs=snapshots.flatMap(s=>s.docs).filter(d=>!d.data().closed);
        list.replaceChildren();
        status.textContent=docs.length?'':'Поки немає спільних полиць.';
        for(const doc of docs){
            const {name,guest,created}=doc.data(),ref=doc.ref;
            const section=lifeNode('section',null,'life-stack card shared-unit');
            section.append(lifeNode('h3',name));
            list.append(section);
            if(!guest){
                if(Date.now()-created.toMillis()<86400000)section.append(lifeButton('Надіслати код запрошення',()=>shareText(doc.id)));
                else section.append(lifeNode('p','Запрошення прострочено'));
            }else{
                if(selected)section.append(lifeButton('На полицю',()=>post(ref,'book')),lifeButton('Порадити іншому учаснику',()=>post(ref,'pick'),'primary-button'));
                const items=await ref.collection('items').orderBy('created','desc').get(server);
                if(!active())return;
                for(const item of items.docs){
                    const {title,author,kind,sender}=item.data();
                    const own=sender===user.uid;
                    const entry=lifeNode('div',null,'life-note');
                    entry.append(lifeNode('small',(own?'Ви':'Інший учасник')+(kind==='pick'?' · порада':' · на полиці')),
                        lifeNode('p',title+' — '+author));
                    if(own)entry.append(lifeButton('Прибрати',()=>{
                        if(confirm('Прибрати зі спільної полиці?'))run(()=>item.ref.delete());
                    }));
                    else entry.append(lifeButton('Скопіювати назву',async()=>{
                        try{await navigator.clipboard.writeText(title);status.textContent='Назву скопійовано';}
                        catch{prompt('Назва книги',title);}
                    }));
                    section.append(entry);
                }
            }
            section.append(lifeButton(guest?'Закрити доступ для обох':'Скасувати запрошення',()=>{
                if(confirm('Закрити доступ до спільної полиці? Особисті книги залишаться.'))run(()=>ref.update({closed:true}));
            }));
        }
    }
    root.append(lifeButton('Оновити',()=>run(()=>{})),lifeButton('Створити спільну полицю',()=>{
        const name=prompt('Назва спільної полиці до 32 символів')?.trim();
        if(!name)return;
        if(name.length>32){status.textContent='Скоротіть назву до 32 символів.';return;}
        const code=Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
        run(()=>pairs.doc(code).set({name,owner:user.uid,guest:null,closed:false,created:timestamp()}));
    }),lifeButton('Прийняти запрошення',()=>{
        const code=prompt('Введіть приватний код')?.trim();
        if(!code)return;
        if(!/^[0-9a-f]{48}$/.test(code)){status.textContent='Невірний формат коду.';return;}
        if(confirm('Приєднатися до полиці? Додавайте лише книги, які готові показати іншому учаснику.'))run(()=>pairs.doc(code).update({guest:user.uid}));
    }));
    await run(()=>{});
}
