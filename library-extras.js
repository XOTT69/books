// Presentation preferences stay on this device and never modify book records.
function appearanceKey(){return 'appearance34:'+currentUser?.uid;}
function setAppearance(save=false){
    let prefs={};
    if(!save)try{prefs=JSON.parse(readPreference(appearanceKey()))||{};}catch{}
    for(const field of ['accent','density']){
        const select=document.getElementById('pref-'+field);
        if(!save)select.value=prefs[field]||select.options[0].value;
        document.body.dataset[field]=prefs[field]=select.value||select.options[0].value;
    }
    if(save)try{localStorage.setItem(appearanceKey(),JSON.stringify(prefs));}catch{}
}

function guessSeries(book){
    if(seriesName(book))return;
    const match=String(book.title||'').match(/^(.{2,100}?)\s*[.:,–—-]?\s+(?:книга|том|частина|часть|book|vol\.?)\s*№?\s*(\d{1,3})(?:\s|[.:,–—-]|$)/iu);
    if(match)return {name:match[1].trim(),number:Number(match[2])};
}
function seriesPanel(book,holder){
    if(!seriesName(book)){
        const guess=guessSeries(book);
        if(!guess)return;
        const button=document.createElement('button');
        button.className='secondary-button';
        button.textContent='Можлива серія · '+guess.name+' № '+guess.number+' · Перевірити';
        button.onclick=()=>{
            openRecordEditor(book.id);
            document.getElementById('editSeries').value=guess.name;
            document.getElementById('editVolume').value=guess.number;
        };
        holder.append(button);
        return;
    }
    const seriesKey=labelKey(seriesName(book));
    const group=myLibrary.filter(item=>labelKey(seriesName(item))===seriesKey);
    const works=new Map();
    for(const item of group){
        const key=bookWorkKey(item)||item.id;
        if(!works.has(key)||isCompleted(item))works.set(key,item);
    }
    const sorted=[...works.values()].sort((a,b)=>(volumeNumber(a)??Infinity)-(volumeNumber(b)??Infinity));
    const next=sorted.find(item=>!isCompleted(item)&&item.status!=='abandoned'&&item.id!==book.id&&
        (volumeNumber(item)??Infinity)>(volumeNumber(book)??-1));
    const list=document.createElement('details');
    const summary=document.createElement('summary');
    summary.textContent=seriesName(book)+(volumeNumber(book)===null?'':' · № '+volumeNumber(book));
    const gaps=seriesGaps(group);
    if(gaps.length){
        const missing=document.createElement('button');
        missing.className='series-gaps';
        missing.textContent='Пошук у серії · бракує № '+gaps.slice(0,8).join(', ')+(gaps.length>8?' та ще '+(gaps.length-8):'');
        missing.onclick=()=>{
            closeAllSheets();
            openBookSearch();
            searchInput.value=seriesName(book);
            runBookSearch();
        };
        holder.append(missing);
    }
    if(sorted.length<2){
        const caption=document.createElement('p');
        caption.className='series-caption';
        caption.textContent=summary.textContent;
        holder.append(caption);
        return;
    }
    const progress=document.createElement('small');
    progress.textContent='Прочитано '+sorted.filter(isCompleted).length+' із '+sorted.length;
    summary.append(progress);
    list.append(summary);
    for(const item of sorted){
        const row=document.createElement('button');
        row.type='button';
        row.disabled=item.id===book.id;
        row.textContent=(isCompleted(item)?'✓ ':'')+(volumeNumber(item)===null?'':'№ '+volumeNumber(item)+' · ')+item.title;
        row.onclick=()=>showLibraryBook(item.id);
        list.append(row);
    }
    holder.append(list);
    if(next&&!(volumeNumber(book)&&gaps.includes(volumeNumber(book)+1))){
        const button=document.createElement('button');
        button.className='secondary-button';
        button.textContent='Далі в серії · '+next.title;
        button.onclick=()=>showLibraryBook(next.id);
        holder.append(button);
    }
}

