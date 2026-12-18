const assert=require('node:assert/strict');

module.exports=async function verifyInsights(page){
    const original=await page.evaluate(()=>[...store]);
    await page.getByRole('button',{name:'Профіль',exact:true}).tap();
    for(const [year,month,repeats] of [['2018','09',0],['2024','08',1],['2026','11',1]]){
        await page.locator('#statsYear').selectOption(year);
        assert.deepEqual(await page.locator('.year-stats dd').allTextContents(),['1','1',String(repeats)]);
        assert.equal(await page.locator('#statsChart button').count(),12);
        assert.equal(await page.locator('[data-month="'+year+'-'+month+'"] strong').innerText(),'1');
    }
    await page.locator('#statsYear').selectOption('2024');
    await page.locator('[data-month="2024-08"]').tap();
    assert.equal(await page.locator('.calendar-book').getAttribute('data-date'),'2024-08-18');
    await page.evaluate(()=>closeLibraryTools());
    await page.locator('#notebook summary').tap();
    await page.locator('.notebook-entry').first().waitFor();
    assert.equal(await page.locator('.notebook-entry').count(),6);
    await page.locator('#notebookKind').selectOption('quote');
    assert.equal(await page.locator('.notebook-entry').count(),3);
    await page.locator('#notebookSearch').fill('2024');
    await page.locator('.notebook-entry').tap();
    assert.equal(await page.locator('#detailsContent textarea').inputValue(),'Нотатка 2024-08-18');
    assert.equal(await page.locator('#readingTimeline .history-entry').count(),3);
    await page.getByRole('button',{name:'Закрити картку'}).tap();
    await page.getByRole('button',{name:'Книги',exact:true}).tap();
    assert.deepEqual(await page.evaluate(()=>[...store]),original);
    const search=await page.evaluate(async()=>{
        const real=catalogResponse;
        try{
            catalogResponse=async url=>{
                if(url.includes('itunes'))throw Error('Test catalog outage');
                if(url.includes('openlibrary'))return {docs:[{key:'/works/demo',title:'Місто',author_name:['Підмогильний Валер’ян'],cover_i:123}]};
                return {items:[{id:'g',volumeInfo:{title:'Місто',authors:['Підмогильний Валер’ян'],pageCount:250}}]};
            };
            const result=await searchCatalogs('author:"Валер\'ян Підмогильний"',new AbortController().signal);
            return [result.failed,result.books.length,result.books[0].pagesTotal,result.books[0].image.includes('/123-')];
        }finally{catalogResponse=real;}
    });
    assert.deepEqual(search,[false,1,250,true]);
    assert.deepEqual(await page.evaluate(async()=>{
        const real=queryRecommendationCatalog;
        const preferences=recommendationPreferences;
        const output=document.getElementById('recommendationsList');
        try{
            recommendationPreferences={language:'uk',genres:['Детектив']};
            queryRecommendationCatalog=async()=>({books:[
                {title:'Тестова книга',author:'Автор',language:'uk'},
                {title:'Без фото',author:'Іван',language:'uk',identifiers:['9780306406157']},
                {title:'З фото',author:'Іван',language:'uk',image:'https://example.org/1.jpg',identifiers:['9780306406157']},
                {title:'English',author:'Mary',language:'en'},
                {title:'Інша',author:'Іван',language:'uk'}
            ]});
            await loadRealRecommendations('Детектив');
            const titles=()=>[...output.querySelectorAll('strong')].map(node=>node.textContent);
            const before=titles();
            store.set('new',{title:'Інша',author:'Іван',status:'planned'});
            publishLibrary();
            return [before,titles()];
        }finally{
            queryRecommendationCatalog=real;
            recommendationPreferences=preferences;
            recommendationFeed?.controller.abort();
            recommendationFeed=null;
            recommendationPager?.disconnect();
            output.replaceChildren();
            store.delete('new');
            publishLibrary();
        }
    }),[['З фото','Інша'],['З фото']]);
};
