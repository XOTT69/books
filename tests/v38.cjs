const assert=require('node:assert/strict');

module.exports=async function check38(page){
    {
        // A synthetic cover exercises the bundled worker, WebAssembly and language models.
        await page.evaluate(async()=>{
            openBookSearch();
            const canvas=document.createElement('canvas');canvas.width=940;canvas.height=1150;
            const ctx=canvas.getContext('2d');
            ctx.fillStyle='#fff6ed';ctx.fillRect(0,0,940,1150);ctx.fillStyle='#312131';ctx.font='70px Georgia';ctx.textAlign='center';
            ctx.fillText('Леся Українка',470,230);ctx.font='bold 95px Georgia';ctx.fillText('Лісова пісня',470,590);
            const file=new File([await new Promise(resolve=>canvas.toBlob(resolve))],'book.png',{type:'image/png'});
            await readCoverPhoto({files:[file]});
        });
        const result=await page.locator('#photoResult').innerText();
        assert.match(result,/Лісова пісня/i);
        await page.evaluate(()=>closeAllSheets());
    }
    const original=await page.evaluate(()=>[...store]);
    const result=await page.evaluate(async()=>{
        const id='2024-08-18',book=libraryBook(id);
        const copy=structuredClone(libraryBackup());
        const before=writes.length;
        const replay=verifyCopy(copy,currentUser);
        let bad=false;
        try{verifyCopy({...copy,records:[...copy.records,copy.records[0]]},currentUser);}catch{bad=true;}
        const loss=readingLoss([book],[{...book,dateFinished:null}]);
        const user=currentUser;
        const stale={...book,title:'Інша назва'};
        let guarded=false;
        try{await saveEditedFields(stale,{title:'Заміна'});}catch(e){guarded=e.message==='edit-conflict';}
        const state=positionState(book,user);
        state.base={lastCfi:'epubcfi(old)',pagesRead:3};
        keepPosition(state,{lastCfi:'epubcfi(local)',pagesRead:15});
        await pushPosition(state);
        const kept=JSON.parse(readPreference(state.key))?.progress?.pagesRead;
        localStorage.removeItem(state.key);
        const count=writes.length-before;
        return [replay,bad,loss.length,guarded,state.blocked,kept,count];
    });
    assert.deepEqual(result,[{count:4,readings:3},true,1,true,true,15,0]);
    const filter=await page.evaluate(async()=>{
        const previous=tastes;
        const title='Легка романтична комедія';
        tastes={happy:'on',mood:'light',avoid:'зрада, війна'};
        const matches=['Щасливий фінал','Нещасливий фінал','Без щасливого фіналу','Зрада. Щасливий фінал',''].map(description=>tasteReason({title,description})!==null);
        tastes=previous;
        const request=catalogResponse;
        try{
            catalogResponse=async()=>({results:[
                {trackName:'Місто',trackId:1,artistName:'Автор',description:'Українська історія'},
                {trackName:'История',trackId:2,artistName:'Автор',description:'Старинные обычаи'},
                {trackName:'Unknown',trackId:3,artistName:'Test',description:'A novel'}
            ]});
            const langs=await Promise.all(['uk','ru'].map(async lang=>(await appleSuggestions('test',lang,new AbortController().signal)).books.map(b=>b.googleId)));
            catalogResponse=async()=>({items:['a','b'].map(id=>({id,volumeInfo:{title:'Місто',authors:['Автор'],language:'uk',imageLinks:{thumbnail:'https://example.org/'+id}}}))});
            const editions=await searchCatalogs('Місто',new AbortController().signal,null,'title','uk',true);
            const regular=await searchCatalogs('Місто',new AbortController().signal,null,'title','uk');
            return [matches,langs,editions.books.length,regular.books.length];
        }finally{catalogResponse=request;}
    });
    assert.deepEqual(filter,[[true,false,false,false,false],[['apple_1'],['apple_2']],2,1]);
    const choice=await page.evaluate(async()=>{
        const id='2018-09-25',book=libraryBook(id);
        const holder=lifePanel('Відновлення');
        selectiveRecovery(holder,id,{...book,highlights:[{text:'Одна'},{text:'Друга'}]});
        holder.querySelector('button').click();
        const row=pendingImport.rows[0];
        const result=[row.conflicts.map(group=>group.id),row.data.highlights.map(q=>q.text)];
        closeAllSheets();
        return result;
    });
    assert.deepEqual(choice,[['quotes'],['Цитата 2018-09-25','Одна']]);
    assert.deepEqual(await page.evaluate(()=>[...store]),original);
};
