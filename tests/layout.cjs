const assert=require('node:assert/strict');
module.exports=async function verifyLayout(page){
    const initial=page.viewportSize();
    const failures=[];
    for(const width of [320,375,402,440,852]){
        await page.setViewportSize({width,height:width===852?393:760});
        const report=await page.evaluate(async width=>{
            const long='НадзвичайноДовгийЗаголовокБезПробілів'.repeat(4);
            const issues=[];
            const originalLoad=loadRealRecommendations;
            loadRealRecommendations=()=>{};
            store.set('long',{title:long,author:long,review:long,seriesName:long,tags:[long],status:'finished',
                dateFinished:'2018-10-10',rereads:[{started:'2025-01-05',finished:'2025-01-08'}],highlights:[{text:long}]});
            publishLibrary();
            document.documentElement.style.fontSize=width===375?'19px':'';
            applyAppTheme(width===375);
            function check(name,root='.tab-content.active'){
                const node=document.querySelector(root);
                if(!node){issues.push(name+' missing');return;}
                if(node.scrollWidth>node.clientWidth+2)issues.push(name+' root '+node.scrollWidth+'/'+node.clientWidth);
                for(const el of node.querySelectorAll('.sheet-scroll,.book-card,.tool-list,.tool-form,.library-filters,.library-tabs,.detail-cover,.history-dates,.bulk-editor,.catalog-head,.preferences34,.year-stats,.year-stats-heading,.calendar-months,.import-plan,.nav-bar-inner,.edition-editor,.shelf-row,.milestones,.activity-month,.series-guide')){
                    if(el.clientWidth&&el.scrollWidth>el.clientWidth+2)issues.push(name+' '+el.className+' '+el.scrollWidth+'/'+el.clientWidth);
                }
            }
            try{
                switchTab('library');
                setLibraryTab('finished');
                document.querySelector('.library-organization').open=true;
                check('library');
                if(width<=440){
                    const labels=[...document.querySelectorAll('#libraryTabs .pill span')];
                    for(const row of [labels.slice(0,3),labels.slice(3)]){
                        const positions=row.map(el=>el.getBoundingClientRect().top);
                        if(Math.max(...positions)-Math.min(...positions)>1)issues.push('Counters misaligned');
                    }
                }
                check('navigation','#mainBottomNav');
                showLibraryBook('long');
                for(const details of document.querySelectorAll('#readingTimeline ~ details,.history-actions details'))details.open=true;
                check('card','#detailsSheet');
                openRecordEditor('long');
                check('editor','#detailsSheet');
                closeAllSheets();
                for(const mode of ['actions','organize','shelves','trash','calendar','recommendation-settings','duplicates']){
                    if(mode==='calendar')openReadingCalendar();else openLibraryTools(mode,'long');
                    check(mode,'#libraryToolsSheet');
                    if(mode==='recommendation-settings'){
                        for(const label of document.querySelectorAll('.recommendation-settings label')){
                            const range=document.createRange();
                            range.selectNodeContents(label.lastChild);
                            if(range.getClientRects().length>1&&!label.lastChild.textContent.trim().includes(' '))issues.push('Split word '+label.textContent);
                        }
                    }
                    closeAllSheets();
                }
                openBulkShelves();check('bulk','#libraryToolsSheet');closeAllSheets();
                openBookSearch();searchInput.value=long;runBookSearch();check('search','#searchSheet');closeAllSheets();
                switchTab('discover');check('discover');
                switchTab('profile');
                document.querySelector('#notebook').open=true;
                document.querySelector('.cloud-panel').open=true;
                renderNotebook();
                document.querySelector('#yearReview details').open=true;
                document.querySelector('#yearReview details').ontoggle();
                check('profile');
                return [...new Set(issues)];
            }finally{
                document.documentElement.style.fontSize='';
                applyAppTheme(false);
                document.querySelector('.library-organization').open=false;
                document.querySelector('#notebook').open=false;
                document.querySelector('.cloud-panel').open=false;
                closeAllSheets();switchTab('library');loadRealRecommendations=originalLoad;
                store.delete('long');publishLibrary();
            }
        },width);
        if(report.length)failures.push([width,report]);
    }
    await page.setViewportSize(initial);
    assert.deepEqual(failures,[]);
};
