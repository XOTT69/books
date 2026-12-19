const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {webkit,devices}=require('playwright');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{
    const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    const file=path.resolve(root,name);
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
    res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'})[path.extname(file)]||'text/plain');
    fs.createReadStream(file).pipe(res);
});
async function verifyProductionLogin(browser){
    const context=await browser.newContext({serviceWorkers:'block'});
    try{
        const origin='https://booksv1.vercel.app';
        await context.addInitScript({path:path.join(__dirname,'library-fixture.js')});
        await context.route('**/*',route=>{
            const req=new URL(route.request().url());
            if(req.origin===origin)return route.fulfill({path:path.join(root,req.pathname==='/'?'index.html':req.pathname)});
            return route.fulfill({body:'',contentType:'application/javascript'});
        });
        const page=await context.newPage();
        await page.goto(origin);
        const actual=await page.evaluate(async()=>{
            firebase.auth.GoogleAuthProvider=class {};
            let redirects=0,results=0;
            auth.signInWithPopup=async()=>{throw {code:'auth/popup-blocked'};};
            auth.signInWithRedirect=async()=>{redirects++;};
            auth.getRedirectResult=async()=>{results++;return {user:null};};
            const button=document.querySelector('#authScreen button[onclick*="signInWithGoogle"]');
            await signInWithGoogle(button);
            await finishGoogleLogin();
            await finishGoogleLogin();
            const failed=document.getElementById('authError').textContent;
            auth.signInWithPopup=async()=>{};
            await signInWithGoogle(button);
            return [firebaseConfig.authDomain,redirects,results,sessionStorage.getItem(googlePending),failed.includes('не завершено'),button.disabled];
        });
        assert.deepEqual(actual,['booksv1.vercel.app',1,1,null,true,false]);
    }finally{await context.close();}
}
async function verify(browser,device,url){
    const context=await browser.newContext({...devices[device],serviceWorkers:'block',reducedMotion:'reduce'});
    try{
        await context.addInitScript({path:path.join(__dirname,'library-fixture.js')});
        await context.route(u=>/^https?:$/.test(u.protocol)&&u.hostname!=='127.0.0.1',route=>route.fulfill({body:'',contentType:'application/javascript'}));
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        await page.goto(url);
        await page.evaluate(()=>{
            firebase.auth.GoogleAuthProvider=class {};
            window.attempts=0;
            window.redirects=0;
            auth.signInWithRedirect=()=>window.redirects++;
            auth.signInWithPopup=async()=>{
                window.attempts++;
                throw {code:window.attempts===1?'auth/popup-blocked':'auth/popup-closed-by-user'};
            };
        });
        const google=page.getByRole('button',{name:'Google',exact:true});
        for(const message of ['заблокував','закрито']){
            await google.tap();
            await page.locator('#authError').waitFor({state:'visible',timeout:3000});
            assert.ok((await page.locator('#authError').innerText()).includes(message));
            assert.ok(await google.isEnabled());
            assert.equal(page.url(),url);
        }
        assert.deepEqual(await page.evaluate(()=>[window.attempts,window.redirects]),[2,0]);
        const source=await page.evaluate(()=>{
            store.clear();
            for(const date of ['2018-09-25','2024-08-18','2026-11-10']){
                store.set(date,{title:'Тестова книга',author:'Автор',status:'finished',dateFinished:date,
                    rating:date.startsWith('2024')?5:3,review:'Нотатка '+date,highlights:[{text:'Цитата '+date}],shelfIds:['known-modern']});
            }
            store.set('bin',{title:'Збережений кошик',deletedAt:123,status:'planned',review:'У кошику'});
            loginFixture({uid:'fixture'});
            return [...store];
        });
        await require('./life.cjs')(page);
        await require('./v38.cjs')(page);
        const download=page.waitForEvent('download');
        await page.evaluate(()=>exportLibrary());
        const file=await download;
        const payload=fs.readFileSync(await file.path());
        assert.equal(JSON.parse(payload).records.length,4);
        await page.evaluate(()=>{
            store.clear();profile.shelfCatalog={};profile.shelfNames=[];publishProfile();publishLibrary();
        });
        await page.evaluate(async()=>{
            await snapshotQueue;
            await localforage.removeItem(dailyBackupKey('fixture',todayDate()));
            lastDailyKey=null;
            pendingImport={running:true};
            store.set('partial',{title:'Проміжний запис',status:'planned'});
            publishLibrary();
            await snapshotQueue;
            store.clear();publishLibrary();
            pendingImport=null;
        });
        assert.equal(await page.evaluate(()=>lastDailyKey),null);
        async function restore(data){
            const chooser=page.waitForEvent('filechooser');
            await page.evaluate(()=>importLibrary(true));
            await (await chooser).setFiles({name:'backup.json',mimeType:'application/json',buffer:data});
            const form=page.locator('[data-form=import-plan]');
            await form.waitFor();
            if(await form.locator('[type=submit]').isEnabled()){
                await form.locator('[type=submit]').tap();
                await page.waitForFunction(()=>document.querySelector('[data-form=import-plan] [role=status]')?.textContent.includes('Додано'));
            }
            await page.evaluate(()=>closeLibraryTools());
        }
        await restore(payload);
        assert.deepEqual(await page.evaluate(async()=>{
            await snapshotQueue;
            return (await localforage.getItem(dailyBackupKey('fixture',todayDate()))).records;
        }),JSON.parse(payload).records);
        assert.deepEqual(await page.evaluate(()=>[...store]),source);
        assert.equal(await page.evaluate(()=>profile.shelfCatalog['known-modern'].name),'Сучасна');
        await context.setOffline(true);
        await page.locator('#offlineNotice').waitFor();
        assert.deepEqual(await page.evaluate(async()=>{
            const partial=snapshot();
            partial.docs=partial.docs.slice(0,1);
            partial.metadata={fromCache:true};
            publishSnapshot(partial);
            const cached=await localforage.getItem('library_cache_fixture');
            return [libraryReady,myLibrary.length,trashedBooks.length,cached.length,calendarEvents().length];
        }),[false,3,1,4,3]);
        await page.evaluate(()=>publishSnapshot({...snapshot(),docChanges:()=>[]}));
        assert.equal(await page.evaluate(()=>libraryReady),true);
        await context.setOffline(false);
        await page.locator('#offlineNotice').waitFor({state:'hidden'});
        assert.deepEqual(await page.evaluate(async()=>{
            const id='2018-09-25';
            const original=Uint8Array.of(1,2).buffer;
            const replacement=Uint8Array.of(3,4).buffer;
            await storeEpub(currentUser,id,original);
            await storeEpub(currentUser,id,replacement,await localEpub(currentUser,id));
            await refreshLocalEpubs();
            return [Array.from(new Uint8Array(await localEpub(currentUser,id))),
                Array.from(new Uint8Array(await localEpub(currentUser,id,true))),
                Boolean(await localEpub({uid:'other'},id)),Boolean(await localEpub(currentUser,'legacy')),
                previousEpubIds.has(id)];
        }),[[3,4],[1,2],false,true,true]);
        await page.locator('#tab_finished').tap();
        for(const [date,book] of source.slice(0,3)){
            await page.locator('article[data-finished="'+date+'"] .book-card-main').tap();
            assert.equal(await page.locator('#readingTimeline .history-entry').count(),3);
            assert.equal(await page.locator('#detailsContent textarea').inputValue(),book.review);
            assert.ok((await page.locator('#detailsContent').innerText()).includes(book.highlights[0].text));
            await page.getByRole('button',{name:'Закрити картку'}).tap();
        }
        await require('./protection.cjs')(page);
        await require('./features.cjs')(page);
        await require('./rose.cjs')(page);
        await require('./organization.cjs')(page);
        await require('./insights.cjs')(page);
        await require('./catalog.cjs')(page);
        await require('./mobile.cjs')(page);
        await require('./layout.cjs')(page);
        const cards=page.locator('#myBooksContainer article');
        const dates=()=>cards.evaluateAll(nodes=>nodes.map(node=>node.dataset.finished));
        assert.equal(await page.evaluate(()=>{
            const original=document.querySelector('article[data-finished="2024-08-18"]');
            store.set('older',{title:'Інша книга',status:'finished',dateFinished:'2021-01-01'});
            publishLibrary();
            const order=[...document.querySelectorAll('.library-year')].map(el=>el.textContent);
            store.delete('older');
            publishLibrary();
            return original.isConnected&&order.join(',')==='2026,2024,2021,2018';
        }),true);
        await page.locator('#finishedRating').selectOption('5');
        assert.deepEqual(await dates(),['2024-08-18']);
        await page.locator('#resetFilters').tap();
        for(const term of ['Цитата 2024','Нотатка 2024']){
            await page.locator('#librarySearchInput').fill(term);
            await page.waitForFunction(()=>document.querySelectorAll('#myBooksContainer article').length===1);
            assert.deepEqual(await dates(),['2024-08-18']);
            await page.locator('#resetFilters').tap();
        }
        await page.evaluate(()=>{openReadingCalendar();calendarMonth='2024-08';renderReadingCalendar();});
        await page.locator('.calendar-book').tap();
        const editor=page.locator('#detailsContent textarea');
        assert.equal(await editor.inputValue(),'Нотатка 2024-08-18');
        assert.ok((await page.locator('#readingTimeline [aria-current=date]').innerText()).includes('2024'));
        await editor.fill('З календаря');
        await page.waitForFunction(()=>store.get('2024-08-18').review==='З календаря');
        assert.equal(await page.evaluate(()=>store.get('2018-09-25').review),'Нотатка 2018-09-25');
        assert.equal(await page.evaluate(()=>store.get('2026-11-10').review),'Нотатка 2026-11-10');
        await page.evaluate(()=>{store.get('2024-08-18').review='Інший пристрій';publishLibrary();});
        await editor.fill('Нова чернетка');
        await page.evaluate(()=>closeAllSheets());
        await page.locator('article[data-finished="2024-08-18"] .book-card-main').tap();
        assert.equal(await editor.inputValue(),'Нова чернетка');
        await page.getByRole('button',{name:'Зберегти',exact:true}).last().tap();
        await page.locator('.review-status details').waitFor();
        assert.equal(await page.evaluate(()=>store.get('2024-08-18').review),'Інший пристрій');
        await page.evaluate(()=>closeAllSheets());
        assert.equal(await page.evaluate(async()=>{
            await snapshotQueue;
            const backup=await localforage.getItem(dailyBackupKey('fixture',todayDate()));
            return backup.records.find(record=>record.id==='2024-08-18').review;
        }),'Нотатка 2024-08-18');
        await page.evaluate(()=>{
            store.set('unknown',{title:'Старий запис',status:'old'});
            publishLibrary();
        });
        await page.locator('#tab_all').tap();
        assert.equal(await page.locator('article[data-id=unknown]').count(),1);
        await page.evaluate(()=>{store.delete('unknown');publishLibrary();});
        await page.locator('#tab_finished').tap();
        await page.evaluate(()=>{
            store.get('2018-09-25').review='Новіша нотатка';
            store.set('extra',{title:'Інша книга',status:'planned'});
            store.delete('2024-08-18');
            publishLibrary();
        });
        await restore(Buffer.from(JSON.stringify(JSON.parse(payload).records)));
        const expected=await page.evaluate(()=>[...store]);
        assert.equal(expected.length,5);
        assert.deepEqual(expected.find(([id])=>id==='2024-08-18')[1],source[1][1]);
        assert.equal(expected.find(([id])=>id==='2018-09-25')[1].review,'Новіша нотатка');
        const n=await page.evaluate(()=>writes.length);
        await restore(payload);
        assert.deepEqual(await page.evaluate(()=>[...store]),expected);
        assert.equal(await page.evaluate(()=>writes.length),n);
        await page.locator('article[data-finished="2024-08-18"] .book-card-main').tap();
        await page.getByRole('button',{name:'Редагувати книгу'}).tap();
        await page.locator('#editTitle').fill('Уточнена назва');
        await page.evaluate(()=>{
            window.originalWrite=db.runTransaction;
            window.alert=message=>window.lastAlert=message;
            db.runTransaction=async()=>{throw Error('Test write failure');};
        });
        await page.locator('#editContent button').first().tap();
        assert.ok(await page.locator('#editContent').isVisible());
        assert.equal(await page.locator('#editTitle').inputValue(),'Уточнена назва');
        assert.equal(await page.evaluate(()=>store.get('2024-08-18').title),'Тестова книга');
        assert.match(await page.evaluate(()=>lastAlert),/не збережено/);
        await page.evaluate(()=>{db.runTransaction=originalWrite;});
        await page.locator('#editContent button').first().tap();
        assert.equal(await page.evaluate(()=>store.get('2024-08-18').title),'Уточнена назва');
        assert.equal(await page.evaluate(()=>store.get('2024-08-18').review),'Нотатка 2024-08-18');
        await page.getByRole('button',{name:'Закрити картку'}).tap();
        await page.evaluate(()=>{failLibrary();});
        assert.match(await page.locator('#librarySync').innerText(),/Помилка синхронізації/);
        await page.evaluate(()=>document.querySelector('#librarySync button').click());
        assert.match(await page.locator('#librarySync').innerText(),/Синхронізовано/);
        const tracked=await page.evaluate(()=>{
            currentReaderBookId='2024-08-18';
            startTimer();
            readingStartTime=Date.now()-31000;
            tickReaderTimer();
            readingStartTime=Date.now()-4000;
            pauseReaderTimer();
            tickReaderTimer();
            stopTimer();
            currentReaderBookId=null;
            return store.get('2024-08-18').timeSpent;
        });
        assert.equal(tracked,35);
        await page.evaluate(()=>{
            store.get('2024-08-18').title='Тестова книга';
            store.get('2018-09-25').rereads=[{finished:'2024-08-18'},{started:'2026-11-08',finished:'2026-11-10'}];
            store.get('2024-08-18').mergedInto='2018-09-25';
            publishLibrary();
            showLibraryBook('2018-09-25');
        });
        assert.equal(await page.locator('#readingTimeline .history-entry').count(),3);
        await page.locator('.timeline-link[data-date="2026-11-10"]').tap();
        assert.equal(await editor.inputValue(),'Нотатка 2026-11-10');
        assert.equal(await page.locator('#readingTimeline .history-entry').count(),3);
        await page.evaluate(()=>{closeAllSheets();moveBookToTrash('2024-08-18');});
        assert.equal(await page.evaluate(()=>trashedBooks.length),2);
        await page.evaluate(()=>restoreBook('2024-08-18'));
        assert.deepEqual(await dates(),['2026-11-10','2024-08-18','2018-09-25']);
        assert.equal(await page.evaluate(()=>store.get('2024-08-18').review),'Нотатка 2024-08-18');
        await page.evaluate(()=>{
            const set=Storage.prototype.setItem;
            Storage.prototype.setItem=()=>{throw Error('Storage full');};
            try{publishLibrary();}finally{Storage.prototype.setItem=set;}
        });
        assert.equal(await cards.count(),3);
        const perf=await page.evaluate(()=>{
            const stats=[];
            for(const count of [100,500,1000]){
                const data=Array.from({length:count},(_,i)=>({id:'perf'+i,title:'Книга '+i,author:'Автор',status:'finished',dateFinished:'2020-01-01'}));
                const start=performance.now();replaceBookRecords(data);render();
                const mounted=performance.now();
                const cards=document.querySelectorAll('#myBooksContainer article');
                const sample=cards[Math.floor(count/2)];
                sample.scrollIntoView();const top=sample.getBoundingClientRect().top;
                data[0].rating=3;replaceBookRecords(data);render();
                if(cards.length!==count||!sample.isConnected||Math.abs(sample.getBoundingClientRect().top-top)>1)throw Error('Library scroll position changed');
                stats.push({count,mountMs:Math.round(mounted-start),updateMs:Math.round(performance.now()-mounted)});
            }
            return stats;
        });
        assert.deepEqual(errors,[]);
        console.log(device,'passed',JSON.stringify(perf));
    }finally{await context.close();}
}
(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try{
        const browser=await webkit.launch();
        try{await verifyProductionLogin(browser);for(const name of ['iPhone 17','iPhone 17 Pro'])await verify(browser,name,'http://127.0.0.1:'+server.address().port+'/');}
        finally{await browser.close();}
    }finally{server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
