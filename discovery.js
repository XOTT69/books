// Reading preferences remain private and local to this profile.
const readingMoods={
    light:['Легка романтика','легкая романтика',/романтич|кохан|любов|влюб|закох/],
    heart:['Сильні емоції','сильные эмоции',/емоці|эмоци|драм|пристраст|страст|зворуш|трогатель|розбит.{1,8}серц/],
    joy:['Гумор','юмор',/гумор|юмор|сміш|смешн|комед|іроні|ирони|дотеп/],
    magic:['Магія','магия',/фентез|фэнтез|магі|маги|чарів|волшеб|чаклу|дракон/],
    intrigue:['Інтриги','интриги',/змов|заговор|загад|таємниц|тайн|інтриг|интриг|розсліду|расслед/]
};
function moodFields(form){
    const mood=lifeChoice('Що почитати сьогодні?', [['','Будь-який настрій'],...Object.entries(readingMoods).map(([key,value])=>[key,value[0]])],tastes.mood||'',()=>{});
    mood.querySelector('select').name='mood';
    const ending=lifeNode('label','Щасливий фінал згадано в описі','taste-check');
    const box=lifeNode('input');
    box.type='checkbox';box.name='happy';box.checked=!!tastes.happy;
    ending.prepend(box);
    const avoid=lifeNode('label','Приховати теми з опису, через кому');
    const input=lifeNode('input',null,'search-box');
    input.name='avoid';input.placeholder='Наприклад, зрада, любовний трикутник';
    input.maxLength=180;input.value=tastes.avoid||'';
    avoid.append(input);
    form.append(mood,ending,avoid,lifeNode('strong','Улюблені сюжети'));
}
function moodMatches(text,reasons){
    const mood=readingMoods[tastes.mood];
    if(mood){
        if(!mood[2].test(text))return false;
        if(tastes.mood==='light'&&!/легк|комед|гумор|юмор|затиш|уют|весел|дотеп/.test(text))return false;
        reasons.push(mood[0]);
    }
    if(tastes.happy){
        const happy='(?:щаслив|счастлив)\\p{L}* (?:кінець|конец|фінал|финал|кінцівк\\p{L}*)|х[еэ]п[піийы -]{1,5}[еэ]нд|happy end(?:ing)?';
        if(!new RegExp('(?:^|[^\\p{L}])(?:'+happy+')','u').test(text)||
            /без (щаслив|счастлив|х[еэ]п|happy)|не (щаслив|счастлив)|не буде.{0,15}(щаслив|хеп)|не будет.{0,15}(счастлив|хэп)/.test(text))return false;
        reasons.push('В описі є згадка про щасливий фінал');
    }
    return true;
}
function skipTopic(book){
    if(!tastes.avoid)return false;
    const text=catalogWords([book.title,book.description,book.genre].join(' '));
    return tastes.avoid.split(',').map(catalogWords).filter(Boolean).some(word=>text.includes(word));
}
function extraQueries(codes){
    const terms=[readingMoods[tastes.mood],tastes.happy&&['щасливий фінал роман','счастливый финал роман']].filter(Boolean);
    return terms.flatMap(term=>codes.map(language=>({source:'google',language,query:term[language==='uk'?0:1]})));
}
function followedAuthors(){
    try{
        const saved=JSON.parse(readPreference(lifeKey('authors')));
        if(Array.isArray(saved))return saved.filter(a=>typeof a==='string'&&a.trim());
    }catch{}
    return [];
}
function authorControl(author){
    const key=authorIdentity(author);
    const button=lifeButton('',()=>{
        const list=followedAuthors();
        const index=list.findIndex(a=>authorIdentity(a)===key);
        if(index<0)list.push(author);else list.splice(index,1);
        if(rememberLife('authors',JSON.stringify(list)))draw();
    });
    function draw(){
        const active=followedAuthors().some(a=>authorIdentity(a)===key);
        button.textContent=(active?'✓ Стежу · ':'Стежити · ')+author;
        button.setAttribute('aria-pressed',String(active));
    }
    draw();
    return button;
}
function authorPanel(){
    const root=lifePanel('Мої автори');
    function fill(){
        root.replaceChildren(lifeNode('p','Перевіряємо свіжі видання при відкритті «Новинки авторів». Стеження зберігається на цьому пристрої.','text-muted'));
        for(const author of followedAuthors())root.append(authorControl(author));
        root.append(lifeButton('Перевірити новинки',()=>{
            closeAllSheets();
            recommendationFeed?.controller.abort();recommendationFeed=null;
            loadRealRecommendations('releases');
        },'primary-button'));
    }
    fill();
}
function seriesTools(book,holder){
    const name=seriesName(book);
    if(!name)return;
    const key='series-end:'+labelKey(name);
    const group=myLibrary.filter(item=>labelKey(seriesName(item))===labelKey(name));
    const numbers=new Set(group.map(volumeNumber).filter(n=>Number.isInteger(n)&&n>0));
    const last=Math.max(0,...numbers);
    const gaps=seriesGaps(group);
    const details=lifeNode('details',null,'cycle-tools');
    const summary=lifeNode('summary');
    const done=lifeNode('input');
    done.type='checkbox';done.checked=readPreference(lifeKey(key))==='yes';
    const label=lifeNode('label','Серію завершено автором','taste-check');
    label.prepend(done);
    const targets=lifeNode('div',null,'life-stack');
    function refresh(){
        summary.textContent=done.checked?'✓ Завершена серія':'Порядок і пошук томів';
        targets.replaceChildren();
        const next=volumeNumber(book)===null?last+1:volumeNumber(book)+1;
        const missing=[...new Set([...(numbers.has(next)||done.checked&&next>last?[]:[next]),...gaps])];
        if(!missing.length)targets.textContent='Пропусків між відомими томами немає.';
        for(const n of missing.slice(0,20))targets.append(lifeButton((n===next?'Знайти наступну частину':'Знайти пропущений том')+' · № '+n,()=>{
            closeAllSheets();openBookSearch();
            searchInput.value=name+' '+n;
            runBookSearch();
        }));
    }
    done.onchange=()=>{if(!rememberLife(key,done.checked?'yes':'no'))done.checked=!done.checked;refresh();};
    details.append(summary,label,targets);
    refresh();holder.append(details);
}
function detailExtras(book,guide){
    const box=lifeNode('details',null,'book-extras');
    box.append(lifeNode('summary','Автор, серія й інші видання'));
    const controls=lifeNode('div',null,'life-stack');
    if(book.author&&book.author!=='Невідомий')controls.append(authorControl(book.author));
    seriesTools(book,controls);
    controls.append(lifeButton('Видання й обкладинки',()=>editionPicker(book)));
    box.append(controls);
    guide.after(box);
}
function openMood(){
    closeAllSheets();
    switchTab('discover');
    const form=document.getElementById('tasteForm');
    form.parentNode.open=true;
    form.parentNode.scrollIntoView({block:'start'});
}
function accentFromCover(details){
    const holder=details.querySelector('.detail-cover'),img=holder?.querySelector('img');
    if(!img)return;
    async function paint(){
        const url=img.currentSrc||img.src;
        if(!url||url.endsWith('cover.svg')||!holder.isConnected)return;
        try{
            const sample=new Image();
            sample.crossOrigin='anonymous';
            sample.src=url;
            await sample.decode();
            if(!holder.isConnected||url!==(img.currentSrc||img.src))return;
            const canvas=document.createElement('canvas');canvas.width=canvas.height=8;
            const ctx=canvas.getContext('2d');
            ctx.drawImage(sample,0,0,8,8);
            const pixels=ctx.getImageData(0,0,8,8).data;
            let best=-1,tint='';
            for(let i=0;i<pixels.length;i+=4){
                const rgb=[...pixels.slice(i,i+3)];
                const score=Math.max(...rgb)-Math.min(...rgb);
                if(score>best&&pixels[i+3]>180){best=score;tint='rgb('+rgb.join(',')+')';}
            }
            if(best>15)holder.style.setProperty('--cover-tone',tint);
        }catch{/* Keep the chosen theme for images without cross-origin permission. */}
    }
    if(img.complete)paint();
    img.addEventListener('load',paint);
}
function appIcons(){
    const root=lifePanel('Іконки ЧитайКо');
    root.append(lifeNode('p','Збережіть PNG для власного ярлика на iPhone. Вибір файлу не змінює вже встановлену іконку.','text-muted'));
    const grid=lifeNode('div',null,'life-ratings');
    for(const [name,bg,ink] of [['Півонія','#f3c3d7','#803951'],['Лаванда','#d8c8ee','#59467d'],['Молоко','#f4e6d4','#976952'],['Пудра','#e0b4b7','#773f50']]){
        const canvas=lifeNode('canvas');canvas.width=canvas.height=512;
        const c=canvas.getContext('2d'),gradient=c.createLinearGradient(0,0,420,512);
        gradient.addColorStop(0,'#fffafa');gradient.addColorStop(1,bg);
        c.fillStyle=gradient;c.fillRect(0,0,512,512);
        c.strokeStyle=ink;c.lineWidth=12;c.lineJoin='round';c.fillStyle='#fff9f4';
        for(const sign of [1,-1]){
            c.save();c.translate(256,284);c.scale(sign,1);
            for(const dy of [20,0]){
                c.beginPath();c.moveTo(0,-59+dy);c.quadraticCurveTo(79,-110+dy,151,-94+dy);
                c.lineTo(151,62+dy);c.quadraticCurveTo(61,53+dy,0,101+dy);
                c.closePath();c.fill();c.stroke();
            }
            c.restore();
        }
        c.fillStyle=ink;c.font='104px Georgia';c.textAlign='center';c.fillText('♥',256,158);
        const b=lifeButton(name,()=>canvas.toBlob(blob=>{if(blob)downloadFile(blob,'ЧитайКо-'+name+'.png');}),'icon-download');
        b.prepend(canvas);grid.append(b);
    }
    root.append(grid);
}
