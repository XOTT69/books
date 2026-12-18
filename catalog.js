// ===== SEARCH =====
const searchInput=document.getElementById('searchInput'),searchItems=document.getElementById('searchItems');
const searchResults=document.getElementById('searchResults');
const clearSearchButton=document.getElementById('clearBookSearch');

const googleBooksKey='AIzaSyDkpAZ7A8sYoVmd9hzl0OI5K8eli8blsME';
let searchController,timeoutId;

function canonicalIsbn(value){
    const isbn=String(value||'').replace(/[\s-]/g,'').toUpperCase();
    if(/^\d{13}$/.test(isbn))return isbn;
    if(!/^\d{9}[\dX]$/.test(isbn))return '';
    const prefix='978'+isbn.slice(0,9);
    const sum=Array.from(prefix,(digit,index)=>Number(digit)*(index%2?3:1)).reduce((a,b)=>a+b,0);
    return prefix+(10-sum%10)%10;
}

async function catalogResponse(url,signal){
    if(signal.aborted)throw new DOMException('Search cancelled','AbortError');
    const controller=new AbortController();
    const abort=()=>controller.abort();
    signal.addEventListener('abort',abort,{once:true});
    const timeout=setTimeout(abort,4500);
    try{
        const response=await fetch(url,{signal:controller.signal});
        if(!response.ok)throw new Error(`Catalog HTTP ${response.status}`);
        return await response.json();
    }finally{
        clearTimeout(timeout);
        signal.removeEventListener('abort',abort);
    }
}

// ISBN validation applies to new queries only. Historical grouping stays unchanged.
function catalogIsbn(value){
    const digits=value.replace(/^isbn(?:-1[03])?\s*:?\s*/i,'').replace(/[\s\u2010-\u2015-]/g,'').toUpperCase();
    if(/^97[89]\d{10}$/.test(digits)){
        const sum=[...digits].reduce((total,n,i)=>total+Number(n)*(i%2?3:1),0);
        return sum%10===0?digits:'';
    }
    if(!/^\d{9}[\dX]$/.test(digits))return '';
    const sum=[...digits].reduce((total,n,i)=>total+(n==='X'?10:Number(n))*(10-i),0);
    return sum%11===0?canonicalIsbn(digits):'';
}

