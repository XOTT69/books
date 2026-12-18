const assert=require('node:assert/strict');
module.exports=async function checkFeatures(page){
    const original=await page.evaluate(()=>[...store]);
    const state=await page.evaluate(async()=>{
        const series=guessSeries({title:'Літопис. Книга 2. Повернення'});
        const ranks=personalRanking([{title:'Інша',author:'Автор',language:'uk'}]);
        const score=[...ranks.values()][0].score;
        const typo=catalogQuery('Підмогилний','author').rank({author:'Підмогильний'});
        const activity=yearSummary('2024'),canvas=storyCanvas(activity);
        return [series,score>0,typo,activity.total,activity.repeats,canvas.width,canvas.height];
    });
    assert.deepEqual(state,[{name:'Літопис',number:2},true,6,1,1,1080,1920]);
    await page.evaluate(()=>{
        store.set('test1',{title:'Серія. Книга 1',author:'Один',seriesName:'Серія',seriesNumber:1,status:'finished',dateFinished:'2017-01-01'});
        store.set('test2',{title:'Серія. Книга 2',author:'Один',seriesName:'Серія',seriesNumber:2,status:'planned'});
        publishLibrary();
        showLibraryBook('test1');
    });
    await page.locator('.series-guide .secondary-button').tap();
    assert.equal(await page.locator('#detailsContent').getAttribute('data-book'),'test2');
    const beforeCover=await page.evaluate(()=>store.get('test2'));
    await page.evaluate(()=>openRecordEditor('test2'));
    await page.locator('.photo-input input').setInputFiles(require('node:path').join(__dirname,'..','icon-192.png'));
    await page.locator('#coverPreview').waitFor({state:'visible'});
    await page.locator('#editContent button').first().tap();
    await page.waitForFunction(()=>store.get('test2').customCover?.startsWith('data:image/jpeg'));
    await page.evaluate(()=>openRecordEditor('test2'));
    await page.locator('#resetCover').tap();
    await page.locator('#editContent button').first().tap();
    await page.waitForFunction(()=>store.get('test2').customCover===null);
    assert.deepEqual(await page.evaluate(()=>store.get('test2')),{...beforeCover,customCover:null});
    await page.evaluate(()=>{closeAllSheets();openBulkShelves();});
    await page.locator('.bulk-editor select').selectOption('known-modern');
    for(const num of [1,2])await page.locator('.bulk-editor label').filter({hasText:'Книга '+num}).locator('input').check();
    await page.locator('.bulk-editor button').tap();
    await page.waitForFunction(()=>['test1','test2'].every(id=>store.get(id).shelfIds?.includes('known-modern')));
    await page.evaluate(()=>{closeAllSheets();store.delete('test1');store.delete('test2');publishLibrary();});
    assert.deepEqual(await page.evaluate(()=>[...store]),original);
};
