// Keep the last pre-upgrade copy separate from the rolling snapshot.
const updateCopyKey=uid=>'preUpdate:'+uid;
async function updateCheckpoint(user){
    await protectionQueue;
    const ready=()=>user&&user===currentUser&&libraryReady&&!pendingImport?.running;
    if(!ready())throw Error('Sync incomplete');
    const file=structuredClone(libraryBackup());
    const records=allBookRecords;
    const previous=await localforage.getItem('library_cache_'+user.uid);
    const missing=await localforage.getItem(missingKey(user.uid))||[];
    const ids=new Set(records.map(b=>b.id));
    if(ids.size!==records.length||!dataEquals(previous,records)||missing.some(b=>!ids.has(b.id))||
        !file.records.every(validBackupBook))throw Error('Check data');
    verifyCopy(file,user);
    const key=updateCopyKey(user.uid);
    await localforage.setItem(key,file);
    if(!dataEquals(await localforage.getItem(key),file)||!ready()||!dataEquals(libraryBackup(),file))throw Error('Snapshot changed');
}
function chooseBackupBook(file){
    const records=Array.isArray(file)?file:file?.records;
    if(!Array.isArray(records)||!records.length){alert('Копія не містить книг.');return;}
    const user=currentUser;
    const root=lifePanel('Одна книга з копії');
    const filter=lifeNode('input',null,'search-box');
    filter.placeholder='Назва, автор або рік';
    filter.setAttribute('aria-label',filter.placeholder);
    const results=lifeNode('div',null,'life-stack');
    root.append(filter,lifeNode('small','Наступний крок — порівняння. Інші книги та налаштування не зміняться.','text-muted'),results);
    function draw(){
        results.replaceChildren();
        const term=filter.value.trim().toLowerCase();
        for(const [index,record] of records.entries()){
            const caption=[record.title,record.author,...completionDates(record),isBookTrashed(record)?'Кошик':''].filter(Boolean).join(' · ');
            if(!caption.toLowerCase().includes(term))continue;
            results.append(lifeButton((index+1)+'. '+caption,()=>{
                if(user!==currentUser)return;
                try{recoveryPreview([record]);}catch{alert('Запис не вдалося перевірити. Змін немає.');}
            }));
        }
        if(!results.childElementCount)results.textContent='Збігів немає';
    }
    filter.oninput=draw;
    draw();
}
function excelRows(records){
    const rows=[['Запис','Назва','Автор','Статус','Початок','Завершення','Оцінка','Нотатка','Цитати','Щоденник','Частина']];
    for(const b of records){
        const sessions=readingStartsByCompletion([b]);
        const dates=sessions.length?sessions:[[null,new Set([b.dateStarted])]];
        const text=[b.review,(b.highlights||[]).map(q=>q.text).join('\n\n'),journalSummary(b)].map(value=>Array.from(String(value||'')));
        const parts=Math.max(1,...text.map(chars=>Math.ceil(chars.length/15000)));
        for(const [end,starts] of dates){
            for(const start of starts.size?starts:['']){
                for(let i=0;i<parts;i++){
                    rows.push([b.id,b.title,b.author,isBookTrashed(b)?'Кошик':bookStatusLabels[b.status]||b.status,
                        start,end,b.rating,...text.map(chars=>chars.slice(i*15000,(i+1)*15000).join('')),i+1]);
                }
            }
        }
    }
    return rows;
}
async function makeWorkbook(records){
    const xml=value=>String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')
        .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const zip=new JSZip();
    const ns='http://schemas.openxmlformats.org/';
    const rel=ns+'officeDocument/2006/relationships';
    const sheet=ns+'spreadsheetml/2006/main';
    const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
    function link(type,path){
        return '<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+path+'"/></Relationships>';
    }
    zip.file('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+mime+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+mime+'worksheet+xml"/></Types>');
    zip.file('_rels/.rels',link('officeDocument','xl/workbook.xml'));
    zip.file('xl/_rels/workbook.xml.rels',link('worksheet','worksheets/sheet1.xml'));
    zip.file('xl/workbook.xml','<workbook xmlns="'+sheet+'" xmlns:r="'+rel+'"><sheets><sheet name="Читання" sheetId="1" r:id="rId1"/></sheets></workbook>');
    // Inline strings keep even user-entered "=..." notes inert.
    const body=excelRows(records).map(row=>'<row>'+row.map(value=>'<c t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>').join('')+'</row>').join('');
    zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+sheet+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="11" width="24" customWidth="1"/></cols><sheetData>'+body+'</sheetData></worksheet>');
    return zip.generateAsync({type:'blob',mimeType:mime+'sheet',compression:'DEFLATE'});
}
async function excelLibrary(button){
    const user=currentUser;
    if(!user||!libraryReady){alert('Дочекайтеся синхронізації.');return;}
    button.disabled=true;
    try{
        if(!window.JSZip)await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.1.5/jszip.min.js');
        if(user!==currentUser||!libraryReady)return;
        const blob=await makeWorkbook(libraryBackup().records);
        if(user===currentUser)downloadFile(blob,'chytayko_'+todayDate()+'.xlsx');
    }catch{alert('Не вдалося створити Excel. Спробуйте завантажити JSON.');}
    finally{button.disabled=false;}
}
