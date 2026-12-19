const paperColors={light:'#fafafa',sepia:'#f4ecd8',dark:'#09090b',rose:'#fff1f5'};
const markerColors={rose:'#ff80ab',mint:'#46c49a',lilac:'#b095fd',honey:'#f4be43'};
const readingFonts={original:'',georgia:'Georgia,serif',system:'-apple-system,system-ui,sans-serif',palatino:'Palatino,serif'};
let readerStyle={},turnInProgress=false,activePosition=null;
function setupReaderStyle(){
    if(!Object.hasOwn(paperColors,readerTheme))readerTheme='light';
    const root=document.getElementById('readingStyle');
    root.replaceChildren();
    let values={};
    try{values=JSON.parse(readPreference(lifeKey('readingStyle')))||{};}catch{}
    readerStyle={};
    for(const [field,title,options] of [
        ['font','Шрифт',[['original','З книги'],['georgia','Georgia'],['system','Системний'],['palatino','Palatino']]],
        ['height','Міжрядковий інтервал',[['1.55','Звичайний'],['1.3','Щільний'],['1.85','Просторий']]],
        ['margin','Поля',[['0','Стандартні'],['10','Ширші'],['22','Широкі']]],
        ['marker','Колір цитат',[['rose','Рожевий'],['mint','М’ятний'],['lilac','Лавандовий'],['honey','Медовий']]]
    ]){
        readerStyle[field]=options.some(([key])=>key===values[field])?values[field]:options[0][0];
        root.append(lifeChoice(title,options,readerStyle[field],value=>{
            readerStyle[field]=value;
            rememberLife('readingStyle',JSON.stringify(readerStyle));
            if(field!=='marker')applyReaderSettings();
        }));
    }
}
function styleReader(){
    const themes=rendition.themes;
    themes.select(readerTheme);
    themes.fontSize(readerFontSize+'%');
    themes.override('line-height',readerStyle.height,true);
    if(readingFonts[readerStyle.font])themes.font(readingFonts[readerStyle.font]);
    else themes.removeOverride('font-family');
    // Keep the pagination manager's column widths intact.
    const viewer=document.getElementById('viewer');
    const margin=readerStyle.margin+'px';
    if(viewer.style.marginInline!==margin){
        viewer.style.marginInline=margin;
        rendition.resize?.(viewer.clientWidth,viewer.clientHeight);
    }
    document.getElementById('readerOverlay').style.background=paperColors[readerTheme];
    for(const button of document.querySelectorAll('[data-paper]'))button.setAttribute('aria-pressed',String(readerTheme===button.dataset.paper));
}
async function turnPage(direction){
    const reader=rendition;
    if(!reader||turnInProgress)return;
    const viewer=document.getElementById('viewer');
    turnInProgress=true;
    try{
        if(!reducedMotion.matches&&viewer.animate)await viewer.animate([{opacity:1},{opacity:.55,transform:'translateX('+(-12*direction)+'px)'}],{duration:85}).finished;
        if(reader!==rendition)return;
        if(activePosition)activePosition.navigated=true;
        await (direction>0?reader.next():reader.prev());
        if(reader===rendition&&!reducedMotion.matches&&viewer.animate)viewer.animate([{opacity:.62,transform:'translateX('+(16*direction)+'px)'},{opacity:1,transform:'none'}],{duration:155,easing:'ease-out'});
    }catch{if(reader===rendition)document.getElementById('readerSync').textContent='Сторінка недоступна';}
    finally{turnInProgress=false;}
}
function readerTouch(contents){
    let touch;
    const doc=contents.document;
    doc.addEventListener('touchstart',event=>{
        touch=event.touches.length===1&&!doc.getSelection()?.toString()?event.touches[0]:null;
    },{passive:true});
    doc.addEventListener('touchcancel',()=>{touch=null;});
    doc.addEventListener('touchend',event=>{
        if(!touch||event.touches.length||doc.getSelection()?.toString())return;
        const end=event.changedTouches[0],dx=end.clientX-touch.clientX,dy=end.clientY-touch.clientY;
        touch=null;
        if(Math.abs(dx)>52&&Math.abs(dx)>Math.abs(dy)*1.6)turnPage(dx<0?1:-1);
    },{passive:true});
}
function paintQuote(reader,quote){
    if(typeof quote.cfi!=='string'||!quote.cfi.startsWith('epubcfi('))return;
    const color=Object.hasOwn(markerColors,quote.color)?markerColors[quote.color]:markerColors.rose;
    try{reader.annotations.highlight(quote.cfi,{},null,'ck-mark',{fill:color,'fill-opacity':'0.42'});}catch{}
}
function locationFields(book){
    const slot=book.activeReread?book.rereadProgress?.[book.activeReread.id]:book;
    return {lastCfi:slot?.lastCfi||'',pagesRead:slot?.pagesRead||0};
}
function positionState(book,user){
    const session=book.activeReread?.id||'';
    const key='position38:'+JSON.stringify([user.uid,book.id,session]);
    const base=locationFields(book);
    let pending;
    try{pending=JSON.parse(readPreference(key));}catch{}
    const state={session,key,id:book.id,user,base,queue:Promise.resolve(),start:null,blocked:false};
    document.getElementById('readerSync').textContent='';
    if(pending?.progress?.lastCfi?.startsWith('epubcfi(')){
        if(dataEquals(pending.base,base)||confirm('Позиції відрізняються. Продовжити з місця на цьому пристрої та синхронізувати його? «Скасувати» відкриє позицію з бібліотеки.')){
            state.resume=pending.progress;
        }else try{localStorage.removeItem(key);}catch{}
    }
    return state;
}
function keepPosition(state,progress){
    state.latest=progress;
    try{localStorage.setItem(state.key,JSON.stringify({base:state.base,progress}));state.local=true;}
    catch{state.local=false;}
}
function pushPosition(state){
    if(!state?.latest||currentUser!==state.user)return;
    const say=text=>{if(state===activePosition)document.getElementById('readerSync').textContent=text;};
    state.queue=state.queue.then(async()=>{
        if(!state.latest||state.user!==currentUser||state.blocked)return;
        const progress=state.latest;
        try{
            if(!navigator.onLine)throw Error('offline');
            const changed=await changeBook(state.id,latest=>{
                if((latest.activeReread?.id||'')!==state.session||!dataEquals(locationFields(latest),state.base))throw Error('position-conflict');
                return state.session?Object.fromEntries(Object.entries(progress).map(([k,v])=>['rereadProgress.'+state.session+'.'+k,v])):progress;
            });
            if(!changed)throw Error('position-conflict');
            state.base={...state.base,...progress};
            if(state.latest===progress){
                state.latest=null;
                try{
                    if(dataEquals(JSON.parse(readPreference(state.key))?.progress,progress))localStorage.removeItem(state.key);
                }catch{}
            }else keepPosition(state,state.latest);
            say('Синхронізовано');
        }catch(error){
            state.blocked=error.message==='position-conflict';
            say(!state.local?'Не збережено':state.blocked?'Конфлікт · відкрийте книгу знову':'Позиція на пристрої');
        }
    });
    return state.queue;
}
window.addEventListener('online',()=>pushPosition(activePosition));
window.addEventListener('pagehide',()=>flushReaderProgress?.());
function remainingTime(state,percentage){
    if(!state||!Number.isFinite(percentage)||percentage<=0||percentage>=100)return '';
    if(state.start===null||percentage<state.start){state.start=percentage;state.seconds=currentSessionSeconds;}
    const elapsed=currentSessionSeconds-state.seconds;
    const delta=percentage-state.start;
    if(elapsed<45||delta<0.2||delta>elapsed/2)return '';
    const minutes=Math.ceil((100-percentage)*elapsed/delta/60);
    return minutes>0&&minutes<6000?' · ≈ '+(minutes>=60?Math.floor(minutes/60)+' год ':'')+minutes%60+' хв':'';
}
