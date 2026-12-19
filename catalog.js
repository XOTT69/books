// ===== SEARCH =====
const searchInput=document.getElementById('searchInput'),searchItems=document.getElementById('searchItems');
const searchResults=document.getElementById('searchResults');
const clearSearchButton=document.getElementById('clearBookSearch');

const googleBooksKey='AIzaSyDkpAZ7A8sYoVmd9hzl0OI5K8eli8blsME';
let searchController,timeoutId;
// Keep public results only for the current session, separate from the library.
const sessionSearchResults=new Map();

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
        const approximate=values=>parts.some(part=>part.length>=5)&&parts.every(part=>values.some(value=>
            contains(value,part)||value.split(' ').some(word=>closeWord(part,word))));
        if(authorQuery)return authorMatch?0:approximate(authors)?6:Infinity;
        if(title===needle)return 0;
        if(mode==='all'&&authorMatch)return 1;
        if(title.startsWith(needle+' '))return 2;
        if(parts.every(word=>contains(title,word)))return 3;
        if(mode==='all'&&parts.every(word=>contains(title,word)||authors.some(name=>contains(name,word))))return 4;
        return approximate(mode==='title'?[title]:[title,...authors])?6:Infinity;
    }
    return {term,authorQuery,isbn,invalid,rank};
}

