const assert=require('node:assert/strict');

module.exports=async function verifyRose(page){
    const original=await page.evaluate(()=>[...store]);
    const result=await page.evaluate(async()=>{
        store.set('rose1',{title:'Місяць',author:'Леся',language:'uk',genre:'Фентезі',seriesName:'Світ',seriesNumber:1,
            status:'finished',dateStarted:'2024-02-27',dateFinished:'2024-02-29',pagesTotal:150,review:'Лютий',highlights:[{text:'Плюс день'}]});
        store.set('rose3',{title:'Солнце',author:'Леся',language:'ru',genre:'Фентезі',seriesName:'Світ',seriesNumber:3,status:'planned'});
        publishLibrary();
        setLibraryTab('all');
        setLibrarySort('author');
        const groups=Array.from(document.querySelectorAll('.library-year'),h=>h.textContent);
        const select=id=>document.getElementById(id);
        const defaults=['libraryGenre','libraryLanguage'].map(id=>select(id).selectedOptions[0]?.text);
        select('libraryLanguage').value='ru';
        select('libraryGenre').value='фентезі';
        setOrganizationFilters();
        const filtered=Array.from(document.querySelectorAll('#myBooksContainer article'),el=>el.dataset.id);
        clearLibraryFilters();
        setLibrarySort('');
        setLibraryTab('finished');
        showLibraryBook('rose1');
        const gap=document.querySelector('.series-gaps').textContent;
        closeAllSheets();
        const actual=catalogResponse;
        try{
            catalogResponse=async url=>url.includes('googleapis')?{items:['ru','uk','en'].map(language=>({
                id:language,volumeInfo:{language,title:'Luna',authors:['Author']}
            }))}:{docs:[]};
            const langs=[];
            for(const lang of ['uk','ru']){
                const matches=await searchCatalogs('Luna',new AbortController().signal,null,'title',lang);
                langs.push(matches.books.map(book=>book.language));
            }
            return [groups,defaults,filtered,gap,langs];
        }finally{catalogResponse=actual;}
    });
    assert.deepEqual(result,[['Автор','Леся'],['Усі жанри','Усі мови'],['rose3'],'Пошук у серії · бракує № 2',[['uk'],['ru']]]);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('article[data-id="rose1"] .book-card-main').tap();
    await page.waitForFunction(()=>!document.querySelector('.cover-flight'),null,{timeout:2000});
    await page.evaluate(()=>openRecordEditor('rose1'));
    await page.locator('#editGenre').fill('Роментезі');
    await page.locator('#editLanguage').selectOption('ru');
    const beforeEdit=await page.evaluate(()=>store.get('rose1'));
    await page.locator('#editContent button').first().tap();
    await page.waitForFunction(()=>store.get('rose1').genre==='Роментезі');
    assert.deepEqual(await page.evaluate(()=>store.get('rose1')),{...beforeEdit,genre:'Роментезі',language:'ru'});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(()=>{
        closeAllSheets();
        openBookSearch();
        document.getElementById('catalogLanguage').value='uk';
        sessionSearchResults.set(JSON.stringify(['all','uk','luna']),[{title:'Luna',language:'uk',author:'Марія'}]);
    });
    await page.context().setOffline(true);
    await page.locator('#searchInput').fill('Luna');
    assert.equal(await page.locator('#searchItems strong').innerText(),'Luna');
    assert.match(await page.locator('#catalogStatus').innerText(),/цього сеансу/);
    await page.locator('#catalogLanguage').selectOption('ru');
    assert.equal(await page.locator('#searchItems strong').count(),0);
    await page.evaluate(()=>closeAllSheets());
    await page.context().setOffline(false);
    await page.evaluate(()=>{switchTab('profile');document.getElementById('statsYear').value='2024';calculateStats();});
    assert.match(await page.locator('.milestones').innerText(),/50 стор/);
    await page.locator('#yearReview details summary').tap();
    const feb=page.locator('.activity-month').nth(1);
    await feb.locator('button').filter({hasText:'29'}).tap();
    await page.locator('.day-books button').tap();
    assert.equal(await page.locator('#detailsContent textarea').inputValue(),'Лютий');
    await page.evaluate(()=>{
        window.originalQuery=queryRecommendationCatalog;
        window.originalPrefs=recommendationPreferences;
        recommendationPreferences={language:'uk',genres:['Фентезі']};
        queryRecommendationCatalog=async()=>({books:[
            {title:'Місяць',author:'Леся',language:'uk'},
            {title:'Інший світ',author:'Леся',language:'uk'},
            {title:'Другой мир',author:'Леся',language:'ru'}
        ]});
    });
    await page.locator('.similar-link').tap();
    await page.locator('#recommendationsList strong').first().waitFor({timeout:4000});
    assert.deepEqual(await page.locator('#recommendationsList strong').allTextContents(),['Інший світ']);
    await page.evaluate(()=>{
        switchTab('library');
        similarId='';
        queryRecommendationCatalog=window.originalQuery;
        recommendationPreferences=window.originalPrefs;
        recommendationFeed?.controller.abort();
        recommendationFeed=null;
        recommendationPager?.disconnect();
        document.getElementById('recommendationsList').replaceChildren();
        store.delete('rose1');store.delete('rose3');publishLibrary();
    });
    assert.deepEqual(await page.evaluate(()=>[...store]),original);
};
