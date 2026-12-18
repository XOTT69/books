// Statistics count a work once, but the calendar counts every distinct completion.
function calculateStats(){
    const selector=document.getElementById('statsYear');
    const now=todayDate().slice(0,4);
    const finished=readingWorks.filter(isCompleted);
    const dates=finished.flatMap(completionDates);
    const years=[...new Set([now,...dates.map(date=>date.slice(0,4))])].sort().reverse();
    const year=years.includes(selector.value)?selector.value:now;
    if(selector.dataset.years!==years.join()){
        selector.replaceChildren(...years.map(value=>new Option(value,value)));
        selector.dataset.years=years.join();
    }
    selector.value=year;
    const counts=Array(12).fill(0);
    let works=0,repeats=0;
    for(const work of finished){
        const sessions=completionDates(work).filter(date=>date.startsWith(year));
        if(!sessions.length)continue;
        works++;
        repeats+=rereads(work).filter(entry=>entry.finished.startsWith(year)).length;
        for(const date of sessions)counts[Number(date.slice(5,7))-1]++;
    }
    document.getElementById('yearUniqueBooks').textContent=works;
    document.getElementById('yearCompletions').textContent=counts.reduce((sum,n)=>sum+n,0);
    document.getElementById('yearRereads').textContent=repeats;
    const pages=finished.reduce((sum,book)=>sum+(Number(book.pagesTotal)||0),0);
    const seconds=myLibrary.reduce((sum,book)=>sum+(Number(book.timeSpent)||0),0);
    document.getElementById('statBooks').textContent=finished.length;
    document.getElementById('statPages').textContent=pages>999?(pages/1000).toFixed(1)+'k':pages;
    document.getElementById('statTime').textContent=Math.round(seconds/3600);
    const peak=Math.max(...counts,1);
    const chart=document.getElementById('statsChart');
    chart.replaceChildren(...counts.map((count,index)=>{
        const month=String(index+1).padStart(2,'0');
        const button=document.createElement('button');
        button.type='button';
        button.dataset.month=year+'-'+month;
        button.setAttribute('aria-label',monthName(month)+' '+year+' · завершено '+count);
        button.innerHTML=`<strong>${count||'·'}</strong><span style="--fill:${100*count/peak}%"></span>${month}`;
        button.onclick=()=>openStatsCalendar(button.dataset.month);
        return button;
    }));
    renderNotebook();
}

function openStatsCalendar(month){
    calendarMonth=month||document.getElementById('statsYear').value+todayDate().slice(4,7);
    openReadingCalendar(false);
}

function resetInsights(){
    const selector=document.getElementById('statsYear');
    selector.replaceChildren();
    delete selector.dataset.years;
    document.getElementById('notebook').open=false;
    document.getElementById('notebookSearch').value='';
    document.getElementById('notebookKind').value='';
    document.getElementById('notebookResults').replaceChildren();
    document.getElementById('statsChart').replaceChildren();
    for(const id of ['statTime','statPages','statBooks','yearUniqueBooks','yearCompletions','yearRereads']){
        document.getElementById(id).textContent='0';
    }
}

// Only index saved text when requested. Drafts never replace the source record.
function renderNotebook(limit=20){
    const holder=document.getElementById('notebookResults');
    holder.replaceChildren();
    if(!document.getElementById('notebook').open)return;
    const query=normalizeReadingSearch(document.getElementById('notebookSearch').value);
    const kind=document.getElementById('notebookKind').value;
    const entries=[];
    for(const book of myLibrary){
        const date=dateValue(book.dateFinished);
        const matchBook=!query||[book.title,book.author,seriesName(book),date].some(value=>normalizeReadingSearch(value).includes(query));
        function include(text,label){
            if(typeof text!=='string'||!text.trim())return;
            if(matchBook||normalizeReadingSearch(text).includes(query))entries.push({book,date,text,label});
        }
        if(kind!=='quote')include(book.review,'Нотатка');
        if(kind!=='note'&&Array.isArray(book.highlights)){
            for(const quote of book.highlights)include(quote?.text,'Цитата');
        }
    }
    entries.sort((a,b)=>b.date.localeCompare(a.date));
    if(!entries.length)holder.textContent=query?'Збігів немає.':'Немає записів цього типу.';
    for(const {book,date,text,label} of entries.slice(0,limit)){
        const button=document.createElement('button');
        button.type='button';
        button.className='notebook-entry';
        const source=document.createElement('small');
        source.textContent=[label,book.title||'Без назви',formatReadingDate(date)].filter(Boolean).join(' · ');
        const excerpt=document.createElement('span');
        excerpt.textContent=text;
        button.append(source,excerpt);
        button.onclick=()=>showLibraryBook(book.id,date);
        holder.append(button);
    }
    if(entries.length>limit){
        const more=document.createElement('button');
        more.className='secondary-button';
        more.type='button';
        more.textContent='Показати ще · '+(entries.length-limit);
        more.onclick=()=>renderNotebook(limit+20);
        holder.append(more);
    }
}