function catalogWords(value){
    return normalizeReadingSearch(value).replace(/ё/g,'е').replace(/[’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

function catalogQuery(query,mode='all'){
    const explicit=query.match(/^author:"(.+)"$/i);
    const term=(explicit?explicit[1]:query).trim();
    const authorQuery=Boolean(explicit)||mode==='author';
    const isbn=mode==='all'&&!explicit?catalogIsbn(term):'';
    const invalid=mode==='all'&&!explicit&&!isbn&&(/^(?:isbn\s*[:-]?\s*)?[\d\s\u2010-\u2015-]{9,}[\dx]$/i.test(term)||/^isbn[-:\s]/i.test(term));
    const needle=catalogWords(term);
    const parts=needle.split(' ').filter(Boolean);
    const contains=(value,token)=>token.length<=2?value.split(' ').includes(token):value.includes(token);
    function rank(book){
        if(isbn)return bookIsbns(book).includes(isbn)?0:Infinity;
        if(!parts.length||invalid)return Infinity;
        const title=catalogWords(book.title);
        const authors=(book.authors?.length?book.authors:[book.author]).map(catalogWords);
        const authorMatch=authors.some(name=>parts.every(word=>contains(name,word)));
        if(authorQuery)return authorMatch?0:Infinity;
        if(title===needle)return 0;
        if(mode==='all'&&authorMatch)return 1;
        if(title.startsWith(needle+' '))return 2;
        if(parts.every(word=>contains(title,word)))return 3;
        if(mode==='all'&&parts.every(word=>contains(title,word)||authors.some(name=>contains(name,word))))return 4;
        return Infinity;
    }
    return {term,authorQuery,isbn,invalid,rank};
}

async function searchCatalogs(query,signal,onResults,mode='all'){
    const {term,authorQuery,isbn,invalid,rank}=catalogQuery(query,mode);
    if(invalid)return {books:[],failed:false,invalid:true};
    const googleQuery=isbn?`isbn:${isbn}`:authorQuery?`inauthor:"${term}"`:`intitle:"${term}"`;
    const googleFallback=(authorQuery?`"${term}"`:term);
    const google=async q=>{
        const params=new URLSearchParams({q,key:googleBooksKey,printType:'books',maxResults:authorQuery?'40':'20'});
        const data=await catalogResponse(`https://www.googleapis.com/books/v1/volumes?${params}`,signal);
        return (data.items||[]).filter(item=>item.volumeInfo?.title).map(({id,volumeInfo:b})=>({
            googleId:id,title:b.title,author:b.authors?.[0]||'Невідомий',authors:b.authors||[],
            pagesTotal:b.pageCount||null,image:(b.imageLinks?.thumbnail||b.imageLinks?.smallThumbnail||'').replace(/^http:/i,'https:'),description:(b.description||'').replace(/<[^>]*>/g,''),
            genre:b.categories?.[0]||'',publishedDate:b.publishedDate||'',
            identifiers:(b.industryIdentifiers||[]).map(value=>value.identifier),source:'Google Books'
        }));
    };
    const apple=async()=>{
        const params=new URLSearchParams({term:isbn||term,entity:'ebook',country:'ua',limit:isbn?'5':'25'});
        if(authorQuery)params.set('attribute','authorTerm');
        if(mode==='title')params.set('attribute','titleTerm');
        const data=await catalogResponse(`https://itunes.apple.com/search?${params}`,signal);
        return (data.results||[]).filter(book=>book.trackName).map(book=>({
            googleId:`apple_${book.trackId}`,title:book.trackName,author:book.artistName||'Невідомий',
            pagesTotal:null,image:(book.artworkUrl100||'').replace('100x100bb','400x400bb'),
            description:(book.description||'').replace(/<[^>]*>/g,''),genre:book.genres?.[0]||'',
            publishedDate:(book.releaseDate||'').slice(0,4),source:'Apple Books'
        }));
    };
    const openLibrary=async()=>{
        const params=new URLSearchParams({
            lang:'uk',limit:'15',fields:isbn
                ?'key,title,author_name,first_publish_year,cover_i,number_of_pages_median,isbn'
                :'key,title,author_name,first_publish_year,cover_i,number_of_pages_median'
        });
        if(isbn)params.set('q',`isbn:${isbn}`);
        else if(authorQuery)params.set('author',term);
        else params.set(mode==='title'?'title':'q',term);
        const data=await catalogResponse(`https://openlibrary.org/search.json?${params}`,signal);
        return (data.docs||[]).filter(book=>book.key&&book.title).map(book=>({
            googleId:`openlibrary_${book.key.split('/').pop()}`,title:book.title,author:book.author_name?.[0]||'Невідомий',
            authors:book.author_name||[],pagesTotal:book.number_of_pages_median||null,
            image:book.cover_i?`https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg?default=false`:'',
            description:'',genre:'',publishedDate:String(book.first_publish_year||''),
            identifiers:isbn&&(book.isbn||[]).some(value=>canonicalIsbn(value)===isbn)?[isbn]:[],source:'Open Library'
        }));
    };

    const byCatalog=[];
    const cyrillic=/[а-яіїєґё]/i.test(term);
    const scriptPenalty=book=>Number(cyrillic&&!/[а-яіїєґё]/i.test(book.title));
    function collect(){
        const seen=new Map();
        const matches=byCatalog.flat().filter(book=>Number.isFinite(rank(book)));
        // A catalog can incorrectly assign one ISBN to unrelated titles.
        // Only prefer a title if independent sources agree on it.
        const sourcesByTitle=new Map();
        if(isbn){
            for(const book of matches){
                const key=catalogWords(book.title);
                if(!sourcesByTitle.has(key))sourcesByTitle.set(key,new Set());
                sourcesByTitle.get(key).add(book.source);
            }
        }
        const confirmed=[...sourcesByTitle.values()].some(sources=>sources.size>1);
        for(const book of matches){
            const key=isbn?catalogWords(book.title):bookWorkKey(book)||book.googleId||book.title;
            if(confirmed&&sourcesByTitle.get(key).size<2)continue;
            const previous=seen.get(key);
            if(!previous||rank(book)<rank(previous))seen.set(key,book);
            else if(!previous.image&&book.image)seen.set(key,{...previous,image:book.image});
        }
        return [...seen.values()].sort((a,b)=>
            (authorQuery?0:rank(a)-rank(b))||scriptPenalty(a)-scriptPenalty(b)||Number(Boolean(b.image))-Number(Boolean(a.image))||
            (authorQuery?(a.publishedDate||'9999').localeCompare(b.publishedDate||'9999'):0)).slice(0,30);
    }
    const requests=isbn?[google(googleQuery),openLibrary()]:[google(googleQuery),google(googleFallback),apple(),openLibrary()];
    const sources=await Promise.allSettled(requests.map(async (request,index)=>{
        byCatalog[index]=await request;
        if(!isbn&&!signal.aborted&&onResults){
            const books=collect();
            if(books.length)onResults(books);
        }
    }));
    const failures=sources.filter(source=>source.status==='rejected').length;
    return {books:collect(),failed:failures===sources.length,partial:failures>0&&failures<sources.length};
}

const catalogStatus=document.getElementById('catalogStatus');
const searchModes=document.getElementById('searchModes');
let searchMode='all';

function selectSearchMode(mode,refresh=true){
    searchMode=mode;
    for(const button of searchModes.children)button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
    const placeholder={title:'Назва книги',author:'Ім’я або прізвище автора',all:'Назва, автор або ISBN'}[mode];
    searchInput.placeholder=placeholder+'…';
    searchInput.setAttribute('aria-label',placeholder);
    if(refresh)runBookSearch();
}
for(const button of searchModes.children){
    button.addEventListener('pointerdown',event=>{
        if(document.activeElement===searchInput)event.preventDefault();
    });
    button.addEventListener('click',()=>selectSearchMode(button.dataset.mode));
}
function catalogMessage(message,retry=false){
    catalogStatus.textContent=message;
    if(!retry)return;
    const button=document.createElement('button');
    button.className='secondary-button';
    button.textContent='Повторити';
    button.onclick=()=>runBookSearch();
    catalogStatus.append(button);
}
function renderSearchResults(books){
    const previous=new Map(Array.from(searchItems.children,element=>[element.dataset.book,element]));
    const results=[];
    for(const {authors,...book} of books){
        const key=book.id?'record:'+book.id:book.googleId||book.title+'|'+book.author;
        const saved=previous.get(key);
        if(saved&&saved.dataset.cover===book.image){results.push(saved);continue;}
        const existing=book.id?libraryBook(book.id):libraryMatch(book);
        const trashed=!existing&&libraryMatch(book,trashedBooks);
        const result=document.createElement('button');
        result.type='button';
        result.dataset.book=key;
        result.dataset.cover=book.image;
        result.className='search-result';
        result.innerHTML=`<img loading="lazy" decoding="async" ${book.id?libraryCoverAttributes(book):`src="${bookCover(book.image)}" onerror="this.onerror=null;this.src='${PLACEHOLDER_IMG}'"`} alt="">
            <span class="min-w-0"><strong class="block truncate">${escapeHtml(book.title)}</strong>
            <span class="block truncate text-muted">${escapeHtml(book.author)}</span>
            <small class="text-muted">${escapeHtml([book.id?formatReadingDate(book.dateFinished):book.source,book.id?'':String(book.publishedDate||'').slice(0,4),book.pagesTotal?book.pagesTotal+' с.':''].filter(Boolean).join(' · '))}</small></span>
            ${existing?'<span class="in-library">У бібліотеці</span>':trashed?'<span class="in-library">У кошику</span>':''}`;
        result.onclick=()=>{
            const match=book.id?libraryBook(book.id):libraryMatch(book);
            if(book.id&&!match){runBookSearch();return;}
            if(!match&&libraryMatch(book,trashedBooks)){openLibraryTrash();return;}
            showBookDetails(match||book,!match);
        };
        results.push(result);
    }
    const wanted=new Set(results);
    for(const child of previous.values())if(!wanted.has(child))child.remove();
    results.forEach((child,index)=>{
        if(searchItems.children[index]!==child)searchItems.insertBefore(child,searchItems.children[index]||null);
    });
}

function cancelBookSearch(){
    clearTimeout(timeoutId);
    searchController?.abort();
    searchController=null;
    searchItems.removeAttribute('aria-busy');
}

function resetBookSearch(){
    cancelBookSearch();
    selectSearchMode('all',false);
    catalogMessage('');
    searchInput.value='';
    clearSearchButton.hidden=true;
    searchItems.replaceChildren();
    searchResults.scrollTop=0;
}

function clearBookSearch(){
    searchInput.focus({preventScroll:true});
    searchInput.value='';
    runBookSearch();
}

function openBookSearch(author=''){
    resetBookSearch();
    openSheet('searchSheet');
    if(author){
        selectSearchMode('author',false);
        searchInput.value=author;
        runBookSearch();
    }
}

function runBookSearch(){
    cancelBookSearch();
    const query=searchInput.value.trim();
    clearSearchButton.hidden=!searchInput.value;
    searchResults.scrollTop=0;
    searchItems.replaceChildren();
    catalogMessage('');
    if(!query)return;
    const mode=searchMode;
    const {invalid,rank,isbn}=catalogQuery(query,mode);
    if(invalid){catalogMessage('Перевірте ISBN. Потрібен коректний номер із 10 або 13 символів.');return;}
    if(query.length<2){catalogMessage('Введіть щонайменше два символи.');return;}
    const localResults=myLibrary.map(book=>({book,score:rank(book)})).filter(item=>Number.isFinite(item.score))
        .sort((a,b)=>a.score-b.score).map(item=>item.book);
    const local=localResults.slice(0,8);
    function display(results){
        const matches=results.filter(book=>!libraryMatch(book,local));
        renderSearchResults([...local,...matches]);
        return matches.length;
    }
    display([]);
    if(navigator.onLine===false){
        catalogMessage(local.length?'Без мережі · показано '+local.length+' із '+localResults.length+' у бібліотеці.':'Без мережі · у вашій бібліотеці збігів немає.',true);
        return;
    }
    searchItems.setAttribute('aria-busy','true');
    catalogMessage('Шукаємо в каталогах…');
    const controller=new AbortController();
    searchController=controller;
    timeoutId=setTimeout(async()=>{
        try{
            const {books,failed,partial}=await searchCatalogs(query,controller.signal,results=>{
                if(searchController===controller)display(results);
            },mode);
            if(searchController!==controller)return;
            const count=display(books);
            if(isbn&&books.length>1)catalogMessage('Для цього ISBN є різні назви. Перевірте назву й автора перед додаванням.');
            else if(failed)catalogMessage('Каталоги тимчасово недоступні.',true);
            else if(!count&&!local.length)catalogMessage(partial?'Збігів немає. Частина каталогів не відповіла.':'Збігів немає. Спробуйте коротшу назву або перевірте автора.',partial);
            else catalogMessage([local.length?'У бібліотеці · '+local.length+(localResults.length>local.length?' із '+localResults.length:''):'',count?'У каталогах · '+count:'',partial?'Не всі джерела відповіли':''].filter(Boolean).join('   /   '));
        }catch(error){
            if(searchController===controller)catalogMessage('Не вдалося завершити пошук.',true);
        }finally{
            if(searchController===controller){
                searchController=null;
                searchItems.removeAttribute('aria-busy');
            }
        }
    },320);
}

searchInput.addEventListener('input',event=>{
    if(!event.isComposing)runBookSearch();
    else cancelBookSearch();
});
searchInput.addEventListener('compositionend',runBookSearch);
window.addEventListener('online',()=>{
    if(document.getElementById('searchSheet').classList.contains('open')&&searchInput.value.trim())runBookSearch();
});
searchInput.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing)return;
    event.preventDefault();
    searchInput.blur();
});
clearSearchButton.addEventListener('pointerdown',event=>{
    if(document.activeElement===searchInput)event.preventDefault();
});
clearSearchButton.addEventListener('click',clearBookSearch);