function openBulkShelves(){
    const user=currentUser;
    if(!libraryShelfOptions.length){openLibraryShelves();return;}
    openLibraryTools('bulk');
    document.getElementById('libraryToolsTitle').textContent='Додати на полицю';
    const holder=document.getElementById('libraryToolsContent');
    holder.innerHTML='<div class="bulk-editor"><select aria-label="Вибрати полицю"></select><input type="search" class="search-box" placeholder="Знайти в бібліотеці" aria-label="Знайти в бібліотеці"><button class="primary-button" disabled>Виберіть книги</button><p role="status"></p><div></div></div>';
    const [select,input,submit,status,list]=holder.firstElementChild.children;
    const selected=new Set();
    for(const shelf of libraryShelfOptions)select.add(new Option(shelf.name,shelf.id));
    function count(){
        submit.disabled=!selected.size;
        submit.textContent=selected.size?'Додати · '+selected.size:'Виберіть книги';
    }
    function draw(){
        list.replaceChildren();
        for(const book of myLibrary){
            if(!matchesReadingSearch(book,normalizeReadingSearch(input.value)))continue;
            const label=document.createElement('label');
            const check=document.createElement('input');
            check.type='checkbox';
            check.disabled=bookShelfIds(book).has(select.value);
            check.checked=check.disabled||selected.has(book.id);
            check.onchange=()=>{if(check.checked)selected.add(book.id);else selected.delete(book.id);count();};
            label.append(check,document.createTextNode([book.title,book.author,formatReadingDate(book.dateFinished)].filter(Boolean).join(' · ')));
            list.append(label);
        }
        count();
    }
    select.onchange=()=>{selected.clear();draw();};
    input.oninput=draw;
    submit.onclick=async()=>{
        if(currentUser!==user||!shelvesById.has(select.value))return;
        const shelf=select.value;
        const ids=[...selected].filter(id=>libraryBook(id)&&!bookShelfIds(libraryBook(id)).has(shelf));
        if(!ids.length)return;
        for(const control of [input,select,submit,...list.querySelectorAll('input')])control.disabled=true;
        try{
            for(let i=0;i<ids.length;i+=200){
                if(currentUser!==user||!shelvesById.has(shelf))return;
                const chunk=ids.slice(i,i+200);
                if(Object.hasOwn(deviceShelfCatalog,shelf)&&!Object.hasOwn(shelfCatalog,shelf)){
                    const old=deviceShelfMembership;
                    deviceShelfMembership=structuredClone(old);
                    for(const id of chunk)(deviceShelfMembership[id]||={})[shelf]=true;
                    if(!saveDeviceShelves(user)){deviceShelfMembership=old;throw Error('Local shelf unavailable');}
                    refreshShelfViews();
                }else{
                    const batch=db.batch();
                    const books=db.collection('users').doc(user.uid).collection('books');
                    for(const id of chunk)batch.update(books.doc(id),{shelfIds:firebase.firestore.FieldValue.arrayUnion(shelf)});
                    await batch.commit();
                }
                for(const id of chunk)selected.delete(id);
                status.textContent='Додано · '+(ids.length-selected.size);
            }
        }catch{status.textContent='Не всі записи додано. Перевірте мережу та повторіть.';}
        finally{if(user===currentUser&&list.isConnected){input.disabled=select.disabled=false;draw();}}
    };
    draw();
}

function savedCover(book){
    const value=book?.customCover;
    return typeof value==='string'&&value.length<=200000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value)?value:'';
}
async function pickCover(input){
    const book=tempSelectedBook,file=input.files[0];
    const user=currentUser;
    if(!file||!book)return;
    input.value='';
    const url=URL.createObjectURL(file);
    const preview=document.getElementById('coverPreview');
    const generation=Symbol();
    preview.generation=generation;
    const submit=document.querySelector('#editContent button');
    submit.disabled=true;
    try{
        const image=new Image();
        image.src=url;
        await image.decode();
        if(user!==currentUser||tempSelectedBook!==book||preview.generation!==generation)return;
        const canvas=document.createElement('canvas');
        const ratio=Math.min(1,520/image.width,780/image.height);
        canvas.width=Math.max(1,Math.round(image.width*ratio));
        canvas.height=Math.max(1,Math.round(image.height*ratio));
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='white';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const value=canvas.toDataURL('image/jpeg',.72);
        if(!savedCover({customCover:value}))throw Error('Oversized cover');
        preview.src=value;
        preview.hidden=false;
        preview.dataset.changed='yes';
    }catch{alert('Не вдалося підготувати фото. Оберіть інше зображення.');}
    finally{URL.revokeObjectURL(url);if(preview.generation===generation)submit.disabled=false;}
}
function clearCustomCover(){
    const preview=document.getElementById('coverPreview');
    preview.generation=null;
    document.querySelector('#editContent button').disabled=false;
    preview.hidden=true;
    preview.removeAttribute('src');
    preview.dataset.changed='yes';
}

