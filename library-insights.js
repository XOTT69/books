// Statistics count a work once, but the calendar counts every distinct completion.
function calculateStats(){
    const selector=document.getElementById('statsYear');
    const now=todayDate().slice(0,4);
    const finished=readingWorks.filter(isCompleted);
    const dates=finished.flatMap(completionDates);
    const starts=myLibrary.flatMap(book=>[book.dateStarted,book.activeReread?.started,...rereads(book).map(r=>r.started)]).filter(dateValue);
    const years=[...new Set([now,...dates.concat(starts).map(date=>date.slice(0,4))])].sort().reverse();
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
    renderYearReview(year);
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
    document.getElementById('yearReview').replaceChildren();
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

function yearSummary(year){
    const books=readingWorks.filter(work=>completionDates(work).some(date=>date.startsWith(year)));
    const previous=String(Number(year)-1);
    const previousTotal=readingWorks.flatMap(completionDates).filter(date=>date.startsWith(previous)).length;
    const completed=books.flatMap(completionDates).filter(date=>date.startsWith(year));
    const repeats=books.flatMap(rereads).filter(entry=>entry.finished.startsWith(year)).length;
    const days=new Set(completed);
    for(const record of myLibrary){
        for(const day of [record.dateStarted,record.activeReread?.started,...rereads(record).map(r=>r.started)]){
            if(dateValue(day).startsWith(year))days.add(day);
        }
    }
    function leaders(field){
        const votes=new Map();
        for(const book of books){
            const name=book[field];
            if(!name||name==='Невідомий')continue;
            const key=labelKey(name);
            const entry=votes.get(key)||{name,count:0,stars:0};
            entry.count++;
            entry.stars+=Math.max(0,...(book.records||[book]).filter(b=>completionDates(b).some(date=>date.startsWith(year))).map(b=>Number(b.rating)||0));
            votes.set(key,entry);
        }
        return [...votes.values()].sort((a,b)=>b.count-a.count||b.stars-a.stars).slice(0,3);
    }
    return {year,unique:books.length,total:completed.length,repeats,days,previous,previousTotal,authors:leaders('author'),genres:leaders('genre')};
}

function renderYearReview(year){
    const summary=yearSummary(year);
    const box=document.getElementById('yearReview');
    box.replaceChildren();
    const heading=document.createElement('h4');
    heading.textContent='Мій читацький рік';
    const compare=document.createElement('p');
    compare.textContent='Завершення · '+year+' — '+summary.total+'   /   '+summary.previous+' — '+summary.previousTotal;
    box.append(heading,compare);
    const events=yearEvents(year);
    renderMilestones(box,events,summary);
    for(const [title,items] of [['Найчастіше читані автори',summary.authors],['Улюблені жанри',summary.genres]]){
        if(!items.length)continue;
        const label=document.createElement('strong');
        label.textContent=title;
        box.append(label);
        for(const item of items){
            const row=document.createElement('p');
            row.textContent=item.name+' · '+item.count;
            box.append(row);
        }
    }
    const activity=document.createElement('details');
    const toggle=document.createElement('summary');
    toggle.textContent='Дні початку й завершення · '+summary.days.size;
    activity.append(toggle);
    activity.ontoggle=()=>{
        if(!activity.open||activity.childElementCount>1)return;
        const output=document.createElement('div');
        output.className='day-books';
        output.setAttribute('aria-live','polite');
        activity.append(output);
        for(let i=1;i<=12;i++){
            const mm=String(i).padStart(2,'0');
            const days=new Date(Date.UTC(Number(year),i,0)).getUTCDate();
            const month=document.createElement('div');
            month.className='activity-month';
            const name=document.createElement('span');
            name.textContent=monthName(mm);
            month.append(name);
            for(const text of ['Пн','Вт','Ср','Чт','Пт','Сб','Нд']){
                const weekday=document.createElement('small');
                weekday.textContent=text;
                month.append(weekday);
            }
            for(let j=1;j<=days;j++){
                const date=year+'-'+mm+'-'+String(j).padStart(2,'0');
                const entries=events.get(date);
                const day=document.createElement(entries?'button':'span');
                day.textContent=j;
                if(j===1)day.style.gridColumnStart=String((new Date(date).getUTCDay()+6)%7+1);
                if(entries){
                    day.className='active';
                    day.setAttribute('aria-pressed','false');
                    day.onclick=()=>{
                        const open=day.getAttribute('aria-pressed')!=='true';
                        activity.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
                        output.replaceChildren();
                        if(!open)return;
                        day.setAttribute('aria-pressed','true');
                        month.after(output);
                        output.append(formatReadingDate(date));
                        for(const {label,book,finish} of entries){
                            const item=document.createElement('button');
                            item.textContent=label+' · '+book.title;
                            item.onclick=()=>showLibraryBook(book.id,finish);
                            output.append(item);
                        }
                    };
                }
                day.setAttribute('aria-label',formatReadingDate(date)+(summary.days.has(date)?' · запис':''));
                month.append(day);
            }
            activity.append(month);
        }
    };
    const exportButton=document.createElement('button');
    exportButton.className='secondary-button';
    exportButton.textContent='Завантажити для Stories · PNG';
    exportButton.onclick=()=>storyCanvas(summary).toBlob(blob=>{
        if(blob)downloadFile(blob,'Chytayko-'+year+'.png');
    });
    box.append(activity,exportButton);
}
function storyCanvas(summary){
    const canvas=document.createElement('canvas');
    canvas.width=1080;canvas.height=1920;
    const ctx=canvas.getContext('2d');
    const style=getComputedStyle(document.body);
    const color=key=>style.getPropertyValue('--'+key).trim();
    const gradient=ctx.createLinearGradient(0,0,980,1920);
    gradient.addColorStop(0,color('paper'));gradient.addColorStop(1,color('soft'));
    ctx.fillStyle=gradient;ctx.fillRect(0,0,1080,1920);
    ctx.textAlign='center';
    function line(text,y,size,accent=false){
        ctx.fillStyle=color(accent?'accent':'ink');
        ctx.font='600 '+size+'px Georgia, serif';
        let value=String(text);
        while(value.length>2&&ctx.measureText(value).width>884)value=value.slice(0,-2)+'…';
        ctx.fillText(value,540,y);
    }
    line('ЧитайКо',230,51,true);
    line('Мій рік у книгах',420,92);
    line(summary.year,645,210,true);
    ctx.fillStyle=color('paper');
    ctx.beginPath();ctx.roundRect(82,750,916,590,62);ctx.fill();
    line(summary.total,990,190,true);
    line('завершених читань',1075,58);
    line('Книги  '+summary.unique+'     ·     Перечитування  '+summary.repeats,1235,39,true);
    if(summary.authors.length){line('Найчастіше читали',1510,43,true);line(summary.authors[0].name,1615,66);}
    line('✦',1740,52,true);
    return canvas;
}

// Dates are calendar days. Count a completion only once per work, even if
// several restored records refer to the same finished date.
function yearEvents(year){
    const events=new Map();
    function add(day,event){
        if(!dateValue(day).startsWith(year))return;
        if(!events.has(day))events.set(day,[]);
        events.get(day).push(event);
    }
    for(const work of readingWorks){
        const starts=new Set();
        for(const book of work.records){
            for(const session of [{started:book.dateStarted,finished:book.dateFinished},...rereads(book),book.activeReread]){
                if(!session?.started||starts.has(session.started))continue;
                starts.add(session.started);
                add(session.started,{book,label:'Початок',finish:dateValue(session.finished)});
            }
        }
        const byEnd=new Map(readingStartsByCompletion(work.records));
        for(const {book,date,label} of datedReadings(work)){
            const candidates=byEnd.get(date);
            const start=candidates?.size===1?[...candidates][0]:null;
            const days=start?(Date.parse(date)-Date.parse(start))/86400000+1:0;
            add(date,{book,finish:date,label:'Завершено · '+label.toLowerCase(),days,pages:Number(book.pagesTotal)});
        }
    }
    return events;
}
function renderMilestones(box,events,summary){
    const months=new Map();
    let pages=0,days=0,count=0,longest=0;
    for(const [date,items] of events){
        for(const event of items){
            if(!Object.hasOwn(event,'days'))continue;
            const month=date.slice(5,7);
            months.set(month,(months.get(month)||0)+1);
            if(!Number.isFinite(event.pages)||event.pages<=0)continue;
            longest=Math.max(longest,event.pages);
            if(!event.days)continue;
            days+=event.days;
            pages+=event.pages;
            count++;
        }
    }
    const panel=document.createElement('div');
    panel.className='milestones';
    function metric(name,value){
        const tile=document.createElement('div');
        const strong=document.createElement('strong');
        strong.textContent=value;
        tile.append(name,strong);
        panel.append(tile);
    }
    if(months.size){
        const [month,n]=[...months].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
        metric('Найбільше завершень',monthName(month)+' · '+n);
        metric('Місяців із завершеннями',months.size+' із 12');
    }
    if(longest)metric('Найдовша книга',longest+' стор.');
    if(days)metric('Середній темп',(pages/days).toLocaleString('uk-UA',{maximumFractionDigits:1})+' стор./день');
    if(!months.size)return;
    const note=document.createElement('small');
    note.textContent=days?'Темп за '+count+' чит. · сторінки поділено на суму календарних днів кожного читання, включно з першим і останнім.':'Для темпу потрібні обидві дати та кількість сторінок.';
    box.append(panel,note);
    const badges=[summary.unique>=1?'Перша книга року':'',summary.repeats?'Повернення до улюбленого':'',months.size===12?'Читання щомісяця':'',longest>=500?'500+ сторінок':''].filter(Boolean);
    if(badges.length){
        const row=document.createElement('p');
        row.className='reading-badges';
        row.setAttribute('aria-label','Досягнення року');
        for(const text of badges){
            const item=document.createElement('span');
            item.textContent='✦ '+text;
            row.append(item);
        }
        box.append(row);
    }
}
