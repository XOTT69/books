const assert=require('node:assert/strict');

module.exports=async function verifyLife(page){
    const dates=['2018-09-25','2024-08-18','2026-11-10'];
    const original=await page.evaluate(()=>[...store]);
    await page.evaluate(()=>updateCheckpoint(currentUser));
    const check=await page.evaluate(async()=>{
        const copy=await localforage.getItem(updateCopyKey(currentUser.uid));
        const key=missingKey(currentUser.uid);
        const old=await localforage.getItem(key);
        await localforage.setItem(key,[{id:'missing'}]);
        let blocked=false;
        try{await updateCheckpoint(currentUser);}catch{blocked=true;}
        await localforage.setItem(key,old||[]);
        const verified=dataEquals(copy,libraryBackup());
        const unchanged=dataEquals(copy,await localforage.getItem(updateCopyKey(currentUser.uid)));
        return [blocked,verified,unchanged];
    });
    assert.deepEqual(check,[true,true,true]);
    await page.evaluate(()=>{setLibraryTab('finished');setViewMode('case');});
    assert.equal(await page.locator('.case-rail article').count(),3);
    for(const date of dates){
        await page.locator('.case-rail article[data-finished="'+date+'"] .book-card-main').tap();
        await page.locator('.life-actions button').first().tap();
        const form=page.locator('#libraryToolsContent form');
        await form.locator('[name=impression]').fill('Враження '+date);
        await form.locator('[name=plot]').selectOption('5');
        await form.locator('button').tap();
        await page.waitForFunction(()=>document.querySelector('#libraryToolsContent form small')?.textContent==='Збережено',null,{timeout:4000});
        await page.evaluate(()=>closeAllSheets());
    }
    const transitions=await page.evaluate(()=>{
        const diary={'2018-09-25':{mood:'Минуле'},current:{mood:'Тепер'}};
        const next=statusChanges({status:'reading',dateFinished:'2018-09-25',activeReread:{id:'a',started:'2024-08-10'},journal:diary},'finished','2024-08-18');
        return [next.journal,diary.current.mood];
    });
    assert.deepEqual(transitions,[{'2018-09-25':{mood:'Минуле'},'2024-08-18':{mood:'Тепер'}},'Тепер']);
    const result=await page.evaluate(async()=>{
        const backup=libraryBackup();
        const journal=backup.records.filter(b=>b.journal).map(b=>b.journal[b.id]?.impression).sort();
        const plan=createRestorePlan(backup,currentUser);
        const id='2024-08-18';
        const book=libraryBook(id);
        const destination=libraryShelfOptions.find(s=>s.id!=='known-modern').id;
        await moveVolume(id,'known-modern',destination);
        const moved=[...bookShelfIds(libraryBook(id))];
        await moveVolume(id,destination,'known-modern');
        shareTitle(book);
        const share=document.querySelector('#libraryToolsContent');
        const privacy=!/Нотатка|Враження|Цитата/.test(share.textContent)&&share.querySelector('canvas').height===1920;
        closeAllSheets();
        openJournal(book,id);
        const comparisons=document.querySelectorAll('#libraryToolsContent .life-note').length;
        closeAllSheets();
        openDay();
        const hasQuote=document.querySelector('blockquote')?.textContent.includes('Цитата');
        closeAllSheets();
        const saved=structuredClone(store.get(id));
        store.get(id).journal={};
        publishLibrary();
        chooseBackupBook(backup);
        const choice=[...document.querySelectorAll('#libraryToolsContent button')].find(b=>b.textContent.includes(id));
        choice.click();
        const one=pendingImport.rows.map(row=>row.ref.id);
        const form=document.querySelector('[data-form=import-plan]');
        form.querySelector('[name="conflict-0-journal"]').value='file';
        await commitLibraryImport(form);
        if(!dataEquals(store.get(id),saved))throw Error('Selective recovery lost fields');
        closeAllSheets();
        tastes={academy:true,series:'done'};
        const matches=tasteReason({title:'Академія магії',description:'Завершена серія'});
        const noMatch=tasteReason({title:'Академія магії'});
        setupTastes();
        const rows=excelRows(backup.records);
        return [journal,plan.rows.length,moved[0]===destination,privacy,comparisons,hasQuote,one,!!matches,noMatch,
            rows.slice(1).filter(r=>r[5]).every(r=>r[7].includes(r[5])&&r[8].includes(r[5])&&r[9].includes(r[5]))];
    });
    assert.deepEqual(result,[dates.map(d=>'Враження '+d),4,true,true,3,true,['2024-08-18'],true,null,true]);
    assert.deepEqual(await page.evaluate(()=>[...store].map(([id,{journal,...book}])=>[id,book])),original);
    await page.evaluate(original=>{
        for(const [id,record] of original)store.set(id,record);
        publishLibrary();setViewMode('list');setLibraryTab('reading');
    },original);
};