function authorIdentity(name){
    return catalogWords(name).split(' ').sort().join(' ');
}
function preferredAuthors(){
    const map=new Map(followedAuthors().map(author=>[authorIdentity(author),{author,weight:1000}]));
    for(const book of myLibrary){
        const key=authorIdentity(book.author);
        if(!key||key==='невідомий'||(!book.favorite&&!(book.rating>=4)))continue;
        const item=map.get(key)||{author:book.author,weight:0};
        item.weight+=book.favorite?6:Number(book.rating);
        map.set(key,item);
    }
    return [...map.values()].sort((a,b)=>b.weight-a.weight);
}
function plotTerms(text){
    return new Set((catalogWords(text).match(/[\p{L}]{6,}/gu)||[]).filter(word=>
        !['історія','головна','головний','історію','героїня','книжка','история','только','которые','однажды','одного','которая','который'].includes(word)).slice(0,100));
}
function personalRanking(books){
    const authors=new Set(preferredAuthors().map(item=>authorIdentity(item.author)));
    const genres=new Set(),terms=new Map();
    for(const book of myLibrary){
        if(!book.favorite&&(!isCompleted(book)||!(book.rating>=4)))continue;
        if(book.genre)genres.add(catalogWords(book.genre));
        for(const word of plotTerms(book.description)){
            if(!terms.has(word))terms.set(word,book.title);
        }
    }
    const disliked=new Set(myLibrary.filter(b=>b.rating>0&&b.rating<=2&&b.author&&!authors.has(authorIdentity(b.author))).map(b=>authorIdentity(b.author)));
    const ranks=new Map();
    for(const book of books){
        let score=0,reason='';
        if(disliked.has(authorIdentity(book.author)))score-=3;
        if(authors.has(authorIdentity(book.author))){score+=6;reason='Автор з ваших улюблених книг';}
        if(book.genre&&genres.has(catalogWords(book.genre))){score+=2;reason||='Знайомий жанр';}
        const shared=new Map();
        for(const term of plotTerms(book.description)){
            const title=terms.get(term);
            if(title)shared.set(title,(shared.get(title)||0)+1);
        }
        const best=[...shared].sort((a,b)=>b[1]-a[1])[0];
        if(best?.[1]>=3){reason='Схожий опис · '+best[0];score+=Math.min(best[1],8);}
        ranks.set(book,{score,reason});
    }
    return ranks;
}
function authorReleases(language){
    const codes=language?[language]:['uk','ru'];
    return preferredAuthors().slice(0,Math.max(12,followedAuthors().length)).flatMap(({author})=>codes.map(language=>({
        source:'google',query:'inauthor:"'+author.replaceAll('"','')+'"',author,language
    })));
}

