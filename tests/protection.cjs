const assert=require('node:assert/strict');

module.exports=async function checkProtection(page){
    const original=await page.evaluate(()=>[...store]);
    const result=await page.evaluate(async()=>{
        await protectionQueue;
        const dbCopy=new Map();
        const collection=path=>({doc(id){
            const key=path+'/'+id;
            return {
                get:async()=>({exists:dbCopy.has(key),data:()=>structuredClone(dbCopy.get(key))}),
                set:async data=>{if(dbCopy.has(key))throw Error('Duplicate write');dbCopy.set(key,structuredClone(data));},
                collection:name=>collection(key+'/'+name)
            };
        }});
        const backup=structuredClone(libraryBackup());
        backup.records[0].description='Довгий текст 📖'.repeat(17000);
        const source=collection('copies'),date=todayDate();
        const manifest=await writeCloudFile(source,date,backup,currentUser);
        await writeCloudFile(source,date,libraryBackup(),currentUser);
        const read=await readCloudFile(source.doc(date),manifest);
        dbCopy.get('copies/'+date+'/parts/0').text+='!';
        let rejected=false;
        try{await readCloudFile(source.doc(date),manifest);}catch{rejected=true;}
        return [manifest.parts>1,dataEquals(read,backup),rejected];
    });
    assert.deepEqual(result,[true,true,true]);
    const cached=await page.evaluate(async()=>{
        const id='2024-08-18';
        const old=structuredClone(store.get(id));
        store.set(id,{...old,review:'Тимчасова',dateFinished:'2024-09-19',highlights:[]});
        publishLibrary();
        await protectionQueue;
        const version=(await localforage.getItem(revisionKey('fixture',id)))[0];
        recoveryPreview([{...version.data,id}]);
        const form=document.querySelector('[data-form=import-plan]');
        for(const select of form.querySelectorAll('select'))select.value='file';
        store.get(id).review='З іншого пристрою';
        await commitLibraryImport(form);
        closeLibraryTools();
        const after=structuredClone(store.get(id));
        store.set(id,old);
        publishLibrary();
        await protectionQueue;
        const records=[...store];
        store.clear();
        publishLibrary();
        await protectionQueue;
        const kept=await localforage.getItem('library_cache_fixture');
        const recovery=await localforage.getItem(missingKey('fixture'));
        for(const [key,value] of records)store.set(key,value);
        publishLibrary();
        await protectionQueue;
        return [after.review,after.dateFinished,after.highlights,kept.length,recovery.some(entry=>entry.id===id)];
    });
    assert.deepEqual(cached,['З іншого пристрою','2024-08-18',original[1][1].highlights,4,true]);
    assert.deepEqual(await page.evaluate(()=>[...store]),original);
};
