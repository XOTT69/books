const assert=require('node:assert/strict');

module.exports=async function verifyCatalog(page){
    const baseline=await page.evaluate(()=>[...store]);
    const input=page.locator('#searchInput');
    const results=page.locator('#searchItems .search-result');
    const add=page.getByRole('button',{name:'Додати книгу'});
    await add.tap();
    await input.fill('ISBN 978-0-306-40615-8');
    assert.match(await page.locator('#catalogStatus').innerText(),/Перевірте ISBN/);
    const checks=await page.evaluate(async()=>{
        window.savedCatalog=catalogResponse;
        catalogResponse=async url=>{
            if(url.includes('openlibrary'))return {docs:[{key:'/works/1',title:'Точний збіг',author_name:['Автор'],isbn:['0306406152']}]};
            return {items:['Точний збіг','Чужа назва','Інше видання'].map((title,index)=>({
                id:String(index),volumeInfo:{title,authors:['Автор'],industryIdentifiers:[{identifier:index===2?'9785179824992':'9780306406157'}]}
            }))};
        };
        const found=await searchCatalogs('ISBN-10: 0-306-40615-2',new AbortController().signal);
        return [found.books.map(book=>book.title),catalogIsbn('0-306-40615-8'),catalogIsbn('978-0-306-40615-7')];
    });
    assert.deepEqual(checks,[['Точний збіг'],'','9780306406157']);
    await page.evaluate(()=>{
        window.outstanding=[];
        catalogResponse=async url=>{
            const q=new URL(url).search;
            if(decodeURIComponent(q).includes('Дюна'))await new Promise(resolve=>outstanding.push(resolve));
            const title=decodeURIComponent(q).includes('Дюна')?'Дюна':'Місто';
            return {items:[{id:title,volumeInfo:{title,authors:['Валер’ян Підмогильний']}}]};
        };
    });
    await input.fill('Дюна');
    await page.waitForFunction(()=>outstanding.length>0);
    await input.fill('Місто');
    await page.waitForFunction(()=>!searchItems.hasAttribute('aria-busy'));
    await page.evaluate(()=>outstanding.forEach(resolve=>resolve()));
    assert.deepEqual(await results.locator('strong').allTextContents(),['Місто']);
    await page.locator('#searchModes [data-mode=author]').tap();
    await input.fill("Підмогильний Валер'ян");
    await page.waitForFunction(()=>!searchItems.hasAttribute('aria-busy'));
    assert.deepEqual(await results.locator('strong').allTextContents(),['Місто']);
    await page.locator('#clearBookSearch').tap();
    assert.equal(await input.inputValue(),'');
    assert.equal(await page.locator('#searchSheet.open').count(),1);
    await page.getByRole('button',{name:'Закрити пошук'}).tap();
    await add.tap();
    assert.equal(await page.locator('#searchModes [aria-pressed=true]').innerText(),'Усе');
    await page.context().setOffline(true);
    await page.locator('#offlineNotice').waitFor();
    await input.fill('Тестова книга');
    assert.equal(await results.count(),3);
    await results.filter({hasText:'2024'}).tap();
    assert.equal(await page.locator('#detailsContent textarea').inputValue(),'Нотатка 2024-08-18');
    assert.equal(await page.locator('#readingTimeline .history-entry').count(),3);
    await page.getByRole('button',{name:'Закрити картку'}).tap();
    assert.equal(await input.inputValue(),'Тестова книга');
    await page.getByRole('button',{name:'Закрити пошук'}).tap();
    await page.context().setOffline(false);
    await page.evaluate(()=>{catalogResponse=savedCatalog;});
    await add.tap();
    assert.equal(await input.inputValue(),'');
    assert.equal(await results.count(),0);
    await page.getByRole('button',{name:'Закрити пошук'}).tap();
    assert.deepEqual(await page.evaluate(()=>[...store]),baseline);
};