let editionOptions={genre:[],language:[]};
const editionLabels={uk:'Українська',ru:'Російська',en:'Англійська',pl:'Польська',de:'Німецька',fr:'Французька',unknown:'Мову не вказано'};
function editionLanguage(book){
    const code=String(book.language||'').trim().toLowerCase().split(/[-_]/)[0];
    if(['ua','ukr','українська'].includes(code))return 'uk';
    if(['rus','російська'].includes(code))return 'ru';
    return /^[a-z]{2,3}$/.test(code)?code:'unknown';
}
function editionGenre(book){
    return typeof book.genre==='string'&&book.genre.trim()||'Жанр не вказано';
}
function indexEditions(){
    editionOptions={
        genre:uniqueLabels(myLibrary.map(editionGenre)).map(name=>({name,id:labelKey(name)})),
        language:[...new Set(myLibrary.map(editionLanguage))].sort().map(id=>({id,name:editionLabels[id]||id.toUpperCase()}))
    };
}
function groupSortedBooks(entries){
    if(!['author','series'].includes(librarySort))return [{entries}];
    const groups=new Map();
    for(const item of entries){
        const name=librarySort==='series'?(seriesName(item.book)||'Без серії'):
            (String(item.book.author||'').trim()||'Невідомий автор');
        const key=labelKey(name);
        if(!groups.has(key))groups.set(key,{year:name,entries:[]});
        groups.get(key).entries.push(item);
    }
    return [...groups.values()];
}
function seriesGaps(books){
    const numbers=new Set(books.map(volumeNumber).filter(n=>Number.isInteger(n)&&n>0&&n<=999));
    const missing=[];
    const last=Math.max(0,...numbers);
    for(let i=1;i<last;i++)if(!numbers.has(i))missing.push(i);
    return missing;
}
function animateBookCover(from){
    if(!from?.width||reducedMotion.matches)return;
    const target=document.querySelector('#detailsContent .detail-cover img');
    if(!target?.animate)return;
    // Use a temporary image outside the moving sheet, without changing its layout.
    const sheet=document.getElementById('detailsSheet');
    const final=target.getBoundingClientRect();
    if(!final.width||!final.height)return;
    const copy=target.cloneNode(false);
    copy.removeAttribute('loading');
    copy.setAttribute('aria-hidden','true');
    copy.className='cover-flight';
    Object.assign(copy.style,{left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px'});
    document.body.append(copy);
    const offset=sheet.getBoundingClientRect().bottom-document.documentElement.clientHeight;
    const dx=final.left-from.left,dy=final.top-from.top-offset;
    copy.animate([{opacity:1,transform:'rotateY(-12deg)'},{offset:.72,opacity:.94,transform:'translate('+dx+'px,'+dy+'px) scale('+(final.width/from.width)+')'},{opacity:0,transform:'translate('+dx+'px,'+dy+'px) scale('+(final.width/from.width)+')'}],
        {duration:300,easing:'cubic-bezier(.2,.75,.25,1)'}).finished.then(()=>copy.remove(),()=>copy.remove());
}

let similarId='';
function exploreSimilar(book){
    similarId=book.id;
    closeAllSheets();
    if(currentTab!=='discover'){
        recommendationFeed?.controller.abort();
        recommendationFeed=null;
        switchTab('discover');
    }else loadRealRecommendations('similar');
}
function similarQueries(book,language){
    const codes=language?[language]:['uk','ru'];
    const author=String(book.author||'').replaceAll('"','').trim();
    const genre=String(book.genre||'').replaceAll('"','').trim();
    const queries=[];
    if(author&&author!=='Невідомий')for(const code of codes){
        queries.push({source:'google',language:code,query:'inauthor:"'+author+'"',relatedAuthor:author});
        queries.push({source:'openlibrary',language:code,query:'author:"'+author+'"',relatedAuthor:author});
    }
    if(genre){
        if(Object.hasOwn(recommendationGenres,genre))queries.push(...recommendationQueries(genre,language));
        else for(const code of codes){
            for(const source of ['google','openlibrary'])queries.push({source,language:code,query:'subject:"'+genre+'"'});
        }
    }
    return queries;
}
function similarRank(seed,book){
    const terms=plotTerms(seed.description);
    const common=[...plotTerms(book.description)].filter(word=>terms.has(word)).length;
    const author=authorIdentity(seed.author)===authorIdentity(book.author)&&seed.author!=='Невідомий';
    const genre=seed.genre&&book.genre&&catalogWords(seed.genre)===catalogWords(book.genre);
    return {score:(author?5:0)+(genre?4:0)+Math.min(6,common),
        reason:common>=3?'Схожий опис':author?'Той самий автор':genre?'Той самий жанр':'За тематикою каталогу'};
}
