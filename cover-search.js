// Only the confirmed query is sent to catalogs, never the captured pixels.
let recognition=null;
function stopRecognition(){
    const pending=recognition;
    recognition=null;
    if(pending)pending.worker?.terminate().catch(()=>{});
    document.getElementById('photoResult').replaceChildren();
}
function photoCandidates(text){
    return [...new Set(text.split(/\r?\n/).map(s=>s.replace(/[^\p{L}\p{N}\s'’:-]+/gu,' ').replace(/\s+/g,' ').trim())
        .filter(line=>line.length>=3&&/\p{L}{3}/u.test(line)))].slice(0,8);
}
async function readCoverPhoto(input){
    const file=input.files?.[0];
    input.value='';
    if(!file)return;
    cancelBookSearch();
    const panel=document.getElementById('photoResult');
    const job={};
    recognition=job;
    const message=lifeNode('p','Читаю обкладинку на пристрої…','text-muted');
    panel.replaceChildren(message,lifeButton('Скасувати',stopRecognition));
    const url=URL.createObjectURL(file);
    let timer;
    try{
        if(!file.type.startsWith('image/')||file.size>25000000)throw Error('Invalid image');
        const image=new Image();
        image.src=url;
        await image.decode();
        if(recognition!==job)return;
        const scale=Math.min(2,1350/Math.max(image.width,image.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.round(image.width*scale);
        canvas.height=Math.round(image.height*scale);
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
        const base=new URL('ocr/',document.baseURI).href;
        async function recognize(){
            if(!window.Tesseract)await loadScript(base+'tesseract.min.js');
            if(recognition!==job)return '';
            const worker=await Tesseract.createWorker(['ukr','rus'],1,{
                workerPath:base+'worker.min.js',workerBlobURL:false,corePath:base+'tesseract-core-lstm.wasm.js',
                langPath:base.slice(0,-1),cacheMethod:'none',errorHandler:()=>{}
            });
            if(recognition!==job){await worker.terminate();return '';}
            job.worker=worker;
            await worker.setParameters({tessedit_pageseg_mode:'11'});
            return (await worker.recognize(canvas)).data.text;
        }
        const result=await Promise.race([recognize(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout')),45000);})]);
        if(recognition!==job)return;
        const lines=photoCandidates(result);
        panel.replaceChildren(lifeNode('small',lines.length?'Натисніть на назву або автора для пошуку.':'Текст не знайдено. Спробуйте ближче й без відблисків.'));
        for(const line of lines)panel.append(lifeButton(line,()=>{selectSearchMode('all',false);searchInput.value=line;runBookSearch();}));
    }catch{
        if(recognition===job)panel.textContent='Не вдалося розпізнати фото. Перевірте мережу або введіть назву вручну.';
    }finally{
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        if(recognition===job){recognition=null;job.worker?.terminate().catch(()=>{});}
    }
}
function suggestSpelling(query,books,mode){
    const {rank}=catalogQuery(query,mode);
    if(!books.length||!books.every(b=>rank(b)===6))return;
    const first=books[0];
    const suggestion=mode==='author'?first.author:first.title;
    if(!suggestion||suggestion==='Невідомий')return;
    catalogStatus.append(lifeButton('Можливо, «'+suggestion+'»?',()=>{searchInput.value=suggestion;runBookSearch();}));
}
function editionKey(book){
    return [book.googleId,book.publishedDate,book.image,book.title].join('|');
}
async function editionPicker(book){
    const user=currentUser;
    const root=lifePanel('Видання й обкладинки');
    const status=lifeNode('p','Шукаю за назвою в каталогах…','text-muted');
    const results=lifeNode('div',null,'edition-picks');
    const active=()=>root.isConnected&&libraryToolsView?.mode==='life'&&currentUser===user;
    root.append(lifeNode('h3',book.title),lifeNode('small','Перевірте автора й видання. Після підтвердження зміниться тільки обкладинка.'),status,results);
    const controller=new AbortController();
    root.cancel=()=>controller.abort();
    try{
        const result=await searchCatalogs(book.title,controller.signal,null,'title','',true);
        if(!active())return;
        const seen=new Set();
        const options=result.books.filter(item=>{
            const key=item.image||editionKey(item);
            if(seen.has(key)||catalogWords(item.title)!==catalogWords(book.title))return false;
            if(book.author&&book.author!=='Невідомий'&&authorIdentity(book.author)!==authorIdentity(item.author))return false;
            seen.add(key);return true;
        });
        status.textContent=options.length?'Збігів · '+options.length:'Точних збігів немає. Можна додати власне фото в редакторі книги.';
        for(const item of options){
            const tile=lifeNode('div',null,'edition-tile');
            const url=bookCoverUrl(item.image);
            const image=new Image();
            image.alt=item.title;
            tile.append(image,lifeNode('small',[item.author,item.source,item.publishedDate,item.pagesTotal&&item.pagesTotal+' с.'].filter(Boolean).join(' · ')));
            const button=lifeButton('Вибрати',async()=>{
                if(!active()||!confirm('Зберегти цю обкладинку для «'+book.title+'»?'))return;
                button.disabled=true;
                try{
                    const changes={image:url};
                    if(savedCover(book))changes.customCover=null;
                    await saveEditedFields(book,changes);
                    if(active()){
                        failedCovers.delete(book.id);
                        showBookDetails({...libraryBook(book.id),...changes});
                    }
                }catch{if(active())status.textContent='Не збережено. Перевірте мережу й актуальність картки.';}
                finally{button.disabled=false;}
            });
            button.disabled=true;
            image.onload=()=>{button.disabled=!url||image.naturalWidth<24;};
            image.onerror=()=>{image.onerror=null;image.src=PLACEHOLDER_IMG;button.hidden=true;};
            image.src=url||PLACEHOLDER_IMG;
            if(url)tile.append(button);
            results.append(tile);
        }
    }catch{if(active())status.textContent='Каталоги тимчасово недоступні.';}
}
const failedCovers=new Set();
function missingCovers(){
    const root=lifePanel('Книги без обкладинок');
    const missing=myLibrary.filter(b=>failedCovers.has(b.id)||(!savedCover(b)&&!bookCoverUrl(b.image)));
    root.append(lifeNode('p','Без збереженого зображення · '+missing.length));
    for(const book of missing)root.append(lifeButton(book.title+' · '+book.author,()=>editionPicker(book)));
}
async function appleSuggestions(query,language,signal,mode){
    const params=new URLSearchParams({term:query,entity:'ebook',country:'us',limit:'30'});
    if(mode==='author')params.set('attribute','authorTerm');
    if(mode==='title')params.set('attribute','titleTerm');
    const data=await catalogResponse('https://itunes.apple.com/search?'+params,signal);
    const books=(data.results||[]).flatMap(item=>{
        if(!item.trackName||!item.artistName||!item.trackId)return [];
        const description=(item.description||'').replace(/<[^>]*>/g,' ');
        const text=item.trackName+' '+description;
        // Apple Search omits language on some editions. Reject ambiguous text.
        const uk=/[іїєґ]/iu.test(text),ru=/[ыэёъ]/iu.test(text);
        if(uk===ru||language&&language!==(uk?'uk':'ru'))return [];
        return [{language:uk?'uk':'ru',title:item.trackName,author:item.artistName,googleId:'apple_'+item.trackId,
            genre:item.genres?.[0]||'',image:(item.artworkUrl100||'').replace('100x100bb','400x400bb'),
            description,publishedDate:(item.releaseDate||'').slice(0,4),source:'Apple Books'}];
    });
    return {books,hasMore:false};
}
