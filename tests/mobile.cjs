const assert=require('node:assert/strict');

module.exports=async function verifyMobile(page){
    const original=await page.evaluate(()=>[...store]);
    const layout=await page.evaluate(()=>{
        openBookSearch();
        searchInput.focus();
        const viewport=window.visualViewport;
        const heights=[390,265].map(height=>{
            Object.defineProperty(viewport,'height',{configurable:true,value:height});
            updateKeyboardLayout();
            const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
            const result={close:bounds('#searchSheet .sheet-header button').bottom<=height,
                input:bounds('#searchInput').top>=0,results:bounds('#searchResults').height>85};
            return result;
        });
        delete viewport.height;
        searchInput.blur();
        updateKeyboardLayout();
        closeAllSheets();
        return heights;
    });
    for(const check of layout)assert.deepEqual(check,{close:true,input:true,results:true});
    const gestures=await page.evaluate(()=>{
        function swipe(node,x,y){
            for(const [type,dx,dy] of [['touchstart',0,0],['touchmove',x,y],['touchend',x,y]]){
                const event=new Event(type,{bubbles:true,cancelable:true});
                Object.defineProperty(event,'touches',{value:type==='touchend'?[]:[{clientX:180+dx,clientY:200+dy}]});
                node.dispatchEvent(event);
            }
        }
        showLibraryBook('2024-08-18');
        const details=document.getElementById('detailsContent');
        details.scrollTop=90;
        const before=details.scrollTop;
        swipe(details,1,before+110);
        const closed=!document.querySelector('.bottom-sheet.open');
        const real=loadRealRecommendations;
        loadRealRecommendations=()=>{};
        try{
            swipe(document.getElementById('tabLibrary'),-110,2);
            const first=currentTab;
            swipe(document.getElementById('tabDiscover'),110,2);
            const nav=document.getElementById('mainBottomNav').getBoundingClientRect();
            return [before>0,closed,first,currentTab,Math.abs(innerHeight-nav.bottom)<2,visualViewport.scale];
        }finally{loadRealRecommendations=real;}
    });
    assert.deepEqual(gestures,[true,true,'discover','library',true,1]);
    assert.deepEqual(await page.evaluate(()=>[...store]),original);
};