async function searchCatalogs(query,signal,onResults,mode='all',language='',editions=false){
    const {term,authorQuery,isbn,invalid,rank}=catalogQuery(query,mode);
    if(invalid)return {books:[],failed:false,invalid:true};
    const googleQuery=isbn?`isbn:${isbn}`:authorQuery?`inauthor:"${term}"`:`intitle:"${term}"`;
    const googleFallback=(authorQuery?`"${term}"`:term);
    const google=async q=>{
        const params=new URLSearchParams({q,key:googleBooksKey,printType:'books',maxResults:authorQuery?'40':'20'});
        if(language)params.set('langRestrict',language);
        const data=await catalogResponse(`https://www.googleapis.com/books/v1/volumes?${params}`,signal);
        return (data.items||[]).filter(item=>item.volumeInfo?.title).map(({id,volumeInfo:b})=>({
            googleId:id,language:b.language||'',title:b.title,author:b.authors?.[0]||'Невідомий',authors:b.authors||[],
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
        if(language){
            params.set('lang',language);
            params.set('fields',params.get('fields')+',editions,editions.key,editions.language,editions.title,editions.isbn,editions.cover_i');
        }
        if(isbn)params.set('q',`isbn:${isbn}`);
        else if(authorQuery)params.set('author',term);
        else params.set(mode==='title'?'title':'q',term);
        const data=await catalogResponse(`https://openlibrary.org/search.json?${params}`,signal);
        const docs=language?(data.docs||[]).flatMap(work=>(work.editions?.docs||[])
            .filter(item=>item.language?.includes(recommendationLanguageCodes[language])&&
                (!isbn||item.isbn?.some(value=>canonicalIsbn(value)===isbn)))
            .map(item=>({...work,...item,cover_i:item.cover_i||null,language}))):data.docs||[];
        return docs.filter(book=>book.key&&book.title).map(book=>({
            language:book.language||'',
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
        const matches=byCatalog.flat().filter(book=>(!language||editionLanguage(book)===language)&&Number.isFinite(rank(book)));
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
            const key=editions?editionKey(book):isbn?catalogWords(book.title):bookWorkKey(book)||book.googleId||book.title;
            if(confirmed&&sourcesByTitle.get(key).size<2)continue;
            const previous=seen.get(key);
            if(!previous||rank(book)<rank(previous))seen.set(key,book);
            else if((!previous.image&&book.image)||(!previous.description&&book.description)){
                seen.set(key,{...previous,image:previous.image||book.image,description:previous.description||book.description||''});
            }
        }
        const entries=[...seen.values()];
        const precise=entries.some(book=>rank(book)<6);
        return entries.filter(book=>(!precise||rank(book)<6)&&
            !(book.source==='Вікідані'&&entries.some(other=>other.source!=='Вікідані'&&catalogWords(other.title)===catalogWords(book.title)))).sort((a,b)=>
            (authorQuery?0:rank(a)-rank(b))||scriptPenalty(a)-scriptPenalty(b)||Number(Boolean(b.image))-Number(Boolean(a.image))||
            (authorQuery?(a.publishedDate||'9999').localeCompare(b.publishedDate||'9999'):0)).slice(0,30);
    }
    const requests=isbn?[google(googleQuery),openLibrary()]:[google(googleQuery),google(googleFallback),...(language?[]:[apple()]),openLibrary()];
    if(!isbn&&cyrillic&&term.length>=3){
        requests.push(appleSuggestions(term,language,signal,authorQuery?'author':mode).then(result=>result.books));
        if(language!=='uk'&&!authorQuery)requests.push(sourceEditions(term,signal,'ru'),wikiWorks(term,signal,'ru'));
    }
    if(language!=='ru'&&!isbn&&!authorQuery&&cyrillic&&term.length>=3){
        requests.push(sourceEditions(term,signal),wikiWorks(term,signal));
    }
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
            <small class="text-muted">${escapeHtml([book.id?formatReadingDate(book.dateFinished):book.source,book.id?'':String(book.publishedDate||'').slice(0,4),recommendationLanguageLabels[editionLanguage(book)],book.pagesTotal?book.pagesTotal+' с.':''].filter(Boolean).join(' · '))}</small></span>
            ${existing?'<span class="in-library">У бібліотеці</span>':trashed?'<span class="in-library">У кошику</span>':''}`;
        result.onclick=()=>{
            rememberQuery();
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
    stopRecognition();
    clearTimeout(timeoutId);
    searchController?.abort();
    searchController=null;
    searchItems.removeAttribute('aria-busy');
}

function resetBookSearch(){
    cancelBookSearch();
    document.getElementById('recentQueries').replaceChildren();
    document.getElementById('catalogLanguage').value='';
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
    if(!author)showRecentQueries();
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
    showRecentQueries();
    if(!query)return;
    const mode=searchMode;
    const {invalid,rank,isbn}=catalogQuery(query,mode);
    if(invalid){catalogMessage('Перевірте ISBN. Потрібен коректний номер із 10 або 13 символів.');return;}
    if(query.length<2){catalogMessage('Введіть щонайменше два символи.');return;}
    const language=document.getElementById('catalogLanguage').value;
    const cacheKey=JSON.stringify([mode,language,query.toLocaleLowerCase('uk')]);
    const localResults=myLibrary.filter(book=>!language||editionLanguage(book)===language).map(book=>({book,score:rank(book)})).filter(item=>Number.isFinite(item.score))
        .sort((a,b)=>a.score-b.score).map(item=>item.book);
    const local=localResults.slice(0,8);
    function display(results){
        const matches=results.filter(book=>!libraryMatch(book,local));
        renderSearchResults([...local,...matches]);
        return matches.length;
    }
    display([]);
    if(navigator.onLine===false){
        const cached=sessionSearchResults.get(cacheKey);
        if(cached&&display(cached)){
            catalogMessage('Без мережі · показано збережені результати цього сеансу.',true);
            return;
        }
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
            },mode,language);
            if(searchController!==controller)return;
            if(books.length){
                sessionSearchResults.delete(cacheKey);
                sessionSearchResults.set(cacheKey,books);
                if(sessionSearchResults.size>6)sessionSearchResults.delete(sessionSearchResults.keys().next().value);
            }
            const count=display(books);
            if(isbn&&books.length>1)catalogMessage('Для цього ISBN є різні назви. Перевірте назву й автора перед додаванням.');
            else if(books.length&&books.every(book=>rank(book)===6))catalogMessage('Схожі збіги · перевірте назву й автора.');
            else if(failed)catalogMessage('Каталоги тимчасово недоступні.',true);
            else if(!count&&!local.length)catalogMessage(partial?'Збігів немає. Частина каталогів не відповіла.':'Збігів немає. Спробуйте коротшу назву або перевірте автора.',partial);
            else catalogMessage([local.length?'У бібліотеці · '+local.length+(localResults.length>local.length?' із '+localResults.length:''):'',count?'У каталогах · '+count:'',partial?'Не всі джерела відповіли':''].filter(Boolean).join('   /   '));
            if(!isbn)suggestSpelling(query,[...local,...books],mode);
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
    rememberQuery();
    searchInput.blur();
});
clearSearchButton.addEventListener('pointerdown',event=>{
    if(document.activeElement===searchInput)event.preventDefault();
});
clearSearchButton.addEventListener('click',clearBookSearch);

// One insertion, deletion, substitution or adjacent transposition. Only a
// fallback for words long enough to be meaningful, never for book identity.
function closeWord(a,b){
    if(a===b)return true;
    if(a.length<5||Math.abs(a.length-b.length)>1||/\d/.test(a+b))return false;
    let i=0;
    while(i<a.length&&a[i]===b[i])i++;
    if(a.length!==b.length)return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
    return a.slice(i+1)===b.slice(i+1)||
        (a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
}
async function sourceEditions(term,signal,language='uk'){
    const params=new URLSearchParams({origin:'*',action:'query',format:'json',formatversion:'2',generator:'search',
        gsrsearch:'intitle:"'+term.replaceAll('"','')+'"',gsrlimit:'6',gsrnamespace:'0',
        prop:'links|pageimages',plnamespace:'102',pllimit:'50',piprop:'name|thumbnail',pithumbsize:'320',pilimit:'6'});
    const result=await catalogResponse('https://'+language+'.wikisource.org/w/api.php?'+params,signal);
    return (result.query?.pages||[]).flatMap(page=>{
        if(!page.title||page.title.includes('/')||!/[.](pdf|djvu)$/i.test(page.pageimage||''))return [];
        const cover=catalogWords(page.pageimage);
        const authors=(page.links||[]).filter(link=>link.ns===102).map(link=>link.title.replace(/^Автор:/,''))
            .filter(name=>cover.includes(catalogWords(name)));
        if(authors.length!==1)return [];
        return [{googleId:language+'sources_'+page.pageid,title:page.title,author:authors[0],language,
            image:page.thumbnail?.source||'',publishedDate:page.pageimage.match(/\b(1[5-9]\d\d|20\d\d)\b/)?.[1]||'',
            description:'',source:'Вікіджерела'}];
    });
}
async function wikiWorks(term,signal,language='uk'){
    const params=new URLSearchParams({action:'wbsearchentities',format:'json',origin:'*',search:term,language,uselang:language,limit:'10'});
    const result=await catalogResponse('https://www.wikidata.org/w/api.php?'+params,signal);
    return (result.search||[]).flatMap(item=>{
        const author=item.description?.match(/^(?:роман|повість|повесть|збірка|сборник|поема|поэма|книга)\s+(.{3,70})$/iu);
        if(!item.label||!author||!item.id||!item.label.match(/[а-яіїєґ]/iu))return [];
        return [{title:item.label,language,googleId:'wikidata_'+item.id,source:'Вікідані',description:item.description,
            author:'Невідомий',image:'',publishedDate:''}];
    });
}
function recentKey(){return 'search34:'+currentUser.uid;}
function recentQueries(){
    try{
        const data=JSON.parse(readPreference(recentKey()));
        return Array.isArray(data)?data.filter(row=>typeof row?.query==='string'&&['all','title','author'].includes(row.mode)).slice(0,8):[];
    }catch{return [];}
}
function rememberQuery(){
    if(!currentUser||searchInput.value.trim().length<2)return;
    const query=searchInput.value.trim().slice(0,160);
    try{localStorage.setItem(recentKey(),JSON.stringify([{query,mode:searchMode,language:document.getElementById('catalogLanguage').value},...recentQueries().filter(row=>row.query!==query)].slice(0,8)));}catch{}
}
function showRecentQueries(){
    const holder=document.getElementById('recentQueries');
    holder.replaceChildren();
    if(!currentUser||searchInput.value.trim())return;
    const rows=recentQueries();
    if(!rows.length)return;
    const clear=document.createElement('button');
    clear.textContent='Очистити історію';
    clear.onclick=()=>{
        try{sessionSearchResults.clear();localStorage.removeItem(recentKey());holder.replaceChildren();}catch{catalogMessage('Не вдалося очистити історію.');}
    };
    holder.append(clear);
    for(const {query,mode,language} of rows){
        const button=document.createElement('button');
        button.textContent=query;
        button.onclick=()=>{
            searchInput.value=query;
            document.getElementById('catalogLanguage').value=['uk','ru'].includes(language)?language:'';
            selectSearchMode(mode);
        };
        holder.append(button);
    }
}

async function enrichBook(book,details){
    if(!book||!currentUser||!navigator.onLine||!book.title||!book.author||
       ((book.image||savedCover(book))&&book.description))return;
    const user=currentUser;
    const controller=new AbortController();
    details.enrichment?.abort();
    details.enrichment=controller;
    try{
        const result=await searchCatalogs(bookIsbns(book)[0]||book.title,controller.signal,undefined,'all');
        if(details.enrichment!==controller||user!==currentUser||details.dataset.book!==book.id)return;
        const exact=result.books.find(item=>bookWorkKey(item)&&bookWorkKey(item)===bookWorkKey(book));
        if(!exact)return;
        if(!book.image&&!savedCover(book)&&exact.image&&bookCoverUrl(exact.image)){
            const img=details.querySelector('.detail-cover img');
            if(img&&img.src.endsWith(PLACEHOLDER_IMG))img.src=bookCoverUrl(exact.image);
        }
        if(!book.description&&exact.description){
            const desc=details.querySelector('.desc-scroll p:last-child');
            if(desc)desc.textContent=exact.description;
        }
    }catch{/* Optional catalog enrichment must never block a saved book. */}
}

function saveEnrichment(input){
    try{localStorage.setItem('enrich34:'+currentUser.uid,input.checked?'yes':'no');}
    catch{input.checked=false;}
}
