const assert=require('node:assert/strict');

module.exports=async function verifyOrganization(page){
    const original=await page.evaluate(()=>[...store]);
    const count=await page.evaluate(()=>writes.length);
    const order=()=>page.locator('#myBooksContainer article').evaluateAll(nodes=>nodes.map(n=>n.dataset.finished));
    await page.locator('.library-organization summary').tap();
    await page.locator('#librarySort').selectOption('rating');
    assert.deepEqual(await order(),['2024-08-18','2026-11-10','2018-09-25']);
    await page.locator('#librarySort').selectOption('');
    assert.equal(await page.evaluate(()=>writes.length),count);
    await page.evaluate(()=>{
        store.set('volume10',{title:'Том Х',author:'Автор',seriesName:'Цикл',seriesNumber:10,
            status:'planned',tags:['Пригоди'],identifiers:['9780306406157']});
        store.set('volume2',{title:'Том ІІ',author:'Автор',status:'reading',pagesRead:40});
        publishLibrary();
    });
    await page.locator('#tab_all').tap();
    await page.locator('article[data-id="volume2"] .book-card-main').tap();
    await page.getByRole('button',{name:'Редагувати книгу'}).tap();
    await page.locator('#editSeries').fill('Цикл');
    await page.locator('#editVolume').fill('2');
    await page.evaluate(()=>{
        store.get('volume2').image='https://example.org/new-cover.jpg';
        publishLibrary();
    });
    await page.locator('#editContent button').first().tap();
    await page.locator('.series-caption').filter({hasText:'Цикл · № 2'}).last().waitFor();
    await page.getByRole('button',{name:'Закрити картку'}).tap();
    assert.deepEqual(await page.evaluate(()=>writes.at(-1).fields),{seriesName:'Цикл',seriesNumber:2});
    assert.equal(await page.evaluate(()=>store.get('volume2').image),'https://example.org/new-cover.jpg');
    await page.locator('#librarySort').selectOption('series');
    await page.locator('#librarySeries').selectOption('цикл');
    const ids=()=>page.locator('#myBooksContainer article').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
    assert.deepEqual(await ids(),['volume2','volume10']);
    for(const term of ['#пригоди','978-0-306-40615-7']){
        await page.locator('#librarySearchInput').fill(term);
        await page.waitForFunction(()=>document.querySelectorAll('#myBooksContainer article').length===1);
        assert.deepEqual(await ids(),['volume10']);
    }
    await page.locator('#resetFilters').tap();
    await page.locator('#librarySort').selectOption('');
    await page.locator('.library-organization summary').tap();
    await page.evaluate(async()=>{
        const book=store.get('2024-08-18');
        book.activeReread={id:'current',started:'2026-11-17'};
        book.rereadProgress={current:{pagesRead:57,lastCfi:'epubcfi(test)'}};
        book.status='reading';
        publishLibrary();
        setLibraryTab('reading');
    });
    const before=await page.evaluate(()=>store.get('2024-08-18'));
    for(const status of ['paused','abandoned','reading']){
        await page.locator('article[data-id="2024-08-18"] .book-card-main').tap();
        assert.equal(await page.locator('#readingTimeline .history-entry').count(),3);
        await page.getByLabel('Статус книги').selectOption(status);
        await page.waitForFunction(value=>currentLibraryTab===value,status);
        assert.deepEqual(await page.evaluate(()=>store.get('2024-08-18')),{...before,status});
    }
    assert.equal(await page.evaluate(()=>currentPages(libraryBook('2024-08-18'))),57);
    const saved=await page.evaluate(()=>libraryBackup().records);
    assert.equal(saved.length,original.length+2);
    assert.equal(saved.find(book=>book.id==='volume2').seriesNumber,2);
    for(const [id,record] of original){
        const copy=saved.find(book=>book.id===id);
        for(const field of ['dateFinished','review','highlights'])assert.deepEqual(copy[field],record[field]);
    }
    await page.evaluate(original=>{
        store.clear();
        for(const [id,book] of original)store.set(id,book);
        publishLibrary();
        setLibraryTab('finished');
    },original);
    assert.deepEqual(await order(),['2026-11-10','2024-08-18','2018-09-25']);
};
